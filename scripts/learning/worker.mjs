import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isDailyLearningEntry, isDailyRunStatus, isDailyRunStalled, learningScheduleForDate } from "./contracts.mjs";
import { args, assertArguments, client, privateDirectory, privateWrite, readConfig } from "../sync/lib.mjs";
import { articleIdentityKeys, createSourceClient } from "./sources.mjs";
import { rankLearnTopics, rankCaseSpecialties } from "./curriculum.mjs";
import { isInstitutionalSource } from "./source-contract.mjs";

const LOCK_KEYS = [1869637740, 1818583406];
const DAY_MS = 86_400_000;
const MAX_CACHE_BYTES = 24 * 1024 * 1024;
// Version 2 preserves JATS superscripts/subscripts in evidence text.
const SOURCE_CACHE_VERSION = 2;
const fatalCodes = new Set(["provider_budget_exhausted", "provider_auth_required", "provider_isolation_unavailable", "provider_cli_unavailable", "provider_model_unavailable", "provider_config_invalid", "provider_runtime_unavailable", "provider_busy", "provider_tool_call_forbidden", "provider_process_failed", "provider_timeout", "provider_output_limit", "worker_database_unavailable"]);
const safeCodes = new Set([...fatalCodes, "source_figures_unavailable", "provider_input_invalid", "provider_source_too_large", "provider_source_unlicensed", "provider_timeout", "provider_output_limit", "provider_tool_call_forbidden", "provider_process_failed", "provider_output_invalid", "provider_evidence_invalid", "provider_topic_duplicate", "provider_entry_invalid", "source_license_not_reusable", "source_retracted", "source_not_english", "source_fulltext_missing", "source_insufficient", "source_network_unavailable", "source_identity_invalid", "source_identity_mismatch", "source_xml_invalid", "source_too_large", "source_institutional_unavailable", "source_institutional_limit", "worker_disabled", "worker_config_invalid", "worker_date_invalid", "worker_busy", "worker_failed", "worker_source_invalid", "worker_entry_invalid", "worker_evidence_invalid", "worker_source_duplicate", "worker_topic_duplicate", "worker_topic_unavailable", "worker_content_incomplete"]);

export class LearningWorkerError extends Error {
  constructor(code) { super(code); this.name = "LearningWorkerError"; this.code = safeCodes.has(code) ? code : "worker_failed"; }
}

export function safeWorkerError(error) {
  return safeCodes.has(error?.code) ? error.code : typeof error?.code === "string" && /^source_http_\d{3}$/.test(error.code) ? "source_network_unavailable" : "worker_failed";
}

export function shanghaiDate(now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new LearningWorkerError("worker_date_invalid");
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const field = (type) => parts.find((part) => part.type === type).value;
  return `${field("year")}-${field("month")}-${field("day")}`;
}

function validDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

export function stableLearningId(kind, date, identity) {
  return `daily-${kind}-${date}-${createHash("sha256").update(JSON.stringify([kind, date, identity])).digest("hex").slice(0, 12)}`;
}

const text = (value) => typeof value === "string" && value.trim().length > 0;
const normalizeSpace = (value) => String(value).replace(/\s+/gu, " ").trim();
const sourceLicense = (source) => source.license?.name;

function validPublicSource(source) {
  return isInstitutionalSource(source) || (source && /^PMC\d+$/.test(source.pmcid) && source.id === `pmcid:${source.pmcid}` &&
    source.url === `https://pmc.ncbi.nlm.nih.gov/articles/${source.pmcid}/` && text(source.title) &&
    source.license?.allowsDerivatives === true && /^(?:CC BY(?:-SA)? \d\.\d|CC0 1\.0)$/.test(sourceLicense(source)) &&
    typeof source.accessedAt === "string" && Number.isFinite(Date.parse(source.accessedAt)) &&
    Array.isArray(source.sections) && source.sections.length > 0 && source.sections.every((section) =>
      text(section.id) && text(section.text) && text(section.locator) && section.locator.startsWith("jats:/article/")));
}

/** Verify the publication text, metadata, and evidence independently of model output. */
export function validateGeneratedEntry(entry, job) {
  if (!isDailyLearningEntry(entry) || entry.id !== job.id || entry.date !== job.date || entry.kind !== job.kind || entry.specialty !== job.specialty ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.topicKey) || (job.topicKey && entry.topicKey !== job.topicKey)) throw new LearningWorkerError("worker_entry_invalid");
  if (job.avoidTopicKeys?.includes(entry.topicKey)) throw new LearningWorkerError("worker_topic_duplicate");
  const sources = new Map(job.sources.map((source) => [source.id, source]));
  if (sources.size !== job.sources.length || entry.sources.length !== sources.size || !job.sources.every(validPublicSource)) throw new LearningWorkerError("worker_source_invalid");
  for (const reference of entry.sources) {
    const source = sources.get(reference.id);
    if (!source || reference.title !== source.title || reference.url !== source.url || reference.pmcid !== source.pmcid ||
      reference.doi !== (source.doi ?? null) || reference.pmid !== (source.pmid ?? null) ||
      reference.publicationDate !== (validDate(source.publicationDate) ? source.publicationDate : null) ||
      reference.accessedAt !== source.accessedAt.slice(0, 10) || reference.license !== sourceLicense(source)) throw new LearningWorkerError("worker_source_invalid");
  }
  for (const evidence of entry.evidence) {
    const source = sources.get(evidence.sourceId);
    const sections = source?.sections.filter((section) => evidence.locator === section.locator || evidence.locator === section.id) ?? [];
    const caption = source?.figures?.find((figure) => text(figure.caption) && text(figure.sourceLocator) && evidence.locator === `${figure.sourceLocator}/caption[1]`);
    if (!sections.some((section) => normalizeSpace(section.text).includes(normalizeSpace(evidence.quote))) &&
      !(caption && normalizeSpace(caption.caption).includes(normalizeSpace(evidence.quote)))) throw new LearningWorkerError("worker_evidence_invalid");
  }
  for (const figure of entry.figures) {
    const source = sources.get(figure.sourceId);
    if (!source?.figures?.some((original) => figure.caption === original.caption && figure.url === (original.url ?? null) &&
      figure.license === (original.license?.name ?? null) && figure.credit === (original.credit ?? null) &&
      figure.figureNumber === (original.title || null))) throw new LearningWorkerError("worker_source_invalid");
  }
  return entry;
}

async function publicSourceCache(directory, key, fetchSources, now, minimum = 1) {
  const file = path.join(directory, `${createHash("sha256").update(key).digest("hex")}.json`);
  try {
    const stat = await lstat(file);
    if (stat.isFile() && (stat.mode & 0o077) === 0 && stat.size <= MAX_CACHE_BYTES) {
      const cached = JSON.parse(await readFile(file, "utf8"));
      const age = now().getTime() - Date.parse(cached.cachedAt);
      if (cached.version === SOURCE_CACHE_VERSION && age >= 0 && age < 7 * DAY_MS && Array.isArray(cached.sources) && cached.sources.length >= minimum && cached.sources.every(validPublicSource)) return cached.sources;
    }
  } catch { /* A missing or invalid public cache is safely fetched again. */ }
  const fetched = await fetchSources();
  if (!Array.isArray(fetched) || fetched.length < minimum || !fetched.every(validPublicSource)) throw new LearningWorkerError("worker_source_invalid");
  // The portable contract cannot represent an unreported month/day. Preserve
  // that uncertainty as null rather than inventing a publication day.
  const sources = fetched.map((source) => ({ ...source, publicationDate: validDate(source.publicationDate) ? source.publicationDate : null, doi: source.doi ?? null, pmid: source.pmid ?? null }));
  const content = JSON.stringify({ version: SOURCE_CACHE_VERSION, cachedAt: now().toISOString(), sources });
  if (Buffer.byteLength(content) > MAX_CACHE_BYTES) throw new LearningWorkerError("source_too_large");
  await privateWrite(file, content, { replace: true });
  return sources;
}

function runStatus(row) {
  if (!row) return null;
  const run = { date: row.run_date, status: row.status, startedAt: new Date(row.started_at).toISOString(), finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
    heartbeatAt: new Date(row.heartbeat_at).toISOString(),
    caseCount: row.case_count, lessonCount: row.lesson_count, message: row.message };
  if (!isDailyRunStatus(run)) throw new LearningWorkerError("worker_content_incomplete");
  return run;
}

async function history(connection, date) {
  return (await connection.query("SELECT id, kind, date::text, topic_key, specialty, primary_source_key, payload->'sources' AS sources, CASE WHEN date = $1::date THEN payload ELSE NULL END AS payload FROM workbench_daily_learning_entries ORDER BY date DESC, id", [date])).rows;
}

function countsForDate(rows, date) {
  const current = rows.filter((row) => row.date === date);
  if (current.some((row) => !isDailyLearningEntry(row.payload) || row.payload.id !== row.id || row.payload.date !== date || row.payload.kind !== row.kind || row.payload.topicKey !== row.topic_key)) {
    throw new LearningWorkerError("worker_content_incomplete");
  }
  const counts = { caseCount: current.filter((row) => row.kind === "case").length, lessonCount: current.filter((row) => row.kind === "lesson").length };
  if (counts.caseCount > 2 || counts.lessonCount > 1) throw new LearningWorkerError("worker_content_incomplete");
  return counts;
}

function topicHistory(rows) {
  return rows.map((row) => ({ kind: row.kind === "lesson" ? "learn" : "case", topic: row.topic_key, specialty: row.specialty, publishedAt: `${row.date}T00:00:00+08:00` }));
}

function recentTopics(rows, date) {
  const day = Date.parse(date);
  return [...new Set(rows.filter((row) => Date.parse(row.date) <= day && day - Date.parse(row.date) < 30 * DAY_MS).map((row) => row.topic_key))];
}

async function saveRun(connection, date, status, counts, message = null) {
  const result = await connection.query(`INSERT INTO workbench_daily_learning_runs (run_date, status, started_at, finished_at, heartbeat_at, case_count, lesson_count, message)
    VALUES ($1, $2, clock_timestamp(), CASE WHEN $2 = 'running' THEN NULL ELSE clock_timestamp() END, clock_timestamp(), $3, $4, $5)
    ON CONFLICT (run_date) DO UPDATE SET status = EXCLUDED.status,
      started_at = CASE WHEN EXCLUDED.status = 'running' THEN EXCLUDED.started_at ELSE workbench_daily_learning_runs.started_at END,
      finished_at = EXCLUDED.finished_at, heartbeat_at = EXCLUDED.heartbeat_at, case_count = EXCLUDED.case_count, lesson_count = EXCLUDED.lesson_count, message = EXCLUDED.message
    RETURNING run_date::text, status, started_at, finished_at, heartbeat_at, case_count, lesson_count, message`, [date, status, counts.caseCount, counts.lessonCount, message]);
  return runStatus(result.rows[0]);
}

async function publishEntry(connection, entry, primarySourceKey, date) {
  await connection.query("BEGIN");
  try {
    const result = await connection.query(`INSERT INTO workbench_daily_learning_entries (id, kind, date, title, english_title, specialty, summary, topic_key, primary_source_key, payload, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [entry.id, entry.kind, entry.date, entry.title, entry.englishTitle, entry.specialty, entry.summary, entry.topicKey, primarySourceKey, JSON.stringify(entry), entry.createdAt]);
    if (!result.rowCount) throw new LearningWorkerError("worker_source_duplicate");
    const updated = await history(connection, date);
    const counts = countsForDate(updated, date);
    const complete = counts.caseCount === 2 && counts.lessonCount === 1;
    await connection.query("UPDATE workbench_daily_learning_runs SET status = $2, finished_at = CASE WHEN $2 = 'completed' THEN clock_timestamp() ELSE NULL END, heartbeat_at = clock_timestamp(), case_count = $3, lesson_count = $4, message = NULL WHERE run_date = $1", [date, complete ? "completed" : "running", counts.caseCount, counts.lessonCount]);
    await connection.query("COMMIT");
    return updated;
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    if (error?.code === "23505") throw new LearningWorkerError("worker_source_duplicate");
    throw error;
  }
}

export async function readLearningStatus({ config, date, connect = client, now = () => new Date() }) {
  date ??= learningScheduleForDate(shanghaiDate(now()), Number(config.values.WORKBENCH_LEARNING_INTERVAL_DAYS ?? 1), config.values.WORKBENCH_LEARNING_CYCLE_ANCHOR ?? "1970-01-01").issueDate;
  if (!validDate(date)) throw new LearningWorkerError("worker_date_invalid");
  if (config.values.WORKBENCH_LEARNING_ENABLED !== "1") return { configured: false, date, run: null, heartbeatAt: null, stalled: false };
  const connection = await connect(config);
  try {
    const result = await connection.query("SELECT run_date::text, status, started_at, finished_at, heartbeat_at, case_count, lesson_count, message FROM workbench_daily_learning_runs WHERE run_date = $1", [date]);
    const row = result.rows[0];
    const run = runStatus(row);
    return { configured: true, date, run, heartbeatAt: run?.heartbeatAt ?? null, stalled: isDailyRunStalled(run, now().getTime()) };
  } finally { await connection.end(); }
}

export async function runDailyLearning({ config, date, sourceClient, provider, prepareMedia, connect = client, now = () => new Date(), heartbeatMs = 30_000, maxCaseCandidates = 12 }) {
  if (config.values.WORKBENCH_LEARNING_ENABLED !== "1") throw new LearningWorkerError("worker_disabled");
  const institutionalAccess = config.values.WORKBENCH_LEARNING_INSTITUTIONAL_ACCESS;
  if (institutionalAccess && institutionalAccess !== "campus") throw new LearningWorkerError("worker_config_invalid");
  const schedule = learningScheduleForDate(shanghaiDate(now()), Number(config.values.WORKBENCH_LEARNING_INTERVAL_DAYS ?? 1), config.values.WORKBENCH_LEARNING_CYCLE_ANCHOR ?? "1970-01-01");
  date ??= schedule.issueDate;
  if (!validDate(date) || date > shanghaiDate(now())) throw new LearningWorkerError("worker_date_invalid");
  if (learningScheduleForDate(date, schedule.intervalDays, schedule.anchorDate).issueDate !== date) throw new LearningWorkerError("worker_date_invalid");
  if (!Number.isFinite(heartbeatMs) || heartbeatMs < 10 || !Number.isInteger(maxCaseCandidates) || maxCaseCandidates < 1 || maxCaseCandidates > 30) throw new LearningWorkerError("worker_config_invalid");
  const connection = await connect(config);
  connection.on?.("error", () => { /* Connection details and SQL parameters never enter logs. */ });
  let locked = false;
  let timer;
  let heartbeat = Promise.resolve();
  let heartbeatFailed = false;
  let currentCounts = null;
  let runStarted = false;
  try {
    await connection.query("SET statement_timeout = '15s'");
    locked = (await connection.query("SELECT pg_try_advisory_lock($1, $2) AS locked", LOCK_KEYS)).rows[0]?.locked === true;
    if (!locked) throw new LearningWorkerError("worker_busy");
    let rows = await history(connection, date);
    let counts = countsForDate(rows, date);
    currentCounts = counts;
    if (counts.caseCount === 2 && counts.lessonCount === 1) {
      if (config.values.WORKBENCH_LEARNING_MEDIA_ENABLED === "1") {
        const { prepareLearningMedia } = await import("./media.mjs");
        for (const row of rows.filter((row) => row.date === date)) {
          await prepareLearningMedia({ entry: row.payload, runtimeDir: config.values.WORKBENCH_RUNTIME_DIR }).catch(() => {});
        }
      }
      const existing = (await connection.query("SELECT run_date::text, status, started_at, finished_at, heartbeat_at, case_count, lesson_count, message FROM workbench_daily_learning_runs WHERE run_date = $1", [date])).rows[0];
      return existing?.status === "completed" ? runStatus(existing) : await saveRun(connection, date, "completed", counts);
    }
    await saveRun(connection, date, "running", counts);
    runStarted = true;
    timer = setInterval(() => {
      heartbeat = heartbeat.then(() => connection.query("UPDATE workbench_daily_learning_runs SET heartbeat_at = clock_timestamp() WHERE run_date = $1 AND status = 'running'", [date]))
        .catch(() => { heartbeatFailed = true; });
    }, heartbeatMs);
    timer.unref();
    let lastError = "worker_content_incomplete";
    const ensureHealthy = () => { if (heartbeatFailed) throw new LearningWorkerError("worker_database_unavailable"); };
    const cachedSources = await privateDirectory(path.join(config.values.WORKBENCH_RUNTIME_DIR, "learning-source-cache"));
    if (!sourceClient) {
      let institutionalClient;
      if (institutionalAccess === "campus") {
        const { createInstitutionalSourceClient } = await import("./institutional-source.mjs");
        institutionalClient = createInstitutionalSourceClient({ runtimeDir: config.values.WORKBENCH_RUNTIME_DIR, now: () => now().getTime(), dailyLimit: 3,
          allowBrowserSession: config.values.WORKBENCH_LEARNING_PUBLISHER_SESSION === "1" });
      }
      sourceClient = createSourceClient({ now: () => now().getTime(), ...(institutionalClient ? { institutionalClient } : {}) });
    }
    const preparedImages = new Set();
    const ensureImages = async (job) => {
      if (config.values.WORKBENCH_LEARNING_MEDIA_ENABLED !== "1" || preparedImages.has(job.id)) return;
      if (!prepareMedia) {
        const { prepareJobMedia } = await import("./media.mjs");
        prepareMedia = (job) => prepareJobMedia({ job, runtimeDir: config.values.WORKBENCH_RUNTIME_DIR });
      }
      const media = await prepareMedia(job);
      if (!media || media.figureCount < 1) throw new LearningWorkerError("source_figures_unavailable");
      preparedImages.add(job.id);
    };
    const generate = async (job) => {
      ensureHealthy();
      await ensureImages(job);
      if (!provider) {
        const { createCodexProvider } = await import("./codex-provider.mjs");
        const limit = config.values.WORKBENCH_LEARNING_DAILY_CALL_LIMIT;
        const dailyOutputLimit = config.values.WORKBENCH_LEARNING_DAILY_OUTPUT_TOKEN_LIMIT;
        const generationOutputLimit = config.values.WORKBENCH_LEARNING_GENERATION_OUTPUT_TOKEN_LIMIT;
        const model = config.values.WORKBENCH_LEARNING_MODEL;
        provider = createCodexProvider({ runtimeDir: config.values.WORKBENCH_RUNTIME_DIR,
          ...(config.values.WORKBENCH_CODEX_HOME ? { codexHome: config.values.WORKBENCH_CODEX_HOME } : {}),
          ...(model ? { model } : {}),
          ...(limit ? { dailyCallLimit: limit === "unlimited" ? null : Number(limit) } : {}),
          ...(dailyOutputLimit ? { dailyOutputTokenLimit: Number(dailyOutputLimit) } : {}),
          ...(generationOutputLimit ? { generationOutputTokenLimit: Number(generationOutputLimit) } : {}) });
      }
      const result = await provider.generate(job);
      ensureHealthy();
      return validateGeneratedEntry(result?.entry ?? result, job);
    };
    try {
      let attempted = 0;
      const seenCandidates = new Set();
      const todaySpecialties = new Set(rows.filter((row) => row.date === date && row.kind === "case").map((row) => row.specialty));
      const specialties = rankCaseSpecialties(topicHistory(rows), new Date(`${date}T23:59:59.999+08:00`))
        .filter((specialty) => !todaySpecialties.has(specialty));
      for (const specialty of specialties) {
        if (counts.caseCount >= 2 || attempted >= maxCaseCandidates) break;
        let candidates;
        const usedPapers = new Set(rows.filter((row) => row.kind === "case").flatMap((row) => [row.primary_source_key, ...(row.sources ?? []).flatMap(articleIdentityKeys)]));
        try { candidates = await sourceClient.searchCaseCandidates({ specialty, limit: 8, excludeIds: [...usedPapers] }); }
        catch (error) { lastError = safeWorkerError(error); continue; }
        for (const candidate of candidates) {
          if (counts.caseCount >= 2 || attempted >= maxCaseCandidates) break;
          const keys = articleIdentityKeys(candidate);
          if (keys.length === 0 || keys.some((key) => usedPapers.has(key) || seenCandidates.has(key))) continue;
          for (const key of keys) seenCandidates.add(key);
          attempted += 1;
          try {
            ensureHealthy();
            const sources = await publicSourceCache(cachedSources, `case:${candidate.id}`, async () => [await sourceClient.fetchSource(candidate)], now);
            const source = sources[0];
            if (articleIdentityKeys(source).some((key) => usedPapers.has(key))) throw new LearningWorkerError("worker_source_duplicate");
            const job = { kind: "case", date, id: stableLearningId("case", date, source.id), specialty, sources, avoidTopicKeys: recentTopics(rows, date) };
            const entry = await generate(job);
            rows = await publishEntry(connection, entry, source.id, date);
            counts = countsForDate(rows, date);
            currentCounts = counts;
            // The second case must come from another specialty when selected.
            break;
          } catch (error) {
            lastError = safeWorkerError(error);
            if (fatalCodes.has(lastError) || error?.stage === "qualification") throw error;
          }
        }
      }
      if (counts.lessonCount === 0) {
        ensureHealthy();
        // Both cases and lessons reserve their normalized disease topic for 30 days.
        const topics = rankLearnTopics(topicHistory(rows).map((row) => ({ ...row, kind: "learn" })), new Date(`${date}T00:00:00+08:00`)).slice(0, 3);
        if (!topics.length) throw new LearningWorkerError("worker_topic_unavailable");
        const retrievalBudget = { candidateRecords: 40, fullTexts: 12 };
        let topic;
        let sources;
        for (const [topicIndex, candidateTopic] of topics.entries()) {
          ensureHealthy();
          // A large but unusable first search must not spend the next topic's
          // allowance. Unused records/texts remain available to later topics.
          const topicsRemaining = topics.length - topicIndex;
          const allowance = { candidateRecords: Math.ceil(retrievalBudget.candidateRecords / topicsRemaining), fullTexts: Math.ceil(retrievalBudget.fullTexts / topicsRemaining) };
          const topicBudget = { ...allowance };
          try {
            sources = await publicSourceCache(cachedSources, `lesson:${date}:${candidateTopic.id}`, () => sourceClient.searchLearnSources({ topic: candidateTopic, limit: 3, minimum: 2, retrievalBudget: topicBudget }), now, 2);
            await ensureImages({ kind: "lesson", date, id: stableLearningId("lesson", date, candidateTopic.id), sources });
            topic = candidateTopic;
            break;
          } catch (error) {
            // An unavailable topic stays unpublished and retains its priority
            // tomorrow. Only source insufficiency advances to another topic;
            // provider failures never spend additional calls on alternatives.
            if (!["source_insufficient", "source_figures_unavailable"].includes(error?.code)) throw error;
            lastError = error.code;
            sources = undefined;
          } finally {
            retrievalBudget.candidateRecords -= allowance.candidateRecords - topicBudget.candidateRecords;
            retrievalBudget.fullTexts -= allowance.fullTexts - topicBudget.fullTexts;
          }
        }
        if (!sources) throw new LearningWorkerError(lastError === "source_figures_unavailable" ? lastError : "source_insufficient");
        const job = { kind: "lesson", date, id: stableLearningId("lesson", date, topic.id), specialty: topic.specialty, topicKey: topic.id, topic, sources, avoidTopicKeys: recentTopics(rows, date) };
        const entry = await generate(job);
        rows = await publishEntry(connection, entry, sources[0].id, date);
        counts = countsForDate(rows, date);
        currentCounts = counts;
      }
    } catch (error) { lastError = safeWorkerError(error); }
    clearInterval(timer);
    await heartbeat;
    const completed = counts.caseCount === 2 && counts.lessonCount === 1;
    return await saveRun(connection, date, completed ? "completed" : counts.caseCount + counts.lessonCount > 0 ? "partial" : "failed", counts, completed ? null : heartbeatFailed ? "worker_database_unavailable" : lastError);
  } catch (error) {
    clearInterval(timer);
    await heartbeat.catch(() => undefined);
    if (runStarted && currentCounts) {
      return await saveRun(connection, date, currentCounts.caseCount + currentCounts.lessonCount > 0 ? "partial" : "failed", currentCounts, safeWorkerError(error));
    }
    throw error;
  } finally {
    clearInterval(timer);
    await heartbeat.catch(() => undefined);
    if (locked) await connection.query("SELECT pg_advisory_unlock($1, $2)", LOCK_KEYS).catch(() => undefined);
    await connection.end();
  }
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const options = args(argv);
    assertArguments(options, ["env", "date", "status"]);
    if (typeof options.env !== "string" || (options.date !== undefined && typeof options.date !== "string") || (options.status !== undefined && options.status !== true)) throw new LearningWorkerError("worker_config_invalid");
    const config = await readConfig(options.env);
    const result = options.status ? await readLearningStatus({ config, date: options.date }) : await runDailyLearning({ config, date: options.date });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!options.status && result.status !== "completed") process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ error: safeWorkerError(error) })}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, utimes, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { isDailyLearningEntry } from "./contracts.mjs";
import { formatEnv, privateWrite } from "../sync/lib.mjs";
import { CASE_SPECIALTIES, LEARN_CURRICULUM } from "./curriculum.mjs";
import { readLearningStatus, runDailyLearning, safeWorkerError, shanghaiDate, stableLearningId, validateGeneratedEntry } from "./worker.mjs";
import { INSTITUTIONAL_LICENSE } from "./source-contract.mjs";

const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { Client } = require("pg");
const databaseUrl = process.env.WORKBENCH_TEST_DATABASE_URL;
const NOW = new Date("2026-09-16T04:00:00.000Z");
const DATE = "2026-09-16";
const now = () => new Date(NOW);

function publicSource(number, specialty = "retina", topic = `test-topic-${number}`) {
  const pmcid = `PMC${number}`;
  const sections = Array.from({ length: 8 }, (_, index) => ({ id: `${pmcid}:section-${index + 1}`, locator: `jats:/article/body[1]/sec[1]/p[${index + 1}]`, title: `Synthetic section ${index + 1}`, text: `Synthetic public teaching evidence ${number}, paragraph ${index + 1}.` }));
  return { id: `pmcid:${pmcid}`, pmcid, pmid: String(10000 + number), doi: `10.9999/synthetic-${number}`, title: `Synthetic public article ${number}`, url: `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`,
    publicationDate: "2020-01-01", accessedAt: NOW.toISOString(), license: { name: "CC BY 4.0", allowsDerivatives: true, spdx: "CC-BY-4.0", url: "https://creativecommons.org/licenses/by/4.0/" },
    sections, text: sections.map((section) => section.text).join("\n"), figures: [], specialty, topic };
}

function entryFor(job) {
  const entry = { id: job.id, kind: job.kind, date: job.date, title: "合成公开文献教学条目", englishTitle: "Synthetic public teaching entry", specialty: job.specialty,
    topicKey: job.topicKey ?? job.sources[0].topic, summary: "合成公开文献摘要。", summaryEvidenceIds: ["evidence-1"],
    sections: Array.from({ length: 8 }, (_, index) => ({ key: `section-${index + 1}`, title: `合成章节 ${index + 1}`, items: [{ text: "合成教学段落。", evidenceIds: ["evidence-1"] }] })),
    sources: job.sources.map((source) => ({ id: source.id, title: source.title, url: source.url, doi: source.doi, pmid: source.pmid, pmcid: source.pmcid, publicationDate: source.publicationDate, accessedAt: source.accessedAt.slice(0, 10), license: source.license.name })),
    evidence: [{ id: "evidence-1", sourceId: job.sources[0].id, locator: job.sources[0].sections[0].locator, quote: job.sources[0].sections[0].text }],
    vocabulary: job.kind === "case" ? Array.from({ length: 5 }, (_, index) => ({ term: `Synthetic term ${index + 1}`, meaningZh: `合成词义 ${index + 1}` })) : [],
    quiz: job.kind === "lesson" ? Array.from({ length: 5 }, (_, index) => ({ id: `${job.id}:q${index + 1}`, prompt: `合成练习 ${index + 1}`, choices: ["选项一", "选项二", "选项三", "选项四"], correctChoiceIndex: 0, explanation: "合成解析。", evidenceIds: ["evidence-1"] })) : [],
    figures: [], createdAt: NOW.toISOString(), generation: { provider: "codex", model: "test-model", effort: "test", generatedAt: NOW.toISOString(), version: 1 } };
  assert.ok(isDailyLearningEntry(entry));
  return entry;
}

test("validates figure-caption evidence against its original source and rejects rewritten captions", () => {
  const published = publicSource(1);
  const caption = { id: "f1", sourceLocator: "jats:/article/body[1]/fig[1]", caption: "Synthetic baseline visual field." };
  published.figures = [caption];
  const job = { id: stableLearningId("case", DATE, "caption-test"), kind: "case", date: DATE, specialty: "retina", sources: [published] };
  const entry = entryFor(job);
  entry.evidence[0] = { ...entry.evidence[0], locator: caption.sourceLocator + "/caption[1]", quote: caption.caption };
  assert.equal(validateGeneratedEntry(entry, job), entry);
  entry.evidence[0].quote = "Invented postoperative finding.";
  assert.throws(() => validateGeneratedEntry(entry, job), /worker_evidence_invalid/);
});

function fakeSources(overrides = {}) {
  const calls = { search: [], fetch: [], lesson: [] };
  const cases = new Map(CASE_SPECIALTIES.map((specialty, index) => [specialty, publicSource(index + 1, specialty)]));
  const sourceClient = {
    async searchCaseCandidates(input) { calls.search.push(input); return [cases.get(input.specialty)]; },
    async fetchSource(input) { calls.fetch.push(input.id); return input; },
    async searchLearnSources(input) { calls.lesson.push(input.topic.id); return [publicSource(9001, input.topic.specialty), publicSource(9002, input.topic.specialty)]; },
    ...overrides,
  };
  return { sourceClient, calls, cases };
}

async function withDatabase(action) {
  const schema = `learning_worker_test_${randomUUID().replaceAll("-", "")}`;
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-worker-test-"));
  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();
  let setup;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    const url = new URL(databaseUrl);
    url.searchParams.set("options", `-c search_path=${schema}`);
    const config = { values: { WORKBENCH_SYNC_ENABLED: "1", WORKBENCH_LEARNING_ENABLED: "1", WORKBENCH_DATABASE_URL: url.toString(), WORKBENCH_RUNTIME_DIR: directory }, database: url };
    setup = new Client({ connectionString: url.toString() });
    await setup.connect();
    // This schema deliberately has NO clinical sync, Ward, or backup tables.
    await setup.query(await readFile(new URL("../../services/sync/migrations/002.sql", import.meta.url), "utf8"));
    const queries = [];
    const connect = async () => {
      const connection = new Client({ connectionString: url.toString() });
      await connection.connect();
      const query = connection.query.bind(connection);
      connection.query = (sql, ...params) => {
        assert.doesNotMatch(sql, /workbench_sync_|workbench_backup_|ward_encounters/i, "worker must never query clinical tables");
        queries.push(sql);
        return query(sql, ...params);
      };
      return connection;
    };
    await action({ config, connect, setup, queries, directory });
  } finally {
    await setup?.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
    // Preserve fixtures for the caller's registered task-temp cleanup.
  }
}

function jobFor(source = publicSource(1)) {
  return { kind: "case", date: DATE, id: stableLearningId("case", DATE, source.id), specialty: source.specialty, sources: [source], avoidTopicKeys: [] };
}

test("Shanghai dates and deterministic publication IDs are stable at local midnight", () => {
  assert.equal(shanghaiDate(new Date("2026-09-16T15:59:59.999Z")), "2026-09-16");
  assert.equal(shanghaiDate(new Date("2026-09-16T16:00:00.000Z")), "2026-09-17");
  assert.throws(() => shanghaiDate(new Date("invalid")), /worker_date_invalid/);
  assert.equal(stableLearningId("case", DATE, "pmcid:PMC1"), stableLearningId("case", DATE, "pmcid:PMC1"));
  assert.notEqual(stableLearningId("case", DATE, "pmcid:PMC1"), stableLearningId("case", DATE, "pmcid:PMC2"));
});

test("publication verification rejects fabricated evidence, source metadata, and repeated disease topics", () => {
  const job = jobFor();
  const entry = entryFor(job);
  assert.equal(validateGeneratedEntry(entry, job), entry);
  const changedEvidence = structuredClone(entry);
  changedEvidence.evidence[0].quote = "Unsupported fabricated fact.";
  assert.throws(() => validateGeneratedEntry(changedEvidence, job), /worker_evidence_invalid/);
  const changedLocator = structuredClone(entry);
  changedLocator.evidence[0].locator = "jats:/article/body[1]/sec[999]";
  assert.throws(() => validateGeneratedEntry(changedLocator, job), /worker_evidence_invalid/);
  const changedSource = structuredClone(entry);
  changedSource.sources[0].url = "https://example.org/fabricated";
  assert.throws(() => validateGeneratedEntry(changedSource, job), /worker_source_invalid/);
  assert.throws(() => validateGeneratedEntry(entry, { ...job, avoidTopicKeys: [entry.topicKey] }), /worker_topic_duplicate/);
});

test("institutional sources without PMC retain authorization and use distinct case caches", async () => {
  const publications = [1, 2].map((number) => {
    const original = publicSource(number);
    return { ...original, id: `pmid:${original.pmid}`, pmcid: null, url: `https://doi.org/${original.doi}`, license: { ...INSTITUTIONAL_LICENSE },
      sections: original.sections.map((section, index) => ({ ...section, id: `pmid:${original.pmid}:section-${index + 1}`, locator: `publisher:html:section-${index + 1}` })) };
  });
  const job = jobFor(publications[0]);
  const entry = entryFor(job);
  assert.equal(validateGeneratedEntry(entry, job), entry);
  assert.equal(entry.sources[0].license, INSTITUTIONAL_LICENSE.name);
  const mislabeled = structuredClone(entry); mislabeled.sources[0].license = "CC BY 4.0";
  assert.throws(() => validateGeneratedEntry(mislabeled, job), /worker_source_invalid/);
  for (const code of ["source_institutional_unavailable", "source_institutional_limit"]) assert.equal(safeWorkerError({ code }), code);

  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-institutional-worker-test-"));
  const fetched = []; const generated = [];
  const sourceClient = {
    async searchCaseCandidates() { return publications; },
    async fetchSource(candidate) { fetched.push(candidate.id); return candidate; },
    async searchLearnSources() { throw Object.assign(new Error("source_institutional_limit"), { code: "source_institutional_limit" }); },
  };
  const connection = {
    async query(sql, values) {
      if (sql.startsWith("SELECT pg_try_advisory_lock")) return { rows: [{ locked: true }] };
      if (sql.startsWith("SELECT id, kind")) return { rows: [] };
      if (sql.startsWith("INSERT INTO workbench_daily_learning_runs")) return { rows: [{ run_date: DATE, status: values[1], started_at: NOW, finished_at: values[1] === "running" ? null : NOW, heartbeat_at: NOW, case_count: values[2], lesson_count: values[3], message: values[4] }] };
      if (sql.startsWith("SET statement_timeout") || sql.startsWith("SELECT pg_advisory_unlock")) return { rows: [] };
      assert.fail(`unexpected worker database operation: ${sql.split(" ")[0]}`);
    },
    async end() {},
  };
  try {
    for (let repeat = 0; repeat < 2; repeat += 1) {
      const result = await runDailyLearning({ config: { values: { WORKBENCH_LEARNING_ENABLED: "1", WORKBENCH_RUNTIME_DIR: directory, WORKBENCH_LEARNING_INSTITUTIONAL_ACCESS: "campus" } },
        connect: async () => connection, now, sourceClient, maxCaseCandidates: 2,
        provider: { async generate(current) { generated.push(current.sources[0].id); throw Object.assign(new Error("provider_output_invalid"), { code: "provider_output_invalid" }); } } });
      assert.equal(result.message, "source_institutional_limit");
    }
    assert.deepEqual(fetched, publications.map(({ id }) => id), "each null-PMC source is fetched once, then cached separately");
    assert.deepEqual(generated, [...publications, ...publications].map(({ id }) => id));
  } finally { /* Preserve fixtures for registered task-temp cleanup. */ }
});

test("operational errors expose only fixed safe codes", () => {
  assert.equal(safeWorkerError(new Error("private value and database credentials")), "worker_failed");
  assert.equal(safeWorkerError({ code: "arbitrary_raw_content" }), "worker_failed");
  assert.equal(safeWorkerError({ code: "source_http_503" }), "source_network_unavailable");
  assert.equal(safeWorkerError({ code: "provider_budget_exhausted" }), "provider_budget_exhausted");
});

test("worker refuses disabled or future jobs before opening a connection", async () => {
  const connect = () => assert.fail("database must not be opened");
  await assert.rejects(runDailyLearning({ config: { values: {} }, connect, now }), /worker_disabled/);
  await assert.rejects(runDailyLearning({ config: { values: { WORKBENCH_LEARNING_ENABLED: "1" } }, date: "2026-09-17", connect, now }), /worker_date_invalid/);
});

test("the rest day reuses the completed two-day issue without opening a source or calling a model", async () => {
  const date = "2026-10-27";
  const timestamp = new Date("2026-10-27T00:00:00Z");
  const rows = ["case", "case", "lesson"].map((kind, index) => {
    const source = publicSource(100 + index);
    const job = { kind, date, id: stableLearningId(kind, date, source.id), specialty: "retina", sources: kind === "lesson" ? [source, publicSource(200)] : [source] };
    const payload = entryFor(job);
    return { id: payload.id, kind, date, topic_key: payload.topicKey, specialty: payload.specialty, primary_source_key: source.id, sources: payload.sources, payload };
  });
  const run = { run_date: date, status: "completed", started_at: timestamp, finished_at: timestamp, heartbeat_at: timestamp, case_count: 2, lesson_count: 1, message: null };
  const connection = { async query(sql, values) {
    if (sql.startsWith("SELECT pg_try_advisory_lock")) return { rows: [{ locked: true }] };
    if (sql.startsWith("SELECT id, kind")) { assert.equal(values[0], date); return { rows }; }
    if (sql.startsWith("SELECT run_date")) { assert.equal(values[0], date); return { rows: [run] }; }
    assert.match(sql, /^(SET statement_timeout|SELECT pg_advisory_unlock)/);
    return { rows: [] };
  }, async end() {} };
  const config = { values: { WORKBENCH_LEARNING_ENABLED: "1", WORKBENCH_LEARNING_INTERVAL_DAYS: "2", WORKBENCH_LEARNING_CYCLE_ANCHOR: date } };
  const now = () => new Date("2026-10-28T01:00:00+08:00");
  const result = await runDailyLearning({ config, now, connect: async () => connection,
    sourceClient: { searchCaseCandidates() { assert.fail("rest day source lookup"); } }, provider: { generate() { assert.fail("rest day model call"); } } });
  assert.equal(result.date, date); assert.equal(result.status, "completed");
  await assert.rejects(runDailyLearning({ config, now, date: "2026-10-28", connect() { assert.fail("off-cycle date must not open the database"); } }), /worker_date_invalid/);
  assert.equal((await readLearningStatus({ config, now, connect: async () => connection })).date, date);
});

test("provider process and qualification failures stop the run after one candidate", async () => {
  for (const failure of [{ code: "provider_process_failed" }, { code: "provider_tool_call_forbidden" }, { code: "provider_output_invalid", stage: "qualification" }]) {
    const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-worker-stop-test-"));
    const { sourceClient, calls } = fakeSources();
    let generated = 0;
    const connection = {
      async query(sql, values) {
        if (sql.startsWith("SELECT pg_try_advisory_lock")) return { rows: [{ locked: true }] };
        if (sql.startsWith("SELECT id, kind")) return { rows: [] };
        if (sql.startsWith("INSERT INTO workbench_daily_learning_runs")) return { rows: [{ run_date: DATE, status: values[1], started_at: NOW, finished_at: values[1] === "running" ? null : NOW, heartbeat_at: NOW, case_count: values[2], lesson_count: values[3], message: values[4] }] };
        if (sql.startsWith("SET statement_timeout") || sql.startsWith("SELECT pg_advisory_unlock")) return { rows: [] };
        assert.fail(`unexpected worker database operation: ${sql.split(" ")[0]}`);
      },
      async end() {},
    };
    try {
      const result = await runDailyLearning({ config: { values: { WORKBENCH_LEARNING_ENABLED: "1", WORKBENCH_RUNTIME_DIR: directory } },
        connect: async () => connection, now, sourceClient, provider: { async generate() { generated += 1; throw Object.assign(new Error(failure.code), failure); } } });
      assert.equal(result.status, "failed");
      assert.equal(result.message, failure.code);
      assert.equal(generated, 1);
      assert.equal(calls.search.length, 1);
      assert.equal(calls.lesson.length, 0);
    } finally { /* Preserve fixtures for registered task-temp cleanup. */ }
  }
});

test("illustrated publication verifies media before model calls and does not publish a text-only placeholder", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-image-gate-test-"));
  const { sourceClient } = fakeSources();
  let imageChecks = 0;
  const connection = { async query(sql, values) {
    if (sql.startsWith("SELECT pg_try_advisory_lock")) return { rows: [{ locked: true }] };
    if (sql.startsWith("SELECT id, kind")) return { rows: [] };
    if (sql.startsWith("INSERT INTO workbench_daily_learning_runs")) return { rows: [{ run_date: DATE, status: values[1], started_at: NOW, finished_at: values[1] === "running" ? null : NOW, heartbeat_at: NOW, case_count: values[2], lesson_count: values[3], message: values[4] }] };
    assert.match(sql, /^(SET statement_timeout|SELECT pg_advisory_unlock)/, "missing figures must not insert teaching entries");
    return { rows: [] };
  }, async end() {} };
  const result = await runDailyLearning({ config: { values: { WORKBENCH_LEARNING_ENABLED: "1", WORKBENCH_LEARNING_MEDIA_ENABLED: "1", WORKBENCH_RUNTIME_DIR: directory } },
    connect: async () => connection, now, sourceClient, maxCaseCandidates: 1,
    prepareMedia: async () => { imageChecks += 1; return { figureCount: 0 }; },
    provider: { generate() { assert.fail("a model must not be called for an issue without a reusable original image"); } },
  });
  assert.equal(result.status, "failed");
  assert.equal(result.caseCount, 0); assert.equal(result.lessonCount, 0);
  assert.equal(result.message, "source_figures_unavailable");
  assert.equal(imageChecks, 4, "one case and at most three lesson source alternatives are checked");
});

async function missingLessonRun({ fetchLesson, generate = async (job) => entryFor(job) }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-worker-lesson-test-"));
  const rows = [1, 2].map((number) => {
    const source = publicSource(number, CASE_SPECIALTIES[number - 1]);
    const payload = entryFor(jobFor(source));
    return { id: payload.id, kind: "case", date: DATE, topic_key: payload.topicKey, specialty: payload.specialty, primary_source_key: source.id, sources: payload.sources, payload };
  });
  // A recently published case also reserves the normalized Learn topic.
  rows.push({ kind: "case", date: "2026-09-15", topic_key: LEARN_CURRICULUM[0].id, specialty: "glaucoma", primary_source_key: "pmcid:PMC99", sources: [] });
  const before = structuredClone(rows);
  const searched = []; const jobs = []; const budgets = [];
  const connection = {
    async query(sql, values) {
      if (sql.startsWith("SELECT pg_try_advisory_lock")) return { rows: [{ locked: true }] };
      if (sql.startsWith("SELECT id, kind")) return { rows: structuredClone(rows) };
      if (sql.startsWith("INSERT INTO workbench_daily_learning_runs")) return { rows: [{ run_date: DATE, status: values[1], started_at: NOW, finished_at: values[1] === "running" ? null : NOW, heartbeat_at: NOW, case_count: values[2], lesson_count: values[3], message: values[4] }] };
      if (sql.startsWith("INSERT INTO workbench_daily_learning_entries")) {
        const payload = JSON.parse(values[9]);
        rows.push({ id: values[0], kind: values[1], date: values[2], topic_key: values[7], specialty: values[5], primary_source_key: values[8], sources: payload.sources, payload });
        return { rowCount: 1, rows: [{ id: values[0] }] };
      }
      if (/^(?:SET statement_timeout|SELECT pg_advisory_unlock|BEGIN|COMMIT|ROLLBACK|UPDATE workbench_daily_learning_runs)/.test(sql)) return { rows: [] };
      assert.fail(`unexpected worker operation: ${sql.split(" ")[0]}`);
    },
    async end() {},
  };
  const cache = path.join(directory, "learning-source-cache");
  await mkdir(cache, { mode: 0o700 });
  const retained = path.join(cache, `${"a".repeat(64)}.json`);
  await writeFile(retained, "synthetic old source cache", { mode: 0o600 });
  await utimes(retained, new Date("2020-01-01"), new Date("2020-01-01"));
  const result = await runDailyLearning({ config: { values: { WORKBENCH_LEARNING_ENABLED: "1", WORKBENCH_RUNTIME_DIR: directory } }, connect: async () => connection, now,
    sourceClient: { async searchCaseCandidates() { assert.fail("completed cases must not be searched again"); }, async searchLearnSources(input) {
      searched.push(input.topic.id); budgets.push(input.retrievalBudget); return fetchLesson(input);
    } },
    provider: { async generate(job) { jobs.push(job); return generate(job); } },
  });
  assert.deepEqual(rows.slice(0, before.length), before, "published cases and historical topics remain untouched");
  assert.equal(await readFile(retained, "utf8"), "synthetic old source cache", "age alone must not delete a source cache");
  // Preserve synthetic fixtures for the caller's registered task-temp cleanup.
  return { result, searched, jobs, budgets, rows };
}

test("a source-starved Learn topic advances to the next eligible topic and generates only once", async () => {
  const run = await missingLessonRun({ async fetchLesson({ topic, retrievalBudget }) {
    if (topic.id === LEARN_CURRICULUM[1].id) {
      retrievalBudget.candidateRecords -= 4;
      retrievalBudget.fullTexts -= 2;
      throw Object.assign(new Error("source_insufficient"), { code: "source_insufficient" });
    }
    assert.deepEqual(retrievalBudget, { candidateRecords: 18, fullTexts: 5 }, "unused first-topic allowance returns to the shared budget");
    return [publicSource(9001, topic.specialty), publicSource(9002, topic.specialty)];
  } });
  assert.equal(run.result.status, "completed");
  assert.equal(run.result.caseCount, 2);
  assert.equal(run.result.lessonCount, 1);
  assert.deepEqual(run.searched, [LEARN_CURRICULUM[1].id, LEARN_CURRICULUM[2].id]);
  assert.notEqual(run.budgets[0], run.budgets[1], "each topic receives its own bounded share");
  assert.deepEqual(run.jobs.map(({ topicKey }) => topicKey), [LEARN_CURRICULUM[2].id]);
});

test("an abundant unusable first Learn topic cannot exhaust later topics' retrieval allowance", async () => {
  const allocations = [];
  const run = await missingLessonRun({ async fetchLesson({ topic, retrievalBudget, minimum }) {
    allocations.push({ ...retrievalBudget });
    assert.equal(minimum, 2);
    if (topic.id === LEARN_CURRICULUM[1].id) {
      retrievalBudget.candidateRecords = 0;
      retrievalBudget.fullTexts = 0;
      throw Object.assign(new Error("source_insufficient"), { code: "source_insufficient" });
    }
    retrievalBudget.candidateRecords -= 2;
    retrievalBudget.fullTexts -= 2;
    return [publicSource(9001, topic.specialty), publicSource(9002, topic.specialty)];
  } });
  assert.deepEqual(allocations, [{ candidateRecords: 14, fullTexts: 4 }, { candidateRecords: 13, fullTexts: 4 }]);
  assert.equal(run.result.status, "completed");
  assert.equal(run.jobs.length, 1);
  assert.equal(run.jobs[0].sources.length, 2);
  assert.equal(run.jobs[0].topicKey, LEARN_CURRICULUM[2].id);
});

test("a single-source Learn response cannot reach generation or publication", async () => {
  const run = await missingLessonRun({ async fetchLesson({ topic }) { return [publicSource(9001, topic.specialty)]; } });
  assert.equal(run.result.status, "partial");
  assert.equal(run.result.message, "worker_source_invalid");
  assert.equal(run.jobs.length, 0);
  assert.equal(run.rows.length, 3);
});

test("Learn topic fallback stops after three unavailable topics without model calls", async () => {
  const spent = { candidateRecords: 0, fullTexts: 0 };
  const run = await missingLessonRun({ async fetchLesson({ retrievalBudget }) {
    spent.candidateRecords += retrievalBudget.candidateRecords;
    spent.fullTexts += retrievalBudget.fullTexts;
    retrievalBudget.candidateRecords = 0;
    retrievalBudget.fullTexts = 0;
    throw Object.assign(new Error("source_insufficient"), { code: "source_insufficient" });
  } });
  assert.equal(run.result.status, "partial");
  assert.equal(run.result.message, "source_insufficient");
  assert.deepEqual(run.searched, LEARN_CURRICULUM.slice(1, 4).map(({ id }) => id));
  assert.equal(run.jobs.length, 0);
  assert.deepEqual(spent, { candidateRecords: 40, fullTexts: 12 });
});

test("Learn source outages and provider failures never trigger alternate-topic generation", async () => {
  for (const failure of ["source_network_unavailable", "provider_output_invalid"]) {
    const run = await missingLessonRun({ async fetchLesson({ topic }) {
      if (failure === "source_network_unavailable") throw Object.assign(new Error(failure), { code: failure });
      return [publicSource(9001, topic.specialty), publicSource(9002, topic.specialty)];
    }, async generate() { throw Object.assign(new Error(failure), { code: failure }); } });
    assert.equal(run.result.status, "partial");
    assert.equal(run.result.message, failure);
    assert.deepEqual(run.searched, [LEARN_CURRICULUM[1].id]);
    assert.equal(run.jobs.length, failure === "source_network_unavailable" ? 0 : 1);
    assert.equal(run.rows.length, 3);
  }
});

test("worker publishes 2 cases plus 1 lesson once and completed repeats make no external calls", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, setup, queries }) => {
  const { sourceClient, calls } = fakeSources();
  const jobs = [];
  const provider = { async generate(job) { jobs.push(job); return entryFor(job); } };
  const first = await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider });
  assert.equal(first.status, "completed");
  assert.equal(first.caseCount, 2);
  assert.equal(first.lessonCount, 1);
  assert.equal(jobs.length, 3);
  assert.notEqual(jobs[0].specialty, jobs[1].specialty);
  assert.equal(jobs[2].topicKey, LEARN_CURRICULUM[0].id);
  assert.equal((await setup.query("SELECT count(*)::int AS count FROM workbench_daily_learning_entries")).rows[0].count, 3);
  const originalCalls = structuredClone(calls);
  assert.deepEqual(await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { generate() { assert.fail("completed runs must not generate"); } } }), first);
  assert.deepEqual(calls, originalCalls);
  assert.ok(queries.every((sql) => !/workbench_sync_|workbench_backup_/i.test(sql)));
}));

test("partial retry preserves published content and reuses public source cache for the missing items", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, setup }) => {
  const { sourceClient, calls } = fakeSources();
  let firstCalls = 0;
  const partial = await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { async generate(job) {
    firstCalls += 1;
    if (firstCalls === 2) throw Object.assign(new Error("do not reveal provider output"), { code: "provider_budget_exhausted" });
    return entryFor(job);
  } } });
  assert.equal(partial.status, "partial");
  assert.equal(partial.caseCount, 1);
  assert.equal(partial.message, "provider_budget_exhausted");
  const saved = (await setup.query("SELECT id,payload,created_at FROM workbench_daily_learning_entries")).rows[0];
  const resumedJobs = [];
  const resumed = await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { async generate(job) { resumedJobs.push(job); return entryFor(job); } } });
  assert.equal(resumed.status, "completed");
  assert.equal(resumedJobs.length, 2);
  assert.deepEqual((await setup.query("SELECT id,payload,created_at FROM workbench_daily_learning_entries WHERE id=$1", [saved.id])).rows[0], saved);
  assert.equal(calls.fetch.filter((id) => id === "pmcid:PMC2").length, 1, "failed item's public source is loaded from cache on retry");
}));

test("an advisory lock rejects concurrent workers while heartbeat advances during generation", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, setup }) => {
  const { sourceClient } = fakeSources();
  let announce;
  const entered = new Promise((resolve) => { announce = resolve; });
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const running = runDailyLearning({ config, connect, date: DATE, now, sourceClient, heartbeatMs: 20, provider: { async generate(job) {
    calls += 1;
    if (calls === 1) { announce(); await waiting; }
    return entryFor(job);
  } } });
  await entered;
  try {
    const before = (await setup.query("SELECT heartbeat_at FROM workbench_daily_learning_runs")).rows[0].heartbeat_at;
    await assert.rejects(runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { generate() { assert.fail("concurrent model call"); } } }), /worker_busy/);
    await new Promise((resolve) => setTimeout(resolve, 65));
    const after = (await setup.query("SELECT heartbeat_at FROM workbench_daily_learning_runs")).rows[0].heartbeat_at;
    assert.ok(after.getTime() > before.getTime());
  } finally { release(); }
  assert.equal((await running).status, "completed");
  assert.equal(calls, 3);
}));

test("invalid model evidence publishes no placeholder and stores only a safe failure code", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, setup }) => {
  const { sourceClient } = fakeSources();
  const result = await runDailyLearning({ config, connect, date: DATE, now, sourceClient, maxCaseCandidates: 2, provider: { async generate(job) {
    const entry = entryFor(job);
    entry.evidence[0].quote = "This statement is absent from the original publication.";
    return entry;
  } } });
  assert.equal(result.status, "failed");
  assert.equal(result.message, "worker_evidence_invalid");
  assert.equal((await setup.query("SELECT count(*)::int AS count FROM workbench_daily_learning_entries")).rows[0].count, 0);
}));

test("a failed completion update rolls back that entry and a retry fills only the missing lesson", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, setup }) => {
  const { sourceClient } = fakeSources();
  await setup.query("ALTER TABLE workbench_daily_learning_runs ADD CONSTRAINT reject_completed_for_test CHECK (status <> 'completed')");
  const result = await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { async generate(job) { return entryFor(job); } } });
  assert.equal(result.status, "partial");
  assert.equal(result.caseCount, 2);
  assert.equal(result.lessonCount, 0);
  assert.equal((await setup.query("SELECT count(*)::int AS count FROM workbench_daily_learning_entries")).rows[0].count, 2);
  await setup.query("ALTER TABLE workbench_daily_learning_runs DROP CONSTRAINT reject_completed_for_test");
  const jobs = [];
  const resumed = await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { async generate(job) { jobs.push(job); return entryFor(job); } } });
  assert.equal(resumed.status, "completed");
  assert.deepEqual(jobs.map((job) => job.kind), ["lesson"]);
}));

test("global paper identities and recent disease topics are excluded before publication", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, setup }) => {
  const { sourceClient, calls, cases } = fakeSources();
  async function seed(source, date) {
    const entry = entryFor({ ...jobFor(source), date, id: stableLearningId("case", date, source.id) });
    await setup.query("INSERT INTO workbench_daily_learning_entries (id,kind,date,title,english_title,specialty,summary,topic_key,primary_source_key,payload,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)",
      [entry.id, entry.kind, entry.date, entry.title, entry.englishTitle, entry.specialty, entry.summary, entry.topicKey, source.id, JSON.stringify(entry), entry.createdAt]);
  }
  await seed(cases.get("anterior-segment"), "2020-01-01");
  await seed(publicSource(99, "orbit", "test-recent-disease"), "2026-09-15");
  cases.get("retina").topic = "test-recent-disease";
  const jobs = [];
  const result = await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { async generate(job) { jobs.push(job); return entryFor(job); } } });
  assert.equal(result.status, "completed");
  assert.ok(calls.search[0].excludeIds.includes("pmcid:PMC1"));
  assert.ok(calls.search[0].excludeIds.includes("doi:10.9999/synthetic-1"));
  const today = (await setup.query("SELECT topic_key,primary_source_key FROM workbench_daily_learning_entries WHERE date=$1", [DATE])).rows;
  assert.ok(today.every((row) => row.topic_key !== "test-recent-disease" && row.primary_source_key !== "pmcid:PMC1"));
  assert.ok(jobs[0].avoidTopicKeys.includes("test-recent-disease"));
}));

test("status command exposes only dates, counts and safe state, without provider calls or database details", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, directory }) => {
  const { sourceClient } = fakeSources();
  await runDailyLearning({ config, connect, date: DATE, now, sourceClient, provider: { async generate(job) { return entryFor(job); } } });
  const status = await readLearningStatus({ config, connect, date: DATE, now });
  assert.equal(status.run.status, "completed");
  const backups = path.join(directory, "backups");
  await mkdir(backups, { mode: 0o700 });
  const file = path.join(directory, "worker.env");
  await privateWrite(file, formatEnv({ ...config.values, WORKBENCH_BACKUP_DIR: backups, WORKBENCH_PASSWORD_HASH: `scrypt:${"ab".repeat(16)}:${"cd".repeat(64)}` }));
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL("./worker.mjs", import.meta.url)), "--env", file, "--status", "--date", DATE], { encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(JSON.parse(cli.stdout).run.status, "completed");
  assert.ok(!cli.stdout.includes(config.values.WORKBENCH_DATABASE_URL));
  assert.doesNotMatch(cli.stdout, /Synthetic|pmcid|postgresql|password|payload|evidence/i);
  assert.ok(!cli.stderr.includes(config.values.WORKBENCH_DATABASE_URL));
}));

test("status detects a missing worker heartbeat and clears the signal after recovery", { skip: !databaseUrl }, async () => withDatabase(async ({ config, connect, setup }) => {
  await setup.query("INSERT INTO workbench_daily_learning_runs (run_date, status, started_at, heartbeat_at, case_count) VALUES ($1, 'running', $2, $3, 1)", [DATE, new Date(NOW.getTime() - 600_000), new Date(NOW.getTime() - 300_000)]);
  const stalled = await readLearningStatus({ config, connect, date: DATE, now });
  assert.equal(stalled.stalled, true);
  assert.equal(stalled.run.status, "running");
  assert.equal(stalled.run.finishedAt, null);
  assert.equal(stalled.run.caseCount, 1);
  assert.equal(stalled.run.heartbeatAt, stalled.heartbeatAt);
  await setup.query("UPDATE workbench_daily_learning_runs SET heartbeat_at = $1", [NOW]);
  assert.equal((await readLearningStatus({ config, connect, date: DATE, now })).stalled, false);
}));

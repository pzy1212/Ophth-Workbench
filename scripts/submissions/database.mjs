import { randomUUID } from "node:crypto";
import { BUILTIN_PROVIDERS, canonicalJournalName, isSafePortalUrl, isSafeProviderId, isSnappDetailUrl, isValidPlatform } from "./catalog.mjs";
import { isSubmissionDetailUrl } from "./entrypoints.mjs";

export const PROVIDERS = Object.freeze({
  bmmb: { label: "Springer Nature", platform: "snapp", loginUrl: "https://link.springernature.com/home/" },
  iovs: { label: "IOVS", platform: "ejp", loginUrl: "https://iovs.msubmit.net/" },
});
export const STATUSES = Object.freeze(["submitted", "technical-check", "with-editor", "reviewer-invited", "under-review", "reviews-received", "decision-pending", "revision-requested", "revision-submitted", "accepted", "rejected", "withdrawn", "published", "unknown"]);
export const CONNECTION_STATES = Object.freeze(["disconnected", "login_required", "connecting", "connected", "error"]);
export const ERROR_CODES = Object.freeze(["login_required", "verification_required", "network_unavailable", "page_unrecognized", "manuscript_not_found", "target_not_found", "ambiguous_match", "worker_unavailable", "worker_interrupted", "browser_unavailable", "profile_in_use", "navigation_blocked", "duplicate_submission", "provider_error"]);
export const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

export class SubmissionError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

export function safeSubmissionError(value) { return ERROR_CODES.includes(value) ? value : "provider_error"; }
export function normalizeSubmissionKey(value) { return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US"); }
function fail() { throw new SubmissionError("invalid_submission"); }
function text(value, max, nullable = false) {
  if (nullable && (value === null || value === undefined)) return null;
  if (typeof value !== "string" || value.trim().length < 1 || value.trim().length > max || /[\p{Cc}\p{Cf}]/u.test(value)) return fail();
  return value.trim();
}
function uuid(value) { if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(value)) fail(); return value; }
function keys(value, allowed, required = allowed) {
  if (Object.keys(value).some((key) => !allowed.includes(key)) || required.some((key) => !Object.hasOwn(value, key))) fail();
}
function detailUrl(providerInfo, value) {
  if (value === null || value === undefined) return null;
  if (!isSubmissionDetailUrl(providerInfo, value) || value.length > 256 || /[\p{Cc}\p{Cf}]/u.test(value)) throw new SubmissionError("invalid_detail_url");
  const url = new URL(value);
  return `${url.origin}${url.pathname.toLowerCase()}`;
}
function validateInitialObservation(value) {
  if (value === null || value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) fail();
  keys(value, ["rawStatus", "status", "statusDate"], ["rawStatus", "status"]);
  if (!STATUSES.includes(value.status)) fail();
  return { rawStatus: text(value.rawStatus, 500), status: value.status, statusDate: statusDate(value.statusDate) };
}
function resolveProviderSpec(providerId, { label, platform, loginUrl } = {}) {
  if (!isSafeProviderId(providerId)) fail();
  const builtin = BUILTIN_PROVIDERS[providerId];
  if (builtin) {
    // Reject callers trying to override a built-in provider's URL or platform to an untrusted host.
    if (loginUrl !== undefined && loginUrl !== builtin.loginUrl) fail();
    if (platform !== undefined && platform !== builtin.platform) fail();
    return { id: builtin.id, label: builtin.label, platform: builtin.platform, loginUrl: builtin.loginUrl };
  }
  // Custom providers must supply a valid HTTPS login URL and safe platform.
  if (loginUrl === undefined && platform === undefined && label === undefined) {
    return { id: providerId, label: null, platform: null, loginUrl: null };
  }
  if (!isValidPlatform(platform) || !isSafePortalUrl(loginUrl)) fail();
  return { id: providerId, label: text(label, 120), platform, loginUrl };
}

function autoFillPlaceholderTitle(url) {
  const match = String(url).match(/([a-f0-9]{8})-[a-f0-9]{4}-/iu);
  const suffix = match ? match[1].toUpperCase() : randomUUID().slice(0, 8).toUpperCase();
  return `待自动读取（${suffix}）`;
}

export function validateSubmissionAction(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail();
  if (["connect", "refresh", "discover"].includes(value.action)) {
    keys(value, ["action", "provider", "label", "platform", "loginUrl"], ["action", "provider"]);
    const spec = resolveProviderSpec(value.provider, { label: value.label, platform: value.platform, loginUrl: value.loginUrl });
    return {
      action: value.action,
      provider: spec.id,
      ...(spec.label ? { label: spec.label } : {}),
      ...(spec.platform ? { platform: spec.platform } : {}),
      ...(spec.loginUrl ? { loginUrl: spec.loginUrl } : {}),
    };
  }
  if (value.action === "settings") {
    keys(value, ["action", "provider", "autoRefresh"]);
    if (!isSafeProviderId(value.provider) || typeof value.autoRefresh !== "boolean") fail();
    return { action: "settings", provider: value.provider, autoRefresh: value.autoRefresh };
  }
  if (value.action === "track") {
    keys(
      value,
      ["action", "provider", "providerLabel", "platform", "loginUrl", "journalName", "title", "manuscriptId", "projectId", "detailUrl", "initialObservation"],
      ["action", "provider", "manuscriptId", "projectId"],
    );
    const spec = resolveProviderSpec(value.provider, { label: value.providerLabel, platform: value.platform, loginUrl: value.loginUrl });
    const parsedDetailUrl = Object.hasOwn(value, "detailUrl") ? detailUrl(spec.platform ? spec : value.provider, value.detailUrl) : undefined;
    const rawTitle = Object.hasOwn(value, "title") && value.title !== null && value.title !== "" ? text(value.title, 1000) : null;
    if (!rawTitle && !parsedDetailUrl) fail();
    const journalName = Object.hasOwn(value, "journalName") ? text(value.journalName, 200, true) : null;
    const initialObservation = Object.hasOwn(value, "initialObservation") ? validateInitialObservation(value.initialObservation) : null;
    return {
      action: "track",
      provider: spec.id,
      ...(spec.label ? { providerLabel: spec.label } : {}),
      ...(spec.platform ? { platform: spec.platform } : {}),
      ...(spec.loginUrl ? { loginUrl: spec.loginUrl } : {}),
      journalName,
      title: rawTitle,
      manuscriptId: text(value.manuscriptId, 160, true),
      projectId: text(value.projectId, 160, true),
      ...(parsedDetailUrl !== undefined ? { detailUrl: parsedDetailUrl } : {}),
      ...(initialObservation ? { initialObservation } : {}),
    };
  }
  if (value.action === "delete" || value.action === "restore") {
    keys(value, ["action", "id"]);
    return { action: value.action, id: uuid(value.id) };
  }
  if (value.action === "update") {
    keys(value, ["action", "id", "enabled", "projectId", "journalName", "title", "manuscriptId", "detailUrl"], ["action", "id"]);
    const result = { action: "update", id: uuid(value.id) };
    if (Object.keys(value).length < 3) fail();
    if (Object.hasOwn(value, "enabled")) { if (typeof value.enabled !== "boolean") fail(); result.enabled = value.enabled; }
    if (Object.hasOwn(value, "title")) result.title = text(value.title, 1000);
    if (Object.hasOwn(value, "journalName")) result.journalName = text(value.journalName, 200, true);
    for (const key of ["projectId", "manuscriptId"]) if (Object.hasOwn(value, key)) result[key] = text(value[key], 160, true);
    if (Object.hasOwn(value, "detailUrl")) result.detailUrl = detailUrl({ platform: "snapp" }, value.detailUrl);
    return result;
  }
  return fail();
}

async function transaction(db, action, readOnly = false) {
  // A Pool owns acquired clients; a supplied Client must already be connected.
  const pooled = typeof db.totalCount === "number";
  const connection = pooled ? await db.connect() : db;
  try {
    await connection.query(readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
    const result = await action(connection);
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    if (error?.code === "23505") throw new SubmissionError("duplicate_submission", 409);
    throw error;
  } finally { if (pooled) connection.release(); }
}

function iso(value) { return value ? new Date(value).toISOString() : null; }
function date(value) { return value instanceof Date ? value.toISOString().slice(0, 10) : value ?? null; }
function jobRow(row) { return row ? { id: row.id, provider: row.provider, action: row.action, state: row.state, createdAt: iso(row.created_at), startedAt: iso(row.started_at) } : null; }

function sanitizeDiscoveredItem(item) {
  if (!item || typeof item !== "object" || typeof item.title !== "string" || !item.title.trim()) return null;
  const normalizedStatus = STATUSES.includes(item.status) ? item.status : "unknown";
  return {
    title: item.title.trim().slice(0, 1000),
    manuscriptId: typeof item.manuscriptId === "string" && item.manuscriptId.trim() ? item.manuscriptId.trim().slice(0, 160) : null,
    journal: typeof item.journal === "string" && item.journal.trim() ? item.journal.trim().slice(0, 200) : null,
    rawStatus: typeof item.rawStatus === "string" && item.rawStatus.trim() ? item.rawStatus.trim().slice(0, 500) : null,
    status: normalizedStatus,
    statusDate: typeof item.statusDate === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(item.statusDate) ? item.statusDate : null,
    detailUrl: isSnappDetailUrl(item.detailUrl) ? item.detailUrl : null,
  };
}

function providerMeta(row) {
  const builtin = BUILTIN_PROVIDERS[row.id];
  return {
    id: row.id,
    label: (row.label && row.label.trim()) || builtin?.label || row.id.toUpperCase(),
    platform: row.platform && isValidPlatform(row.platform) ? row.platform : (builtin?.platform ?? "generic"),
    loginUrl: (row.login_url && row.login_url.trim()) || builtin?.loginUrl || "",
  };
}

function targetRow(row) {
  return {
    id: row.id,
    provider: row.provider,
    journalName: row.journal_name ?? null,
    title: row.title,
    manuscriptId: row.manuscript_id,
    projectId: row.project_id,
    detailUrl: row.detail_url,
    autoFillIdentity: row.auto_fill_identity === true,
    enabled: row.enabled,
    rawStatus: row.raw_status,
    status: row.status,
    statusDate: date(row.status_date),
    lastCheckedAt: iso(row.last_checked_at),
    lastSuccessAt: iso(row.last_success_at),
    lastErrorCode: row.last_error_code,
  };
}

export async function getProvider(db, id) {
  if (!isSafeProviderId(id)) fail();
  const row = (await db.query("SELECT * FROM workbench_submission_providers WHERE id = $1", [id])).rows[0];
  if (!row) return BUILTIN_PROVIDERS[id] ?? null;
  return providerMeta(row);
}

async function ensureProviderRow(connection, spec) {
  const existing = (await connection.query("SELECT * FROM workbench_submission_providers WHERE id = $1 FOR UPDATE", [spec.id])).rows[0];
  if (existing) return existing;
  if (!spec.platform || !spec.loginUrl || !spec.label) fail();
  const inserted = await connection.query(
    "INSERT INTO workbench_submission_providers (id, label, platform, login_url) VALUES ($1, $2, $3, $4) RETURNING *",
    [spec.id, spec.label, spec.platform, spec.loginUrl],
  );
  return inserted.rows[0];
}

export async function readSubmissions(db) {
  return transaction(db, async (connection) => {
    const service = (await connection.query("SELECT heartbeat_at, heartbeat_at >= now() - interval '60 seconds' AND heartbeat_at <= now() + interval '5 seconds' AS online FROM workbench_submission_service WHERE singleton")).rows[0];
    const providers = await connection.query("SELECT * FROM workbench_submission_providers ORDER BY id");
    const jobs = await connection.query("SELECT * FROM workbench_submission_jobs WHERE state IN ('queued', 'running') ORDER BY created_at");
    const submissions = await connection.query("SELECT *, status_date::text FROM workbench_submissions ORDER BY created_at, id");
    const history = await connection.query("SELECT h.*, h.status_date::text FROM workbench_submission_history h JOIN workbench_submissions s ON s.id = h.submission_id WHERE s.deleted_at IS NULL ORDER BY h.observed_at DESC, h.id");
    return {
      configured: true,
      service: { online: service?.online === true, heartbeatAt: iso(service?.heartbeat_at) },
      providers: providers.rows.map((row) => {
        const meta = providerMeta(row);
        const items = Array.isArray(row.discovered_items) ? row.discovered_items.map(sanitizeDiscoveredItem).filter(Boolean) : [];
        return {
          ...meta,
          connectionState: row.connection_state,
          lastCheckedAt: iso(row.last_checked_at),
          lastSuccessAt: iso(row.last_success_at),
          errorCode: row.error_code,
          autoRefresh: row.auto_refresh,
          nextRefreshAt: iso(row.next_refresh_at),
          activeJob: jobRow(jobs.rows.find((job) => job.provider === row.id)),
          discoveredAt: iso(row.discovered_at),
          discoveredItems: items,
        };
      }),
      submissions: submissions.rows.filter((row) => !row.deleted_at).map((row) => ({
        ...targetRow(row),
        history: history.rows.filter((item) => item.submission_id === row.id).map((item) => ({ id: item.id, rawStatus: item.raw_status, status: item.status, statusDate: date(item.status_date), observedAt: iso(item.observed_at) })),
      })),
      deletedSubmissions: submissions.rows.filter((row) => row.deleted_at).map((row) => ({
        id: row.id,
        provider: row.provider,
        journalName: row.journal_name ?? null,
        title: row.title,
        manuscriptId: row.manuscript_id,
        deletedAt: iso(row.deleted_at),
      })).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)),
    };
  }, true);
}

async function enqueue(connection, provider, action) {
  // All producer paths serialize on the provider row; the index is a second guard.
  const locked = (await connection.query("SELECT id FROM workbench_submission_providers WHERE id = $1 FOR UPDATE", [provider])).rows[0];
  if (!locked) fail();
  const existing = (await connection.query("SELECT * FROM workbench_submission_jobs WHERE provider = $1 AND state IN ('queued', 'running')", [provider])).rows[0];
  if (existing) {
    // Priority: connect > discover > refresh while still queued.
    if (existing.state === "queued" && ((action === "connect" && existing.action !== "connect") || (action === "discover" && existing.action === "refresh"))) {
      return jobRow((await connection.query("UPDATE workbench_submission_jobs SET action = $2 WHERE id = $1 RETURNING *", [existing.id, action])).rows[0]);
    }
    return jobRow(existing);
  }
  return jobRow((await connection.query("INSERT INTO workbench_submission_jobs (provider, action) VALUES ($1, $2) RETURNING *", [provider, action])).rows[0]);
}

export async function enqueueJob(db, { provider, action }) {
  if (!isSafeProviderId(provider) || !["connect", "refresh", "discover"].includes(action)) fail();
  return transaction(db, (connection) => enqueue(connection, provider, action));
}

export async function executeSubmissionAction(db, input) {
  const action = validateSubmissionAction(input);
  return transaction(db, async (connection) => {
    if (action.action === "connect" || action.action === "refresh" || action.action === "discover") {
      await ensureProviderRow(connection, { id: action.provider, label: action.label, platform: action.platform, loginUrl: action.loginUrl });
      return enqueue(connection, action.provider, action.action);
    }
    if (action.action === "settings") {
      const updated = await connection.query("UPDATE workbench_submission_providers SET auto_refresh = $2, next_refresh_at = CASE WHEN $2 AND connection_state IN ('connected', 'error') THEN COALESCE(next_refresh_at, now()) ELSE NULL END WHERE id = $1 RETURNING id", [action.provider, action.autoRefresh]);
      if (!updated.rowCount) throw new SubmissionError("not_found", 404);
      return null;
    }
    if (action.action === "track") {
      const providerRow = await ensureProviderRow(connection, { id: action.provider, label: action.providerLabel, platform: action.platform, loginUrl: action.loginUrl });
      const meta = providerMeta(providerRow);
      const parsedDetailUrl = action.detailUrl ? detailUrl(meta, action.detailUrl) : null;
      const autoFillIdentity = !action.title;
      const title = action.title ?? autoFillPlaceholderTitle(parsedDetailUrl);
      const journalName = action.journalName ?? (meta.platform === "snapp" ? null : meta.label);
      const id = randomUUID();
      const obs = action.initialObservation ?? null;
      const now = obs ? new Date().toISOString() : null;
      const result = await connection.query(
        `INSERT INTO workbench_submissions
          (id, provider, journal_name, title, title_key, manuscript_id, manuscript_key, project_id, detail_url, auto_fill_identity, first_author_confirmed, raw_status, status, status_date, last_checked_at, last_success_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11, $12, $13, $14, $14)
         RETURNING *, status_date::text`,
        [
          id,
          action.provider,
          journalName,
          title,
          normalizeSubmissionKey(title),
          action.manuscriptId,
          action.manuscriptId ? normalizeSubmissionKey(action.manuscriptId) : null,
          action.projectId,
          parsedDetailUrl,
          autoFillIdentity,
          obs?.rawStatus ?? null,
          obs?.status ?? "unknown",
          obs?.statusDate ?? null,
          now,
        ],
      );
      if (obs && now) {
        await connection.query(
          "INSERT INTO workbench_submission_history (submission_id, raw_status, status, status_date, observed_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (submission_id, observed_at) DO NOTHING",
          [id, obs.rawStatus, obs.status, obs.statusDate, now],
        );
      } else if (providerRow.connection_state === "connected") {
        await enqueue(connection, action.provider, "refresh");
      }
      return targetRow(result.rows[0]);
    }
    if (action.action === "delete") {
      await connection.query("UPDATE workbench_submissions SET deleted_at = now(), enabled = false, updated_at = now() WHERE id = $1 AND deleted_at IS NULL", [action.id]);
      return null;
    }
    if (action.action === "restore") {
      await connection.query("UPDATE workbench_submissions SET deleted_at = NULL, enabled = true, updated_at = now() WHERE id = $1 AND deleted_at IS NOT NULL", [action.id]);
      return null;
    }
    const current = (await connection.query("SELECT * FROM workbench_submissions WHERE id = $1 FOR UPDATE", [action.id])).rows[0];
    if (!current || current.deleted_at) throw new SubmissionError("not_found", 404);
    const providerRow = (await connection.query("SELECT * FROM workbench_submission_providers WHERE id = $1", [current.provider])).rows[0];
    const meta = providerRow ? providerMeta(providerRow) : { id: current.provider, platform: BUILTIN_PROVIDERS[current.provider]?.platform ?? "generic" };
    const title = action.title ?? current.title;
    const manuscriptId = Object.hasOwn(action, "manuscriptId") ? action.manuscriptId : current.manuscript_id;
    const projectId = Object.hasOwn(action, "projectId") ? action.projectId : current.project_id;
    const journalName = Object.hasOwn(action, "journalName") ? action.journalName : current.journal_name;
    if (title !== current.title || manuscriptId !== current.manuscript_id) {
      const observed = current.last_success_at !== null || (await connection.query("SELECT 1 FROM workbench_submission_history WHERE submission_id = $1 LIMIT 1", [current.id])).rowCount > 0;
      if (observed) throw new SubmissionError("identity_locked", 409);
    }
    const nextDetailUrl = Object.hasOwn(action, "detailUrl") ? detailUrl(meta, action.detailUrl) : current.detail_url;
    const nextAutoFill = Object.hasOwn(action, "title") ? false : current.auto_fill_identity === true;
    const result = await connection.query(
      "UPDATE workbench_submissions SET journal_name = $2, title = $3, title_key = $4, manuscript_id = $5, manuscript_key = $6, project_id = $7, enabled = $8, detail_url = $9, auto_fill_identity = $10, updated_at = now() WHERE id = $1 RETURNING *, status_date::text",
      [action.id, journalName, title, normalizeSubmissionKey(title), manuscriptId, manuscriptId ? normalizeSubmissionKey(manuscriptId) : null, projectId, action.enabled ?? current.enabled, nextDetailUrl, nextAutoFill],
    );
    return targetRow(result.rows[0]);
  });
}

export async function heartbeat(db, { jobId = null } = {}) {
  await db.query("UPDATE workbench_submission_service SET heartbeat_at = now() WHERE singleton");
  if (jobId !== null) await db.query("UPDATE workbench_submission_jobs SET heartbeat_at = now() WHERE id = $1 AND state = 'running'", [uuid(jobId)]);
}

export async function claimNextJob(db) {
  return transaction(db, async (connection) => {
    const candidate = (await connection.query("SELECT j.id FROM workbench_submission_jobs j JOIN workbench_submission_providers p ON p.id = j.provider WHERE j.state = 'queued' ORDER BY j.created_at FOR UPDATE OF p SKIP LOCKED LIMIT 1")).rows[0];
    if (!candidate) return null;
    const result = await connection.query("UPDATE workbench_submission_jobs SET state = 'running', started_at = now(), heartbeat_at = now() WHERE id = $1 AND state = 'queued' RETURNING *", [candidate.id]);
    const job = result.rows[0];
    if (job?.action === "connect") await connection.query("UPDATE workbench_submission_providers SET connection_state = 'connecting', error_code = NULL WHERE id = $1", [job.provider]);
    return jobRow(job);
  });
}

export async function finishJob(db, { id, errorCode = null }) {
  await db.query("UPDATE workbench_submission_jobs SET state = $2, error_code = $3, finished_at = now(), heartbeat_at = now() WHERE id = $1 AND state = 'running'", [uuid(id), errorCode === null ? "succeeded" : "failed", errorCode === null ? null : safeSubmissionError(errorCode)]);
}

export async function listEnabledTargets(db, provider) {
  if (!isSafeProviderId(provider)) fail();
  return (await db.query("SELECT *, status_date::text, updated_at::text AS target_version FROM workbench_submissions WHERE provider = $1 AND enabled AND deleted_at IS NULL ORDER BY created_at, id", [provider])).rows.map((row) => ({ ...targetRow(row), updatedAt: row.target_version }));
}

export async function setProviderState(db, { provider, connectionState, errorCode = null }) {
  if (!isSafeProviderId(provider) || !CONNECTION_STATES.includes(connectionState)) fail();
  await db.query("UPDATE workbench_submission_providers SET connection_state = $2, error_code = $3 WHERE id = $1", [provider, connectionState, errorCode === null ? null : safeSubmissionError(errorCode)]);
}

export async function markProviderError(db, { provider, errorCode, connectionState = "error", observedAt = new Date().toISOString(), expectedTargets = null }) {
  if (!isSafeProviderId(provider) || !CONNECTION_STATES.includes(connectionState)) fail();
  const when = timestamp(observedAt);
  const safeCode = safeSubmissionError(errorCode);
  await transaction(db, async (connection) => {
    await connection.query("UPDATE workbench_submission_providers SET connection_state = $2, error_code = $3, last_checked_at = $4, next_refresh_at = CASE WHEN auto_refresh THEN $4::timestamptz + interval '6 hours' ELSE NULL END WHERE id = $1 AND (last_checked_at IS NULL OR last_checked_at <= $4)", [provider, connectionState, safeCode, when]);
    const targets = (await connection.query("SELECT *, updated_at::text AS target_version FROM workbench_submissions WHERE provider = $1 AND enabled AND deleted_at IS NULL AND (last_checked_at IS NULL OR last_checked_at <= $2) FOR UPDATE", [provider, when])).rows;
    for (const target of targets) {
      if (matchesExpectedTarget(target, expectedTargets)) await connection.query("UPDATE workbench_submissions SET last_checked_at = $2, last_error_code = $3 WHERE id = $1", [target.id, when, safeCode]);
    }
  });
}

function timestamp(value) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) fail();
  return parsed.toISOString();
}
function statusDate(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) fail();
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail();
  return value;
}
function matchesExpectedTarget(target, expectedTargets) {
  return expectedTargets === null || expectedTargets.some((item) => item.id === target.id && item.updatedAt === target.target_version && item.title === target.title && item.manuscriptId === target.manuscript_id && item.detailUrl === target.detail_url);
}

export async function saveDiscovery(db, { provider, candidates, observedAt = new Date().toISOString() }) {
  if (!isSafeProviderId(provider) || !Array.isArray(candidates) || candidates.length > 500) fail();
  const when = timestamp(observedAt);
  const sanitized = candidates.map(sanitizeDiscoveredItem).filter(Boolean).slice(0, 100);
  await transaction(db, async (connection) => {
    await connection.query(
      "UPDATE workbench_submission_providers SET connection_state = 'connected', error_code = NULL, last_checked_at = GREATEST(COALESCE(last_checked_at, $2::timestamptz), $2::timestamptz), last_success_at = GREATEST(COALESCE(last_success_at, $2::timestamptz), $2::timestamptz), discovered_items = $3::jsonb, discovered_at = $2 WHERE id = $1",
      [provider, when, JSON.stringify(sanitized)],
    );
  });
  return { count: sanitized.length };
}

export async function applyObservations(db, { provider, observations, observedAt = new Date().toISOString(), expectedTargets = null }) {
  if (!isSafeProviderId(provider) || !Array.isArray(observations) || observations.length > 500) fail();
  const when = timestamp(observedAt);
  const seen = new Set();
  const valid = observations.map((item) => {
    if (!item || typeof item !== "object" || !STATUSES.includes(item.status)) fail();
    const id = uuid(item.id);
    if (seen.has(id)) fail();
    seen.add(id);
    return {
      id,
      rawStatus: text(item.rawStatus, 500),
      status: item.status,
      statusDate: statusDate(item.statusDate),
      title: typeof item.title === "string" && item.title.trim() ? text(item.title, 1000) : null,
      manuscriptId: typeof item.manuscriptId === "string" && item.manuscriptId.trim() ? text(item.manuscriptId, 160) : null,
      journal: typeof item.journal === "string" && item.journal.trim() ? canonicalJournalName(item.journal) : null,
    };
  });
  return transaction(db, async (connection) => {
    const currentProvider = (await connection.query("SELECT * FROM workbench_submission_providers WHERE id = $1 FOR UPDATE", [provider])).rows[0];
    if (currentProvider.last_checked_at && new Date(currentProvider.last_checked_at).getTime() > new Date(when).getTime()) return { applied: 0, changed: 0 };
    let applied = 0; let changed = 0;
    const targets = (await connection.query("SELECT *, status_date::text, updated_at::text AS target_version FROM workbench_submissions WHERE provider = $1 AND enabled AND deleted_at IS NULL FOR UPDATE", [provider])).rows;
    for (const target of targets) {
      if (target.last_checked_at && new Date(target.last_checked_at).getTime() > new Date(when).getTime()) continue;
      if (!matchesExpectedTarget(target, expectedTargets)) continue;
      const observation = valid.find((item) => item.id === target.id);
      if (!observation) {
        await connection.query("UPDATE workbench_submissions SET last_checked_at = $2, last_error_code = 'target_not_found' WHERE id = $1", [target.id, when]);
        continue;
      }

      // Auto-fill placeholder title from verified detail page, guarding against duplicate active titles.
      let nextTitle = target.title;
      let nextTitleKey = target.title_key;
      let nextAutoFill = target.auto_fill_identity === true;
      if (nextAutoFill && observation.title) {
        const candidateKey = normalizeSubmissionKey(observation.title);
        const dup = await connection.query("SELECT 1 FROM workbench_submissions WHERE provider = $1 AND title_key = $2 AND deleted_at IS NULL AND id <> $3 LIMIT 1", [provider, candidateKey, target.id]);
        if (dup.rowCount > 0) {
          await connection.query("UPDATE workbench_submissions SET last_checked_at = $2, last_error_code = 'duplicate_submission' WHERE id = $1", [target.id, when]);
          continue;
        }
        nextTitle = observation.title;
        nextTitleKey = candidateKey;
        nextAutoFill = false;
      }

      // Opportunistically backfill missing manuscript ID & journal name without colliding.
      let nextManuscriptId = target.manuscript_id;
      let nextManuscriptKey = target.manuscript_key;
      if (!nextManuscriptId && observation.manuscriptId) {
        const candidateMsKey = normalizeSubmissionKey(observation.manuscriptId);
        const dupMs = await connection.query("SELECT 1 FROM workbench_submissions WHERE provider = $1 AND manuscript_key = $2 AND deleted_at IS NULL AND id <> $3 LIMIT 1", [provider, candidateMsKey, target.id]);
        if (dupMs.rowCount === 0) {
          nextManuscriptId = observation.manuscriptId;
          nextManuscriptKey = candidateMsKey;
        }
      }
      const nextJournalName = (!target.journal_name || target.journal_name === "Springer Nature") && observation.journal
        ? observation.journal
        : target.journal_name;

      const different = target.raw_status !== observation.rawStatus || target.status !== observation.status || date(target.status_date) !== observation.statusDate;
      if (different) {
        const inserted = await connection.query("INSERT INTO workbench_submission_history (submission_id, raw_status, status, status_date, observed_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (submission_id, observed_at) DO NOTHING", [target.id, observation.rawStatus, observation.status, observation.statusDate, when]);
        if (inserted.rowCount === 0) continue;
        changed += 1;
      }
      await connection.query(
        "UPDATE workbench_submissions SET title = $2, title_key = $3, manuscript_id = $4, manuscript_key = $5, journal_name = $6, auto_fill_identity = $7, raw_status = $8, status = $9, status_date = $10, last_checked_at = $11, last_success_at = $11, last_error_code = NULL WHERE id = $1",
        [target.id, nextTitle, nextTitleKey, nextManuscriptId, nextManuscriptKey, nextJournalName, nextAutoFill, observation.rawStatus, observation.status, observation.statusDate, when],
      );
      applied += 1;
    }
    const unread = targets.some((target) => target.last_checked_at === null && !matchesExpectedTarget(target, expectedTargets));
    await connection.query("UPDATE workbench_submission_providers SET connection_state = 'connected', last_checked_at = $2, last_success_at = $2, error_code = NULL, next_refresh_at = CASE WHEN auto_refresh THEN $2::timestamptz + CASE WHEN $3 THEN interval '0' ELSE interval '6 hours' END ELSE NULL END WHERE id = $1", [provider, when, unread]);
    return { applied, changed };
  });
}

export async function markTargetErrors(db, { provider, errors, observedAt = new Date().toISOString(), expectedTargets = null }) {
  if (!isSafeProviderId(provider) || !Array.isArray(errors) || errors.length > 500) fail();
  const when = timestamp(observedAt);
  const validated = errors.map((item) => ({ id: uuid(item.id), errorCode: safeSubmissionError(item.errorCode) }));
  await transaction(db, async (connection) => {
    const targets = (await connection.query("SELECT *, updated_at::text AS target_version FROM workbench_submissions WHERE provider = $1 AND enabled AND deleted_at IS NULL FOR UPDATE", [provider])).rows;
    for (const item of validated) {
      const target = targets.find((row) => row.id === item.id);
      if (target && matchesExpectedTarget(target, expectedTargets)) await connection.query("UPDATE workbench_submissions SET last_checked_at = $3, last_error_code = $4 WHERE id = $1 AND provider = $2 AND enabled AND (last_checked_at IS NULL OR last_checked_at <= $3)", [item.id, provider, when, item.errorCode]);
    }
  });
}

export async function enqueueDueRefreshes(db) {
  return transaction(db, async (connection) => {
    const due = await connection.query("SELECT p.id FROM workbench_submission_providers p WHERE p.auto_refresh AND p.connection_state IN ('connected', 'error') AND p.next_refresh_at <= now() AND EXISTS (SELECT 1 FROM workbench_submissions s WHERE s.provider = p.id AND s.enabled AND s.deleted_at IS NULL) ORDER BY p.id FOR UPDATE");
    const jobs = [];
    for (const row of due.rows) jobs.push(await enqueue(connection, row.id, "refresh"));
    return jobs;
  });
}

export async function recoverInterruptedJobs(db, { staleAfterSeconds = 900 } = {}) {
  if (!Number.isInteger(staleAfterSeconds) || staleAfterSeconds < 60) fail();
  return transaction(db, async (connection) => {
    await connection.query("SELECT p.id FROM workbench_submission_providers p WHERE EXISTS (SELECT 1 FROM workbench_submission_jobs j WHERE j.provider = p.id AND j.state = 'running' AND j.heartbeat_at < now() - ($1 * interval '1 second')) ORDER BY p.id FOR UPDATE", [staleAfterSeconds]);
    const stale = await connection.query("UPDATE workbench_submission_jobs SET state = 'failed', finished_at = now(), error_code = 'worker_interrupted' WHERE state = 'running' AND heartbeat_at < now() - ($1 * interval '1 second') RETURNING provider", [staleAfterSeconds]);
    for (const row of stale.rows) await connection.query("UPDATE workbench_submission_providers SET connection_state = 'error', error_code = 'worker_interrupted', next_refresh_at = CASE WHEN auto_refresh THEN now() ELSE NULL END WHERE id = $1", [row.provider]);
    return stale.rowCount;
  });
}

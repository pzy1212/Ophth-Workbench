import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import { applyObservations, claimNextJob, enqueueDueRefreshes, enqueueJob, executeSubmissionAction, finishJob, heartbeat, listEnabledTargets, markProviderError, markTargetErrors, normalizeSubmissionKey, readSubmissions, recoverInterruptedJobs, safeSubmissionError, saveDiscovery, validateSubmissionAction } from "./database.mjs";

const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { Client, Pool } = require("pg");
const databaseUrl = process.env.WORKBENCH_TEST_DATABASE_URL;
const tracking = (title = "Synthetic submission", provider = "bmmb", extra = {}) => ({
  action: "track",
  provider,
  title,
  manuscriptId: null,
  projectId: "project-synthetic",
  ...extra,
});
const detailUrl = "https://submission.springernature.com/submission-details/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("submission actions validate extensible providers, URL-only Snapp tracking and SSRF protection without requiring first-author confirmation", () => {
  assert.deepEqual(validateSubmissionAction(tracking()), {
    action: "track",
    provider: "bmmb",
    providerLabel: "Springer Nature",
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    journalName: null,
    title: "Synthetic submission",
    manuscriptId: null,
    projectId: "project-synthetic",
  });
  // URL-only Snapp tracking allows title to be omitted so the worker auto-fills it
  const urlOnly = validateSubmissionAction({ action: "track", provider: "bmmb", title: null, manuscriptId: null, projectId: null, detailUrl });
  assert.equal(urlOnly.title, null);
  assert.equal(urlOnly.detailUrl, detailUrl);

  // Built-in Editorial Manager & custom HTTPS portals are accepted
  const em = validateSubmissionAction({ action: "track", provider: "em-ophtha", journalName: "Ophthalmology", title: "Synthetic EM paper", manuscriptId: "OPHTHA-26-001", projectId: null });
  assert.equal(em.platform, "editorial-manager");
  assert.equal(em.loginUrl, "https://www.editorialmanager.com/ophtha/");

  const custom = validateSubmissionAction({
    action: "connect",
    provider: "portal-custom001",
    label: "Custom Journal",
    platform: "generic",
    loginUrl: "https://portal.journal-example.org/author/",
  });
  assert.equal(custom.action, "connect");
  assert.equal(custom.loginUrl, "https://portal.journal-example.org/author/");

  for (const input of [
    null, [], {},
    { ...tracking(), loginUrl: "https://external.invalid" },
    { ...tracking(), title: "" },
    { ...tracking(), manuscriptId: "\nprivate" },
    { action: "track", provider: "portal-bad", providerLabel: "Bad", platform: "generic", loginUrl: "http://insecure.example/", title: "x", manuscriptId: null, projectId: null },
    { action: "track", provider: "portal-ssrf", providerLabel: "SSRF", platform: "generic", loginUrl: "https://127.0.0.1/admin", title: "x", manuscriptId: null, projectId: null },
    { action: "refresh", provider: "bmmb", url: "file:///etc/passwd" },
    { action: "update", id: randomUUID() },
    { action: "update", id: "bad", enabled: true },
    { action: "settings", provider: "iovs", autoRefresh: 1 },
  ]) assert.throws(() => validateSubmissionAction(input), /invalid_submission/);

  assert.equal(validateSubmissionAction({ ...tracking(), title: "  Synthetic submission  " }).title, "Synthetic submission");
  const id = randomUUID();
  assert.deepEqual(validateSubmissionAction({ action: "delete", id }), { action: "delete", id });
  assert.deepEqual(validateSubmissionAction({ action: "restore", id }), { action: "restore", id });
  assert.throws(() => validateSubmissionAction({ action: "delete", id, provider: "bmmb" }), /invalid_submission/);
  assert.equal(validateSubmissionAction({ ...tracking(), detailUrl }).detailUrl, detailUrl);
  for (const detail of [detailUrl + "?auth=synthetic", detailUrl.replace("springernature.com", "example.test"), detailUrl.replace("submission-details", "new-submission")]) {
    assert.throws(() => validateSubmissionAction({ ...tracking(), detailUrl: detail }), /invalid_detail_url/);
  }
  assert.throws(() => validateSubmissionAction({ ...tracking("Synthetic IOVS", "iovs"), detailUrl }), /invalid_detail_url/);
});

test("matching keys normalize spacing and safe errors never retain arbitrary text", () => {
  assert.equal(normalizeSubmissionKey("  Ａ Paper   Title "), "a paper title");
  assert.equal(safeSubmissionError("login_required"), "login_required");
  assert.equal(safeSubmissionError("private error body"), "provider_error");
});

test("invalid API input does not execute a database query", async () => {
  await assert.rejects(executeSubmissionAction({ async query() { assert.fail("invalid action reached database"); } }, { ...tracking(), title: "" }), /invalid_submission/);
});

test("PostgreSQL submission catalog integration uses an isolated synthetic schema", { skip: !databaseUrl }, async (t) => {
  const schema = `submission_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();
  const url = new URL(databaseUrl);
  url.searchParams.set("options", `-c search_path=${schema}`);
  const pool = new Pool({ connectionString: url.toString(), max: 4 });
  const migration003 = await readFile(new URL("../../services/sync/migrations/003.sql", import.meta.url), "utf8");
  const migration004 = await readFile(new URL("../../services/sync/migrations/004.sql", import.meta.url), "utf8");
  const migration005 = await readFile(new URL("../../services/sync/migrations/005.sql", import.meta.url), "utf8");
  let target;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await pool.query(migration003);
    await t.test("migrations 003-005 preserve existing BMMB records and support idempotent reruns", async () => {
      target = (await pool.query("INSERT INTO workbench_submissions (provider, title, title_key, first_author_confirmed) VALUES ('bmmb', 'Synthetic submission', 'synthetic submission', true) RETURNING id")).rows[0];
      await pool.query(migration004);
      await pool.query(migration005);
      await pool.query(migration003);
      await pool.query(migration004);
      await pool.query(migration005);
      const tables = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name", [schema]);
      assert.deepEqual(tables.rows.map((row) => row.table_name), ["workbench_submission_history", "workbench_submission_jobs", "workbench_submission_providers", "workbench_submission_service", "workbench_submissions"]);
      const catalog = await readSubmissions(pool);
      assert.equal(catalog.submissions[0].id, target.id);
      assert.equal(catalog.submissions[0].journalName, "BMMB");
      assert.equal(catalog.submissions[0].detailUrl, null);
      assert.equal(catalog.providers.find((p) => p.id === "bmmb").platform, "snapp");
      await assert.rejects(executeSubmissionAction(pool, tracking("  SYNTHETIC SUBMISSION ")), /duplicate_submission/);
    });
    await t.test("parallel enqueues coalesce, claims are exclusive and connect is not successful prematurely", async () => {
      const jobs = await Promise.all([enqueueJob(pool, { provider: "bmmb", action: "refresh" }), enqueueJob(pool, { provider: "bmmb", action: "connect" }), enqueueJob(pool, { provider: "bmmb", action: "refresh" })]);
      assert.equal(new Set(jobs.map((item) => item.id)).size, 1);
      const claimed = await Promise.all([claimNextJob(pool), claimNextJob(pool)]);
      assert.equal(claimed.filter(Boolean).length, 1);
      const job = claimed.find(Boolean);
      assert.equal(job.action, "connect");
      assert.equal((await readSubmissions(pool)).providers.find((item) => item.id === "bmmb").connectionState, "connecting");
      await heartbeat(pool, { jobId: job.id });
      await finishJob(pool, { id: job.id });
      assert.equal((await readSubmissions(pool)).providers[0].activeJob, null);
    });
    await t.test("successful observations preserve raw status, date and idempotent change history", async () => {
      const observation = { id: target.id, rawStatus: "Under Review", status: "under-review", statusDate: "2026-10-20" };
      assert.deepEqual(await applyObservations(pool, { provider: "bmmb", observations: [observation], observedAt: "2026-10-25T10:00:00Z" }), { applied: 1, changed: 1 });
      assert.deepEqual(await applyObservations(pool, { provider: "bmmb", observations: [observation], observedAt: "2026-10-25T11:00:00Z" }), { applied: 1, changed: 0 });
      const updated = { ...observation, rawStatus: "Decision in Process", status: "decision-pending", statusDate: null };
      await applyObservations(pool, { provider: "bmmb", observations: [updated], observedAt: "2026-10-25T12:00:00Z" });
      const record = (await readSubmissions(pool)).submissions[0];
      assert.equal(record.status, "decision-pending");
      assert.equal(record.history.length, 2);
      assert.equal(record.history[1].statusDate, "2026-10-20");
      assert.equal(record.lastSuccessAt, "2026-10-25T12:00:00.000Z");
      assert.deepEqual(await applyObservations(pool, { provider: "bmmb", observations: [observation], observedAt: "2026-10-25T09:00:00Z" }), { applied: 0, changed: 0 });
      await applyObservations(pool, { provider: "bmmb", observations: [observation], observedAt: "2026-10-25T12:00:00Z" });
      assert.equal((await readSubmissions(pool)).submissions[0].status, "decision-pending");
    });
    await t.test("URL-only Snapp tracking auto-fills title, journal and manuscript ID on first observation", async () => {
      const autoTarget = await executeSubmissionAction(pool, { action: "track", provider: "bmmb", title: null, manuscriptId: null, projectId: null, detailUrl });
      assert.equal(autoTarget.autoFillIdentity, true);
      assert.match(autoTarget.title, /^待自动读取/u);
      // Tracking on an already-connected provider automatically queues a refresh job.
      const queuedRefresh = await claimNextJob(pool);
      assert.equal(queuedRefresh.provider, "bmmb");
      assert.equal(queuedRefresh.action, "refresh");
      await applyObservations(pool, {
        provider: "bmmb",
        observations: [
          { id: target.id, rawStatus: "Decision in Process", status: "decision-pending", statusDate: null },
          { id: autoTarget.id, rawStatus: "Your submission is in peer review", status: "under-review", statusDate: "2026-10-26", title: "Synthetic Auto-Discovered Snapp Study", journal: "BMC Ophthalmology", manuscriptId: "BMCO-D-26-0042" },
        ],
        observedAt: "2026-10-26T10:00:00Z",
      });
      await finishJob(pool, { id: queuedRefresh.id });
      const updated = (await readSubmissions(pool)).submissions.find((item) => item.id === autoTarget.id);
      assert.equal(updated.autoFillIdentity, false);
      assert.equal(updated.title, "Synthetic Auto-Discovered Snapp Study");
      assert.equal(updated.journalName, "BMC Ophthalmology");
      assert.equal(updated.manuscriptId, "BMCO-D-26-0042");
      assert.equal(updated.status, "under-review");
      await executeSubmissionAction(pool, { action: "delete", id: autoTarget.id });
    });
    await t.test("dynamic journal providers support discovery and one-click import with initial observation", async () => {
      await executeSubmissionAction(pool, { action: "discover", provider: "em-ophtha" });
      const job = await claimNextJob(pool);
      assert.equal(job.provider, "em-ophtha");
      assert.equal(job.action, "discover");
      await saveDiscovery(pool, {
        provider: "em-ophtha",
        candidates: [{ title: "Synthetic Ophthalmology Study", manuscriptId: "OPHTHA-26-100", journal: "Ophthalmology", rawStatus: "Under Review", status: "under-review", statusDate: "2026-10-26", detailUrl: null }],
        observedAt: "2026-10-26T11:00:00Z",
      });
      await finishJob(pool, { id: job.id });
      const emProvider = (await readSubmissions(pool)).providers.find((item) => item.id === "em-ophtha");
      assert.equal(emProvider.connectionState, "connected");
      assert.equal(emProvider.discoveredItems.length, 1);

      const imported = await executeSubmissionAction(pool, {
        action: "track",
        provider: "em-ophtha",
        journalName: "Ophthalmology",
        title: "Synthetic Ophthalmology Study",
        manuscriptId: "OPHTHA-26-100",
        projectId: null,
        initialObservation: { rawStatus: "Under Review", status: "under-review", statusDate: "2026-10-26" },
      });
      assert.equal(imported.status, "under-review");
      assert.equal(imported.journalName, "Ophthalmology");
      const full = (await readSubmissions(pool)).submissions.find((item) => item.id === imported.id);
      assert.equal(full.history.length, 1);
      await executeSubmissionAction(pool, { action: "delete", id: imported.id });
    });
    await t.test("errors and missing matches retain the last successful result and its history", async () => {
      await markProviderError(pool, { provider: "bmmb", errorCode: "login_required", connectionState: "login_required", observedAt: "2026-10-27T13:00:00Z" });
      let record = (await readSubmissions(pool)).submissions.find((item) => item.id === target.id);
      assert.equal(record.lastErrorCode, "login_required");
      assert.equal(record.status, "decision-pending");
      assert.equal(record.history.length, 2);
      await applyObservations(pool, { provider: "bmmb", observations: [], observedAt: "2026-10-27T14:00:00Z" });
      await markTargetErrors(pool, { provider: "bmmb", errors: [{ id: target.id, errorCode: "ambiguous_match" }], observedAt: "2026-10-27T14:00:00Z" });
      record = (await readSubmissions(pool)).submissions.find((item) => item.id === target.id);
      assert.equal(record.lastErrorCode, "ambiguous_match");
      assert.equal(record.rawStatus, "Decision in Process");
      await markProviderError(pool, { provider: "bmmb", errorCode: "network_unavailable", observedAt: "2026-10-27T13:30:00Z" });
      assert.equal((await readSubmissions(pool)).submissions.find((item) => item.id === target.id).lastErrorCode, "ambiguous_match");
    });
    await t.test("observed identities cannot be replaced while project associations and pause remain editable", async () => {
      const before = (await readSubmissions(pool)).submissions.find((item) => item.id === target.id);
      await assert.rejects(executeSubmissionAction(pool, { action: "update", id: target.id, title: "A different synthetic manuscript" }), /identity_locked/);
      await assert.rejects(executeSubmissionAction(pool, { action: "update", id: target.id, manuscriptId: "SYN-DIFFERENT" }), /identity_locked/);
      assert.deepEqual((await readSubmissions(pool)).submissions.find((item) => item.id === target.id), before);
      await executeSubmissionAction(pool, { action: "update", id: target.id, projectId: "project-another-synthetic", enabled: false });
      assert.equal((await readSubmissions(pool)).submissions.find((item) => item.id === target.id).enabled, false);
      await executeSubmissionAction(pool, { action: "update", id: target.id, enabled: true });
    });
    await t.test("editing or pausing an unobserved target invalidates in-flight successes and errors", async () => {
      const fresh = await executeSubmissionAction(pool, tracking("New synthetic submission"));
      const expectedTargets = await listEnabledTargets(pool, "bmmb");
      await executeSubmissionAction(pool, { action: "update", id: fresh.id, title: "Edited synthetic submission" });
      const stale = { id: fresh.id, rawStatus: "Accepted", status: "accepted" };
      await applyObservations(pool, { provider: "bmmb", observations: [stale], observedAt: "2026-10-27T15:00:00Z", expectedTargets });
      await markTargetErrors(pool, { provider: "bmmb", errors: [{ id: fresh.id, errorCode: "ambiguous_match" }], observedAt: "2026-10-27T15:00:00Z", expectedTargets });
      let record = (await readSubmissions(pool)).submissions.find((item) => item.id === fresh.id);
      assert.equal(record.status, "unknown");
      assert.equal(record.lastErrorCode, null);
      assert.equal(record.lastCheckedAt, null);
      await executeSubmissionAction(pool, { action: "update", id: fresh.id, enabled: false });
      assert.ok(!(await listEnabledTargets(pool, "bmmb")).some((item) => item.id === fresh.id));
      await applyObservations(pool, { provider: "bmmb", observations: [stale], observedAt: "2026-10-27T16:00:00Z" });
      record = (await readSubmissions(pool)).submissions.find((item) => item.id === fresh.id);
      assert.equal(record.status, "unknown");
      assert.equal(record.history.length, 0);
    });
    await t.test("unknown status remains unknown, with original wording and no forced decision", async () => {
      await applyObservations(pool, { provider: "bmmb", observations: [{ id: target.id, rawStatus: "Awaiting specialist processing", status: "unknown", statusDate: null }], observedAt: "2026-10-27T17:00:00Z" });
      assert.equal((await readSubmissions(pool)).submissions.find((item) => item.id === target.id).status, "unknown");
      await assert.rejects(applyObservations(pool, { provider: "bmmb", observations: [{ id: target.id, rawStatus: "x", status: "accepted", statusDate: "2026-02-30" }] }), /invalid_submission/);
    });
    await t.test("automatic refresh is due-only, coalesced and paused by settings", async () => {
      await pool.query("UPDATE workbench_submission_providers SET next_refresh_at = now() - interval '1 second' WHERE id = 'bmmb'");
      const first = await enqueueDueRefreshes(pool);
      const again = await enqueueDueRefreshes(pool);
      assert.equal(first.length, 1);
      assert.equal(first[0].id, again[0].id);
      await finishJob(pool, { id: (await claimNextJob(pool)).id });
      await executeSubmissionAction(pool, { action: "settings", provider: "bmmb", autoRefresh: false });
      assert.equal((await enqueueDueRefreshes(pool)).length, 0);
      await pool.query("UPDATE workbench_submission_providers SET connection_state = 'error', error_code = 'network_unavailable' WHERE id = 'bmmb'");
      await executeSubmissionAction(pool, { action: "settings", provider: "bmmb", autoRefresh: true });
      assert.equal((await enqueueDueRefreshes(pool)).length, 1, "resuming a failed provider must schedule its retry");
      await finishJob(pool, { id: (await claimNextJob(pool)).id });
      await executeSubmissionAction(pool, { action: "settings", provider: "bmmb", autoRefresh: false });
    });
    await t.test("heartbeat age reports offline and stale jobs retain explicit failure", async () => {
      await heartbeat(pool);
      assert.equal((await readSubmissions(pool)).service.online, true);
      await pool.query("UPDATE workbench_submission_service SET heartbeat_at = now() - interval '61 seconds'");
      assert.equal((await readSubmissions(pool)).service.online, false);
      await enqueueJob(pool, { provider: "iovs", action: "connect" });
      const job = await claimNextJob(pool);
      await pool.query("UPDATE workbench_submission_jobs SET heartbeat_at = now() - interval '16 minutes' WHERE id = $1", [job.id]);
      assert.equal(await recoverInterruptedJobs(pool), 1);
      assert.equal((await readSubmissions(pool)).providers.find((item) => item.id === "iovs").errorCode, "worker_interrupted");
    });
    await t.test("deleting frees the title for a new submission and retains only the old record's own history", async () => {
      const before = (await readSubmissions(pool)).submissions.find((record) => record.id === target.id);
      const expectedTargets = await listEnabledTargets(pool, "bmmb");
      for (let i = 0; i < 2; i++) await executeSubmissionAction(pool, { action: "delete", id: target.id });
      const removed = await readSubmissions(pool);
      assert.equal(removed.submissions.some((record) => record.id === target.id), false);
      assert.equal(removed.deletedSubmissions.some((record) => record.id === target.id), true);
      assert.equal((await listEnabledTargets(pool, "bmmb")).some((record) => record.id === target.id), false);
      await assert.rejects(executeSubmissionAction(pool, { action: "update", id: target.id, enabled: true }), /not_found/);
      await assert.rejects(pool.query("UPDATE workbench_submissions SET enabled = true WHERE id = $1", [target.id]), /check constraint/);
      const fresh = await executeSubmissionAction(pool, { ...tracking(before.title), manuscriptId: "SYN-RESUBMITTED", detailUrl });
      assert.equal(fresh.detailUrl, detailUrl);
      await assert.rejects(executeSubmissionAction(pool, { ...tracking("Other title"), detailUrl }), /duplicate_submission/);
      await applyObservations(pool, { provider: "bmmb", observations: [{ id: target.id, rawStatus: "Accepted", status: "accepted" }], expectedTargets });
      await markProviderError(pool, { provider: "bmmb", errorCode: "login_required", expectedTargets });
      const newRecord = (await readSubmissions(pool)).submissions.find((record) => record.id === fresh.id);
      assert.equal(newRecord.status, "unknown");
      assert.equal(newRecord.lastErrorCode, null);
      assert.deepEqual(newRecord.history, []);
      await assert.rejects(executeSubmissionAction(pool, { action: "restore", id: target.id }), /duplicate_submission/);
      await executeSubmissionAction(pool, { action: "delete", id: fresh.id });
      await executeSubmissionAction(pool, { action: "restore", id: target.id });
      assert.deepEqual((await readSubmissions(pool)).submissions.find((record) => record.id === target.id), before);
    });
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});

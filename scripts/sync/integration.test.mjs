import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { trashPath } from "../lib/recoverable-files.mjs";
import { backup, checkedManifest } from "./backup-lib.mjs";
import { client, createDatabase, databaseUrl, dropDatabase, formatEnv, inspectDatabase, privateWrite, readConfig, repoRoot } from "./lib.mjs";

// Match the sync protocol's recursive key ordering while keeping this CLI test dependency-free.
function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => [key, canonicalValue(item)]));
  }
  return value;
}

function contentHash(snapshot) {
  return createHash("sha256").update(JSON.stringify(canonicalValue(snapshot))).digest("hex");
}

test("real pg_dump backup and new-database restore preserve synthetic content and invalidate sessions", { skip: !process.env.WORKBENCH_OPERATIONS_TEST_ENV, timeout: 60_000 }, async () => {
  const base = await readConfig(process.env.WORKBENCH_OPERATIONS_TEST_ENV);
  const runtime = await mkdtemp(path.join(os.tmpdir(), "workbench-ops-integration-"));
  const name = await createDatabase(base, "workbench_verify");
  let restoredName; let connection;
  try {
    const env = path.join(runtime, "workbench.env");
    await privateWrite(env, formatEnv({ ...base.values, WORKBENCH_DATABASE_URL: databaseUrl(base, name), WORKBENCH_RUNTIME_DIR: runtime, WORKBENCH_BACKUP_DIR: runtime }));
    const config = await readConfig(env);
    connection = await client(config);
    await connection.query(await readFile(path.join(repoRoot, "services/sync/migrations/001.sql"), "utf8"));
    const synthetic = { version: 1, inboxItems: [], projects: [], reminders: [{ id: "synthetic-reminder", title: "合成备份校验记录", createdAt: "2026-09-16T00:00:00Z", dueAt: null, location: null, completedAt: null }], wardEncounters: [], calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [] };
    const snapshotHash = contentHash(synthetic);
    const serverId = (await connection.query("SELECT server_id FROM workbench_sync_state")).rows[0].server_id;
    const requestHash = createHash("sha256").update(JSON.stringify([serverId, 0, snapshotHash])).digest("hex");
    const tokenHash = createHash("sha256").update("synthetic-session-token").digest("hex");
    await connection.query("UPDATE workbench_sync_state SET revision=1,content_hash=$1,snapshot=$2,updated_at=now() WHERE singleton=true", [snapshotHash, synthetic]);
    await connection.query("INSERT INTO workbench_sync_versions(revision,content_hash,snapshot) VALUES (1,$1,$2)", [snapshotHash, synthetic]);
    await connection.query("INSERT INTO workbench_sync_sessions(token_hash,expires_at) VALUES ($1,now()+interval '1 day')", [tokenHash]);
    await connection.query("INSERT INTO workbench_sync_mutations(mutation_id,request_hash,revision,content_hash) VALUES ($1,$2,1,$3)", [randomUUID(), requestHash, snapshotHash]);
    await connection.query("INSERT INTO workbench_sync_audit(action,revision) VALUES ('snapshot.write',1)");
    let writing = true;
    let concurrentWrites = 0;
    const writer = (async () => {
      while (writing) {
        await connection.query("INSERT INTO workbench_sync_audit(action,revision) VALUES ('snapshot.write',1)");
        concurrentWrites += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    })();
    let saved;
    try { saved = await backup(config); } finally { writing = false; await writer; }
    assert.ok(concurrentWrites > 0);
    assert.ok(saved.manifest.bytes > 100);
    await checkedManifest(saved.manifestPath);
    const original = await inspectDatabase(connection);
    const restored = spawnSync(process.execPath, [path.join(repoRoot, "scripts/sync/restore.mjs"), "--env", env, "--manifest", saved.manifestPath, "--confirm", "restore-new-database"], { encoding: "utf8", timeout: 30_000 });
    assert.equal(restored.status, 0, restored.stderr);
    const pendingFile = (await readdir(runtime)).find((file) => /^restored-.*\.env$/.test(file));
    assert.ok(pendingFile);
    const pending = await readConfig(path.join(runtime, pendingFile));
    restoredName = decodeURIComponent(pending.database.pathname.slice(1));
    assert.notEqual(restoredName, name);
    const restoredClient = await client(pending);
    try {
      const state = (await restoredClient.query("SELECT * FROM workbench_sync_state")).rows[0];
      assert.deepEqual(state.snapshot, synthetic);
      assert.equal(state.content_hash, snapshotHash);
      assert.equal(state.content_hash, contentHash(state.snapshot));
      assert.equal(state.revision, "1");
      assert.notEqual(state.server_id, serverId);
      assert.equal((await restoredClient.query("SELECT count(*) AS count FROM workbench_sync_sessions")).rows[0].count, "0");
      assert.equal((await restoredClient.query("SELECT count(*) AS count FROM workbench_sync_mutations")).rows[0].count, "0");
      assert.equal((await restoredClient.query("SELECT count(*) AS count FROM workbench_sync_versions")).rows[0].count, "1");
      assert.equal((await restoredClient.query("SELECT count(*) AS count FROM workbench_sync_audit WHERE action='database_restore'")).rows[0].count, "1");
      // A pre-learning archive is upgraded only after its original fingerprint passes.
      assert.equal((await restoredClient.query("SELECT count(*) AS count FROM workbench_daily_learning_entries")).rows[0].count, "0");
      assert.equal((await restoredClient.query("SELECT count(*) AS count FROM workbench_daily_learning_runs")).rows[0].count, "0");
    } finally { await restoredClient.end(); }
    const after = await inspectDatabase(connection);
    delete original.tables.workbench_backup_status; delete after.tables.workbench_backup_status;
    assert.deepEqual(after, original, "restore must preserve original database except backup health metadata");
    const blocked = spawnSync(process.execPath, [path.join(repoRoot, "scripts/sync/restore.mjs"), "--env", env, "--manifest", saved.manifestPath], { encoding: "utf8" });
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /confirm/);
    const corruptedManifest = { ...saved.manifest, sha256: "0".repeat(64) };
    const corruptedPath = path.join(runtime, "corrupted.manifest.json");
    await privateWrite(corruptedPath, JSON.stringify(corruptedManifest));
    await assert.rejects(checkedManifest(corruptedPath), /SHA-256/);
  } finally {
    await connection?.end();
    if (restoredName) await dropDatabase(base, restoredName);
    await dropDatabase(base, name);
    await trashPath(runtime);
  }
});

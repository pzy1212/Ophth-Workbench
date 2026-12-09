// @vitest-environment node
import { randomUUID, scryptSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login, DELETE as logout } from "../../app/api/sync/session/route";
import { GET as getSnapshot, PUT as putSnapshot } from "../../app/api/sync/snapshot/route";
import { GET as getStatus } from "../../app/api/sync/status/route";
import type { RemoteSnapshot, SyncPayload, SyncWriteRequest } from "../sync-contract";
import { resetLoginAttempts } from "./sync-auth";
import { closeSyncPool, syncTransaction } from "./sync-database";
import { readRemoteSnapshot, writeRemoteSnapshot } from "./sync-snapshot";

vi.mock("server-only", () => ({}));

const testDatabaseUrl = process.env.WORKBENCH_TEST_DATABASE_URL;
const testSchema = `workbench_sync_test_${randomUUID().replaceAll("-", "")}`;
const origin = "https://workbench.test";
const password = "test-integration-passphrase";
const salt = "bc".repeat(16);
const encoded = `scrypt:${salt}:${scryptSync(password, Buffer.from(salt, "hex"), 64).toString("hex")}`;
const empty: SyncPayload = { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [] };

// Every integration run owns a random isolated schema. The supplied database and
// its public schema are never truncated, dropped, or used as fixture storage.
describe.skipIf(!testDatabaseUrl)("PostgreSQL private sync integration (set WORKBENCH_TEST_DATABASE_URL)", () => {
  let admin: Pool;
  let pool: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: testDatabaseUrl });
    await admin.query(`CREATE SCHEMA ${testSchema}`);
    const isolatedUrl = new URL(testDatabaseUrl!);
    isolatedUrl.searchParams.set("options", `-c search_path=${testSchema}`);
    pool = new Pool({ connectionString: isolatedUrl.toString() });
    await pool.query(await readFile(new URL("../../../../../services/sync/migrations/001.sql", import.meta.url), "utf8"));
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
    vi.stubEnv("WORKBENCH_DATABASE_URL", isolatedUrl.toString());
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", origin);
  });

  beforeEach(async () => {
    resetLoginAttempts();
    await pool.query("TRUNCATE workbench_sync_versions, workbench_sync_mutations, workbench_sync_sessions, workbench_sync_audit");
    await pool.query("UPDATE workbench_sync_state SET server_id = gen_random_uuid(), revision = 0, content_hash = NULL, snapshot = NULL, updated_at = NULL");
    await pool.query("UPDATE workbench_backup_status SET last_success_at = NULL, last_restore_check_at = NULL, last_error_at = NULL");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeSyncPool();
    await pool?.end();
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS ${testSchema} CASCADE`);
      await admin.end();
    }
  });

  function request(path: string, method = "GET", body?: unknown, cookie?: string): Request {
    return new Request(`${origin}/api/sync/${path}`, { method,
      headers: { host: "workbench.test", origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  async function session(): Promise<string> {
    const response = await login(request("session", "POST", { password }));
    expect(response.status).toBe(200);
    return response.headers.get("set-cookie")!.split(";", 1)[0]!;
  }

  async function writeInput(snapshot = empty): Promise<SyncWriteRequest> {
    const current = await readRemoteSnapshot(pool);
    return { serverId: current.serverId, expectedRevision: current.revision, mutationId: randomUUID(), snapshot };
  }

  it("gates data and backup metadata, stores only hashed sessions, expires and revokes them", async () => {
    expect((await getSnapshot(request("snapshot"))).status).toBe(401);
    expect(await (await getStatus(request("status"))).json()).toEqual({ configured: true, authenticated: false, localAccess: false });
    expect((await login(request("session", "POST", { password: "wrong" }))).status).toBe(401);
    const cookie = await session();
    const tokens = await pool.query("SELECT token_hash FROM workbench_sync_sessions");
    expect(tokens.rows[0]?.token_hash).not.toBe(cookie.split("=")[1]);
    // A fresh application pool still accepts the session persisted in PostgreSQL.
    await closeSyncPool();
    const initial = await getSnapshot(request("snapshot", "GET", undefined, cookie));
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({ protocol: 1, revision: 0, snapshot: null, contentHash: null, updatedAt: null });
    await pool.query("UPDATE workbench_backup_status SET last_success_at = '2026-09-16T00:00:00Z'");
    expect(await (await getStatus(request("status", "GET", undefined, cookie))).json()).toMatchObject({ authenticated: true, backup: { lastSuccessAt: "2026-09-16T00:00:00.000Z" } });
    expect((await logout(request("session", "DELETE", {}, cookie))).status).toBe(200);
    expect((await getSnapshot(request("snapshot", "GET", undefined, cookie))).status).toBe(401);
    const expired = await session();
    await pool.query("UPDATE workbench_sync_sessions SET expires_at = now() - interval '1 second'");
    expect((await getSnapshot(request("snapshot", "GET", undefined, expired))).status).toBe(401);
  });

  it("throttles failed login requests before expensive password work without accepting forged client identities", async () => {
    for (let index = 0; index < 10; index += 1) {
      const attempt = request("session", "POST", { password: "wrong" });
      attempt.headers.set("x-forwarded-for", `192.0.2.${index}`);
      expect((await login(attempt)).status).toBe(401);
    }
    const blocked = await login(request("session", "POST", { password }));
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "login_rate_limited" });
    expect((await pool.query("SELECT count(*)::int AS count FROM workbench_sync_sessions")).rows[0]?.count).toBe(0);
  });

  it("serializes simultaneous devices with CAS and returns 409 with the winning snapshot", async () => {
    const cookie = await session();
    const input = await writeInput();
    const results = await Promise.all([
      putSnapshot(request("snapshot", "PUT", input, cookie)),
      putSnapshot(request("snapshot", "PUT", { ...input, mutationId: randomUUID() }, cookie)),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const successful = await results.find((result) => result.status === 200)!.json() as RemoteSnapshot;
    expect(await results.find((result) => result.status === 409)!.json()).toEqual({ error: "conflict", remote: successful });
    expect((await pool.query("SELECT count(*)::int AS count FROM workbench_sync_versions")).rows[0]?.count).toBe(1);
    expect((await pool.query("SELECT action, revision FROM workbench_sync_audit WHERE action = 'snapshot.write'")).rows).toEqual([{ action: "snapshot.write", revision: "1" }]);
  });

  it("retries lost responses idempotently and rejects reused mutation IDs with a changed request", async () => {
    const input = await writeInput();
    const first = await writeRemoteSnapshot(pool, input);
    expect(await writeRemoteSnapshot(pool, input)).toEqual(first);
    await expect(writeRemoteSnapshot(pool, { ...input, expectedRevision: 1 })).rejects.toThrow("mutation_reused");
    expect((await readRemoteSnapshot(pool)).revision).toBe(1);
    const restored = await writeRemoteSnapshot(pool, { ...input, serverId: randomUUID(), mutationId: randomUUID() });
    expect(restored).toEqual({ conflict: true, remote: first.remote });
  });

  it("rolls back current state, history and mutation receipt if the audit write fails", async () => {
    const input = await writeInput();
    await pool.query("ALTER TABLE workbench_sync_audit ADD CONSTRAINT reject_write_for_test CHECK (action <> 'snapshot.write') NOT VALID");
    try {
      await expect(writeRemoteSnapshot(pool, input)).rejects.toThrow();
      expect((await readRemoteSnapshot(pool)).revision).toBe(0);
      expect((await pool.query("SELECT count(*)::int AS count FROM workbench_sync_versions")).rows[0]?.count).toBe(0);
      expect((await pool.query("SELECT count(*)::int AS count FROM workbench_sync_mutations")).rows[0]?.count).toBe(0);
    } finally {
      await pool.query("ALTER TABLE workbench_sync_audit DROP CONSTRAINT reject_write_for_test");
    }
    expect((await writeRemoteSnapshot(pool, input)).remote.revision).toBe(1);
  });

  it("retains exactly 100 historical versions and can still replay an older receipt", async () => {
    const firstInput = await writeInput();
    const first = await writeRemoteSnapshot(pool, firstInput);
    for (let index = 0; index < 101; index += 1) await writeRemoteSnapshot(pool, await writeInput());
    const result = await pool.query("SELECT count(*)::int AS count, min(revision)::int AS oldest, max(revision)::int AS latest FROM workbench_sync_versions");
    expect(result.rows).toEqual([{ count: 100, oldest: 3, latest: 102 }]);
    expect(await writeRemoteSnapshot(pool, firstInput)).toEqual(first);
    expect((await readRemoteSnapshot(pool)).revision).toBe(102);
  });

  it("releases a failed transaction connection so subsequent operations remain usable", async () => {
    await expect(syncTransaction(pool, async (client) => {
      await client.query("UPDATE workbench_backup_status SET last_error_at = now()");
      throw new Error("synthetic transaction failure");
    })).rejects.toThrow("synthetic transaction failure");
    expect((await pool.query("SELECT last_error_at FROM workbench_backup_status")).rows[0]?.last_error_at).toBeNull();
    expect((await readRemoteSnapshot(pool)).revision).toBe(0);
  });
});

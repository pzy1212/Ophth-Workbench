// @vitest-environment node
import { randomUUID, scryptSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST } from "../../app/api/sync/submissions/route";
import { emptySubmissionsResponse, isSubmissionsResponse } from "../submissions-contract";
import { createSyncSession, SYNC_COOKIE } from "./sync-auth";
import { closeSyncPool } from "./sync-database";
import { parseSubmissionAction } from "./submissions";

vi.mock("server-only", () => ({}));
const origin = "https://workbench.example.test";
const testDatabaseUrl = process.env.WORKBENCH_TEST_DATABASE_URL;
const schema = `workbench_submission_api_${randomUUID().replaceAll("-", "")}`;
const salt = "bc".repeat(16);
const encoded = `scrypt:${salt}:${scryptSync("synthetic-submission-password", Buffer.from(salt, "hex"), 64).toString("hex")}`;
const track = { action: "track", provider: "bmmb", journalName: "BMMB", title: "Synthetic biomechanical manuscript", manuscriptId: "SYN-2026-001", projectId: "synthetic-project" };

function request(body?: unknown, cookie?: string): Request {
  return new Request(`${origin}/api/sync/submissions`, {
    method: body === undefined ? "GET" : "POST",
    headers: { host: new URL(origin).host, origin, ...(body === undefined ? {} : { "content-type": "application/json" }), ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("submission API feature gate and boundary", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("does not claim configuration before activation and rejects writes", async () => {
    vi.stubEnv("WORKBENCH_SUBMISSIONS_ENABLED", "0");
    vi.stubEnv("WORKBENCH_DATABASE_URL", "");
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store, private");
    expect(await response.json()).toEqual(emptySubmissionsResponse());
    expect((await POST(request(track))).status).toBe(503);
  });
  it("does not claim configuration when private sync is off", async () => {
    vi.stubEnv("WORKBENCH_SUBMISSIONS_ENABLED", "1");
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "0");
    expect(await (await GET(request())).json()).toEqual(emptySubmissionsResponse());
  });
  it("validates extensible providers, URL-only tracking and exact request fields before mutation", () => {
    expect(parseSubmissionAction(track)).toMatchObject({ action: "track", provider: "bmmb", journalName: "BMMB", title: track.title });
    expect(parseSubmissionAction({ action: "track", provider: "bmmb", title: null, manuscriptId: null, projectId: null, detailUrl: "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555" })).toMatchObject({ title: null });
    expect(parseSubmissionAction({ action: "discover", provider: "em-ophtha" })).toMatchObject({ action: "discover", provider: "em-ophtha", platform: "editorial-manager" });
    expect(() => parseSubmissionAction({ action: "connect", provider: "bmmb", url: "file:///private" })).toThrow("invalid_submission");
    expect(() => parseSubmissionAction({ action: "connect", provider: "portal-ssrf", label: "Bad", platform: "generic", loginUrl: "https://localhost/login" })).toThrow("invalid_submission");
    expect(() => parseSubmissionAction({ action: "update", id: randomUUID(), password: "synthetic" })).toThrow("invalid_submission");
  });
  it("response validator rejects invalid login destinations and malformed items", () => {
    expect(isSubmissionsResponse(emptySubmissionsResponse())).toBe(true);
    expect(isSubmissionsResponse({ ...emptySubmissionsResponse(), service: { online: true } })).toBe(false);
    expect(isSubmissionsResponse({ ...emptySubmissionsResponse(), providers: [{ id: "bmmb", label: "Springer Nature", platform: "snapp", loginUrl: "http://untrusted.example", connectionState: "disconnected", lastCheckedAt: null, lastSuccessAt: null, errorCode: null, autoRefresh: true, nextRefreshAt: null, activeJob: null, discoveredAt: null, discoveredItems: [] }] })).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl)("submission API isolated PostgreSQL integration", () => {
  let admin: Pool;
  let pool: Pool;
  let cookie: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString: testDatabaseUrl });
    await admin.query(`CREATE SCHEMA ${schema}`);
    const isolatedUrl = new URL(testDatabaseUrl!);
    isolatedUrl.searchParams.set("options", `-c search_path=${schema}`);
    pool = new Pool({ connectionString: isolatedUrl.toString() });
    for (const migration of ["001", "003", "004", "005"]) await pool.query(await readFile(new URL(`../../../../../services/sync/migrations/${migration}.sql`, import.meta.url), "utf8"));
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
    vi.stubEnv("WORKBENCH_SUBMISSIONS_ENABLED", "1");
    vi.stubEnv("WORKBENCH_DATABASE_URL", isolatedUrl.toString());
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", origin);
    cookie = `${SYNC_COOKIE}=${await createSyncSession(pool)}`;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeSyncPool();
    await pool?.end();
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    }
  });

  it("requires authentication and checks origin on read and write", async () => {
    expect((await GET(request())).status).toBe(401);
    expect((await POST(request(track))).status).toBe(401);
    const crossOrigin = request(track, cookie);
    crossOrigin.headers.set("origin", "https://untrusted.example");
    expect((await POST(crossOrigin)).status).toBe(403);
    const noOrigin = request(track, cookie);
    noOrigin.headers.delete("origin");
    expect((await POST(noOrigin)).status).toBe(403);
    const crossRead = request(undefined, cookie);
    crossRead.headers.set("sec-fetch-site", "cross-site");
    expect((await GET(crossRead)).status).toBe(403);
  });

  it("creates tracked targets across journals without first-author confirmation or mutating workspace snapshots", async () => {
    const before = (await pool.query("SELECT * FROM workbench_sync_state")).rows;
    const response = await POST(request(track, cookie));
    expect(response.status).toBe(200);
    const catalog = await response.json();
    expect(isSubmissionsResponse(catalog)).toBe(true);
    expect(catalog.submissions).toHaveLength(1);
    expect(catalog.submissions[0]).toMatchObject({ provider: "bmmb", journalName: "BMMB", title: track.title, status: "unknown", rawStatus: null, history: [] });
    expect(catalog.service.online).toBe(false);
    expect((await pool.query("SELECT * FROM workbench_sync_state")).rows).toEqual(before);
    expect((await POST(request(track, cookie))).status).toBe(409);

    const emRes = await POST(request({ action: "track", provider: "em-ophtha", journalName: "Ophthalmology", title: "Synthetic EM submission", manuscriptId: "OPHTHA-26-01", projectId: null }, cookie));
    expect(emRes.status).toBe(200);
    const emCatalog = await emRes.json();
    expect(emCatalog.providers.some((p: { id: string }) => p.id === "em-ophtha")).toBe(true);
    const emId = emCatalog.submissions.find((item: { provider: string }) => item.provider === "em-ophtha").id;
    await POST(request({ action: "delete", id: emId }, cookie));

    const action = { action: "delete", id: catalog.submissions[0].id };
    expect((await POST(request(action))).status).toBe(401);
    const removed = await (await POST(request(action, cookie))).json();
    expect(removed.submissions).toHaveLength(0);
    expect(removed.deletedSubmissions.length).toBeGreaterThanOrEqual(1);
    const restored = await (await POST(request({ ...action, action: "restore" }, cookie))).json();
    expect(restored.submissions[0].id).toBe(action.id);
    expect((await pool.query("SELECT * FROM workbench_sync_state")).rows).toEqual(before);
  });

  it("queues a provider connect and discover without pretending the account has authenticated", async () => {
    const response = await POST(request({ action: "connect", provider: "bmmb" }, cookie));
    const catalog = await response.json();
    expect(isSubmissionsResponse(catalog)).toBe(true);
    expect(catalog.providers.find((p: { id: string }) => p.id === "bmmb")).toMatchObject({ id: "bmmb", connectionState: "disconnected", activeJob: { action: "connect", state: "queued" } });
    const repeated = await (await POST(request({ action: "connect", provider: "bmmb" }, cookie))).json();
    expect(repeated.providers.find((p: { id: string }) => p.id === "bmmb").activeJob.id).toBe(catalog.providers.find((p: { id: string }) => p.id === "bmmb").activeJob.id);
    const bad = await POST(request({ action: "refresh", provider: "bmmb", url: "https://untrusted.example" }, cookie));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_submission" });
  });

  it("bounds request bodies and rejects unknown target edits", async () => {
    expect((await POST(request({ ...track, title: "x".repeat(9000) }, cookie))).status).toBe(413);
    expect((await POST(request({ action: "update", id: randomUUID(), enabled: false }, cookie))).status).toBe(404);
    const badType = request(track, cookie);
    badType.headers.set("content-type", "text/plain");
    expect((await POST(badType)).status).toBe(415);
  });

  it("returns a recoverable conflict when changing an observed manuscript identity", async () => {
    const target = (await pool.query("SELECT id FROM workbench_submissions WHERE deleted_at IS NULL")).rows[0]!;
    await pool.query("UPDATE workbench_submissions SET raw_status = 'Under Review', status = 'under-review', last_success_at = now() WHERE id = $1", [target.id]);
    const response = await POST(request({ action: "update", id: target.id, title: "A different synthetic manuscript" }, cookie));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "identity_locked" });
    const record = (await pool.query("SELECT title, status FROM workbench_submissions WHERE id = $1", [target.id])).rows[0];
    expect(record).toEqual({ title: track.title, status: "under-review" });
    expect((await POST(request({ action: "update", id: target.id, projectId: "another-synthetic-project", enabled: false }, cookie))).status).toBe(200);
  });

  it("missing migrations return a generic error and do not perform request-time DDL", async () => {
    await pool.query("ALTER TABLE workbench_submission_service RENAME TO workbench_submission_service_unavailable_test");
    try {
      const response = await GET(request(undefined, cookie));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "unavailable" });
    } finally { await pool.query("ALTER TABLE workbench_submission_service_unavailable_test RENAME TO workbench_submission_service"); }
  });

  it("disabling the feature rolls back behavior while retaining server records", async () => {
    vi.stubEnv("WORKBENCH_SUBMISSIONS_ENABLED", "0");
    expect(await (await GET(request(undefined, cookie))).json()).toEqual(emptySubmissionsResponse());
    expect((await pool.query("SELECT count(*)::int AS count FROM workbench_submissions WHERE deleted_at IS NULL")).rows[0]?.count).toBe(1);
    expect((await pool.query("SELECT revision FROM workbench_sync_state")).rows[0]?.revision).toBe("0");
    vi.stubEnv("WORKBENCH_SUBMISSIONS_ENABLED", "1");
  });
});

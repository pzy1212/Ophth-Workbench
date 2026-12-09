// @vitest-environment node
import { scryptSync } from "node:crypto";
import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimLoginAttempt, isSyncAuthenticated, requireSyncSession, resetLoginAttempts, sessionCookie, sessionToken, SYNC_COOKIE, verifySyncPassword } from "./sync-auth";
import { syncConfig, type SyncConfig } from "./sync-config";
import { readSyncJson, syncError, validateSyncRequest } from "./sync-http";
import { validateSyncWrite } from "./sync-snapshot";
import { GET as getStatus } from "../../app/api/sync/status/route";
import { GET as getSnapshot } from "../../app/api/sync/snapshot/route";
import { POST as login, DELETE as logout } from "../../app/api/sync/session/route";
import { POST as remoteLogin } from "../../app/api/sync/submissions/remote-login/route";
import * as database from "./sync-database";

vi.mock("server-only", () => ({}));

const salt = "ab".repeat(16);
const encoded = `scrypt:${salt}:${scryptSync("synthetic-test-passphrase", Buffer.from(salt, "hex"), 64).toString("hex")}`;
const config: SyncConfig = { databaseUrl: "postgres://unused", passwordHash: encoded, allowedOrigins: ["https://workbench.test", "http://127.0.0.1:3103"] };
const emptySnapshot = { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [] };
const uuid = "ae8cd39f-1a0f-4c9e-b4ef-c9e4e1e1ea20";

function request(headers: Record<string, string> = {}, method = "GET", body?: string): Request {
  return new Request("https://workbench.test/api/sync/snapshot", { method, headers: { host: "workbench.test", ...headers }, body });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetLoginAttempts();
});

describe("private sync request boundary", () => {
  it("disables all data routes while keeping discovery available without database configuration", async () => {
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "0");
    const status = await getStatus(request());
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ configured: false, authenticated: false, localAccess: false });
    expect((await getSnapshot(request())).status).toBe(503);
  });

  it("requires a valid configured public origin and rejects non-loopback HTTP", () => {
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
    vi.stubEnv("WORKBENCH_DATABASE_URL", config.databaseUrl);
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", "http://workbench.test");
    expect(() => syncConfig()).toThrow("unavailable");
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", "https://workbench.test,http://127.0.0.1:3103");
    expect(syncConfig()?.allowedOrigins).toEqual(config.allowedOrigins);
  });

  it("ignores forged forwarding headers, enforces Host, Origin and JSON, and supplies no CORS", () => {
    expect(() => validateSyncRequest(request({ host: "attacker.test", "x-forwarded-host": "workbench.test" }), config)).toThrow("forbidden_origin");
    expect(() => validateSyncRequest(request({ origin: "https://attacker.test" }), config)).toThrow("forbidden_origin");
    expect(() => validateSyncRequest(request({ "sec-fetch-site": "cross-site" }), config)).toThrow("forbidden_origin");
    expect(() => validateSyncRequest(request({ "content-type": "application/json" }, "PUT", "{}"), config, true)).toThrow("forbidden_origin");
    expect(() => validateSyncRequest(request({ origin: "https://workbench.test", "content-type": "text/plain" }, "PUT", "{}"), config, true)).toThrow("json_required");
    expect(validateSyncRequest(request({ origin: "https://workbench.test", "content-type": "application/json; charset=utf-8" }, "PUT", "{}"), config, true)).toBe("https://workbench.test");
    const response = syncError(new Error("SQL and sensitive connection details"));
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
  });

  it("limits bytes actually read even without Content-Length and rejects invalid UTF-8/JSON", async () => {
    await expect(readSyncJson(request({}, "PUT", "{\"a\":1234567}"), 10)).rejects.toThrow("body_too_large");
    await expect(readSyncJson(request({ "content-length": "9999" }, "PUT", "{}"), 10)).rejects.toThrow("body_too_large");
    await expect(readSyncJson(request({}, "PUT", "{"))).rejects.toThrow("invalid_json");
    const invalidBytes = new Request("http://localhost", { method: "POST", body: new Uint8Array([0xff]) });
    await expect(readSyncJson(invalidBytes)).rejects.toThrow("invalid_json");
    expect(await readSyncJson(request({}, "PUT", "{\"ok\":true}"))).toEqual({ ok: true });
  });

  it("does not expose service errors", async () => {
    const response = syncError(new Error("private clinical text"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
  });

  it("requires an authenticated tailnet origin before forwarding a remote login command", async () => {
    const tailnet = "https://workbench.example.ts.net";
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
    vi.stubEnv("WORKBENCH_SUBMISSIONS_ENABLED", "1");
    vi.stubEnv("WORKBENCH_RUNTIME_DIR", "/tmp/workbench-synthetic");
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", `${tailnet},http://127.0.0.1:3103`);
    vi.stubEnv("WORKBENCH_DATABASE_URL", config.databaseUrl);
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
    const command = (host: string, origin: string, headers: Record<string, string> = {}) => request({
      host, origin, "content-type": "application/json", ...headers,
    }, "POST", '{"action":"start"}');
    expect((await remoteLogin(command("127.0.0.1:3103", "http://127.0.0.1:3103"))).status).toBe(403);
    expect((await remoteLogin(command("127.0.0.1:3103", tailnet, { "x-forwarded-host": "workbench.example.ts.net" }))).status).toBe(403);
    expect((await remoteLogin(command("workbench.example.ts.net", tailnet, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    const unsigned = await remoteLogin(command("workbench.example.ts.net", tailnet));
    expect(unsigned.status).toBe(401);
    expect(unsigned.headers.get("cache-control")).toContain("no-store");
  });
});

describe("single-user authentication", () => {
  it("verifies scrypt hashes and bounds password input", async () => {
    expect(await verifySyncPassword("synthetic-test-passphrase", encoded)).toBe(true);
    expect(await verifySyncPassword("wrong-passphrase", encoded)).toBe(false);
    expect(await verifySyncPassword("x".repeat(1025), encoded)).toBe(false);
    expect(await verifySyncPassword("password", "scrypt:bad:bad")).toBe(false);
  });

  it("limits attempts without trusting client IP headers and reopens after the window", () => {
    for (let index = 0; index < 10; index += 1) claimLoginAttempt(1_000_000);
    expect(() => claimLoginAttempt(1_000_001)).toThrow("login_rate_limited");
    expect(() => claimLoginAttempt(1_000_000 + 15 * 60 * 1000)).not.toThrow();
  });

  it("uses HttpOnly Strict cookies, Secure for HTTPS, and rejects ambiguous tokens", () => {
    const token = "a".repeat(64);
    expect(sessionCookie(token, "https://workbench.test")).toContain("HttpOnly; SameSite=Strict; Max-Age=604800; Secure");
    expect(sessionCookie(token, "http://127.0.0.1:3103")).not.toContain("Secure");
    expect(sessionCookie("", "https://workbench.test", true)).toContain("Max-Age=0");
    expect(sessionToken(request({ cookie: `${SYNC_COOKIE}=${token}` }))).toBe(token);
    expect(sessionToken(request({ cookie: `${SYNC_COOKIE}=${token}; ${SYNC_COOKIE}=${token}` }))).toBeNull();
    expect(sessionToken(request({ cookie: `${SYNC_COOKIE}=invalid` }))).toBeNull();
  });
});

describe("workstation access with private HTTPS authentication", () => {
  const origin = "http://127.0.0.1:3103";
  const localRequest = (headers: Record<string, string> = {}, method = "GET") => new Request(`${origin}/api/sync/session`, {
    method, headers: { host: "127.0.0.1:3103", ...headers },
  });
  function configure() {
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
    // The deployed mixed-origin configuration used this legacy global flag.
    vi.stubEnv("WORKBENCH_LOCAL_ACCESS", "0");
    vi.stubEnv("WORKBENCH_DATABASE_URL", config.databaseUrl);
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", `${origin},https://workbench.test`);
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
  }

  it("allows loopback alone without a password and requires a valid hash for every HTTPS entry", () => {
    configure();
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", `${origin},http://localhost:3103,http://[::1]:3103`);
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", "");
    expect(syncConfig()?.passwordHash).toBe("");
    for (const origins of [`${origin},https://workbench.test`, "https://localhost:3103"]) {
      vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", origins);
      expect(() => syncConfig()).toThrow("unavailable");
      vi.stubEnv("WORKBENCH_PASSWORD_HASH", "scrypt:invalid");
      expect(() => syncConfig()).toThrow("unavailable");
      vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
      expect(syncConfig()?.allowedOrigins).toContain(origins.split(",").at(-1));
      vi.stubEnv("WORKBENCH_PASSWORD_HASH", "");
    }
    for (const origins of ["http://192.0.2.1:3103", "http://localhost.attacker.test:3103"]) {
      vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", origins);
      expect(() => syncConfig()).toThrow("unavailable");
    }
  });

  it.each(["0", "1"])("keeps local and HTTPS access independent of the legacy global flag %s", async (flag) => {
    configure();
    vi.stubEnv("WORKBENCH_LOCAL_ACCESS", flag);
    const pool = { query: vi.fn() } as unknown as Pool;
    expect(await isSyncAuthenticated(localRequest(), pool)).toBe(true);
    expect(await isSyncAuthenticated(request(), pool)).toBe(false);
    await expect(requireSyncSession(request(), pool)).rejects.toThrow("unauthorized");
    expect(await isSyncAuthenticated(request({ "x-forwarded-host": "127.0.0.1:3103", "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "http" }), pool)).toBe(false);
    await expect(isSyncAuthenticated(request({ origin, "content-type": "application/json" }, "POST", "{}"), pool)).rejects.toThrow("forbidden_origin");
  });

  it.each(["127.0.0.1", "localhost", "[::1]"])("recognizes the configured %s workstation address", async (hostname) => {
    configure();
    const localOrigin = `http://${hostname}:3103`;
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", localOrigin);
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", "");
    const query = vi.fn();
    expect(await isSyncAuthenticated(new Request(`${localOrigin}/api/sync/status`, { headers: { host: `${hostname}:3103` } }), { query } as unknown as Pool)).toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it("does not treat HTTPS localhost as a passwordless workstation origin", async () => {
    configure();
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", "https://localhost:3103");
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
    expect(await isSyncAuthenticated(new Request("https://localhost:3103/api/sync/status", { headers: { host: "localhost:3103" } }), {} as Pool)).toBe(false);
  });

  it("authenticates without cookies while independently enforcing Host, Origin and write CSRF", async () => {
    configure();
    const query = vi.fn(); const pool = { query } as unknown as Pool;
    expect(await isSyncAuthenticated(localRequest(), pool)).toBe(true);
    await expect(requireSyncSession(localRequest(), pool)).resolves.toBeUndefined();
    const rejectedHeaders: Record<string, string>[] = [{ host: "attacker.test", "x-forwarded-host": "127.0.0.1:3103" }, { origin: "https://attacker.test" }, { "sec-fetch-site": "cross-site" }];
    for (const headers of rejectedHeaders) {
      await expect(isSyncAuthenticated(localRequest(headers), pool)).rejects.toThrow("forbidden_origin");
    }
    await expect(requireSyncSession(localRequest({ "content-type": "application/json" }, "POST"), pool)).rejects.toThrow("forbidden_origin");
    await expect(requireSyncSession(localRequest({ origin, "content-type": "text/plain" }, "POST"), pool)).rejects.toThrow("json_required");
    expect(query).not.toHaveBeenCalled();
  });

  it("reports local access and keeps POST and DELETE authenticated without touching sessions", async () => {
    configure();
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const pool = { query } as unknown as Pool;
    const poolFactory = vi.spyOn(database, "syncPool").mockReturnValue(pool);
    const status = await getStatus(localRequest());
    expect(await status.json()).toEqual({ configured: true, authenticated: true, localAccess: true,
      backup: { lastSuccessAt: null, lastRestoreCheckAt: null, lastErrorAt: null } });
    expect(query).toHaveBeenCalledExactlyOnceWith("SELECT last_success_at, last_restore_check_at, last_error_at FROM workbench_backup_status WHERE singleton = true");
    for (const [handler, method] of [[login, "POST"], [logout, "DELETE"]] as const) {
      const response = await handler(localRequest({ origin, "content-type": "application/json" }, method));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ authenticated: true, localAccess: true });
      expect(response.headers.has("set-cookie")).toBe(false);
      expect((await handler(localRequest({ "content-type": "application/json" }, method))).status).toBe(403);
      expect((await handler(localRequest({ origin: "https://attacker.test", "content-type": "application/json" }, method))).status).toBe(403);
      expect((await handler(localRequest({ origin, "content-type": "text/plain" }, method))).status).toBe(415);
    }
    expect(poolFactory).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("keeps HTTPS cookie authentication and logout behavior alongside local access", async () => {
    configure();
    const query = vi.fn().mockResolvedValue({ rowCount: 1 });
    const pool = { query } as unknown as Pool;
    vi.spyOn(database, "syncPool").mockReturnValue(pool);
    expect(await isSyncAuthenticated(request(), pool)).toBe(false);
    await expect(requireSyncSession(request(), pool)).rejects.toThrow("unauthorized");
    const status = await getStatus(request());
    expect(await status.json()).toEqual({ configured: true, authenticated: false, localAccess: false });
    expect(query).not.toHaveBeenCalled();
    expect((await getSnapshot(request())).status).toBe(401);
    const token = "a".repeat(64);
    expect(await isSyncAuthenticated(request({ cookie: `${SYNC_COOKIE}=${token}` }), pool)).toBe(true);
    expect(query.mock.calls[0]?.[1]?.[0]).not.toBe(token);
    query.mockResolvedValueOnce({ rowCount: 0 });
    expect(await isSyncAuthenticated(request({ cookie: `${SYNC_COOKIE}=${token}` }), pool)).toBe(false);
    const invalidLogin = await login(request({ origin: "https://workbench.test", "content-type": "application/json" }, "POST", JSON.stringify({ password: "test-wrong-passphrase" })));
    expect(invalidLogin.status).toBe(401);
    const response = await logout(request({ origin: "https://workbench.test", "content-type": "application/json" }, "DELETE", "{}"));
    expect(await response.json()).toEqual({ authenticated: false, localAccess: false });
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(response.headers.get("set-cookie")).toContain("Secure");
  });
});

describe("snapshot boundary", () => {
  it("accepts complete validated snapshots and rejects negative revisions, invalid records and device bindings", () => {
    const input = { serverId: uuid, expectedRevision: 0, mutationId: uuid, snapshot: emptySnapshot };
    expect(validateSyncWrite(input)).toEqual(input);
    expect(() => validateSyncWrite({ ...input, expectedRevision: -1 })).toThrow("invalid_snapshot");
    expect(() => validateSyncWrite({ ...input, mutationId: "abc" })).toThrow("invalid_snapshot");
    expect(() => validateSyncWrite({ ...input, snapshot: { ...emptySnapshot, syncBinding: {} } })).toThrow("invalid_snapshot");
    expect(() => validateSyncWrite({ ...input, snapshot: { ...emptySnapshot, wardEncounters: [{ patientName: "synthetic" }] } })).toThrow("invalid_snapshot");
  });
});

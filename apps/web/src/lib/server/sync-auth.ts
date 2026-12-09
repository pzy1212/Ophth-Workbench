import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Pool } from "pg";
import { isLocalSyncOrigin, requireSyncConfig, SyncHttpError } from "./sync-config";
import { syncTransaction } from "./sync-database";
import { validateSyncRequest } from "./sync-http";

export const SYNC_COOKIE = "workbench_sync_session";
export const SESSION_SECONDS = 7 * 24 * 60 * 60;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
let loginWindow = { startedAt: 0, attempts: 0 };

// One bounded bucket for this single-user server. Client-controlled proxy/IP
// headers cannot create fresh buckets and evade the limit.
export function claimLoginAttempt(now = Date.now()): void {
  if (now - loginWindow.startedAt >= LOGIN_WINDOW_MS) loginWindow = { startedAt: now, attempts: 0 };
  if (loginWindow.attempts >= 10) throw new SyncHttpError(429, "login_rate_limited");
  loginWindow.attempts += 1;
}

export function resetLoginAttempts(): void {
  loginWindow = { startedAt: 0, attempts: 0 };
}

export async function verifySyncPassword(password: unknown, encoded: string): Promise<boolean> {
  if (typeof password !== "string" || password.length === 0 || Buffer.byteLength(password, "utf8") > 1024) return false;
  const match = /^scrypt:((?:[a-f0-9]{2}){16,64}):([a-f0-9]{128})$/i.exec(encoded);
  if (!match) return false;
  const salt = Buffer.from(match[1]!, "hex");
  const expected = Buffer.from(match[2]!, "hex");
  const actual = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (error, derived) => error ? reject(error) : resolve(derived));
  });
  return timingSafeEqual(expected, actual);
}

function hashSession(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionToken(request: Request): string | null {
  const matches = (request.headers.get("cookie") ?? "").split(";")
    .map((entry) => entry.trim()).filter((entry) => entry.startsWith(`${SYNC_COOKIE}=`));
  if (matches.length !== 1) return null;
  const token = matches[0]!.slice(SYNC_COOKIE.length + 1);
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export function sessionCookie(token: string, origin: string, clear = false): string {
  return `${SYNC_COOKIE}=${token}; Path=/api/sync; HttpOnly; SameSite=Strict; Max-Age=${clear ? 0 : SESSION_SECONDS}${new URL(origin).protocol === "https:" ? "; Secure" : ""}`;
}

export async function isSyncAuthenticated(request: Request, pool: Pool): Promise<boolean> {
  const config = requireSyncConfig();
  const origin = validateSyncRequest(request, config, request.method !== "GET" && request.method !== "HEAD");
  if (isLocalSyncOrigin(origin)) return true;
  const token = sessionToken(request);
  if (!token) return false;
  const result = await pool.query("SELECT 1 FROM workbench_sync_sessions WHERE token_hash = $1 AND expires_at > now()", [hashSession(token)]);
  return result.rowCount === 1;
}

export async function requireSyncSession(request: Request, pool: Pool): Promise<void> {
  if (!await isSyncAuthenticated(request, pool)) throw new SyncHttpError(401, "unauthorized");
}

export async function createSyncSession(pool: Pool): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await syncTransaction(pool, async (client) => {
    await client.query("DELETE FROM workbench_sync_sessions WHERE expires_at <= now()");
    await client.query("INSERT INTO workbench_sync_sessions (token_hash, expires_at) VALUES ($1, now() + interval '7 days')", [hashSession(token)]);
    await client.query("INSERT INTO workbench_sync_audit (action) VALUES ('session.login')");
  });
  return token;
}

export async function deleteSyncSession(request: Request, pool: Pool): Promise<void> {
  const token = sessionToken(request);
  if (!token) return;
  await syncTransaction(pool, async (client) => {
    const deleted = await client.query("DELETE FROM workbench_sync_sessions WHERE token_hash = $1", [hashSession(token)]);
    if (deleted.rowCount) await client.query("INSERT INTO workbench_sync_audit (action) VALUES ('session.logout')");
  });
}

import { claimLoginAttempt, createSyncSession, deleteSyncSession, resetLoginAttempts, sessionCookie, verifySyncPassword } from "@/lib/server/sync-auth";
import { isLocalSyncOrigin, requireSyncConfig, SyncHttpError } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { readSyncJson, syncError, syncJson, validateSyncRequest } from "@/lib/server/sync-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  try {
    const config = requireSyncConfig();
    const origin = validateSyncRequest(request, config, true);
    if (isLocalSyncOrigin(origin)) return syncJson({ authenticated: true, localAccess: true });
    claimLoginAttempt();
    const body = await readSyncJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body) || !await verifySyncPassword((body as Record<string, unknown>).password, config.passwordHash)) {
      throw new SyncHttpError(401, "unauthorized");
    }
    const token = await createSyncSession(syncPool(config));
    resetLoginAttempts();
    return syncJson({ authenticated: true, localAccess: false }, 200, { "Set-Cookie": sessionCookie(token, origin) });
  } catch (error) {
    return syncError(error);
  }
}

export async function DELETE(request: Request): Promise<Response> {
  try {
    const config = requireSyncConfig();
    const origin = validateSyncRequest(request, config, true);
    if (isLocalSyncOrigin(origin)) return syncJson({ authenticated: true, localAccess: true });
    await deleteSyncSession(request, syncPool(config));
    return syncJson({ authenticated: false, localAccess: false }, 200, { "Set-Cookie": sessionCookie("", origin, true) });
  } catch (error) {
    return syncError(error);
  }
}

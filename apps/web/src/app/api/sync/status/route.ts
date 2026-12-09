import { isSyncAuthenticated } from "@/lib/server/sync-auth";
import { isLocalSyncOrigin, syncConfig } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { syncError, syncJson, validateSyncRequest } from "@/lib/server/sync-http";
import type { SyncStatusResponse } from "@/lib/sync-contract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const config = syncConfig();
    if (!config) return syncJson({ configured: false, authenticated: false, localAccess: false } satisfies SyncStatusResponse);
    const origin = validateSyncRequest(request, config);
    const pool = syncPool(config);
    if (!await isSyncAuthenticated(request, pool)) return syncJson({ configured: true, authenticated: false, localAccess: false } satisfies SyncStatusResponse);
    const result = await pool.query("SELECT last_success_at, last_restore_check_at, last_error_at FROM workbench_backup_status WHERE singleton = true");
    const row = result.rows[0];
    const time = (value: unknown) => value ? new Date(value as string | Date).toISOString() : null;
    return syncJson({ configured: true, authenticated: true, localAccess: isLocalSyncOrigin(origin), backup: {
      lastSuccessAt: time(row?.last_success_at), lastRestoreCheckAt: time(row?.last_restore_check_at), lastErrorAt: time(row?.last_error_at),
    } } satisfies SyncStatusResponse);
  } catch (error) {
    return syncError(error);
  }
}

import { readLearningAsset, isAssetKey } from "../../../../../../../../../scripts/learning/media-store.mjs";
import { requireSyncSession } from "@/lib/server/sync-auth";
import { requireSyncConfig, SyncHttpError } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { syncError, validateSyncRequest } from "@/lib/server/sync-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ key: string }> }): Promise<Response> {
  try {
    const config = requireSyncConfig();
    validateSyncRequest(request, config);
    await requireSyncSession(request, syncPool(config));
    const { key } = await context.params;
    const directory = process.env.WORKBENCH_RUNTIME_DIR;
    if (!directory || !isAssetKey(key)) throw new SyncHttpError(404, "not_found");
    const asset = await readLearningAsset(directory, key).catch(() => { throw new SyncHttpError(404, "not_found"); });
    return new Response(new Uint8Array(asset.bytes), { headers: { "Content-Type": asset.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return syncError(error); }
}

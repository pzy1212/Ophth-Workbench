import { requireSyncConfig, SyncHttpError } from "@/lib/server/sync-config";
import { requireSyncSession } from "@/lib/server/sync-auth";
import { syncPool } from "@/lib/server/sync-database";
import { readSyncJson, syncError, syncJson, validateSyncRequest } from "@/lib/server/sync-http";
import { recognizeWardImage } from "@/lib/server/ward-ocr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request): Promise<Response> {
  try {
    const config = requireSyncConfig();
    validateSyncRequest(request, config, true);
    await requireSyncSession(request, syncPool(config));
    const body = await readSyncJson(request, 12 * 1024 * 1024);
    if (!body || typeof body !== "object" || !("image" in body) || typeof body.image !== "string") throw new SyncHttpError(400, "invalid_image");
    const provider = "provider" in body ? body.provider : "local";
    if (provider !== "local" && provider !== "codex") throw new SyncHttpError(400, "invalid_provider");
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(body.image);
    if (!match) throw new SyncHttpError(400, "invalid_image");
    const bytes = Buffer.from(match[2]!, "base64");
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new SyncHttpError(413, "body_too_large");
    return syncJson(await recognizeWardImage(bytes, { provider, signal: request.signal }));
  } catch (error) { return syncError(error); }
}

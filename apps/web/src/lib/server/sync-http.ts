import "server-only";
import { SyncHttpError, type SyncConfig } from "./sync-config";

export const MAX_SYNC_BODY_BYTES = 10 * 1024 * 1024;

export function syncJson(body: unknown, status = 200, headers?: HeadersInit): Response {
  const result = new Headers(headers);
  result.set("Cache-Control", "no-store, private");
  result.set("X-Content-Type-Options", "nosniff");
  return Response.json(body, { status, headers: result });
}

export function syncError(error: unknown): Response {
  return error instanceof SyncHttpError
    ? syncJson({ error: error.code }, error.status)
    : syncJson({ error: "unavailable" }, 503);
}

// Use the actual Host and the configured public origins. Forwarded headers are
// deliberately ignored: the private reverse proxy must preserve Host.
export function validateSyncRequest(request: Request, config: SyncConfig, write = false): string {
  const host = request.headers.get("host");
  const candidates = config.allowedOrigins.filter((origin) => new URL(origin).host === host);
  if (!host || candidates.length === 0) throw new SyncHttpError(403, "forbidden_origin");
  const origin = request.headers.get("origin");
  if ((write && !origin) || (origin && !candidates.includes(origin)) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new SyncHttpError(403, "forbidden_origin");
  }
  if (write && request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    throw new SyncHttpError(415, "json_required");
  }
  return origin ?? candidates[0]!;
}

export async function readSyncJson(request: Request, maxBytes = MAX_SYNC_BODY_BYTES): Promise<unknown> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maxBytes)) {
    throw new SyncHttpError(413, "body_too_large");
  }
  if (!request.body) throw new SyncHttpError(400, "invalid_json");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new SyncHttpError(413, "body_too_large");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch (error) {
    if (error instanceof SyncHttpError) throw error;
    throw new SyncHttpError(400, "invalid_json");
  } finally {
    reader.releaseLock();
  }
}

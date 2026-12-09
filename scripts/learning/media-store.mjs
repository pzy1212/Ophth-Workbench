import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const isAssetKey = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const entryId = (value) => typeof value === "string" && /^daily-(case|lesson)-\d{4}-\d{2}-\d{2}-[a-f0-9]{12}$/.test(value);
const root = (runtimeDir) => {
  if (!path.isAbsolute(runtimeDir ?? "")) throw new Error("media_config_invalid");
  return path.join(runtimeDir, "learning-media");
};
export function imageMime(bytes) {
  if (bytes.length >= 12 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}
async function privateFile(file, max) {
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || info.size > max) throw new Error("media_file_invalid");
  return readFile(file);
}
async function save(file, bytes) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, bytes, { mode: 0o600, flag: "wx" });
  await rename(temporary, file);
}
export async function saveLearningAsset(runtimeDir, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES || !imageMime(bytes)) throw new Error("media_image_invalid");
  const key = createHash("sha256").update(bytes).digest("hex");
  await save(path.join(root(runtimeDir), "assets", key), bytes);
  return key;
}
export async function readLearningAsset(runtimeDir, key) {
  if (!isAssetKey(key)) throw new Error("media_not_found");
  const bytes = await privateFile(path.join(root(runtimeDir), "assets", key), MAX_IMAGE_BYTES);
  const contentType = imageMime(bytes);
  if (!contentType || createHash("sha256").update(bytes).digest("hex") !== key) throw new Error("media_image_invalid");
  return { bytes, contentType };
}
export async function saveLearningMedia(runtimeDir, id, figures) {
  if (!entryId(id) || !Array.isArray(figures) || figures.length > 24 || figures.some((figure) => !isAssetKey(figure.assetKey))) throw new Error("media_manifest_invalid");
  const manifest = { version: 1, entryId: id, fetchedAt: new Date().toISOString(), figures };
  await save(path.join(root(runtimeDir), "entries", `${id}.json`), JSON.stringify(manifest));
  return manifest;
}
export async function readLearningMedia(runtimeDir, id) {
  if (!entryId(id)) return [];
  try {
    const value = JSON.parse((await privateFile(path.join(root(runtimeDir), "entries", `${id}.json`), 256 * 1024)).toString("utf8"));
    if (value.version !== 1 || value.entryId !== id || !Array.isArray(value.figures) || value.figures.length > 24 || value.figures.some((figure) => !isAssetKey(figure.assetKey))) return [];
    return value.figures;
  } catch { return []; }
}

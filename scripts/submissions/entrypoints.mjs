import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { BUILTIN_PROVIDERS, isSnappDetailUrl } from "./catalog.mjs";

export function isSubmissionDetailUrl(provider, input) {
  const platform = typeof provider === "string" ? BUILTIN_PROVIDERS[provider]?.platform : provider?.platform;
  if (platform !== "snapp" || typeof input !== "string") return false;
  return isSnappDetailUrl(input);
}

/** Private per-manuscript routing; no credentials or URLs enter logs or the workspace snapshot. */
export async function readTargetEntryPoints(runtimeDir, provider, targets) {
  const providerId = typeof provider === "string" ? provider : provider?.id;
  const platform = typeof provider === "string" ? BUILTIN_PROVIDERS[provider]?.platform : provider?.platform;
  const result = new Map();
  const unbound = new Map();
  for (const target of targets) {
    if (target.provider !== providerId) continue;
    if (target.detailUrl == null) unbound.set(target.id, target);
    else {
      if (!isSubmissionDetailUrl(provider, target.detailUrl)) throw new Error("navigation_blocked");
      result.set(target.id, target.detailUrl);
    }
  }
  if (platform !== "snapp" || !unbound.size) return result;
  const file = path.join(runtimeDir, "submissions", "entrypoints.json");
  let content;
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.size > 32768) throw new Error();
    content = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return result;
    throw new Error("navigation_blocked");
  }
  if (content?.version !== 1 || !Array.isArray(content.bindings) || content.bindings.length > 100) throw new Error("navigation_blocked");
  const seen = new Set();
  for (const binding of content.bindings) {
    if (!binding || typeof binding.submissionId !== "string" || !binding.submissionId ||
      typeof binding.title !== "string" || !binding.title || !(binding.manuscriptId === null || typeof binding.manuscriptId === "string") ||
      !isSubmissionDetailUrl(binding.provider, binding.url) || seen.has(binding.submissionId)) throw new Error("navigation_blocked");
    seen.add(binding.submissionId);
    const target = unbound.get(binding.submissionId);
    if (!target) continue;
    // Editing a tracked identity must not silently reuse another manuscript's page.
    if (binding.provider !== providerId || target.title !== binding.title || target.manuscriptId !== binding.manuscriptId) throw new Error("navigation_blocked");
    result.set(target.id, binding.url);
  }
  return result;
}

import { execFile } from "node:child_process";
import { lstat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);

export class RecoverableCleanupError extends Error {
  constructor() {
    super("未能确认目标已移入系统垃圾站；请检查原路径和垃圾站，未执行永久删除。");
    this.name = "RecoverableCleanupError";
    this.code = "trash_unavailable";
    this.safeForDisplay = true;
  }
}

/** Move one explicit target to the system trash; never fall back to deletion. */
export async function trashPath(target, { missingOk = true, executeTrash = execute } = {}) {
  if (typeof target !== "string" || !path.isAbsolute(target) || /[\0\r\n]/.test(target)) throw new RecoverableCleanupError();
  const absolute = path.resolve(target);
  if (absolute === path.parse(absolute).root) throw new RecoverableCleanupError();
  try { await lstat(absolute); }
  catch (error) {
    if (error.code === "ENOENT" && missingOk) return false;
    throw new RecoverableCleanupError();
  }
  try {
    // gio allocates a unique trash item and records its original path. No shell,
    // glob, recursive cleanup command, or permanent-delete fallback is used.
    await executeTrash("gio", ["trash", "--", absolute], { timeout: 30_000, maxBuffer: 4096 });
    try { await lstat(absolute); }
    catch (error) { if (error.code === "ENOENT") return true; throw error; }
  } catch { throw new RecoverableCleanupError(); }
  throw new RecoverableCleanupError();
}

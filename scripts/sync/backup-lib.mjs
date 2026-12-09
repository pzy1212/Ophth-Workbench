import { randomUUID } from "node:crypto";
import { lstat, readFile, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { trashPath } from "../lib/recoverable-files.mjs";
import { OperationError, client, createDatabase, dropDatabase, inspectDatabase, outsideRepo, postgresTool, privateWrite, restoreAndInspect, sha256 } from "./lib.mjs";

export function retentionCandidates(entries, now = Date.now()) {
  const sorted = [...entries].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return sorted.filter((entry, index) => index >= 30 && Number.isFinite(Date.parse(entry.createdAt)) && Date.parse(entry.createdAt) < now - 14 * 24 * 60 * 60 * 1000);
}

export async function pruneBackups(directory, { moveToTrash = trashPath } = {}) {
  const entries = [];
  for (const filename of await readdir(directory)) {
    if (!/^workbench-[0-9TZ-]+-[a-f0-9-]+\.manifest\.json$/.test(filename)) continue;
    const manifestPath = path.join(directory, filename);
    const stat = await lstat(manifestPath);
    if (!stat.isFile() || stat.isSymbolicLink()) continue;
    try {
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      if (manifest.format === "ophth-workbench-pg-dump-v1" && manifest.file === filename.replace(".manifest.json", ".dump") && manifest.verifiedAt) entries.push({ ...manifest, manifestPath });
    } catch { /* Incomplete or unknown files are preserved for inspection. */ }
  }
  for (const entry of retentionCandidates(entries)) {
    await moveToTrash(path.join(directory, entry.file));
    await moveToTrash(entry.manifestPath, { missingOk: false });
  }
}

export async function updateBackupStatus(config, success) {
  let connection;
  try {
    connection = await client(config);
    await connection.query(success
      ? "UPDATE workbench_backup_status SET last_success_at = now(), last_restore_check_at = now(), last_error_at = NULL WHERE singleton = true"
      : "UPDATE workbench_backup_status SET last_error_at = now() WHERE singleton = true");
  } finally { await connection?.end(); }
}

export async function backup(config, { prune = true } = {}) {
  const directory = config.values.WORKBENCH_BACKUP_DIR;
  const createdAt = new Date().toISOString();
  const base = `workbench-${createdAt.replaceAll(":", "").replace(/\.\d+Z$/, "Z")}-${randomUUID()}`;
  const file = `${base}.dump`;
  const archive = path.join(directory, file);
  const temporary = `${archive}.partial`;
  let source; let isolated;
  try {
    source = await client(config);
    await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const snapshot = (await source.query("SELECT pg_export_snapshot() AS id")).rows[0].id;
    const fingerprint = await inspectDatabase(source);
    await postgresTool(config, "pg_dump", ["--format=custom", "--no-owner", "--no-privileges", "--snapshot", snapshot], { stdoutFile: temporary });
    await source.query("COMMIT");
    await source.end(); source = undefined;
    const info = await lstat(temporary);
    if (info.size < 100) throw new OperationError("数据库导出为空或不完整。");
    isolated = await createDatabase(config);
    const restored = await restoreAndInspect(config, temporary, isolated);
    if (JSON.stringify(restored) !== JSON.stringify(fingerprint)) throw new OperationError("备份恢复后的结构或内容与原快照不一致；未发布备份。");
    await dropDatabase(config, isolated); isolated = undefined;
    const checksum = await sha256(temporary);
    await rename(temporary, archive);
    const manifest = { format: "ophth-workbench-pg-dump-v1", file, createdAt, verifiedAt: new Date().toISOString(), bytes: info.size, sha256: checksum, fingerprint };
    const manifestPath = path.join(directory, `${base}.manifest.json`);
    await privateWrite(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    if (prune) await pruneBackups(directory);
    await updateBackupStatus(config, true);
    return { archive, manifestPath, manifest };
  } catch (error) {
    try { await updateBackupStatus(config, false); } catch { /* Preserve original failure. */ }
    throw error;
  } finally {
    await source?.end();
    if (isolated) await dropDatabase(config, isolated);
    await trashPath(temporary);
  }
}

export async function checkedManifest(manifestInput) {
  const manifestPath = await outsideRepo(manifestInput);
  const stat = await lstat(manifestPath);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw new OperationError("备份清单必须是权限 0600 的普通文件。");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.format !== "ophth-workbench-pg-dump-v1" || typeof manifest.file !== "string" || !/^workbench-[0-9TZ-]+-[a-f0-9-]+\.dump$/.test(manifest.file) || !/^[a-f0-9]{64}$/.test(manifest.sha256) || !manifest.verifiedAt || !manifest.fingerprint) throw new OperationError("备份清单格式无效。");
  const archive = await outsideRepo(path.join(path.dirname(manifestPath), manifest.file));
  const archiveStat = await lstat(archive);
  if (!archiveStat.isFile() || (archiveStat.mode & 0o077) !== 0 || archiveStat.size !== manifest.bytes || await sha256(archive) !== manifest.sha256) throw new OperationError("备份文件大小、权限或 SHA-256 不匹配；拒绝恢复。");
  return { archive, manifest };
}

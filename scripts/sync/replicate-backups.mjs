import { link, lstat, mkdtemp, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { trashPath } from "../lib/recoverable-files.mjs";
import { checkedManifest } from "./backup-lib.mjs";
import { OperationError, args, assertArguments, command, exists, privateDirectory, privateWrite, repoRoot, reportFailure, sha256, withLock } from "./lib.mjs";

export function replicaArguments(options) {
  assertArguments(options, ["host", "remote-directory", "destination"]);
  // The remote specification is interpreted by rsync and a remote shell. Keep it literal.
  if (typeof options.host !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(options.host)) throw new OperationError("--host 必须是已配置的 SSH 主机别名。");
  const remote = options["remote-directory"];
  if (typeof remote !== "string" || !/^\/[A-Za-z0-9_./-]+$/.test(remote) || remote.split("/").includes("..") || path.posix.normalize(remote) === "/") throw new OperationError("远端备份目录必须是绝对路径，只能含字母、数字、下划线、点、斜线和连字符。");
  return { host: options.host, remote: remote.replace(/\/+$/, ""), destination: options.destination };
}

async function publishFile(source, destination) {
  if (await exists(destination)) {
    const stat = await lstat(destination);
    if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || await sha256(source) !== await sha256(destination)) throw new OperationError("已有备份副本与服务器文件不一致；保留原副本并停止，不覆盖文件。");
    return;
  }
  await link(source, destination);
}

export async function replicate(options, { run = command } = {}) {
  const settings = replicaArguments(options);
  const destination = await privateDirectory(settings.destination);
  const statusPath = path.join(destination, "replica-status.json");
  return withLock({ values: { WORKBENCH_RUNTIME_DIR: destination } }, async () => {
    const staging = await mkdtemp(path.join(destination, ".incoming-"));
    try {
      await run("rsync", [
        "-rt", "--timeout=120", "--chmod=Du=rwx,Dgo=,Fu=rw,Fgo=", `--link-dest=${destination}`,
        "--include=/workbench-*.manifest.json", "--include=/workbench-*.dump", "--exclude=*",
        "-e", "/usr/bin/ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=3",
        "--", `${settings.host}:${settings.remote}/`, `${staging}/`,
      ]);
      const manifests = (await readdir(staging)).filter((file) => /^workbench-[0-9TZ-]+-[a-f0-9-]+\.manifest\.json$/.test(file));
      if (!manifests.length) throw new OperationError("远端尚无已发布备份；未标记副本成功。");
      // Validate the complete received set before publishing any manifest.
      const checked = [];
      for (const name of manifests) {
        const source = path.join(staging, name);
        const result = await checkedManifest(source);
        if (!Number.isFinite(Date.parse(result.manifest.createdAt)) || !Number.isFinite(Date.parse(result.manifest.verifiedAt))) throw new OperationError("备份时间无效；未发布副本。");
        checked.push({ ...result, source, name });
      }
      for (const entry of checked) {
        await publishFile(entry.archive, path.join(destination, entry.manifest.file));
        await publishFile(entry.source, path.join(destination, entry.name));
      }
      const latest = checked.sort((a, b) => Date.parse(b.manifest.createdAt) - Date.parse(a.manifest.createdAt))[0];
      const status = { format: "ophth-workbench-backup-replica-v1", lastVerifiedCopyAt: new Date().toISOString(), latestBackupCreatedAt: latest.manifest.createdAt, latestManifest: latest.name, verifiedCopies: checked.length, lastErrorAt: null };
      await privateWrite(statusPath, JSON.stringify(status, null, 2) + "\n", { replace: true });
      return status;
    } catch (error) {
      let previous = {};
      try { previous = JSON.parse(await readFile(statusPath, "utf8")); } catch { /* A first failed run has no success timestamp. */ }
      try { await privateWrite(statusPath, JSON.stringify({ ...previous, lastErrorAt: new Date().toISOString() }, null, 2) + "\n", { replace: true }); } catch { /* Preserve the original error. */ }
      throw error;
    } finally { await trashPath(staging); }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(repoRoot, "scripts/sync/replicate-backups.mjs")) {
  process.umask(0o077);
  try {
    const result = await replicate(args());
    console.log(`备份副本 SHA-256 校验完成：${result.verifiedCopies} 份。\n最新服务器备份时间：${result.latestBackupCreatedAt}\n副本检查时间：${result.lastVerifiedCopyAt}`);
  } catch (error) { reportFailure(error); }
}

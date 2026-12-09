import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { OperationError, args, assertArguments, command, outsideRepo, privateDirectory, privateWrite, repoRoot, reportFailure } from "./lib.mjs";
import { replicaArguments } from "./replicate-backups.mjs";

export const replicaLabel = "local.ophth-workbench.backup-replica";

function xml(value) {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw new OperationError("任务路径含无效字符。");
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export function launchAgent({ node, script, host, remote, destination }) {
  const parameters = [node, script, "--host", host, "--remote-directory", remote, "--destination", destination];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${replicaLabel}</string>
  <key>ProgramArguments</key><array>${parameters.map((value) => `<string>${xml(value)}</string>`).join("")}</array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>3600</integer>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>15</integer></dict>
  <key>ProcessType</key><string>Background</string>
  <key>Umask</key><integer>63</integer>
</dict></plist>
`;
}

export async function installMac(options) {
  assertArguments(options, ["host", "remote-directory", "destination"]);
  if (process.platform !== "darwin") throw new OperationError("此安装器必须在 Mac 上运行；不会修改 Linux 的服务。");
  const settings = replicaArguments(options);
  const destination = await privateDirectory(settings.destination);
  const directory = await outsideRepo(path.join(os.homedir(), "Library/LaunchAgents"));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, `${replicaLabel}.plist`);
  await privateWrite(file, launchAgent({ node: process.execPath, script: path.join(repoRoot, "scripts/sync/replicate-backups.mjs"), ...settings, destination }));
  await command("/usr/bin/plutil", ["-lint", file]);
  console.log(`Mac 定时备份副本配置已生成：${file}\n核对后按运维说明使用 launchctl bootstrap 启用；安装器未启动任务。`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(repoRoot, "scripts/sync/install-mac-backup.mjs")) {
  try { await installMac(args()); } catch (error) { reportFailure(error); }
}

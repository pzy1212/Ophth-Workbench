import { copyFile, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { args, assertArguments, command, exists, formatEnv, OperationError, outsideRepo, privateDirectory, privateWrite, readConfig, repoRoot, reportFailure } from "../sync/lib.mjs";
import { systemdQuote } from "../sync/install-services.mjs";

export function submissionUnit({ node, envFile, executablePath, tempDir }) {
  return `[Unit]
Description=Ophth Workbench private submission tracking
Requires=workbench-db.service
After=workbench-db.service network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${repoRoot.replaceAll("%", "%%")}
Environment=${systemdQuote(`PATH=${executablePath}`)}
Environment=${systemdQuote(`TMPDIR=${tempDir}`)} ${systemdQuote(`TMP=${tempDir}`)} ${systemdQuote(`TEMP=${tempDir}`)}
ExecStart=${systemdQuote(node)} ${systemdQuote(path.join(repoRoot, "scripts/submissions/worker.mjs"))} --env ${systemdQuote(envFile)}
Restart=on-failure
RestartSec=15s
TimeoutStopSec=45s
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=default.target
`;
}

export async function installSubmissions(options) {
  assertArguments(options, ["env", "output", "enable"]);
  const config = await readConfig(options.env);
  const output = await outsideRepo(options.output ?? path.join(os.homedir(), ".config/systemd/user"));
  if (options.enable && output !== await outsideRepo(path.join(os.homedir(), ".config/systemd/user"))) throw new OperationError("--enable 只适用于当前用户的 systemd 目录。");
  const file = path.join(output, "workbench-submissions.service");
  if (await exists(file) && !(await readFile(file, "utf8")).includes("Description=Ophth Workbench private submission tracking")) throw new OperationError("已有同名服务，原文件已保留。");
  const tempDir = await privateDirectory(path.join(config.values.WORKBENCH_RUNTIME_DIR, "submissions", "tmp"));
  const content = submissionUnit({ node: process.execPath, envFile: config.file, executablePath: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin", tempDir });
  await privateDirectory(output);
  if (await exists(file)) await copyFile(file, `${file}.${randomUUID()}.previous`, constants.COPYFILE_EXCL);
  await privateWrite(file, content, { replace: true });
  if (config.values.WORKBENCH_SUBMISSIONS_ENABLED !== "1") {
    await copyFile(config.file, `${config.file}.${randomUUID()}.before-submissions`, constants.COPYFILE_EXCL);
    await privateWrite(config.file, formatEnv({ ...config.values, WORKBENCH_SUBMISSIONS_ENABLED: "1" }), { replace: true });
  }
  if (options.enable) {
    const desktop = ["DISPLAY", "XAUTHORITY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR"].filter((key) => process.env[key]);
    if (desktop.length) await command("systemctl", ["--user", "import-environment", ...desktop]);
    await command("systemctl", ["--user", "daemon-reload"]);
    await command("systemctl", ["--user", "enable", "--now", "workbench-submissions.service"]);
  }
  console.log(options.enable ? "投稿检查服务已启用；请在研究项目页连接投稿账号。" : "投稿检查服务配置已生成，尚未启动。");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(repoRoot, "scripts/submissions/install.mjs")) {
  try { await installSubmissions(args()); } catch (error) { reportFailure(error); }
}

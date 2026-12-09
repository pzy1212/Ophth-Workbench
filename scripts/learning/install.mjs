import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { args, assertArguments, command, exists, formatEnv, OperationError, outsideRepo, privateDirectory, privateWrite, readConfig, repoRoot, reportFailure } from "../sync/lib.mjs";
import { systemdQuote } from "../sync/install-services.mjs";

export function learningUnits({ node, envFile, executablePath }) {
  const service = `[Unit]
Description=Ophth Workbench daily public literature learning
Requires=workbench-db.service
After=workbench-db.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=${repoRoot.replaceAll("%", "%%")}
Environment=${systemdQuote(`PATH=${executablePath}`)}
ExecStart=${systemdQuote(node)} ${systemdQuote(path.join(repoRoot, "scripts/learning/worker.mjs"))} --env ${systemdQuote(envFile)}
TimeoutStartSec=100min
UMask=0077
NoNewPrivileges=true
`;
  const timer = `[Unit]
Description=Daily Case and Learn at 07:00 Asia/Shanghai

[Timer]
OnCalendar=*-*-* 07:00:00 Asia/Shanghai
OnCalendar=*-*-* 09,12,18:00:00 Asia/Shanghai
Persistent=true
RandomizedDelaySec=2min
AccuracySec=1s
Unit=workbench-learning.service

[Install]
WantedBy=timers.target
`;
  return { "workbench-learning.service": service, "workbench-learning.timer": timer };
}

export async function installLearning(options) {
  assertArguments(options, ["env", "output", "enable"]);
  const config = await readConfig(options.env);
  const output = await outsideRepo(options.output ?? path.join(os.homedir(), ".config/systemd/user"));
  const expected = await outsideRepo(path.join(os.homedir(), ".config/systemd/user"));
  if (options.enable && output !== expected) throw new OperationError("--enable 只适用于当前用户的 systemd 目录。");
  const codexHome = config.values.WORKBENCH_CODEX_HOME ?? path.join(os.homedir(), ".codex");
  try { await access(path.join(codexHome, "auth.json"), constants.R_OK); }
  catch { throw new OperationError("未找到当前 Codex 登录，请先运行 codex login。"); }
  const units = learningUnits({ node: process.execPath, envFile: config.file, executablePath: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin" });
  for (const name of Object.keys(units)) {
    const file = path.join(output, name);
    if (await exists(file) && !(await readFile(file, "utf8")).includes(name.endsWith(".timer") ? "Description=Daily Case and Learn at" : "Description=Ophth Workbench daily public literature learning")) {
      throw new OperationError("发现同名的非工作台服务文件，已保留原文件。");
    }
  }
  await privateDirectory(output);
  for (const [name, content] of Object.entries(units)) await privateWrite(path.join(output, name), content, { replace: true });
  await privateWrite(config.file, formatEnv({ ...config.values, WORKBENCH_LEARNING_ENABLED: "1", WORKBENCH_CODEX_HOME: codexHome }), { replace: true });
  if (options.enable) {
    await command("systemctl", ["--user", "daemon-reload"]);
    await command("systemctl", ["--user", "enable", "--now", "workbench-learning.timer"]);
  }
  console.log(options.enable ? "每日 Case / Learn 已启用：北京时间 07:00；未完成时于 09:00、12:00、18:00 补跑，约延后 2 分钟；离线后开机补跑当日。" : "每日任务配置已更新；本次安装未启动或重启定时器。既有运行状态保留。");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(repoRoot, "scripts/learning/install.mjs")) {
  try { await installLearning(args()); } catch (error) { reportFailure(error); }
}

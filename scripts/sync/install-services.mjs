import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { OperationError, args, assertArguments, command, exists, outsideRepo, privateDirectory, privateWrite, readConfig, repoRoot, reportFailure } from "./lib.mjs";

export function systemdQuote(value) {
  if (/[\n\r\0]/.test(value)) throw new OperationError("systemd 路径包含无效字符。");
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")}"`;
}

async function executable(name) {
  for (const directory of (process.env.PATH ?? "").split(path.delimiter)) {
    const candidate = path.join(directory, name);
    try { await access(candidate, constants.X_OK); return candidate; } catch { /* Continue through PATH. */ }
  }
  throw new OperationError(`未找到 ${name} 可执行文件。`);
}

export async function install(options) {
  assertArguments(options, ["env", "output", "enable"]);
  const config = await readConfig(options.env);
  if (config.values.WORKBENCH_PG_MODE !== "docker") throw new OperationError("自动服务配置需要 Docker 模式。");
  const output = await outsideRepo(options.output ?? path.join(os.homedir(), ".config/systemd/user"));
  const names = ["workbench-db.service", "workbench-web.service", "workbench-backup.service", "workbench-backup.timer"];
  for (const name of names) if (await exists(path.join(output, name))) throw new OperationError("服务文件已存在；请先保留并人工检查现有配置，安装器不会覆盖。");
  const pnpm = await executable("pnpm");
  const values = { REPO: repoRoot, PATH: `PATH=${process.env.PATH}`, NODE: process.execPath, DATABASE: path.join(repoRoot, "scripts/sync/database.mjs"), START: path.join(repoRoot, "scripts/sync/start.mjs"), BACKUP: path.join(repoRoot, "scripts/sync/backup.mjs"), ENV: config.file, PNPM: pnpm };
  const generated = [];
  for (const name of names) {
    let text = await readFile(path.join(repoRoot, "services/sync/systemd", name + (name.endsWith(".timer") ? "" : ".in")), "utf8");
    text = text.replace(/@([A-Z]+)@/g, (_, key) => key === "REPO" ? values[key].replaceAll("%", "%%") : systemdQuote(values[key]));
    generated.push([name, text]);
  }
  await privateDirectory(output);
  for (const [name, text] of generated) await privateWrite(path.join(output, name), text);
  if (options.enable) {
    const expected = await outsideRepo(path.join(os.homedir(), ".config/systemd/user"));
    if (output !== expected) throw new OperationError("--enable 只能用于当前用户的默认 systemd 目录；已生成文件但未启动服务。");
    await command("systemctl", ["--user", "daemon-reload"]);
    await command("systemctl", ["--user", "enable", "--now", "workbench-web.service", "workbench-backup.timer"]);
  }
  console.log(`服务文件已生成：${output}${options.enable ? "\n本机 Web 服务和每日备份定时器已启用。" : "\n尚未启动；检查文件后按部署说明启用。"}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(repoRoot, "scripts/sync/install-services.mjs")) {
  try { await install(args()); } catch (error) { reportFailure(error); }
}

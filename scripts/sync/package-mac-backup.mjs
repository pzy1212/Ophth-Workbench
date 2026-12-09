import { chmod, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { OperationError, args, assertArguments, repoRoot, reportFailure } from "./lib.mjs";

try {
  const options = args();
  assertArguments(options, ["output"]);
  if (typeof options.output !== "string" || !path.isAbsolute(options.output) || /[\n\r\0]/.test(options.output)) throw new OperationError("请提供全新安装包目录的绝对路径：--output /绝对路径/mac-backup。");
  const output = path.resolve(options.output);
  // Create an isolated code-only bundle. Never copy runtime data or credentials.
  await mkdir(output);
  await mkdir(path.join(output, "scripts/sync"), { recursive: true });
  for (const name of ["lib.mjs", "backup-lib.mjs", "replicate-backups.mjs", "install-mac-backup.mjs"]) await copyFile(path.join(repoRoot, "scripts/sync", name), path.join(output, "scripts/sync", name));
  await copyFile(path.join(repoRoot, "scripts/sync/mac-install.command"), path.join(output, "install.command"));
  await chmod(path.join(output, "install.command"), 0o755);
  await writeFile(path.join(output, "README.md"), await readFile(path.join(repoRoot, "docs/MAC_BACKUP_QUICKSTART.md")));
  console.log(`Mac 最小备份安装包已生成：${output}\n包含 4 个独立 Node.js 脚本、双击安装入口和说明，无凭据、数据或 npm 依赖。`);
} catch (error) { reportFailure(error); }

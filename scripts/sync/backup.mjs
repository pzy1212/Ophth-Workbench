import { args, assertArguments, readConfig, reportFailure, withLock } from "./lib.mjs";
import { backup } from "./backup-lib.mjs";

try {
  const options = args();
  assertArguments(options, ["env"]);
  const config = await readConfig(options.env);
  const result = await withLock(config, () => backup(config));
  console.log(`备份与隔离恢复校验完成：${result.manifestPath}`);
} catch (error) { reportFailure(error); }

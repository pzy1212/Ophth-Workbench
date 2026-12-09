import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { OperationError, args, assertArguments, client, command, databaseName, inspectDatabase, privateWrite, readConfig, reportFailure, withLock } from "./lib.mjs";

try {
  const options = args();
  assertArguments(options, ["env", "pending", "confirm"]);
  if (options.confirm !== "activate-restored-database") throw new OperationError("切换需要 --confirm activate-restored-database；服务将短暂停止，原配置将保留用于回滚。");
  const current = await readConfig(options.env);
  const pending = await readConfig(options.pending);
  if (pending.values.WORKBENCH_RESTORE_PARENT_ENV !== current.file || pending.values.WORKBENCH_RUNTIME_DIR !== current.values.WORKBENCH_RUNTIME_DIR || !/^workbench_restore_[a-f0-9]{32}$/.test(databaseName(pending))) throw new OperationError("待激活配置不属于当前运行环境。");
  let rollback;
  await withLock(current, async () => {
    const connection = await client(pending);
    try { await inspectDatabase(connection); } finally { await connection.end(); }
    rollback = path.join(current.values.WORKBENCH_RUNTIME_DIR, `rollback-${randomUUID()}.env`);
    const original = await readFile(current.file);
    await privateWrite(rollback, original);
    await command("systemctl", ["--user", "stop", "workbench-web.service"]);
    try { await privateWrite(current.file, await readFile(pending.file), { replace: true }); }
    catch (error) {
      await command("systemctl", ["--user", "start", "workbench-web.service"]);
      throw error;
    }
  });
  // Startup runs migration, which also takes the operations lock.
  try {
    await command("systemctl", ["--user", "start", "workbench-web.service"]);
    let ready = false;
    for (let attempt = 0; attempt < 60 && !ready; attempt++) {
      try {
        const response = await fetch("http://127.0.0.1:3010/api/sync/status", { signal: AbortSignal.timeout(1000) });
        ready = response.ok && (await response.json()).configured === true;
      } catch { /* Wait for the Next.js listener and migration. */ }
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (!ready) throw new OperationError("Web 服务未在等待时间内就绪。");
  }
  catch { throw new OperationError(`服务启动失败；原库仍保留，回滚配置位于 ${rollback}。请按恢复文档回滚。`); }
  console.log(`已切换到验证过的恢复数据库。\n回滚配置：${rollback}\n旧会话已失效，请重新登录；客户端会提示服务端恢复，确认后再同步。`);
} catch (error) { reportFailure(error); }

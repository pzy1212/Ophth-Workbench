import { randomUUID } from "node:crypto";
import path from "node:path";
import { OperationError, args, assertArguments, client, createDatabase, databaseUrl, dropDatabase, formatEnv, privateWrite, readConfig, migrateDatabase, reportFailure, restoreAndInspect, withLock } from "./lib.mjs";
import { backup, checkedManifest } from "./backup-lib.mjs";

try {
  const options = args();
  assertArguments(options, ["env", "manifest", "confirm"]);
  if (options.confirm !== "restore-new-database") throw new OperationError("恢复需要 --confirm restore-new-database；原数据库将保留，恢复结果另存为新数据库。");
  const config = await readConfig(options.env);
  const input = await checkedManifest(options.manifest);
  await withLock(config, async () => {
    // This copy is verified before any restore work starts and is never pruned during restore.
    const safety = await backup(config, { prune: false });
    const name = await createDatabase(config, "workbench_restore");
    let complete = false;
    try {
      const fingerprint = await restoreAndInspect(config, input.archive, name);
      if (JSON.stringify(fingerprint) !== JSON.stringify(input.manifest.fingerprint)) throw new OperationError("恢复内容未通过清单中的结构与内容校验。");
      const connection = await client(config, name);
      try {
        // Compare the untouched restored archive first, then upgrade old backup schemas.
        await migrateDatabase(connection);
        await connection.query("BEGIN");
        await connection.query("UPDATE workbench_sync_state SET server_id = gen_random_uuid() WHERE singleton = true");
        await connection.query("DELETE FROM workbench_sync_sessions");
        await connection.query("DELETE FROM workbench_sync_mutations");
        await connection.query("UPDATE workbench_backup_status SET last_success_at = NULL, last_restore_check_at = now(), last_error_at = NULL WHERE singleton = true");
        await connection.query("INSERT INTO workbench_sync_audit(action, revision) SELECT 'database_restore', revision FROM workbench_sync_state WHERE singleton = true");
        await connection.query("COMMIT");
      } finally { await connection.end(); }
      const pending = path.join(config.values.WORKBENCH_RUNTIME_DIR, `restored-${randomUUID()}.env`);
      await privateWrite(pending, formatEnv({ ...config.values, WORKBENCH_DATABASE_URL: databaseUrl(config, name), WORKBENCH_RESTORE_PARENT_ENV: config.file }));
      complete = true;
      console.log(`恢复演练完成；原库仍在运行。\n恢复前备份：${safety.manifestPath}\n待激活配置：${pending}\n显式切换：node scripts/sync/activate.mjs --env "${config.file}" --pending "${pending}" --confirm activate-restored-database`);
    } finally { if (!complete) await dropDatabase(config, name); }
  });
} catch (error) { reportFailure(error); }

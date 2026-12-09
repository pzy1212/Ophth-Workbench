import { args, assertArguments, client, readConfig, migrateDatabase, reportFailure, withLock } from "./lib.mjs";

try {
  const options = args();
  assertArguments(options, ["env"]);
  const config = await readConfig(options.env);
  await withLock(config, async () => {
    const connection = await client(config);
    try { await migrateDatabase(connection); }
    finally { await connection.end(); }
  });
  console.log("数据库迁移完成。");
} catch (error) { reportFailure(error); }

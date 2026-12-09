import { spawn } from "node:child_process";
import { args, assertArguments, createDatabase, databaseUrl, dropDatabase, OperationError, readConfig, repoRoot, reportFailure } from "../sync/lib.mjs";

// Test only: credentials remain in process memory and child environment. Every
// test receives a newly created disposable logical database, never the live one.
async function run(program, parameters, env, redact) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, parameters, { cwd: repoRoot, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (part) => { stdout += part; });
    // Raw process errors can contain connection details; they never enter output.
    child.stderr.resume();
    child.once("error", () => reject(new OperationError("无法启动投稿集成测试。")));
    child.once("close", (code) => {
      process.stdout.write(redact(stdout));
      if (code === 0) resolve(); else reject(new OperationError("投稿集成测试未通过；请查看合成测试结果。"));
    });
  });
}

try {
  const options = args();
  assertArguments(options, ["env", "pnpm"]);
  if (typeof options.env !== "string") throw new OperationError("请提供 --env 私有运行配置路径。此命令只创建独立合成测试数据库。");
  const config = await readConfig(options.env);
  let isolated;
  try {
    isolated = await createDatabase(config);
    const url = databaseUrl(config, isolated);
    const secrets = [url, config.values.WORKBENCH_DATABASE_URL, decodeURIComponent(config.database.password)].filter(Boolean);
    const redact = (value) => secrets.reduce((result, secret) => result.replaceAll(secret, "[redacted]"), value).replace(/postgres(?:ql)?:\/\/[^\s"']+/gu, "[database-redacted]");
    const env = { ...process.env, WORKBENCH_TEST_DATABASE_URL: url };
    await run(process.execPath, ["--test", "scripts/submissions/database.test.mjs"], env, redact);
    await run(typeof options.pnpm === "string" ? options.pnpm : "pnpm", ["--filter", "@ophth-workbench/web", "exec", "vitest", "run", "src/lib/server/submissions.test.ts"], env, redact);
    console.log("投稿数据库、API 与迁移回退验证通过（仅合成隔离数据库）。");
  } finally { if (isolated) await dropDatabase(config, isolated); }
} catch (error) { reportFailure(error); }

import { spawn } from "node:child_process";
import path from "node:path";
import { args, assertArguments, command, readConfig, repoRoot, reportFailure } from "./lib.mjs";
import { assertBuildReady } from "./build-ready.mjs";

try {
  const options = args();
  assertArguments(options, ["env", "pnpm"]);
  const config = await readConfig(options.env);
  await assertBuildReady(path.join(repoRoot, "apps/web/.next"));
  await command(process.execPath, [path.join(repoRoot, "scripts/sync/migrate.mjs"), "--env", config.file]);
  const child = spawn(options.pnpm || "pnpm", ["--filter", "@ophth-workbench/web", "start", "--port", "3010"], { cwd: repoRoot, env: { ...process.env, ...config.values, NODE_ENV: "production" }, stdio: "inherit" });
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  process.on("SIGINT", () => child.kill("SIGINT"));
  child.on("error", () => { console.error("Web 服务启动失败；请确认 pnpm 和生产构建可用。"); process.exitCode = 1; });
  child.on("exit", (code, signal) => { process.exitCode = signal ? 1 : code ?? 1; });
} catch (error) { reportFailure(error); }

import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { OperationError } from "./lib.mjs";

/** Copied Turbopack output may retain absolute links to a temporary build tree. */
export async function assertBuildReady(buildDirectory) {
  if (!(await readFile(path.join(buildDirectory, "BUILD_ID"), "utf8")).trim()) {
    throw new OperationError("生产构建不完整；请在正式项目目录构建后再启动。");
  }
  const dependencies = path.join(buildDirectory, "node_modules");
  let names;
  try { names = await readdir(dependencies); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const name of names) {
    const dependency = path.join(dependencies, name);
    const info = await lstat(dependency);
    if (!info.isSymbolicLink()) continue;
    try { await realpath(dependency); }
    catch {
      throw new OperationError(`生产构建依赖链接失效：${name}。请恢复它到本项目的依赖目录；不要仅复制带临时目录链接的 .next。`);
    }
  }
}

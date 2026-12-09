import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { assertBuildReady } from "./build-ready.mjs";

test("rejects a copied production build whose generated database link has disappeared", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-build-ready-"));
  await writeFile(path.join(directory, "BUILD_ID"), "synthetic-build");
  await mkdir(path.join(directory, "node_modules"));
  await symlink(path.join(directory, "missing-build", "pg"), path.join(directory, "node_modules", "pg-synthetic"));
  await assert.rejects(assertBuildReady(directory), /生产构建依赖链接失效：pg-synthetic/);
  // Synthetic fixtures remain in the registered task directory for controlled cleanup.
});

test("accepts generated database links that resolve to installed dependencies", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-build-ready-"));
  await writeFile(path.join(directory, "BUILD_ID"), "synthetic-build");
  await mkdir(path.join(directory, "node_modules"));
  await mkdir(path.join(directory, "installed-pg"));
  await symlink("../installed-pg", path.join(directory, "node_modules", "pg-synthetic"));
  await assertBuildReady(directory);
});

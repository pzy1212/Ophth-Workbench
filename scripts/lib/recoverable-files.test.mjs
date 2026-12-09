import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, rename, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { trashPath } from "./recoverable-files.mjs";

// Synthetic fixtures are retained for the caller's registered task-temp cleanup.
test("trash moves only the exact target, verifies its removal and preserves symlink destinations", async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), "workbench-trash-test-"));
  const original = path.join(base, "original.txt");
  const target = path.join(base, "name with spaces; $literal");
  const recovered = path.join(base, "recoverable-link");
  await writeFile(original, "synthetic original");
  await symlink(original, target);
  let calls = 0;
  const executeTrash = async (command, args) => {
    calls++;
    assert.equal(command, "gio");
    assert.deepEqual(args, ["trash", "--", target]);
    await rename(target, recovered);
  };
  assert.equal(await trashPath(target, { executeTrash }), true);
  assert.equal(calls, 1);
  assert.equal((await lstat(recovered)).isSymbolicLink(), true);
  assert.equal(await readFile(original, "utf8"), "synthetic original");
  assert.equal(await trashPath(target, { executeTrash }), false);
  assert.equal(calls, 1);
});

test("trash failure or an unconfirmed move never falls back to deleting content", async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), "workbench-trash-failure-"));
  const target = path.join(base, "retained");
  await mkdir(target);
  await writeFile(path.join(target, "fixture.txt"), "synthetic retained content");
  for (const executeTrash of [async () => { throw new Error("sensitive command stderr"); }, async () => {}]) {
    await assert.rejects(trashPath(target, { executeTrash }), (error) => error.code === "trash_unavailable" && !error.message.includes("sensitive"));
    assert.equal(await readFile(path.join(target, "fixture.txt"), "utf8"), "synthetic retained content");
  }
  await assert.rejects(trashPath("/", { executeTrash: async () => assert.fail("must reject root") }), { code: "trash_unavailable" });
  await assert.rejects(trashPath("relative", { executeTrash: async () => assert.fail("must reject relative paths") }), { code: "trash_unavailable" });
});

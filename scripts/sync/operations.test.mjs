import assert from "node:assert/strict";
import { copyFile, mkdtemp, mkdir, readFile, readdir, rename, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { trashPath } from "../lib/recoverable-files.mjs";
import { retentionCandidates, pruneBackups } from "./backup-lib.mjs";
import { args, command, formatEnv, outsideRepo, privateWrite, readConfig, repoRoot, sha256 } from "./lib.mjs";
import { systemdQuote } from "./install-services.mjs";
import { replicate, replicaArguments } from "./replicate-backups.mjs";
import { launchAgent } from "./install-mac-backup.mjs";

test("runtime paths reject repository and symlink traversal", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-path-test-"));
  try {
    await assert.rejects(outsideRepo(path.join(repoRoot, "runtime")), /仓库/);
    await symlink(repoRoot, path.join(directory, "repo-link"));
    await assert.rejects(outsideRepo(path.join(directory, "repo-link", "future", "data")), /仓库/);
    assert.equal(await outsideRepo(path.join(directory, "good")), path.join(directory, "good"));
    await assert.rejects(outsideRepo("relative/data"), /绝对/);
  } finally { await trashPath(directory); }
});

test("private writes refuse overwrite and preserve original bytes", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-write-test-"));
  try {
    const file = path.join(directory, "secret.env");
    await privateWrite(file, "original");
    await assert.rejects(privateWrite(file, "replacement"), { code: "EEXIST" });
    assert.equal(await readFile(file, "utf8"), "original");
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    await privateWrite(file, "replacement", { replace: true });
    assert.equal(await readFile(file, "utf8"), "replacement");
  } finally { await trashPath(directory); }
});

test("retention keeps at least 14 days and the latest 30 copies", () => {
  const now = Date.parse("2026-09-16T10:00:00Z");
  const day = 86_400_000;
  const entries = Array.from({ length: 45 }, (_, i) => ({ createdAt: new Date(now - i * day).toISOString(), id: i }));
  assert.deepEqual(retentionCandidates(entries, now).map((row) => row.id), Array.from({ length: 15 }, (_, i) => i + 30));
  const hourly = Array.from({ length: 80 }, (_, i) => ({ createdAt: new Date(now - i * 3_600_000).toISOString() }));
  assert.equal(retentionCandidates(hourly, now).length, 0);
  assert.equal(retentionCandidates([{ createdAt: "invalid" }], now).length, 0);
});

test("retention preserves unknown and incomplete files", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-prune-test-"));
  try {
    await writeFile(path.join(directory, "precious.txt"), "keep");
    await writeFile(path.join(directory, "workbench-20200101T000000Z-abcd.manifest.json"), "invalid JSON");
    await pruneBackups(directory);
    assert.equal(await readFile(path.join(directory, "precious.txt"), "utf8"), "keep");
  } finally { await trashPath(directory); }
});

test("retention moves only expired verified pairs recoverably and stops on a failed move", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-prune-recoverable-test-"));
  const recovered = path.join(directory, "recovered");
  await mkdir(recovered);
  const manifests = [];
  for (let index = 0; index < 32; index += 1) {
    const createdAt = new Date(Date.now() - (index + 20) * 86_400_000).toISOString();
    const base = `workbench-${createdAt.replaceAll(":", "").replace(/\.\d+Z$/, "Z")}-${index.toString(16)}`;
    const manifestPath = path.join(directory, `${base}.manifest.json`);
    const archive = path.join(directory, `${base}.dump`);
    await writeFile(archive, `synthetic backup ${index}`);
    await writeFile(manifestPath, JSON.stringify({ format: "ophth-workbench-pg-dump-v1", file: `${base}.dump`, createdAt, verifiedAt: createdAt }));
    manifests.push({ manifestPath, archive });
  }
  const unknown = path.join(directory, "unknown.partial");
  await writeFile(unknown, "preserve incomplete backup");
  const moves = [];
  const moveToTrash = async (target) => {
    moves.push(target);
    await rename(target, path.join(recovered, path.basename(target)));
  };
  await assert.rejects(pruneBackups(directory, { moveToTrash: async () => { throw new Error("trash unavailable"); } }), /trash unavailable/);
  assert.equal(await readFile(manifests[31].archive, "utf8"), "synthetic backup 31");
  await pruneBackups(directory, { moveToTrash });
  assert.deepEqual(moves, manifests.slice(30).flatMap(({ archive, manifestPath }) => [archive, manifestPath]));
  assert.equal(await readFile(path.join(recovered, path.basename(manifests[31].archive)), "utf8"), "synthetic backup 31");
  assert.equal(await readFile(manifests[29].archive, "utf8"), "synthetic backup 29");
  assert.equal(await readFile(unknown, "utf8"), "preserve incomplete backup");
  // Preserve the recoverable-move fixture in task temp for inspection.
});

test("configuration has private permissions and emits paths without credentials", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-config-test-"));
  try {
    const runtime = path.join(directory, "runtime space");
    const command = [path.join(repoRoot, "scripts/sync/configure.mjs"), "--runtime", runtime, "--origin", "http://127.0.0.1:3010"];
    const result = spawnSync(process.execPath, command, { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const config = await readConfig(path.join(runtime, "workbench.env"));
    const credentials = JSON.parse(await readFile(path.join(runtime, "credentials.json"), "utf8"));
    assert.ok(credentials.loginPassword.length >= 32);
    assert.ok(!result.stdout.includes(credentials.loginPassword));
    assert.ok(!result.stdout.includes(config.database.password));
    assert.equal((await stat(runtime)).mode & 0o777, 0o700);
    assert.equal((await stat(path.join(runtime, "credentials.json"))).mode & 0o777, 0o600);
    assert.match(config.values.WORKBENCH_PASSWORD_HASH, /^scrypt:[0-9a-f]{64}:[0-9a-f]{128}$/);
    const repeated = spawnSync(process.execPath, command, { encoding: "utf8" });
    assert.equal(repeated.status, 1);
    assert.equal(JSON.parse(await readFile(path.join(runtime, "credentials.json"), "utf8")).loginPassword, credentials.loginPassword);
  } finally { await trashPath(directory); }
});

test("config serialization and unit paths preserve spaces and reject newline injection", () => {
  assert.equal(systemdQuote('/a path/"unit"%n'), '"/a path/\\"unit\\"%%n"');
  assert.throws(() => systemdQuote("/tmp\nExecStart=bad"), /无效/);
  assert.throws(() => formatEnv({ KEY: "value\nOTHER=bad" }), /无效/);
  assert.deepEqual(args(["--env", "/tmp/runtime space/env", "--enable"]), { env: "/tmp/runtime space/env", enable: true });
  assert.throws(() => args(["--env", "a", "--env", "b"]), /重复/);
});

test("backup replica rejects remote shell syntax and launch agent keeps arguments literal", () => {
  const settings = { host: "workbench-linux", "remote-directory": "/home/linux-user/.local/share/ophth-workbench/backups", destination: "/tmp/backup copy" };
  assert.equal(replicaArguments(settings).host, "workbench-linux");
  for (const host of ["-oProxyCommand=bad", "user@host", "host;echo bad", "host\n"]) assert.throws(() => replicaArguments({ ...settings, host }), /SSH/);
  for (const remote of ["/", "/home/../etc", "/tmp/$(bad)", "/tmp/a b", "/tmp\n"]) assert.throws(() => replicaArguments({ ...settings, "remote-directory": remote }), /绝对路径/);
  const plist = launchAgent({ node: "/opt/node", script: "/Users/developer/Ophth Workbench/scripts/sync/replicate-backups.mjs", host: "workbench-linux", remote: "/backups", destination: "/Users/developer/Archive & Backup" });
  assert.ok(plist.includes("<string>/Users/developer/Archive &amp; Backup</string>"));
  assert.ok(plist.includes("<key>StartInterval</key><integer>3600</integer>"));
  assert.ok(!plist.includes("--delete"));
});

async function replicaFixture(directory) {
  const source = path.join(directory, "source");
  await mkdir(source, { mode: 0o700 });
  const base = "workbench-2026-09-21T030000Z-abcd";
  const dump = path.join(source, `${base}.dump`);
  await writeFile(dump, "synthetic backup bytes for replica integrity checks", { mode: 0o600 });
  const manifest = { format: "ophth-workbench-pg-dump-v1", file: `${base}.dump`, createdAt: "2026-09-21T03:00:00Z", verifiedAt: "2026-09-21T03:01:00Z", bytes: (await stat(dump)).size, sha256: await sha256(dump), fingerprint: {} };
  await writeFile(path.join(source, `${base}.manifest.json`), JSON.stringify(manifest), { mode: 0o600 });
  return { source, dump, base };
}

test("replica verifies copies, skips active or partial files, and retains earlier local backups", async (t) => {
  if (spawnSync("rsync", ["--version"], { stdio: "ignore" }).status !== 0) return t.skip("rsync is not installed");
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-replica-test-"));
  try {
    const { source, base } = await replicaFixture(directory);
    await writeFile(path.join(source, "workbench.env"), "not transferable");
    await writeFile(path.join(source, `${base}.dump.partial`), "in progress");
    const destination = path.join(directory, "destination with space");
    const options = { host: "workbench-linux", "remote-directory": "/backups", destination };
    const localTransfer = async (program, parameters) => {
      assert.equal(program, "rsync");
      assert.ok(parameters.includes("--exclude=*"));
      assert.ok(!parameters.includes("--delete"));
      await command(program, parameters.map((parameter) => parameter === "workbench-linux:/backups/" ? `${source}/` : parameter));
    };
    const first = await replicate(options, { run: localTransfer });
    assert.equal(first.verifiedCopies, 1);
    assert.equal(first.latestBackupCreatedAt, "2026-09-21T03:00:00Z");
    assert.deepEqual((await readdir(destination)).sort(), ["replica-status.json", `${base}.dump`, `${base}.manifest.json`].sort());
    assert.equal((await stat(path.join(destination, `${base}.dump`))).mode & 0o777, 0o600);
    await writeFile(path.join(destination, "older-backup.keep"), "retain", { mode: 0o600 });
    await replicate(options, { run: localTransfer });
    assert.equal(await readFile(path.join(destination, "older-backup.keep"), "utf8"), "retain");
    assert.equal((await readdir(destination)).filter((name) => name.startsWith(".incoming-")).length, 0);
  } finally { await trashPath(directory); }
});

test("replica rejects corrupted transfers and preserves earlier success and files", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "workbench-replica-corrupt-test-"));
  try {
    const { source, dump, base } = await replicaFixture(directory);
    const destination = path.join(directory, "destination");
    const options = { host: "workbench-linux", "remote-directory": "/backups", destination };
    const receive = async (_program, parameters) => {
      const staging = parameters.at(-1);
      for (const name of await readdir(source)) await copyFile(path.join(source, name), path.join(staging, name));
    };
    const success = await replicate(options, { run: receive });
    const original = await readFile(path.join(destination, `${base}.dump`));
    await writeFile(dump, "corrupted", { mode: 0o600 });
    await assert.rejects(replicate(options, { run: receive }), /SHA-256/);
    const status = JSON.parse(await readFile(path.join(destination, "replica-status.json"), "utf8"));
    assert.equal(status.lastVerifiedCopyAt, success.lastVerifiedCopyAt);
    assert.ok(status.lastErrorAt);
    assert.deepEqual(await readFile(path.join(destination, `${base}.dump`)), original);
    assert.ok(!(await readdir(destination)).some((name) => name.startsWith(".incoming-")));
    await writeFile(dump, original);
    await writeFile(path.join(destination, `${base}.dump`), "preserve unexpected local bytes");
    await assert.rejects(replicate(options, { run: receive }), /不覆盖/);
    assert.equal(await readFile(path.join(destination, `${base}.dump`), "utf8"), "preserve unexpected local bytes");
  } finally { await trashPath(directory); }
});

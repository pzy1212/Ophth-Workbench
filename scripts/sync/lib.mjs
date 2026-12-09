import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, chmod, lstat, mkdir, open, readFile, readdir, realpath, rename } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { trashPath } from "../lib/recoverable-files.mjs";

export class OperationError extends Error { constructor(message) { super(message); this.safeForDisplay = true; } }

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const composeFile = path.join(repoRoot, "services/sync/compose.yaml");
export const requiredTables = ["workbench_sync_state", "workbench_backup_status", "workbench_sync_versions", "workbench_sync_mutations", "workbench_sync_sessions", "workbench_sync_audit"];

export function args(argv = process.argv.slice(2)) {
  const parsed = {};
  for (let i = 0; i < argv.length; i++) {
    if (!/^--[a-z-]+$/.test(argv[i])) throw new OperationError("参数必须使用 --名称 值。");
    const key = argv[i].slice(2);
    if (Object.hasOwn(parsed, key)) throw new OperationError(`重复参数：${key}`);
    parsed[key] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  return parsed;
}

export function assertArguments(options, allowed) {
  for (const key of Object.keys(options)) if (!allowed.includes(key)) throw new OperationError(`未知参数：${key}`);
}

async function canonicalDestination(input) {
  const absolute = path.resolve(input);
  try { return await realpath(absolute); } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const parent = path.dirname(absolute);
    if (parent === absolute) throw error;
    return path.join(await canonicalDestination(parent), path.basename(absolute));
  }
}

export async function outsideRepo(input) {
  if (typeof input !== "string" || !path.isAbsolute(input) || /[\n\r\0]/.test(input)) throw new OperationError("运行路径必须是仓库外的绝对路径。");
  const resolved = await canonicalDestination(input);
  const repo = await realpath(repoRoot);
  if (resolved === repo || resolved.startsWith(`${repo}${path.sep}`)) throw new OperationError("运行数据、配置和备份不得放在仓库中。");
  return resolved;
}

export async function checkPrivateDirectory(input) {
  const target = await outsideRepo(input);
  const stat = await lstat(target);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0) throw new OperationError("运行目录和备份目录必须是权限 0700 的目录。");
  return target;
}

export async function privateDirectory(input) {
  const target = await outsideRepo(input);
  await mkdir(target, { recursive: true, mode: 0o700 });
  await chmod(target, 0o700);
  return target;
}

export async function privateWrite(file, content, { replace = false } = {}) {
  const destination = await outsideRepo(file);
  const temp = `${destination}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temp, "wx", 0o600);
    try { await handle.writeFile(content); await handle.sync(); } finally { await handle.close(); }
    if (!replace) {
      // Hard-link creation is atomic and refuses an existing destination.
      const { link } = await import("node:fs/promises");
      await link(temp, destination);
    } else {
      await rename(temp, destination);
    }
    const directory = await open(path.dirname(destination), "r");
    try { await directory.sync(); } finally { await directory.close(); }
  } finally { await trashPath(temp); }
}

export function formatEnv(values) {
  return Object.entries(values).map(([key, value]) => {
    if (!/^[A-Z][A-Z0-9_]*$/.test(key) || /[\n\r\0]/.test(String(value))) throw new OperationError("配置字段无效。");
    return `${key}=${JSON.stringify(String(value))}`;
  }).join("\n") + "\n";
}

export async function readConfig(envFile) {
  const file = await outsideRepo(envFile);
  const stat = await lstat(file);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw new OperationError("配置必须是权限 0600 的普通文件。");
  const { parseEnv } = await import("node:util");
  const values = parseEnv(await readFile(file, "utf8"));
  if (values.WORKBENCH_SYNC_ENABLED !== "1") throw new OperationError("配置未启用同步。");
  await checkPrivateDirectory(values.WORKBENCH_RUNTIME_DIR);
  await checkPrivateDirectory(values.WORKBENCH_BACKUP_DIR);
  const database = new URL(values.WORKBENCH_DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(database.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(database.hostname)) throw new OperationError("数据库必须使用本机回环地址。");
  if (!/^scrypt:[0-9a-f]{32,}:[0-9a-f]{128}$/.test(values.WORKBENCH_PASSWORD_HASH ?? "")) throw new OperationError("登录密码散列配置无效。");
  return { file, values, database };
}

export function databaseUrl(config, databaseName) {
  const url = new URL(config.values.WORKBENCH_DATABASE_URL);
  if (databaseName) url.pathname = `/${databaseName}`;
  return url.toString();
}

export function databaseName(config) { return decodeURIComponent(config.database.pathname.slice(1)); }
export function quoteIdentifier(value) { return `"${value.replaceAll('"', '""')}"`; }

/** Run every checked-in migration in order, including upgrades after restoring old archives. */
export async function migrateDatabase(connection) {
  const directory = path.join(repoRoot, "services/sync/migrations");
  const files = (await readdir(directory)).filter((name) => /^\d{3}\.sql$/.test(name)).sort();
  if (!files.length) throw new OperationError("未找到数据库迁移文件。");
  for (const file of files) await connection.query(await readFile(path.join(directory, file), "utf8"));
}

export async function client(config, name) {
  const require = createRequire(path.join(repoRoot, "apps/web/package.json"));
  const { Client } = require("pg");
  const result = new Client({ connectionString: databaseUrl(config, name), application_name: "workbench-operations", connectionTimeoutMillis: 10_000 });
  await result.connect();
  return result;
}

export async function command(program, parameters, { env = process.env, stdoutFile, stdinFile, cwd = repoRoot } = {}) {
  const { open } = await import("node:fs/promises");
  let output; let input;
  try {
    if (stdoutFile) output = await open(stdoutFile, "wx", 0o600);
    if (stdinFile) input = await open(stdinFile, "r");
    await new Promise((resolve, reject) => {
      const child = spawn(program, parameters, { env, cwd, stdio: [input?.fd ?? "ignore", output?.fd ?? "ignore", "pipe"] });
      // Process errors can contain connection strings or clinical values. Do not print stderr.
      child.stderr.resume();
      child.once("error", () => reject(new OperationError(`无法执行 ${path.basename(program)}；请检查安装与权限。`)));
      child.once("close", (code) => code === 0 ? resolve() : reject(new OperationError(`${path.basename(program)} 执行失败（退出码 ${code}）；未输出可能含敏感内容的进程日志。`)));
    });
    if (output) await output.sync();
  } finally { await output?.close(); await input?.close(); }
}

export async function postgresTool(config, program, parameters, options = {}) {
  const target = options.database ?? databaseName(config);
  if (config.values.WORKBENCH_PG_MODE === "native") {
    const env = { ...process.env, PGHOST: config.database.hostname, PGPORT: config.database.port || "5432", PGUSER: decodeURIComponent(config.database.username), PGPASSWORD: decodeURIComponent(config.database.password), PGDATABASE: target, PGAPPNAME: "workbench-operations" };
    const binary = config.values.WORKBENCH_PG_BIN_DIR ? path.join(config.values.WORKBENCH_PG_BIN_DIR, program) : program;
    await command(binary, ["--dbname", target, ...parameters], { ...options, env });
  } else {
    await command("docker", ["compose", "--env-file", config.file, "-f", composeFile, "exec", "-T", "db", program, "--username", decodeURIComponent(config.database.username), "--dbname", target, ...parameters], options);
  }
}

export async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export async function inspectDatabase(connection) {
  const tables = (await connection.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")).rows.map((row) => row.tablename);
  for (const table of requiredTables) if (!tables.includes(table)) throw new OperationError("备份缺少工作台必需的数据表。");
  const state = await connection.query("SELECT revision, snapshot, server_id FROM workbench_sync_state WHERE singleton = true");
  const stateCount = await connection.query("SELECT count(*) AS count FROM workbench_sync_state");
  const backupCount = await connection.query("SELECT count(*) AS count FROM workbench_backup_status");
  if (state.rows.length !== 1 || stateCount.rows[0].count !== "1" || backupCount.rows[0].count !== "1" || Number(state.rows[0].revision) < 0) throw new OperationError("工作台元数据无效。");
  const snapshot = state.rows[0].snapshot;
  if (snapshot !== null && (typeof snapshot !== "object" || Array.isArray(snapshot))) throw new OperationError("工作台快照无效。");
  const fingerprints = {};
  for (const table of tables) {
    const result = await connection.query(`SELECT count(*)::text AS count, md5(COALESCE(string_agg(row_hash, E'\\n' ORDER BY row_hash), '')) AS hash FROM (SELECT md5(row_to_json(t)::text) AS row_hash FROM public.${quoteIdentifier(table)} t) rows`);
    fingerprints[table] = result.rows[0];
  }
  const structure = (await connection.query("SELECT table_name,column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")).rows;
  const constraints = (await connection.query("SELECT c.relname, con.conname, pg_get_constraintdef(con.oid) AS definition FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' ORDER BY c.relname,con.conname")).rows;
  const indexes = (await connection.query("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname")).rows;
  // Sequence counters are not MVCC snapshots and can advance during pg_dump; compare their definitions.
  const sequences = (await connection.query("SELECT sequencename,start_value::text,min_value::text,max_value::text,increment_by::text,cycle,cache_size::text FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename")).rows;
  return { tables: fingerprints, structure, constraints, indexes, sequences };
}

export async function createDatabase(config, prefix = "workbench_verify") {
  const name = `${prefix}_${randomUUID().replaceAll("-", "")}`;
  const admin = await client(config, "postgres");
  try { await admin.query(`CREATE DATABASE ${quoteIdentifier(name)} TEMPLATE template0`); } finally { await admin.end(); }
  return name;
}

export async function dropDatabase(config, name) {
  if (!/^workbench_(verify|restore)_[a-f0-9]{32}$/.test(name) || name === databaseName(config)) throw new OperationError("拒绝删除非隔离数据库。");
  const admin = await client(config, "postgres");
  try { await admin.query(`DROP DATABASE ${quoteIdentifier(name)}`); } finally { await admin.end(); }
}

export async function restoreAndInspect(config, archive, name) {
  await postgresTool(config, "pg_restore", ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges"], { database: name, stdinFile: archive });
  const connection = await client(config, name);
  try {
    const inspection = await inspectDatabase(connection);
    const auditSequence = (await connection.query("SELECT n.nspname AS schema, c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=pg_get_serial_sequence('workbench_sync_audit','id')::regclass")).rows[0];
    if (!auditSequence) throw new OperationError("审计流水号生成器缺失。");
    const counter = (await connection.query(`SELECT last_value::text,is_called FROM ${quoteIdentifier(auditSequence.schema)}.${quoteIdentifier(auditSequence.name)}`)).rows[0];
    const maximum = (await connection.query("SELECT max(id)::text AS maximum FROM workbench_sync_audit")).rows[0].maximum;
    if (maximum !== null && (BigInt(counter.last_value) < BigInt(maximum) || (!counter.is_called && BigInt(counter.last_value) <= BigInt(maximum)))) throw new OperationError("恢复后的审计流水号可能冲突，拒绝激活。");
    return inspection;
  } finally { await connection.end(); }
}

export async function withLock(config, operation) {
  const lock = path.join(config.values.WORKBENCH_RUNTIME_DIR, ".operations.lock");
  try { await mkdir(lock, { mode: 0o700 }); } catch (error) {
    if (error.code === "EEXIST") throw new OperationError("另一个维护操作正在运行；若上次进程意外退出，请先确认没有维护进程再移除 .operations.lock。");
    throw error;
  }
  try { return await operation(); } finally { await trashPath(lock); }
}

export function reportFailure(error) {
  // Only our deliberately content-free errors can be shown. PostgreSQL diagnostics may echo values.
  const known = error instanceof OperationError ? error.message : "操作失败；请检查服务状态、配置路径与文件权限。";
  console.error(known);
  process.exitCode = 1;
}

export async function exists(file) { try { await access(file); return true; } catch { return false; } }

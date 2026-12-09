import { randomBytes, scryptSync } from "node:crypto";
import path from "node:path";
import { OperationError, args, assertArguments, exists, formatEnv, outsideRepo, privateDirectory, privateWrite, reportFailure } from "./lib.mjs";

try {
  const options = args();
  assertArguments(options, ["runtime", "origin", "pg-port", "pg-mode", "pg-bin-dir", "project"]);
  if (typeof options.runtime !== "string" || typeof options.origin !== "string") throw new OperationError("用法：node scripts/sync/configure.mjs --runtime /仓库外/目录 --origin http://127.0.0.1:3010[,https://设备.tailnet.ts.net]");
  const origins = options.origin.split(",").map((origin) => {
    const url = new URL(origin);
    if (url.origin !== origin || (!((url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname)) || (url.protocol === "https:" && url.hostname.endsWith(".ts.net"))))) throw new OperationError("来源必须是本机 HTTP 或 Tailscale HTTPS 的完整 origin（不带路径）。");
    return origin;
  });
  const port = Number(options["pg-port"] ?? 15432);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new OperationError("数据库端口必须介于 1024 和 65535。");
  const mode = options["pg-mode"] ?? "docker";
  if (!["docker", "native"].includes(mode)) throw new OperationError("pg-mode 必须是 docker 或 native。");
  const project = options.project ?? "ophth-workbench";
  if (!/^[a-z][a-z0-9-]{0,50}$/.test(project)) throw new OperationError("Compose 项目名必须是小写字母开头的字母数字连字符名称。");
  const runtime = await outsideRepo(options.runtime);
  if (await exists(runtime)) throw new OperationError("运行目录已经存在；为保护已有配置和数据，请选择新目录。");
  await privateDirectory(runtime);
  const backup = await privateDirectory(path.join(runtime, "backups"));
  await privateDirectory(path.join(runtime, "postgres"));
  const loginPassword = randomBytes(24).toString("base64url");
  const postgresPassword = randomBytes(32).toString("base64url");
  const salt = randomBytes(32).toString("hex");
  const hash = scryptSync(loginPassword, Buffer.from(salt, "hex"), 64).toString("hex");
  const values = {
    WORKBENCH_SYNC_ENABLED: "1", WORKBENCH_RUNTIME_DIR: runtime, WORKBENCH_BACKUP_DIR: backup,
    WORKBENCH_DATABASE_URL: `postgresql://workbench:${postgresPassword}@127.0.0.1:${port}/workbench`,
    WORKBENCH_ALLOWED_ORIGINS: [...new Set(origins)].join(","), WORKBENCH_PASSWORD_HASH: `scrypt:${salt}:${hash}`,
    WORKBENCH_PG_MODE: mode, WORKBENCH_PG_PORT: String(port), WORKBENCH_COMPOSE_PROJECT: project, POSTGRES_DB: "workbench", POSTGRES_USER: "workbench", POSTGRES_PASSWORD: postgresPassword,
    ...(options["pg-bin-dir"] ? { WORKBENCH_PG_BIN_DIR: path.resolve(options["pg-bin-dir"]) } : {}),
  };
  const envFile = path.join(runtime, "workbench.env");
  const credentialFile = path.join(runtime, "credentials.json");
  await privateWrite(envFile, formatEnv(values));
  await privateWrite(credentialFile, JSON.stringify({ loginPassword, generatedAt: new Date().toISOString(), note: "本机保管；不要上传或提交到 Git。数据库密码存放在同目录 workbench.env。" }, null, 2) + "\n");
  console.log(`配置已生成：${envFile}\n登录凭据文件：${credentialFile}\n密码未输出到终端。下一步按 docs/SYNC_OPERATIONS.md 启动数据库。`);
} catch (error) { reportFailure(error); }

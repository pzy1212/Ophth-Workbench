import { OperationError, args, assertArguments, command, composeFile, readConfig, reportFailure } from "./lib.mjs";

try {
  const options = args();
  assertArguments(options, ["env", "action"]);
  const config = await readConfig(options.env);
  if (config.values.WORKBENCH_PG_MODE !== "docker") throw new OperationError("此命令用于 Docker 数据库；native 模式请使用本机数据库服务。");
  if (!["up", "stop"].includes(options.action)) throw new OperationError("action 必须为 up 或 stop。");
  await command("docker", ["compose", "--env-file", config.file, "-f", composeFile, ...(options.action === "up" ? ["up", "-d", "--wait", "--wait-timeout", "90"] : ["stop"])]);
  console.log(options.action === "up" ? "本机数据库已启动并通过就绪检查。" : "本机数据库已停止；数据目录保留。");
} catch (error) { reportFailure(error); }

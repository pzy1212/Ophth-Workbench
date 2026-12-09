import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { args, assertArguments, client, readConfig, repoRoot } from "../sync/lib.mjs";
import * as database from "./database.mjs";
import { createRemoteLogin, listenForRemoteLogin } from "./remote-login.mjs";

const LOCK_KEYS = [1869637740, 1937072749];

/** Browser failures never replace the last successful manuscript observation. */
export async function processJob({ db, reader, job, operations = database, now = () => new Date() }) {
  const targets = job.action === "discover" ? [] : await operations.listEnabledTargets(db, job.provider);
  const providerInfo = (await operations.getProvider?.(db, job.provider)) ?? job.provider;
  let result;
  try {
    if (job.action === "discover") {
      result = await reader.discover(providerInfo);
    } else if (job.action === "connect") {
      result = await reader.connect(providerInfo, targets);
      if (result.connectionState === "connected") {
        result = targets.length ? await reader.refresh(providerInfo, targets) : await reader.discover(providerInfo);
      }
    } else {
      result = await reader.refresh(providerInfo, targets);
    }
    const observedAt = now().toISOString();
    if (result.connectionState === "connected") {
      if (job.action === "discover" || (job.action === "connect" && !targets.length)) {
        await operations.saveDiscovery?.(db, { provider: job.provider, candidates: result.candidates ?? [], observedAt });
      } else {
        await operations.applyObservations(db, { provider: job.provider, observations: result.observations, expectedTargets: targets, observedAt });
        if (result.candidates?.length && operations.saveDiscovery) {
          await operations.saveDiscovery(db, { provider: job.provider, candidates: result.candidates, observedAt });
        }
        if (result.errors?.length) await operations.markTargetErrors(db, { provider: job.provider, errors: result.errors.map(({ id, code }) => ({ id, errorCode: code })), expectedTargets: targets, observedAt });
      }
      await operations.finishJob(db, { id: job.id });
      return;
    }
    const errorCode = database.safeSubmissionError(result.errorCode ?? (result.connectionState === "login_required" || result.connectionState === "connecting" ? "login_required" : "provider_error"));
    await operations.markProviderError(db, { provider: job.provider, errorCode, connectionState: errorCode === "login_required" || errorCode === "verification_required" ? "login_required" : "error", observedAt, expectedTargets: targets });
    await operations.finishJob(db, { id: job.id, errorCode });
  } catch (error) {
    const errorCode = database.safeSubmissionError(error?.code);
    await operations.markProviderError(db, { provider: job.provider, errorCode, expectedTargets: targets });
    await operations.finishJob(db, { id: job.id, errorCode });
  }
}

export async function runSubmissionWorker({ config, signal, connect = client, reader, pollMs = 3000 }) {
  if (config.values.WORKBENCH_SUBMISSIONS_ENABLED !== "1") throw new Error("worker_disabled");
  let db; let pulse; let timer; let locked = false; let jobId = null;
  let closeRemote; let remote; let processing = false;
  let heartbeatPromise = Promise.resolve(); let heartbeatFailed = false;
  try {
    db = await connect(config);
    db.on?.("error", () => { heartbeatFailed = true; });
    await db.query("SET statement_timeout = '15s'");
    locked = (await db.query("SELECT pg_try_advisory_lock($1, $2) AS locked", LOCK_KEYS)).rows[0]?.locked === true;
    if (!locked) throw new Error("worker_busy");
    pulse = await connect(config);
    pulse.on?.("error", () => { heartbeatFailed = true; });
    await pulse.query("SET statement_timeout = '10s'");
    await database.heartbeat(pulse);
    timer = setInterval(() => {
      heartbeatPromise = heartbeatPromise.then(() => database.heartbeat(pulse, { jobId })).catch(() => { heartbeatFailed = true; });
    }, 15_000);
    timer.unref();
    if (!reader) {
      const { createSubmissionReader } = await import("./reader.mjs");
      reader = createSubmissionReader({ runtimeDir: config.values.WORKBENCH_RUNTIME_DIR });
    }
    if (reader.openRemoteLogin) {
      remote = createRemoteLogin({
        open: () => reader.openRemoteLogin(),
        canStart: () => !processing && !signal?.aborted,
        enqueue: () => database.enqueueJob(db, { provider: "bmmb", action: "refresh" }),
      });
      closeRemote = await listenForRemoteLogin(config.values.WORKBENCH_RUNTIME_DIR, remote).catch(() => {
        console.error("远程投稿登录入口未能启动。");
      });
    }
    while (!signal?.aborted) {
      if (heartbeatFailed) throw new Error("worker_database_unavailable");
      if (!remote?.active) {
        processing = true;
        try {
          await database.recoverInterruptedJobs(db, { staleAfterSeconds: 90 });
          await database.enqueueDueRefreshes(db);
          const job = await database.claimNextJob(db);
          if (job) {
            jobId = job.id;
            await processJob({ db, reader, job });
            jobId = null;
            continue;
          }
        } finally { processing = false; }
      }
      try { await delay(pollMs, undefined, { signal }); } catch (error) { if (error.name !== "AbortError") throw error; }
    }
  } finally {
    clearInterval(timer);
    await heartbeatPromise;
    await closeRemote?.().catch(() => undefined);
    await reader?.close().catch(() => undefined);
    if (locked) await db?.query("SELECT pg_advisory_unlock($1, $2)", LOCK_KEYS).catch(() => undefined);
    await pulse?.end().catch(() => undefined);
    await db?.end().catch(() => undefined);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(repoRoot, "scripts/submissions/worker.mjs")) {
  const shutdown = new AbortController();
  process.once("SIGTERM", () => shutdown.abort());
  process.once("SIGINT", () => shutdown.abort());
  try {
    const options = args();
    assertArguments(options, ["env"]);
    await runSubmissionWorker({ config: await readConfig(options.env), signal: shutdown.signal });
  } catch {
    // Never log URLs with tokens, browser contents, submission titles, or credentials.
    console.error("投稿检查服务未能继续运行，请检查本机服务和配置。");
    process.exitCode = 1;
  }
}

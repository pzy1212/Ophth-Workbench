import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdtemp, open, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { args, assertArguments, privateDirectory, privateWrite, readConfig } from "../sync/lib.mjs";
import { isInstitutionalPublisherUrl } from "./source-contract.mjs";

const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const MAX_BYTES = 12 * 1024 * 1024;
const status = (value) => process.stdout.write(`${JSON.stringify({ status: value })}\n`);

/** Explicit, visible session refresh. Verification is performed only by the user. */
export async function main(argv = process.argv.slice(2)) {
  let context;
  let downloadsDir;
  let sizeTimer;
  let closeOnSignal;
  const pending = new Set();
  try {
    const options = args(argv);
    assertArguments(options, ["env", "url"]);
    if (typeof options.env !== "string" || typeof options.url !== "string" || !isInstitutionalPublisherUrl(options.url)) {
      status("invalid_arguments"); process.exitCode = 1; return;
    }
    const config = await readConfig(options.env);
    if (config.values.WORKBENCH_LEARNING_INSTITUTIONAL_ACCESS !== "campus" || config.values.WORKBENCH_LEARNING_PUBLISHER_SESSION !== "1") {
      status("session_not_authorized"); process.exitCode = 1; return;
    }
    const base = await privateDirectory(path.join(config.values.WORKBENCH_RUNTIME_DIR, "institutional-literature"));
    const profile = await privateDirectory(path.join(base, "browser-profile"));
    downloadsDir = await mkdtemp(path.join(base, ".manual-pdf-"));
    const { chromium } = require("@playwright/test");
    context = await chromium.launchPersistentContext(profile, {
      headless: false, acceptDownloads: true, downloadsPath: downloadsDir, timeout: 25_000,
      serviceWorkers: "block",
    });
    const closed = new Promise((resolve) => context.once("close", resolve));
    closeOnSignal = () => { void context.close().catch(() => undefined); };
    process.once("SIGINT", closeOnSignal);
    process.once("SIGTERM", closeOnSignal);

    // Normal subresources and user-operated verification frames are left to the
    // browser. Only official publisher pages may become top-level destinations.
    await context.route("**/*", async (route) => {
      const request = route.request();
      if (request.isNavigationRequest() && request.frame().parentFrame() === null && !isInstitutionalPublisherUrl(request.url())) {
        status("navigation_blocked");
        await route.abort().catch(() => undefined);
      } else await route.continue().catch(() => undefined);
    });

    const saved = new Set();
    let writes = Promise.resolve();
    function savePdf(bytes, url) {
      const operation = writes.then(async () => {
        if (!isInstitutionalPublisherUrl(url) || bytes.length > MAX_BYTES || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
          status("pdf_rejected"); return;
        }
        if (saved.has(url)) return;
        const file = path.join(base, `manual-${createHash("sha256").update(url).digest("hex")}.pdf`);
        await privateWrite(file, bytes, { replace: true });
        saved.add(url);
        process.stdout.write(`${JSON.stringify({ path: file })}\n`);
      });
      writes = operation.catch(() => undefined);
      return operation;
    }
    function track(operation) {
      const guarded = operation.catch(() => status("pdf_capture_unavailable"));
      pending.add(guarded);
      guarded.finally(() => pending.delete(guarded));
    }
    const rejectOversize = () => {
      status("pdf_too_large");
      void context.close().catch(() => undefined);
    };

    function observe(page) {
      page.on("download", (download) => {
        track((async () => {
          try {
            if (!isInstitutionalPublisherUrl(download.url())) { await download.cancel(); status("pdf_rejected"); return; }
            const file = await download.path();
            if (!file) { status("pdf_capture_unavailable"); return; }
            const relative = path.relative(downloadsDir, file);
            if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) { status("pdf_rejected"); return; }
            const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
            let bytes;
            try {
              const info = await handle.stat();
              if (!info.isFile() || info.size > MAX_BYTES) { rejectOversize(); return; }
              await handle.chmod(0o600);
              bytes = await handle.readFile();
            } finally { await handle.close(); }
            await savePdf(bytes, download.url());
          } finally { await download.delete().catch(() => undefined); }
        })());
      });
      page.on("response", (response) => {
        if (!/application\/pdf/i.test(response.headers()["content-type"] ?? "") || !isInstitutionalPublisherUrl(response.url()) || !response.ok()) return;
        if (Number(response.headers()["content-length"] ?? 0) > MAX_BYTES) { rejectOversize(); return; }
        track((async () => {
          let bytes;
          // Chromium may transfer an attachment to the separate download event.
          try { bytes = await response.body(); } catch { return; }
          if (bytes.length > MAX_BYTES) { rejectOversize(); return; }
          await savePdf(bytes, response.url());
        })());
      });
    }
    context.on("page", observe);
    for (const page of context.pages()) observe(page);

    let checkingSize = false;
    sizeTimer = setInterval(async () => {
      if (checkingSize) return;
      checkingSize = true;
      try {
        let size = 0;
        for (const name of await readdir(downloadsDir)) {
          try { const info = await lstat(path.join(downloadsDir, name)); if (info.isFile()) size += info.size; }
          catch (error) { if (error.code !== "ENOENT") throw error; }
        }
        if (size > MAX_BYTES) rejectOversize();
      } catch { /* Context closure may remove an in-progress download. */ }
      finally { checkingSize = false; }
    }, 200);

    const page = context.pages()[0] ?? await context.newPage();
    status("session_open");
    // A challenge remains visible for the user. No clicks, stealth settings,
    // credential imports, automatic refreshes or CAPTCHA handling are performed.
    await page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => status("manual_navigation_required"));
    await closed;
    await Promise.allSettled([...pending]);
    await writes;
    status("session_closed");
  } catch (error) {
    const busy = /ProcessSingleton|SingletonLock|profile.*(?:in use|already running)|user data directory.*in use/i.test(String(error?.message ?? ""));
    status(busy ? "session_profile_busy" : "session_unavailable");
    process.exitCode = 1;
  } finally {
    clearInterval(sizeTimer);
    if (closeOnSignal) { process.removeListener("SIGINT", closeOnSignal); process.removeListener("SIGTERM", closeOnSignal); }
    if (context) await context.close().catch(() => undefined);
    await Promise.allSettled([...pending]);
    if (downloadsDir) await rm(downloadsDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();

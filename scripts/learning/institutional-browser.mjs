import { constants } from "node:fs";
import { lstat, mkdtemp, open, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { privateDirectory } from "../sync/lib.mjs";
import { isInstitutionalPublisherUrl } from "./source-contract.mjs";

const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const MAX_BYTES = 12 * 1024 * 1024;

export class InstitutionalBrowserError extends Error {
  constructor(reason = "browser_unavailable") {
    super("source_institutional_unavailable");
    this.name = "InstitutionalBrowserError";
    this.code = "source_institutional_unavailable";
    this.reason = reason;
  }
}
const unavailable = (reason) => { throw new InstitutionalBrowserError(reason); };
const isPdf = (bytes) => bytes.subarray(0, 5).toString("ascii") === "%PDF-";

function isChallenge(html) {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  if (/just a moment|attention required|access denied|security check|human verification|robot check/i.test(title)) return true;
  if (/window\._cf_chl_opt\s*=/.test(html)) return true;
  const visible = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").slice(0, 8000);
  return /(?:verify|verifying|confirm) (?:that )?you are (?:a )?human|checking your browser|enable JavaScript and cookies to continue/i.test(visible);
}

/** Only invoke after authorization to retain this dedicated publisher session. */
export async function fetchPublisherWithBrowser(url, { runtimeDir, maxBytes = MAX_BYTES, timeoutMs = 25_000, headless = true } = {}) {
  if (!isInstitutionalPublisherUrl(url) || typeof runtimeDir !== "string" || !path.isAbsolute(runtimeDir) ||
    !Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 60_000 || typeof headless !== "boolean") {
    unavailable("browser_config_invalid");
  }
  let context;
  let downloadsDir;
  let deadlineTimer;
  let sizeTimer;
  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(1, deadline - Date.now());
  try {
    const base = await privateDirectory(path.join(runtimeDir, "institutional-literature"));
    const profile = await privateDirectory(path.join(base, "browser-profile"));
    downloadsDir = await mkdtemp(path.join(base, ".browser-download-"));
    const { chromium } = require("@playwright/test");
    // Never borrow the user's regular browser profile, copy credentials, alter
    // browser fingerprints, or automate challenge/captcha interactions.
    context = await chromium.launchPersistentContext(profile, {
      headless, acceptDownloads: true, downloadsPath: downloadsDir,
      serviceWorkers: "block", timeout: remaining(),
    });
    const page = await context.newPage();
    let finish;
    let reject;
    const result = new Promise((resolve, fail) => { finish = resolve; reject = fail; });
    // Event callbacks may reject before navigation is ready to await the result.
    result.catch(() => undefined);
    const fail = (reason) => reject(new InstitutionalBrowserError(reason));
    deadlineTimer = setTimeout(() => fail("browser_timeout"), remaining());

    await context.route("**/*", async (route) => {
      const request = route.request();
      if (!isInstitutionalPublisherUrl(request.url())) {
        if (request.isNavigationRequest()) fail("browser_redirect_forbidden");
        await route.abort().catch(() => undefined);
        return;
      }
      await route.continue().catch(() => undefined);
    });

    // Downloads also receive a disk-size guard when Content-Length is absent.
    let checkingSize = false;
    sizeTimer = setInterval(async () => {
      if (checkingSize) return;
      checkingSize = true;
      try {
        let size = 0;
        for (const name of await readdir(downloadsDir)) {
          try {
            const info = await lstat(path.join(downloadsDir, name));
            if (info.isFile()) size += info.size;
          } catch (error) { if (error.code !== "ENOENT") throw error; }
        }
        if (size > maxBytes) fail("browser_document_too_large");
      } catch { fail("browser_download_unavailable"); }
      finally { checkingSize = false; }
    }, 200);

    page.on("download", (download) => {
      (async () => {
        if (!isInstitutionalPublisherUrl(download.url())) unavailable("browser_redirect_forbidden");
        const file = await download.path();
        if (!file) unavailable("browser_download_unavailable");
        const relative = path.relative(downloadsDir, file);
        if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) unavailable("browser_download_unavailable");
        const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
        let bytes;
        try {
          const info = await handle.stat();
          if (!info.isFile() || info.size > maxBytes) unavailable("browser_document_too_large");
          await handle.chmod(0o600);
          bytes = await handle.readFile();
        } finally { await handle.close(); }
        if (bytes.length > maxBytes) unavailable("browser_document_too_large");
        if (!isPdf(bytes)) unavailable("browser_download_not_pdf");
        finish({ bytes, url: download.url(), contentType: "application/pdf" });
      })().catch((error) => reject(error instanceof InstitutionalBrowserError ? error : new InstitutionalBrowserError("browser_download_unavailable")))
        .finally(() => download.delete().catch(() => undefined));
    });

    page.on("response", (response) => {
      (async () => {
        const headers = response.headers();
        if (!/application\/pdf/i.test(headers["content-type"] ?? "")) return;
        if (!isInstitutionalPublisherUrl(response.url())) unavailable("browser_redirect_forbidden");
        if (!response.ok()) unavailable("browser_http_unavailable");
        if (Number(headers["content-length"] ?? 0) > maxBytes) unavailable("browser_document_too_large");
        const bytes = await response.body();
        if (bytes.length > maxBytes) unavailable("browser_document_too_large");
        if (!isPdf(bytes)) unavailable("browser_download_not_pdf");
        finish({ bytes, url: response.url(), contentType: "application/pdf" });
      })().catch((error) => {
        // Chromium can hand a PDF response to its download handler instead.
        if (error instanceof InstitutionalBrowserError) reject(error);
      });
    });

    const navigation = (async () => {
      let response;
      try { response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: remaining() }); }
      catch (error) {
        // A normal PDF attachment aborts document navigation; await its event.
        if (/ERR_ABORTED|Download is starting/i.test(String(error?.message ?? ""))) return result;
        unavailable("browser_navigation_unavailable");
      }
      if (!isInstitutionalPublisherUrl(page.url())) unavailable("browser_redirect_forbidden");
      if (!response?.ok()) unavailable("browser_http_unavailable");
      const contentType = response.headers()["content-type"] ?? "";
      if (/application\/pdf/i.test(contentType)) return result;
      if (!/html|xml/i.test(contentType)) unavailable("browser_content_unavailable");
      if (Number(response.headers()["content-length"] ?? 0) > maxBytes) unavailable("browser_document_too_large");
      const html = await page.content();
      const bytes = Buffer.from(html, "utf8");
      if (bytes.length > maxBytes) unavailable("browser_document_too_large");
      if (isChallenge(html)) unavailable("browser_challenge_required");
      return { bytes, url: page.url(), contentType };
    })();
    return await Promise.race([result, navigation]);
  } catch (error) {
    if (error instanceof InstitutionalBrowserError) throw error;
    const busy = /ProcessSingleton|SingletonLock|profile.*(?:in use|already running)|user data directory.*in use/i.test(String(error?.message ?? ""));
    throw new InstitutionalBrowserError(busy ? "browser_profile_busy" : "browser_unavailable");
  } finally {
    clearTimeout(deadlineTimer);
    clearInterval(sizeTimer);
    if (context) await context.close().catch(() => undefined);
    if (downloadsDir) await rm(downloadsDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { privateDirectory, privateWrite } from "../sync/lib.mjs";
import { trashPath } from "../lib/recoverable-files.mjs";
import { INSTITUTIONAL_LICENSE, isInstitutionalPublisherUrl, isInstitutionalSource } from "./source-contract.mjs";

const PARSER = fileURLToPath(new URL("./publisher_document.py", import.meta.url));
const MAX_BYTES = 12 * 1024 * 1024;
const CACHE_MS = 7 * 86400000;

export class InstitutionalSourceError extends Error {
  constructor(code = "source_institutional_unavailable", reason = "unavailable") { super(code); this.name = "InstitutionalSourceError"; this.code = code; this.reason = reason; }
}
const unavailable = (reason = "unavailable") => { throw new InstitutionalSourceError("source_institutional_unavailable", reason); };
const day = (value) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
const dateOrNull = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : null;
const doiOf = (value) => typeof value === "string" ? value.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").toLowerCase() : null;

function run(command, args, input, maxBytes = MAX_BYTES * 2) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    const chunks = []; let bytes = 0; let failed = false;
    const fail = () => { if (failed) return; failed = true; child.kill("SIGKILL"); reject(new InstitutionalSourceError()); };
    const timer = setTimeout(fail, 25000);
    child.stdout.on("data", (chunk) => { bytes += chunk.length; if (bytes > maxBytes) fail(); else chunks.push(chunk); });
    child.stderr.resume(); child.stdin.on("error", fail); child.on("error", fail);
    child.on("close", (code) => { clearTimeout(timer); if (!failed) { if (code !== 0) fail(); else resolve(Buffer.concat(chunks).toString("utf8")); } });
    child.stdin.end(input);
  });
}

export async function parsePublisherDocument({ format, text, pmid, expectedDoi }) {
  try { return JSON.parse(await run("python3", [PARSER], JSON.stringify({ format, text, pmid, expectedDoi }))); }
  catch { unavailable(); }
}

/** Authorized personal reading, using the host's existing campus connection. */
export function createInstitutionalSourceClient({ runtimeDir, now = () => Date.now(), dailyLimit = 3,
  fetchImpl = globalThis.fetch, parseImpl = parsePublisherDocument, minIntervalMs = 3000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), timeoutMs = 25000, allowBrowserSession = false } = {}) {
  if (typeof runtimeDir !== "string" || !path.isAbsolute(runtimeDir) || !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 3 ||
    typeof fetchImpl !== "function" || typeof parseImpl !== "function" || !Number.isFinite(minIntervalMs) || minIntervalMs < 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || typeof allowBrowserSession !== "boolean") unavailable();
  let queue = Promise.resolve(); let lastRequest = -Infinity;
  const base = path.join(runtimeDir, "institutional-literature");
  const ledgerFile = path.join(base, "downloads.json");

  async function fetchDocument(input, metadataOnly = false) {
    let url;
    try { url = new URL(input); } catch { unavailable(); }
    for (let redirects = 0; redirects <= 5; redirects++) {
      const metadataUrl = metadataOnly && url.origin === "https://eutils.ncbi.nlm.nih.gov" && url.pathname === "/entrez/eutils/elink.fcgi";
      if (!metadataUrl && !isInstitutionalPublisherUrl(url.href)) unavailable();
      const wait = minIntervalMs - (now() - lastRequest); if (wait > 0) await sleep(wait);
      lastRequest = now();
      const response = await fetchImpl(url.href, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "text/html,application/pdf,application/xml;q=0.9", "User-Agent": "OphthWorkbenchLearning/0.1 (authorized personal literature reading)" } });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const next = response.headers.get("location"); await response.body?.cancel(); if (!next) unavailable();
        url = new URL(next, url); continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (!metadataOnly && allowBrowserSession && [401, 403].includes(response.status)) {
          const { fetchPublisherWithBrowser } = await import("./institutional-browser.mjs");
          return fetchPublisherWithBrowser(url.href, { runtimeDir, maxBytes: MAX_BYTES, timeoutMs });
        }
        unavailable(`http_${response.status}`);
      }
      if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) { await response.body?.cancel(); unavailable("too_large"); }
      const chunks = []; let bytes = 0;
      if (!response.body) unavailable();
      for await (const chunk of response.body) { bytes += chunk.length; if (bytes > MAX_BYTES) unavailable(); chunks.push(Buffer.from(chunk)); }
      return { bytes: Buffer.concat(chunks), url: url.href, contentType: response.headers.get("content-type") ?? "" };
    }
    unavailable();
  }

  async function startingUrl(candidate) {
    if (isInstitutionalPublisherUrl(candidate.url)) return candidate.url;
    const doi = doiOf(candidate.doi);
    if (doi && /^10\.\d{4,9}\/\S+$/.test(doi)) return `https://doi.org/${doi}`;
    const url = new URL("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/elink.fcgi");
    url.search = new URLSearchParams({ dbfrom: "pubmed", id: candidate.pmid, cmd: "prlinks", retmode: "xml", tool: "OphthWorkbenchLearning" });
    const xml = (await fetchDocument(url.href, true)).bytes.toString("utf8");
    const urls = [...xml.matchAll(/<Url>([\s\S]*?)<\/Url>/g)].map((match) => match[1].replace(/&amp;/g, "&").trim());
    const target = urls.find(isInstitutionalPublisherUrl); if (!target) unavailable(); return target;
  }

  async function parseDocument(document, candidate) {
    if (document.bytes.subarray(0, 5).toString("ascii") === "%PDF-") {
      // Poppler's reading order keeps multi-column journal text sequential.
      const text = await run("pdftotext", ["-", "-"], document.bytes);
      return parseImpl({ format: "pdf-text", text, pmid: candidate.pmid, expectedDoi: doiOf(candidate.doi) });
    }
    if (!/html|xml/i.test(document.contentType)) unavailable();
    return parseImpl({ format: "html", text: document.bytes.toString("utf8"), pmid: candidate.pmid, expectedDoi: doiOf(candidate.doi) });
  }

  async function fetchOne(candidate, importedDocument, manualImport = false) {
    if (!candidate || typeof candidate.pmid !== "string" || !/^\d{1,30}$/.test(candidate.pmid) || typeof candidate.title !== "string" || !candidate.title.trim()) unavailable();
    if (manualImport) {
      if (!importedDocument || !isInstitutionalPublisherUrl(importedDocument.url) ||
        !(importedDocument.bytes instanceof Uint8Array) || importedDocument.bytes.length === 0 || importedDocument.bytes.length > MAX_BYTES ||
        typeof importedDocument.contentType !== "string") unavailable("document_invalid");
      importedDocument = { ...importedDocument, bytes: Buffer.from(importedDocument.bytes) };
      const pdf = importedDocument.bytes.subarray(0, 5).toString("ascii") === "%PDF-";
      if (/application\/pdf/i.test(importedDocument.contentType) && !pdf) unavailable("pdf_invalid");
      if (!pdf && !/html|xml/i.test(importedDocument.contentType)) unavailable("document_invalid");
      if (!/^10\.\d{4,9}\/\S+$/.test(doiOf(candidate.doi) ?? "")) unavailable("doi_missing");
    }
    await privateDirectory(base);
    const cacheFile = path.join(base, `${createHash("sha256").update(candidate.pmid).digest("hex")}.json`);
    try {
      const cached = JSON.parse(await readFile(cacheFile, "utf8"));
      if (!manualImport && cached.version === 1 && now() - Date.parse(cached.source?.accessedAt) >= 0 && now() - Date.parse(cached.source?.accessedAt) < CACHE_MS &&
        isInstitutionalSource(cached.source) && cached.source.pmid === candidate.pmid && doiOf(cached.source.doi) === doiOf(candidate.doi)) return cached.source;
    } catch { /* Only a complete matching cached article can replace a download. */ }
    const lock = path.join(base, ".download.lock");
    try { await mkdir(lock, { mode: 0o700 }); } catch { unavailable(); }
    try {
      let ledger;
      try { ledger = JSON.parse(await readFile(ledgerFile, "utf8")); }
      catch (error) { if (error.code !== "ENOENT") unavailable(); ledger = { version: 1, institution: INSTITUTIONAL_LICENSE.institution, days: {} }; }
      if (ledger.version !== 1 || ledger.institution !== INSTITUTIONAL_LICENSE.institution || !ledger.days || typeof ledger.days !== "object" || Array.isArray(ledger.days)) unavailable();
      const today = day(now()); const daily = ledger.days[today] ?? { articles: {} };
      if (!daily.articles || typeof daily.articles !== "object" || Array.isArray(daily.articles)) unavailable();
      // Reserve distinct articles before network access. One bounded retry can
      // recover a failed route; previous attempts and days remain in the ledger.
      const previous = daily.articles[candidate.pmid];
      if (!manualImport && previous && (previous.status === "downloaded" || (previous.attemptCount ?? 1) >= 2)) unavailable("article_attempt_limit");
      if (!previous && Object.keys(daily.articles).length >= dailyLimit) throw new InstitutionalSourceError("source_institutional_limit");
      daily.articles[candidate.pmid] = { startedAt: new Date(now()).toISOString(), status: "requested", attemptCount: (previous?.attemptCount ?? (previous ? 1 : 0)) + (manualImport ? 0 : 1),
        ...(previous ? { previousAttempt: previous } : {}), ...(manualImport ? { acquisition: "manual-browser" } : {}) };
      ledger.days[today] = daily;
      await privateWrite(ledgerFile, JSON.stringify(ledger), { replace: true });
      const record = daily.articles[candidate.pmid];
      try {
        let document = manualImport ? importedDocument : await fetchDocument(await startingUrl(candidate));
        let parsed = await parseDocument(document, candidate);
        const expectedDoi = doiOf(candidate.doi);
        if (manualImport ? doiOf(parsed.doi) !== expectedDoi : parsed.doi && expectedDoi && doiOf(parsed.doi) !== expectedDoi) unavailable("doi_mismatch");
        // Follow only the publisher's observed PDF link for this article.
        if (!manualImport && !parsed.fullText && parsed.pdfUrl) {
          const pdfUrl = new URL(parsed.pdfUrl, document.url).href;
          document = await fetchDocument(pdfUrl);
          parsed = await parseDocument(document, candidate);
          if (parsed.doi && expectedDoi && doiOf(parsed.doi) !== expectedDoi) unavailable();
        }
        if (!parsed.fullText || !Array.isArray(parsed.sections) || !parsed.sections.length) unavailable(["article_body_missing", "article_body_incomplete", "pdf_body_incomplete", "doi_mismatch"].includes(parsed.reason) ? parsed.reason : "fulltext_missing");
        const characters = parsed.sections.reduce((sum, section) => sum + String(section.text ?? "").length, 0);
        if (characters > 180000) unavailable();
        const storedUrl = new URL(document.url); storedUrl.hash = ""; storedUrl.search = "";
        const source = { id: `pmid:${candidate.pmid}`, title: candidate.title, url: expectedDoi ? `https://doi.org/${expectedDoi}` : storedUrl.href,
          doi: expectedDoi, pmid: candidate.pmid, pmcid: /^PMC\d+$/.test(candidate.pmcid ?? "") ? candidate.pmcid : null,
          publicationDate: dateOrNull(candidate.publicationDate), accessedAt: new Date(now()).toISOString(),
          license: { ...INSTITUTIONAL_LICENSE }, sections: parsed.sections,
          text: parsed.sections.map((section) => `[${section.id}] ${section.title}\n${section.text}`).join("\n\n"), figures: [],
          specialty: candidate.specialty ?? null, topic: candidate.topic ?? null, journal: candidate.journal ?? null,
          authors: candidate.authors ?? [], publicationTypes: candidate.publicationTypes ?? [] };
        if (!isInstitutionalSource(source)) unavailable();
        let acquisition;
        if (manualImport) {
          const sha256 = createHash("sha256").update(document.bytes).digest("hex");
          const pdfFile = document.bytes.subarray(0, 5).toString("ascii") === "%PDF-"
            ? `${createHash("sha256").update(candidate.pmid).digest("hex")}-${sha256}.pdf` : null;
          if (pdfFile) await privateWrite(path.join(base, pdfFile), document.bytes, { replace: true });
          acquisition = { method: "manual-browser", importedAt: new Date(now()).toISOString(), url: storedUrl.href, contentType: document.contentType, sha256, pdfFile };
          record.document = acquisition;
        }
        await privateWrite(cacheFile, JSON.stringify({ version: 1, source, ...(acquisition ? { acquisition } : {}) }), { replace: true });
        record.status = "downloaded"; record.finishedAt = new Date(now()).toISOString();
        await privateWrite(ledgerFile, JSON.stringify(ledger), { replace: true });
        return source;
      } catch (error) {
        const reason = error instanceof InstitutionalSourceError ? error.reason : "network_or_parser";
        record.status = manualImport && previous ? previous.status : "unavailable";
        record.finishedAt = manualImport && previous ? previous.finishedAt : new Date(now()).toISOString();
        if (manualImport && previous) {
          if (previous.reason) record.reason = previous.reason;
          record.importFailure = { reason, finishedAt: new Date(now()).toISOString() };
        } else record.reason = reason;
        await privateWrite(ledgerFile, JSON.stringify(ledger), { replace: true });
        throw error instanceof InstitutionalSourceError ? error : new InstitutionalSourceError();
      }
    } finally { await trashPath(lock); }
  }

  const enqueue = (action) => { const operation = queue.then(action); queue = operation.catch(() => undefined); return operation; };
  return {
    fetchSource(candidate) { return enqueue(() => fetchOne(candidate)); },
    importDocument(candidate, document) { return enqueue(() => fetchOne(candidate, document, true)); },
  };
}

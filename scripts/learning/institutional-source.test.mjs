import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createInstitutionalSourceClient } from "./institutional-source.mjs";

const candidate = (pmid) => ({ pmid, pmcid: null, title: "Synthetic authorized article", url: `https://journals.lww.com/synthetic/${pmid}`, doi: null, publicationDate: null });
const parsed = ({ pmid }) => ({ fullText: true, title: null, doi: null, pdfUrl: null, sections: [{ id: `pmid:${pmid}:section-0001`, locator: "publisher:html:section-1", title: "Synthetic body", text: "This is synthetic article text for a transport test." }] });

test("campus retrieval caps distinct articles, reuses cached text and preserves the daily ledger", async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-campus-test-")); let requests = 0;
  try {
    const client = createInstitutionalSourceClient({ runtimeDir, now: () => Date.parse("2026-09-22T01:00:00+08:00"), minIntervalMs: 0, parseImpl: parsed,
      fetchImpl: async () => { requests++; return new Response("synthetic", { headers: { "content-type": "text/html" } }); } });
    for (const id of ["1", "2", "3"]) assert.equal((await client.fetchSource(candidate(id))).id, `pmid:${id}`);
    assert.equal((await client.fetchSource(candidate("1"))).id, "pmid:1"); assert.equal(requests, 3);
    await assert.rejects(client.fetchSource(candidate("4")), { code: "source_institutional_limit" }); assert.equal(requests, 3);
    const ledger = JSON.parse(await readFile(path.join(runtimeDir, "institutional-literature/downloads.json"), "utf8"));
    assert.equal(Object.keys(ledger.days["2026-09-22"].articles).length, 3);
    assert.ok(Object.values(ledger.days["2026-09-22"].articles).every((item) => item.status === "downloaded"));
  } finally { /* Retain synthetic fixtures for registered task-temp cleanup. */ }
});

test("an unavailable article gets only one retry and never becomes full-text content", async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-campus-failure-")); let requests = 0;
  try {
    const client = createInstitutionalSourceClient({ runtimeDir, minIntervalMs: 0, parseImpl: parsed,
      fetchImpl: async () => { requests++; return new Response("", { status: 403 }); } });
    for (let i = 0; i < 3; i++) await assert.rejects(client.fetchSource(candidate("1")), { code: "source_institutional_unavailable" });
    assert.equal(requests, 2);
  } finally { /* Retain synthetic fixtures for registered task-temp cleanup. */ }
});

test("manual browser import uses no network, preserves attempt history and remains readable at the daily limit", async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-campus-manual-"));
  const base = path.join(runtimeDir, "institutional-literature");
  const previous = { startedAt: "2026-09-22T00:00:00+08:00", finishedAt: "2026-09-22T00:00:01+08:00", status: "unavailable", reason: "http_403", attemptCount: 2,
    previousAttempt: { startedAt: "2026-09-21T23:59:00+08:00", status: "unavailable", reason: "http_403", attemptCount: 1 } };
  const oldDay = { articles: { "90": { status: "downloaded", attemptCount: 1 } } };
  let requests = 0; let parses = 0;
  try {
    await mkdir(base, { mode: 0o700 });
    await writeFile(path.join(base, "downloads.json"), JSON.stringify({ version: 1, institution: "campus", days: {
      "2026-09-21": oldDay,
      "2026-09-22": { articles: { "1": previous, "2": { status: "downloaded", attemptCount: 1 }, "3": { status: "downloaded", attemptCount: 1 } } },
    } }), { mode: 0o600 });
    const doi = "10.9999/synthetic-manual";
    const article = { ...candidate("1"), doi };
    const client = createInstitutionalSourceClient({ runtimeDir, now: () => Date.parse("2026-09-22T01:00:00+08:00"), minIntervalMs: 0,
      fetchImpl: async () => { requests++; assert.fail("a manual import or matching cache must not make a network request"); },
      parseImpl: (input) => { parses++; assert.equal(input.format, "html"); return { ...parsed(input), doi }; } });
    const document = { bytes: Buffer.from("<article>Synthetic authorized document.</article>"), url: `${article.url}?token=synthetic-token#section`, contentType: "text/html" };
    const source = await client.importDocument(article, document);
    assert.equal(source.doi, doi);
    assert.deepEqual(await client.fetchSource(article), source);
    let ledger = JSON.parse(await readFile(path.join(base, "downloads.json"), "utf8"));
    const record = ledger.days["2026-09-22"].articles["1"];
    assert.equal(record.status, "downloaded"); assert.equal(record.attemptCount, 2);
    assert.equal(record.acquisition, "manual-browser"); assert.deepEqual(record.previousAttempt, previous);
    assert.deepEqual(ledger.days["2026-09-21"], oldDay);
    const cacheFile = path.join(base, `${createHash("sha256").update("1").digest("hex")}.json`);
    const cached = JSON.parse(await readFile(cacheFile, "utf8"));
    assert.equal(cached.acquisition.method, "manual-browser"); assert.equal(cached.acquisition.url, article.url);
    assert.equal(cached.acquisition.sha256, createHash("sha256").update(document.bytes).digest("hex"));
    await assert.rejects(client.importDocument({ ...candidate("4"), doi }, document), { code: "source_institutional_limit" });
    await assert.rejects(client.importDocument(article, { ...document, url: "https://example.org/article" }), { reason: "document_invalid" });
    await assert.rejects(client.importDocument(article, { ...document, contentType: "application/pdf" }), { reason: "pdf_invalid" });
    await assert.rejects(client.importDocument({ ...article, doi: "10.9999/wrong-document" }, document), { reason: "doi_mismatch" });
    ledger = JSON.parse(await readFile(path.join(base, "downloads.json"), "utf8"));
    assert.equal(ledger.days["2026-09-22"].articles["1"].attemptCount, 2);
    assert.equal(ledger.days["2026-09-22"].articles["1"].status, "downloaded", "a failed replacement must not enable another network attempt");
    assert.equal(Object.keys(ledger.days["2026-09-22"].articles).length, 3);
    assert.deepEqual(await client.fetchSource(article), source);
    assert.equal(parses, 2); assert.equal(requests, 0);
  } finally { /* Retain synthetic fixtures for registered task-temp cleanup. */ }
});

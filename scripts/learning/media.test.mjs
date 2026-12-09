import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import { cloudObject, fetchSourceFigures, prepareJobMedia } from "./media.mjs";
import { readLearningAsset, saveLearningAsset, saveLearningMedia, readLearningMedia } from "./media-store.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
const prefix = "PMC123456.1/";
const source = { id: "pmcid:PMC123456", pmcid: "PMC123456", doi: "10.9999/synthetic", title: "Synthetic teaching source" };
const xml = `<article xmlns:xlink="http://www.w3.org/1999/xlink"><front><article-meta><article-id pub-id-type="pmcid">PMC123456</article-id><article-id pub-id-type="doi">10.9999/synthetic</article-id><title-group><article-title>Synthetic teaching source</article-title></title-group><permissions><copyright-statement>Test Authors 2026</copyright-statement><license><license-p xlink:href="https://creativecommons.org/licenses/by/4.0/">Creative Commons</license-p></license></permissions></article-meta></front><body><sec><p>Synthetic full-text teaching paragraph.</p><fig id="F1"><label>Figure 1</label><caption><p>Synthetic photograph diagram.</p></caption><alternatives><graphic content-type="image" xlink:href="allowed.png"/><graphic content-type="thumb" xlink:href="thumb.gif"/></alternatives></fig><fig id="F2"><label>Figure 2</label><caption><p>Reproduced with permission from a separate work.</p></caption><graphic xlink:href="restricted.png"/></fig></sec></body></article>`;
const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");

test("cloud media accepts only the exact published object prefix and rejects arbitrary hosts or traversal", () => {
  assert.equal(cloudObject(`s3://pmc-oa-opendata/${prefix}allowed.png?md5=${md5(png)}`, prefix).url, `https://pmc-oa-opendata.s3.amazonaws.com/${prefix}allowed.png`);
  for (const value of ["https://example.com/PMC123456.1/a.png", "http://pmc-oa-opendata.s3.amazonaws.com/PMC123456.1/a.png", "s3://pmc-oa-opendata/PMC999.1/a.png", "s3://pmc-oa-opendata/PMC123456.1/sub/a.png", "s3://pmc-oa-opendata/PMC123456.1/a.png?token=secret"]) assert.throws(() => cloudObject(value, prefix), /media_url_invalid/);
});

test("nested JATS images retain exact captions and attribution while third-party permission exceptions are excluded", async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-media-test-"));
  const calls = [];
  const metadata = { pmcid: source.pmcid, doi: source.doi, is_manuscript: false, is_pmc_openaccess: true, is_retracted: false, license_code: "CC BY",
    xml_url: `s3://pmc-oa-opendata/${prefix}PMC123456.1.xml?md5=${md5(xml)}`,
    media_urls: [`s3://pmc-oa-opendata/${prefix}allowed.png?md5=${md5(png)}`, `s3://pmc-oa-opendata/${prefix}restricted.png?md5=${md5(png)}`] };
  const fetcher = async (url) => {
    calls.push(url);
    if (url.includes("list-type")) return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated><CommonPrefixes><Prefix>${prefix}</Prefix></CommonPrefixes></ListBucketResult>`);
    if (url.endsWith(".json")) return Response.json(metadata);
    if (url.endsWith(".xml")) return new Response(xml);
    if (url.endsWith("allowed.png")) return new Response(png);
    assert.fail("a thumbnail, third-party image or unrelated file was requested");
  };
  const figures = await fetchSourceFigures(source, { runtimeDir, fetcher });
  assert.equal(figures.length, 1);
  assert.equal(figures[0].caption, "Synthetic photograph diagram.");
  assert.equal(figures[0].credit, "Test Authors 2026");
  assert.equal(figures[0].license, "CC BY 4.0");
  assert.equal((await readLearningAsset(runtimeDir, figures[0].assetKey)).contentType, "image/png");
  assert.equal((await stat(path.join(runtimeDir, "learning-media/assets", figures[0].assetKey))).mode & 0o777, 0o600);
  await saveLearningMedia(runtimeDir, "daily-case-2026-10-27-abcdef123456", figures);
  assert.deepEqual(await readLearningMedia(runtimeDir, "daily-case-2026-10-27-abcdef123456"), figures);
  assert.equal(calls.length, 4);
  const cached = await prepareJobMedia({ job: { id: "daily-case-2026-10-27-abcdef123456", sources: [source] }, runtimeDir, fetcher() { assert.fail("verified cached images must not be downloaded again"); } });
  assert.equal(cached.reused, true);
  assert.equal(cached.figureCount, 1);
  metadata.is_retracted = true;
  await assert.rejects(fetchSourceFigures(source, { runtimeDir, fetcher }), /media_version_unavailable/);
});

test("media storage rejects executable or oversized bytes and cannot read arbitrary files", async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-media-store-"));
  await assert.rejects(saveLearningAsset(runtimeDir, Buffer.from("<svg onload='alert(1)'/>")), /media_image_invalid/);
  await assert.rejects(saveLearningAsset(runtimeDir, Buffer.alloc(8 * 1024 * 1024 + 1)), /media_image_invalid/);
  await assert.rejects(readLearningAsset(runtimeDir, "../../workbench.env"), /media_not_found/);
  assert.deepEqual(await readLearningMedia(runtimeDir, "../workbench"), []);
  const key = await saveLearningAsset(runtimeDir, png);
  assert.deepEqual((await readLearningAsset(runtimeDir, key)).bytes, png);
  assert.equal((await readFile(path.join(runtimeDir, "learning-media/assets", key))).length, png.length);
});

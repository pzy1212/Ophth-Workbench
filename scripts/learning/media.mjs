import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseFullTextXml, sourceFromParsed } from "./sources.mjs";
import { MAX_IMAGE_BYTES, readLearningAsset, readLearningMedia, saveLearningAsset, saveLearningMedia } from "./media-store.mjs";
import { args, assertArguments, client, readConfig } from "../sync/lib.mjs";
import { isDailyLearningEntry } from "./contracts.mjs";

const CLOUD = "https://pmc-oa-opendata.s3.amazonaws.com";
const imageExtension = /\.(?:jpe?g|png|webp)$/i;
const decodeXml = (value) => value.replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'");
const doi = (value) => String(value ?? "").toLowerCase().replace(/^https?:\/\/doi\.org\//, "");
export function cloudObject(input, prefix) {
  const url = new URL(input);
  const key = decodeURIComponent(url.pathname.slice(1));
  if (!((url.protocol === "s3:" && url.hostname === "pmc-oa-opendata") || (url.protocol === "https:" && url.hostname === "pmc-oa-opendata.s3.amazonaws.com")) ||
    url.username || url.password || url.port || url.hash || !key.startsWith(prefix) || key.includes("..") || key.includes("\\") || key.slice(prefix.length).includes("/") ||
    [...url.searchParams.keys()].some((name) => name !== "md5")) throw new Error("media_url_invalid");
  const md5 = url.searchParams.get("md5");
  if (md5 !== null && !/^[a-f0-9]{32}$/.test(md5)) throw new Error("media_url_invalid");
  return { url: `${CLOUD}/${key.split("/").map(encodeURIComponent).join("/")}`, md5, name: path.posix.basename(key) };
}
async function request(url, maxBytes, fetcher) {
  const response = await fetcher(url, { redirect: "error", signal: AbortSignal.timeout(30000), headers: { "User-Agent": "OphthWorkbench/0.1 (personal educational literature viewer)" } });
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > maxBytes) throw new Error("media_source_unavailable");
  const chunks = []; let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) { await response.body.cancel().catch(() => {}); throw new Error("media_source_too_large"); }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function checkedObject(input, prefix, maxBytes, fetcher) {
  const object = cloudObject(input, prefix);
  const bytes = await request(object.url, maxBytes, fetcher);
  if (object.md5 && createHash("md5").update(bytes).digest("hex") !== object.md5) throw new Error("media_checksum_mismatch");
  return bytes;
}
export async function fetchSourceFigures(source, { runtimeDir, fetcher = fetch } = {}) {
  if (!/^PMC\d+$/.test(source.pmcid ?? "") || source.id !== `pmcid:${source.pmcid}`) return [];
  const listUrl = `${CLOUD}/?list-type=2&prefix=${source.pmcid}.&delimiter=/&max-keys=100`;
  const listing = (await request(listUrl, 128 * 1024, fetcher)).toString("utf8");
  if (/<IsTruncated>true<\/IsTruncated>/.test(listing)) throw new Error("media_catalog_too_large");
  const prefixes = [...listing.matchAll(/<CommonPrefixes>\s*<Prefix>([^<]+)<\/Prefix>/g)].map((match) => decodeXml(match[1]))
    .filter((prefix) => new RegExp(`^${source.pmcid}\\.[1-9][0-9]*/$`).test(prefix));
  const candidates = [];
  for (const prefix of prefixes.slice(0, 8)) {
    const metadata = JSON.parse((await request(`${CLOUD}/${prefix}${prefix.slice(0, -1)}.json`, 256 * 1024, fetcher)).toString("utf8"));
    if (metadata.pmcid === source.pmcid && metadata.is_manuscript === false && metadata.is_pmc_openaccess === true && metadata.is_retracted === false &&
      (!source.doi || doi(source.doi) === doi(metadata.doi)) && ["CC BY", "CC BY-SA", "CC0"].includes(metadata.license_code)) candidates.push({ prefix, metadata });
  }
  if (candidates.length !== 1) throw new Error("media_version_unavailable");
  const { prefix, metadata } = candidates[0];
  const xml = (await checkedObject(metadata.xml_url, prefix, 12 * 1024 * 1024, fetcher)).toString("utf8");
  const parsed = await parseFullTextXml(xml);
  const document = sourceFromParsed(parsed, source);
  if (source.doi && doi(document.doi) !== doi(source.doi)) throw new Error("media_identity_mismatch");
  const available = new Map();
  for (const input of metadata.media_urls ?? []) {
    const object = cloudObject(input, prefix);
    if (imageExtension.test(object.name)) available.set(object.name, input);
  }
  const figures = [];
  for (const figure of document.figures) {
    if (!figure.license?.allowsDerivatives || !figure.caption || figure.caption.length > 5000 || figures.length >= 12) continue;
    const names = figure.graphicHrefs.filter((href) => !href.includes("/") && imageExtension.test(href));
    const input = names.map((name) => available.get(name)).find(Boolean);
    if (!input) continue;
    const bytes = await checkedObject(input, prefix, MAX_IMAGE_BYTES, fetcher);
    const assetKey = await saveLearningAsset(runtimeDir, bytes);
    figures.push({ id: `${source.pmcid}:${figure.id}`, sourceId: source.id, figureNumber: figure.title || null, caption: figure.caption,
      url: figure.url, license: figure.license.name, credit: (figure.credit || parsed.copyright || parsed.authors.join(", ") || source.title).slice(0, 1000),
      assetKey });
  }
  return figures;
}
export async function prepareJobMedia({ job, runtimeDir, fetcher = fetch, force = false }) {
  if (!/^daily-(case|lesson)-\d{4}-\d{2}-\d{2}-[a-f0-9]{12}$/.test(job?.id ?? "") || !Array.isArray(job.sources)) throw new Error("media_entry_invalid");
  const cached = await readLearningMedia(runtimeDir, job.id);
  const intact = !force && cached.length && (await Promise.all(cached.map((figure) => readLearningAsset(runtimeDir, figure.assetKey).then(() => true, () => false)))).every(Boolean);
  if (intact && cached.every((figure) => job.sources.some((source) => source.id === figure.sourceId))) return { id: job.id, figureCount: cached.length, reused: true };
  const figures = []; let failures = 0;
  for (const source of job.sources) {
    try { figures.push(...await fetchSourceFigures(source, { runtimeDir, fetcher })); }
    catch { failures += 1; }
  }
  const clinical = (figure) => /photograph|optical coherence|\bOCT\b|angiograph|\bMRI\b|magnetic resonance|slit.lamp|tomograph|silicone oil|vitrectomy/i.test(figure.caption) ? 1 : 0;
  figures.sort((a, b) => clinical(b) - clinical(a));
  if (figures.length || failures === 0) await saveLearningMedia(runtimeDir, job.id, figures.slice(0, 24));
  return { id: job.id, figureCount: figures.length, sourceFailures: failures, reused: false };
}
export async function prepareLearningMedia({ entry, ...options }) {
  if (!isDailyLearningEntry(entry)) throw new Error("media_entry_invalid");
  return prepareJobMedia({ job: entry, ...options });
}
export async function backfillMedia({ config, date, force = false }) {
  const connection = await client(config);
  try {
    const entries = await connection.query("SELECT payload FROM workbench_daily_learning_entries WHERE ($1::date IS NULL OR date = $1::date) ORDER BY date DESC,id", [date ?? null]);
    const results = [];
    for (const row of entries.rows) results.push(await prepareLearningMedia({ entry: row.payload, runtimeDir: config.values.WORKBENCH_RUNTIME_DIR, force }));
    return results;
  } finally { await connection.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const options = args(); assertArguments(options, ["env", "date", "force"]);
    if (options.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(options.date)) throw new Error("media_date_invalid");
    console.log(JSON.stringify(await backfillMedia({ config: await readConfig(options.env), date: options.date, force: options.force === true })));
  } catch { console.error(JSON.stringify({ error: "media_update_failed" })); process.exitCode = 1; }
}

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const API_ROOT = "https://www.ebi.ac.uk/europepmc/webservices/rest/";
const PUBMED_API_ROOT = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
const PMC_OAI = "https://pmc.ncbi.nlm.nih.gov/api/oai/v1/mh/";
const XML_PARSER = path.join(path.dirname(fileURLToPath(import.meta.url)), "sources_xml.py");
const MAX_BYTES = 12 * 1024 * 1024;
const NONHUMAN_TITLE = /\b(?:dog|dogs|cat|cats|canine|feline|rabbit|rabbits|equine|horse|horses|bovine|ovine|porcine|mice|mouse|rat|rats|veterinary|veterinarian)\b/i;
const NONCASE_TITLE = /\bcase series\b|\b(?:two|three|four|five|six|seven|eight|nine|ten|\d+) (?:cases|patients)\b|\bsystematic review\b|\b(?:cohort|prospective|retrospective|feasibility|cross-sectional) study\b/i;
const HUMAN_CASE_FILTER = 'NOT (TITLE:veterinary OR TITLE:dog OR TITLE:dogs OR TITLE:cat OR TITLE:cats OR TITLE:canine OR TITLE:feline OR TITLE:rabbit OR TITLE:rabbits OR TITLE:equine OR TITLE:horse OR TITLE:bovine OR TITLE:ovine OR TITLE:porcine OR TITLE:mice OR TITLE:mouse OR TITLE:rats)';
const SPECIALTY_QUERIES = {
  "anterior-segment": '(TITLE_ABS:cornea OR TITLE_ABS:corneal OR TITLE_ABS:cataract OR TITLE_ABS:keratitis OR TITLE_ABS:"ocular surface")',
  retina: "(TITLE_ABS:retina OR TITLE_ABS:retinal OR TITLE_ABS:macular OR TITLE_ABS:vitreous)",
  glaucoma: '(TITLE_ABS:glaucoma OR TITLE_ABS:"angle closure" OR TITLE_ABS:"ocular hypertension")',
  "neuro-ophthalmology": '(TITLE_ABS:"optic nerve" OR TITLE_ABS:"optic neuropathy" OR TITLE_ABS:"neuro-ophthalmology" OR TITLE_ABS:diplopia)',
  uveitis: '(TITLE_ABS:uveitis OR TITLE_ABS:endophthalmitis OR TITLE_ABS:"ocular inflammation")',
  pediatric: '(TITLE_ABS:"pediatric ophthalmology" OR TITLE_ABS:"childhood eye" OR TITLE_ABS:amblyopia OR TITLE_ABS:strabismus)',
  orbit: "(TITLE_ABS:orbit OR TITLE_ABS:orbital OR TITLE_ABS:eyelid OR TITLE_ABS:lacrimal)",
};
const PUBMED_EXCLUSIONS = 'NOT ("Retracted Publication"[Publication Type] OR "Retraction of Publication"[Publication Type] OR "Expression of Concern"[Publication Type] OR preprint[Publication Type]) NOT (animals[MeSH Terms] NOT humans[MeSH Terms])';
const PUBMED_HUMAN_FILTER = HUMAN_CASE_FILTER.replace(/TITLE:(\w+)/g, "$1[Title]");
const strings = (value) => Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];

export class SourceError extends Error {
  constructor(code) { super(code); this.name = "SourceError"; this.code = code; }
}

export function validateSourceUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new SourceError("source_url_invalid"); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || url.hash) throw new SourceError("source_url_forbidden");
  const valid = (url.hostname === "www.ebi.ac.uk" && /^\/europepmc\/webservices\/rest\/(?:search|PMC\d+\/fullTextXML)$/.test(url.pathname)) ||
    (url.hostname === "pmc.ncbi.nlm.nih.gov" && url.pathname === "/api/oai/v1/mh/") ||
    (url.hostname === "eutils.ncbi.nlm.nih.gov" && /^\/entrez\/eutils\/(?:esearch|esummary)\.fcgi$/.test(url.pathname));
  if (!valid) throw new SourceError("source_url_forbidden");
  return url;
}

function normalizePmcid(value) {
  const normalized = String(value ?? "").trim().toUpperCase();
  return /^PMC\d+$/.test(normalized) ? normalized : /^\d+$/.test(normalized) ? `PMC${normalized}` : null;
}

function normalizeDoi(value) {
  const normalized = String(value ?? "").trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").toLowerCase();
  return /^10\.\d{4,9}\/\S+$/.test(normalized) ? normalized : null;
}

export function articleIdentityKeys(value) {
  const pmcid = normalizePmcid(value.pmcid);
  const doi = normalizeDoi(value.doi);
  const pmid = /^\d+$/.test(String(value.pmid ?? "")) ? String(value.pmid) : null;
  return [...new Set([pmcid ? `pmcid:${pmcid}` : null, doi ? `doi:${doi}` : null, pmid ? `pmid:${pmid}` : null, value.id ?? null].filter(Boolean))];
}

function exclusionKeys(values) {
  const keys = new Set();
  for (const item of values) {
    if (item && typeof item === "object") { for (const key of articleIdentityKeys(item)) keys.add(key); continue; }
    const value = String(item);
    keys.add(value);
    if (/^PMC\d+$/i.test(value)) keys.add(`pmcid:${value.toUpperCase()}`);
    const doi = normalizeDoi(value);
    if (doi) keys.add(`doi:${doi}`);
  }
  return keys;
}

export function deduplicateCandidates(items, excludeIds = []) {
  const seen = exclusionKeys(excludeIds);
  return items.filter((item) => {
    const keys = articleIdentityKeys(item);
    if (!keys.length || keys.some((key) => seen.has(key))) return false;
    for (const key of keys) seen.add(key);
    return true;
  });
}

function retracted(value) {
  // Eyelid retraction is a clinical topic; only publication-status markers count.
  return /^(?:retracted(?:\b|[-:])|retraction(?: of| notice| in|in\b|:|$)|withdrawn(?:\b|:)|expression of concern(?:\b|:))/i.test(String(value ?? "").trim());
}

export function selectReusableLicense(licenses) {
  for (const candidate of licenses ?? []) {
    const statement = String(candidate.statement ?? "");
    if (/non[ -]?commercial|no[ -]?derivatives|by-nc|by-nd|by-nc-nd/i.test(`${statement} ${candidate.type ?? ""}`)) continue;
    for (const input of candidate.urls ?? []) {
      let url;
      try { url = new URL(input); } catch { continue; }
      if (!["http:", "https:"].includes(url.protocol) || !["creativecommons.org", "www.creativecommons.org"].includes(url.hostname) || url.username || url.password || url.port) continue;
      const match = url.pathname.match(/^\/licenses\/(by|by-sa)\/(1\.0|2\.0|2\.5|3\.0|4\.0)(?:\/(?:deed\.[a-z-]+|legalcode))?\/?$/i);
      if (match) {
        const label = match[1].toLowerCase() === "by-sa" ? "CC BY-SA" : "CC BY";
        return { name: `${label} ${match[2]}`, spdx: `${label.replaceAll(" ", "-")}-${match[2]}`, url: `https://creativecommons.org/licenses/${match[1].toLowerCase()}/${match[2]}/`, statement, allowsDerivatives: true };
      }
      if (/^\/publicdomain\/zero\/1\.0(?:\/(?:deed\.[a-z-]+|legalcode))?\/?$/i.test(url.pathname)) {
        return { name: "CC0 1.0", spdx: "CC0-1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/", statement, allowsDerivatives: true };
      }
    }
  }
  return null;
}

export async function parseFullTextXml(xml) {
  if (typeof xml !== "string" || Buffer.byteLength(xml) > MAX_BYTES) throw new SourceError("source_too_large");
  return new Promise((resolve, reject) => {
    const child = spawn("python3", [XML_PARSER], { stdio: ["pipe", "pipe", "pipe"] });
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = () => { if (!settled) { settled = true; reject(new SourceError("source_xml_invalid")); } child.kill("SIGKILL"); };
    const timer = setTimeout(fail, 10_000);
    child.stdout.on("data", (chunk) => { size += chunk.length; if (size > MAX_BYTES * 2) fail(); else chunks.push(chunk); });
    child.stderr.resume();
    child.once("error", fail);
    child.stdin.once("error", fail);
    child.once("close", (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code !== 0) { fail(); return; }
      try { const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); settled = true; resolve(parsed); } catch { fail(); }
    });
    child.stdin.end(xml);
  });
}

export function sourceFromParsed(parsed, candidate, accessedAt = new Date().toISOString()) {
  const license = selectReusableLicense(parsed.licenses);
  if (!license) throw new SourceError("source_license_not_reusable");
  if (parsed.retractionMarkers?.some(retracted)) throw new SourceError("source_retracted");
  if (parsed.language && !/^en(?:g)?(?:-|$)/i.test(parsed.language)) throw new SourceError("source_not_english");
  const pmcid = normalizePmcid(parsed.ids?.pmcid ?? parsed.ids?.pmc ?? candidate.pmcid);
  if (!pmcid || (candidate.pmcid && normalizePmcid(candidate.pmcid) !== pmcid)) throw new SourceError("source_identity_mismatch");
  if (!parsed.sections?.length || !parsed.sections.some((section) => section.locator?.startsWith("jats:/article/body"))) throw new SourceError("source_fulltext_missing");
  const sections = parsed.sections.map((section) => ({ ...section, id: `${pmcid}:${section.id}` }));
  const articleUrl = `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`;
  const figures = (parsed.figures ?? []).map((figure) => {
    const localLicense = selectReusableLicense(figure.licenses);
    const uncertainCredit = /copyright|©|permission|reproduc|adapted|third.party|not included|excluded/i.test(`${figure.credit ?? ""} ${figure.caption ?? ""}`);
    const figureLicense = localLicense ?? (figure.licenses?.length || uncertainCredit ? null : license);
    return { id: figure.id, title: figure.title, caption: figure.caption, credit: figure.credit, sourceLocator: figure.sourceLocator,
      url: `${articleUrl}#${encodeURIComponent(figure.id)}`, license: figureLicense, licenseBasis: localLicense ? "figure" : figureLicense ? "article" : "undetermined", imageUrl: null,
      graphicHrefs: figure.graphicHrefs ?? [] };
  });
  // Index first-publication date can be earlier than the journal's eventual issue date.
  const publicationDate = [...(parsed.dates?.filter((entry) => /^(?:epub|electronic|ppub|print)$/.test(entry.type)).map((entry) => entry.date) ?? []), candidate.publicationDate]
    .filter((value) => typeof value === "string" && /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)).sort()[0] ?? null;
  if (publicationDate && publicationDate > shanghaiDate(accessedAt).slice(0, publicationDate.length)) throw new SourceError("source_future_publication");
  return {
    id: `pmcid:${pmcid}`, title: parsed.title || candidate.title, url: articleUrl,
    doi: normalizeDoi(parsed.ids?.doi ?? candidate.doi), pmid: /^\d+$/.test(String(parsed.ids?.pmid ?? candidate.pmid ?? "")) ? String(parsed.ids?.pmid ?? candidate.pmid) : null,
    pmcid, publicationDate, accessedAt, license,
    text: sections.map((section) => `[${section.id}] ${section.title}\n${section.text}`).join("\n\n"), sections, figures,
    specialty: candidate.specialty ?? null, topic: candidate.topic ?? null,
    journal: candidate.journal ?? null, authors: candidate.authors ?? [], publicationTypes: candidate.publicationTypes ?? [],
  };
}

function parseCandidate(item, context) {
  const types = item.pubTypeList?.pubType ?? [];
  const corrections = item.commentCorrectionList?.commentCorrection ?? [];
  if (item.isRetracted === "Y" || retracted(item.title) || types.some(retracted) || corrections.some((entry) => retracted(entry.type))) return null;
  if (item.isOpenAccess !== "Y" || !normalizePmcid(item.pmcid) || (item.language && !/^en(?:g)?$/i.test(item.language))) return null;
  // Known restrictive index licenses can be skipped before downloading; an allowed
  // index label never substitutes for checking the license in the full-text XML.
  if (/(?:^|[ -])(?:nc|nd)(?:$|[ -])|non[ -]?commercial|no[ -]?derivatives/i.test(String(item.license ?? ""))) return null;
  return {
    id: `pmcid:${normalizePmcid(item.pmcid)}`, pmcid: normalizePmcid(item.pmcid), pmid: item.source === "MED" ? String(item.id) : null,
    doi: normalizeDoi(item.doi), title: String(item.title ?? ""), url: `https://pmc.ncbi.nlm.nih.gov/articles/${normalizePmcid(item.pmcid)}/`,
    publicationDate: item.firstPublicationDate ?? null, journal: item.journalInfo?.journal?.title ?? null,
    authors: (item.authorList?.author ?? []).map((author) => author.fullName).filter(Boolean), publicationTypes: types,
    specialty: context.specialty ?? null, topic: typeof context.topic === "string" ? context.topic : context.topic?.id ?? null,
  };
}

function pubmedPublicationDate(value) {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{4})(?:[ /-]+([A-Za-z]{3}|\d{1,2})(?:[ /-]+(\d{1,2}))?)?$/);
  if (!match) return /^\d{4}\b/.test(value) ? value.slice(0, 4) : null;
  const [, year, monthText, dayText] = match;
  if (!monthText) return year;
  const month = /^\d+$/.test(monthText) ? Number(monthText) : "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(monthText.toLowerCase()) + 1;
  if (month < 1 || month > 12) return year;
  const date = `${year}-${String(month).padStart(2, "0")}`;
  if (!dayText) return date;
  const full = `${date}-${dayText.padStart(2, "0")}`;
  return Number.isFinite(Date.parse(full)) && new Date(full).toISOString().slice(0, 10) === full ? full : date;
}

function parsePubmedCandidate(item, pmid, context, today) {
  if (!item || item.error || String(item.uid) !== pmid) return null;
  const types = strings(item.pubtype);
  const languages = strings(item.lang);
  if (retracted(item.title) || types.some(retracted) || (languages.length && !languages.some((language) => /^en(?:g)?$/i.test(language)))) return null;
  const ids = Array.isArray(item.articleids) ? item.articleids : [];
  const pmcid = normalizePmcid(ids.find((id) => id.idtype === "pmc")?.value);
  if (context.requirePmcid && !pmcid) return null;
  const publicationDate = [pubmedPublicationDate(item.pubdate), pubmedPublicationDate(item.epubdate)].filter(Boolean).sort()[0] ?? null;
  if (publicationDate && publicationDate > today.slice(0, publicationDate.length)) return null;
  return {
    id: pmcid ? `pmcid:${pmcid}` : `pmid:${pmid}`, pmcid, pmid,
    doi: normalizeDoi(ids.find((id) => id.idtype === "doi")?.value), title: String(item.title ?? ""),
    url: pmcid ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/` : `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    publicationDate, journal: item.fulljournalname || item.source || null,
    authors: (Array.isArray(item.authors) ? item.authors : []).map((author) => author.name).filter((name) => typeof name === "string" && name),
    publicationTypes: types, specialty: context.specialty ?? null, topic: typeof context.topic === "string" ? context.topic : context.topic?.id ?? null,
  };
}

function pubmedTitleQuery(query) {
  // Curriculum queries contain phrases, words, parentheses and Boolean operators.
  // Apply the field to each term; Europe PMC's TITLE:(...) is not PubMed syntax.
  return query.replace(/"[^"]+"|[A-Za-z0-9-]+/g, (term) => /^(?:AND|OR|NOT)$/.test(term) ? term : `${term}[Title]`);
}

function maySupplementSearch(error) {
  return error instanceof SourceError && (["source_network_unavailable", "source_response_invalid"].includes(error.code) || /^source_http_(?:403|408|429|5\d\d)$/.test(error.code));
}

function eligibleCases(candidates) {
  return candidates.filter((candidate) => !NONHUMAN_TITLE.test(candidate.title) && !NONCASE_TITLE.test(candidate.title) &&
    !candidate.publicationTypes.some((type) => /clinical trial|review|observational study|preprint/i.test(type)))
    .sort((a, b) => Number(/\bcase report\b/i.test(b.title)) - Number(/\bcase report\b/i.test(a.title)));
}

function dateString(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) throw new SourceError("source_date_invalid");
  return date.toISOString().slice(0, 10);
}

function shanghaiDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) throw new SourceError("source_date_invalid");
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function createSourceClient({ fetchImpl = globalThis.fetch, timeoutMs = 20_000, retries = 2, minIntervalMs = 400, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = () => Date.now(), institutionalClient = null } = {}) {
  if (typeof fetchImpl !== "function" || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || !Number.isInteger(retries) || retries < 0 || retries > 5 || !Number.isFinite(minIntervalMs) || minIntervalMs < 0 ||
    (institutionalClient !== null && typeof institutionalClient?.fetchSource !== "function")) throw new SourceError("source_config_invalid");
  let queue = Promise.resolve();
  let lastRequest = -Infinity;

  async function fetchBounded(input) {
    let url = validateSourceUrl(input);
    for (let redirect = 0; redirect < 4; redirect++) {
      const response = await fetchImpl(url.href, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "application/json, application/xml;q=0.9, text/xml;q=0.8", "User-Agent": "OphthWorkbenchLearning/0.1 (public-literature-only)" } });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new SourceError("source_redirect_invalid");
        url = validateSourceUrl(new URL(location, url).href);
        continue;
      }
      if (!response.ok) {
        const error = new SourceError(`source_http_${response.status}`);
        error.retryable = response.status === 429 || response.status >= 500;
        const retryAfter = response.headers.get("retry-after");
        const retryMs = /^\d+$/.test(retryAfter ?? "") ? Number(retryAfter) * 1000 : Date.parse(retryAfter ?? "") - now();
        error.retryAfterMs = Number.isFinite(retryMs) ? Math.min(Math.max(retryMs, 0), 30_000) : null;
        await response.body?.cancel();
        throw error;
      }
      const declared = Number(response.headers.get("content-length"));
      if (declared > MAX_BYTES) { await response.body?.cancel(); throw new SourceError("source_too_large"); }
      const chunks = [];
      let size = 0;
      const reader = response.body?.getReader();
      if (!reader) throw new SourceError("source_empty");
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_BYTES) { await reader.cancel(); throw new SourceError("source_too_large"); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      return Buffer.concat(chunks).toString("utf8");
    }
    throw new SourceError("source_redirect_limit");
  }

  function request(input) {
    const pending = queue.then(async () => {
      for (let attempt = 0; attempt <= retries; attempt++) {
        const delay = Math.max(0, minIntervalMs - (now() - lastRequest));
        if (delay) await sleep(delay);
        lastRequest = now();
        try { return await fetchBounded(input); } catch (error) {
          const retryable = error instanceof SourceError ? error.retryable : true;
          if (!retryable || attempt === retries) throw error instanceof SourceError ? error : new SourceError("source_network_unavailable");
          await sleep(error.retryAfterMs ?? 500 * 2 ** attempt);
        }
      }
      throw new SourceError("source_network_unavailable");
    });
    queue = pending.catch(() => undefined);
    return pending;
  }

  async function searchCandidates({ query, limit = 20, cursor = "*", ...context }) {
    if (typeof query !== "string" || !query.trim() || query.length > 3000 || !Number.isInteger(limit) || limit < 1 || limit > 100 || typeof cursor !== "string" || cursor.length > 1000) throw new SourceError("source_query_invalid");
    const url = new URL("search", API_ROOT);
    url.search = new URLSearchParams({ query, resultType: "core", format: "json", pageSize: String(limit), cursorMark: cursor }).toString();
    let result;
    try { result = JSON.parse(await request(url.href)); } catch (error) { if (error instanceof SourceError) throw error; throw new SourceError("source_response_invalid"); }
    if (!Array.isArray(result.resultList?.result) || result.resultList.result.length > limit) throw new SourceError("source_response_invalid");
    return { candidates: deduplicateCandidates(result.resultList.result.map((item) => parseCandidate(item, context)).filter(Boolean), context.excludeIds), examinedCount: result.resultList.result.length, nextCursor: result.nextCursorMark ?? null, total: result.hitCount ?? null };
  }

  async function searchPubmedCandidates({ query, limit = 20, start = 0, requirePmcid = false, ...context } = {}) {
    if (typeof query !== "string" || !query.trim() || query.length > 3000 || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isInteger(start) || start < 0 || start + limit > 10_000 || typeof requirePmcid !== "boolean") throw new SourceError("source_query_invalid");
    async function jsonRequest(endpoint, params) {
      const url = new URL(endpoint, PUBMED_API_ROOT);
      url.search = new URLSearchParams({ db: "pubmed", retmode: "json", tool: "OphthWorkbenchLearning", ...params }).toString();
      try {
        const result = JSON.parse(await request(url.href));
        if (!result || typeof result !== "object" || result.error) throw new SourceError("source_response_invalid");
        return result;
      } catch (error) { if (error instanceof SourceError) throw error; throw new SourceError("source_response_invalid"); }
    }
    const searched = (await jsonRequest("esearch.fcgi", { term: requirePmcid ? `(${query}) AND "pubmed pmc"[sb]` : query,
      retstart: String(start), retmax: String(limit), sort: "pub_date" })).esearchresult;
    const total = Number(searched?.count);
    if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(searched?.idlist) || searched.idlist.length > limit ||
      !searched.idlist.every((id) => typeof id === "string" && /^\d+$/.test(id))) throw new SourceError("source_response_invalid");
    const ids = [...new Set(searched.idlist)];
    const nextStart = ids.length && start + searched.idlist.length < Math.min(total, 10_000) ? start + searched.idlist.length : null;
    if (!ids.length) return { candidates: [], examinedCount: 0, nextStart: null, total };
    const summaries = (await jsonRequest("esummary.fcgi", { id: ids.join(",") })).result;
    if (!summaries || !Array.isArray(summaries.uids) || ids.some((id) => !summaries[id])) throw new SourceError("source_response_invalid");
    const candidates = ids.map((id) => parsePubmedCandidate(summaries[id], id, { ...context, requirePmcid }, shanghaiDate(now()))).filter(Boolean);
    return { candidates: deduplicateCandidates(candidates, context.excludeIds), examinedCount: searched.idlist.length, nextStart, total };
  }

  async function searchCaseCandidates({ specialty, topic, since = `${new Date(now()).getUTCFullYear() - 5}-01-01`, limit = 20, excludeIds = [] } = {}) {
    if (specialty && !SPECIALTY_QUERIES[specialty]) throw new SourceError("source_specialty_invalid");
    const ophthalmology = SPECIALTY_QUERIES[specialty] ?? "(TITLE_ABS:eye OR TITLE_ABS:ocular OR TITLE_ABS:ophthalmic OR TITLE_ABS:ophthalmology)";
    const query = `${ophthalmology} AND (PUB_TYPE:"Case Reports" OR TITLE:"case report") AND OPEN_ACCESS:Y AND LANG:eng AND FIRST_PDATE:[${dateString(since)} TO ${shanghaiDate(now())}] NOT PUB_TYPE:"Retracted Publication" NOT PUB_TYPE:"Retraction of Publication" NOT PUB_TYPE:"Clinical Trial" ${HUMAN_CASE_FILTER} sort_date:y`;
    const pubmedTerms = ophthalmology.replace(/TITLE_ABS:("[^"]+"|[\w-]+)/g, "$1[Title/Abstract]");
    const pubmedQuery = `${pubmedTerms} AND ("Case Reports"[Publication Type] OR "case report"[Title]) AND english[Language] AND ${dateString(since).replaceAll("-", "/")}:${shanghaiDate(now()).replaceAll("-", "/")}[Date - Publication] NOT "Clinical Trial"[Publication Type] ${PUBMED_EXCLUSIONS} ${PUBMED_HUMAN_FILTER}`;
    let candidates = [];
    let openCandidates = [];
    try { candidates = eligibleCases((await searchPubmedCandidates({ query: pubmedQuery, limit, specialty, topic, excludeIds, requirePmcid: !institutionalClient })).candidates); }
    catch (error) { if (!maySupplementSearch(error)) throw error; }
    if (institutionalClient || candidates.length < limit) {
      try {
        const supplement = await searchCandidates({ query, limit, specialty, topic, excludeIds: [...excludeIds, ...candidates] });
        openCandidates = eligibleCases(supplement.candidates);
        candidates.push(...openCandidates);
      } catch (error) { if (!candidates.length || !maySupplementSearch(error)) throw error; }
    }
    const combined = eligibleCases(deduplicateCandidates(candidates, excludeIds));
    if (!institutionalClient) return combined.slice(0, limit);
    // Keep an open-full-text reserve inside the existing worker attempt budget;
    // a page of subscription-only citations must not crowd out all OA choices.
    const openReserve = deduplicateCandidates([...openCandidates, ...combined.filter((candidate) => candidate.pmcid)]).slice(0, Math.max(1, Math.floor(limit / 2)));
    return deduplicateCandidates([...combined.slice(0, limit - openReserve.length), ...openReserve, ...combined]).slice(0, limit);
  }

  async function fetchPublicSource(candidate) {
    const pmcid = normalizePmcid(candidate?.pmcid);
    if (!pmcid) throw new SourceError("source_identity_invalid");
    let xml;
    try { xml = await request(`${API_ROOT}${pmcid}/fullTextXML`); }
    catch (error) {
      if (!(error instanceof SourceError) || !["source_http_404", "source_http_503"].includes(error.code)) throw error;
      const fallback = new URL(PMC_OAI);
      fallback.search = new URLSearchParams({ verb: "GetRecord", identifier: `oai:pubmedcentral.nih.gov:${pmcid.slice(3)}`, metadataPrefix: "pmc" }).toString();
      xml = await request(fallback.href);
    }
    return sourceFromParsed(await parseFullTextXml(xml), candidate, new Date(now()).toISOString());
  }

  async function fetchSource(candidate) {
    if (!institutionalClient) return fetchPublicSource(candidate);
    if (!normalizePmcid(candidate?.pmcid)) return institutionalClient.fetchSource(candidate);
    try { return await fetchPublicSource(candidate); }
    catch (error) {
      // Institutional access is an alternate full-text route, not permission to
      // accept a retraction, future publication, identity mismatch or unsafe XML.
      if (!(error instanceof SourceError) || !["source_license_not_reusable", "source_fulltext_missing", "source_network_unavailable", "source_http_403", "source_http_404", "source_http_503"].includes(error.code)) throw error;
      return institutionalClient.fetchSource(candidate);
    }
  }

  async function searchLearnSources({ topic, limit = 3, minimum = 2, excludeIds = [], retrievalBudget = { candidateRecords: 40, fullTexts: 12 } } = {}) {
    if (!topic || typeof topic.query !== "string" || !Number.isInteger(minimum) || minimum < 2 || !Number.isInteger(limit) || limit < minimum || limit > 10) throw new SourceError("source_query_invalid");
    if (!retrievalBudget || !Number.isInteger(retrievalBudget.candidateRecords) || retrievalBudget.candidateRecords < 0 || retrievalBudget.candidateRecords > 40 ||
      !Number.isInteger(retrievalBudget.fullTexts) || retrievalBudget.fullTexts < 0 || retrievalBudget.fullTexts > 12) throw new SourceError("source_query_invalid");
    const query = `TITLE:(${topic.query}) AND (PUB_TYPE:Review OR PUB_TYPE:Guideline OR PUB_TYPE:"Practice Guideline" OR TITLE:guideline OR TITLE:consensus) AND OPEN_ACCESS:Y AND LANG:eng AND FIRST_PDATE:[* TO ${shanghaiDate(now())}] NOT PUB_TYPE:"Retracted Publication" NOT PUB_TYPE:"Retraction of Publication" NOT PUB_TYPE:"Case Reports" ${HUMAN_CASE_FILTER} sort_date:y`;
    const pubmedQuery = `(${pubmedTitleQuery(topic.query)}) AND (Review[Publication Type] OR Guideline[Publication Type] OR "Practice Guideline"[Publication Type] OR guideline[Title] OR consensus[Title]) AND english[Language] AND 1000:${shanghaiDate(now()).replaceAll("-", "/")}[Date - Publication] NOT "Case Reports"[Publication Type] ${PUBMED_EXCLUSIONS} ${PUBMED_HUMAN_FILTER}`;
    const results = [];
    const exclusions = [...excludeIds];
    const seen = new Set();
    // The worker shares this budget across fallback topics: at most 40 candidate
    // records and 12 full texts in total, with no extra provider calls.
    // Reserve retrieval capacity for the open supplement when PubMed's records
    // have unusable reuse terms or institutional access is unavailable.
    let attempted = 0;
    let unavailable = null;
    const pubmedAllowance = Math.min(6, Math.ceil(retrievalBudget.fullTexts / 2));
    const pubmedCandidateAllowance = Math.ceil(retrievalBudget.candidateRecords / 2);
    for (const backend of ["pubmed", "europe-pmc"]) {
      if (results.length >= limit || retrievalBudget.fullTexts === 0 || retrievalBudget.candidateRecords === 0) break;
      let found;
      try {
        const pageSize = Math.min(20, retrievalBudget.candidateRecords, backend === "pubmed" ? pubmedCandidateAllowance : 40);
        found = backend === "pubmed" ? await searchPubmedCandidates({ query: pubmedQuery, limit: pageSize, specialty: topic.specialty, topic, excludeIds: exclusions, requirePmcid: !institutionalClient }) :
          await searchCandidates({ query, limit: pageSize, specialty: topic.specialty, topic, excludeIds: exclusions });
        retrievalBudget.candidateRecords -= found.examinedCount;
      } catch (error) {
        if (!maySupplementSearch(error) || (backend === "europe-pmc" && results.length < minimum)) throw error;
        continue;
      }
      for (const candidate of found.candidates) {
        if (results.length >= limit || retrievalBudget.fullTexts === 0 || (backend === "pubmed" && attempted >= pubmedAllowance)) break;
        const keys = articleIdentityKeys(candidate);
        if (keys.some((key) => seen.has(key))) continue;
        if (NONHUMAN_TITLE.test(candidate.title) || candidate.publicationTypes.some((type) => /preprint|case reports|case-report/i.test(type)) ||
          !(candidate.publicationTypes.some((type) => /review|guideline/i.test(type)) || /\bguideline|\bconsensus/i.test(candidate.title))) continue;
        for (const key of keys) seen.add(key);
        attempted++;
        retrievalBudget.fullTexts--;
        try {
          const source = await fetchSource(candidate);
          if (!deduplicateCandidates([source], exclusions).length) continue;
          results.push(source);
          exclusions.push(...articleIdentityKeys(source));
        } catch (error) {
          if (institutionalClient && ["source_institutional_unavailable", "source_institutional_limit"].includes(error?.code)) continue;
          // An unavailable optional source must not discard two verified full
          // texts. If fewer than the required minimum remain, retain the outage.
          if (maySupplementSearch(error)) { unavailable = error; continue; }
          if (!(error instanceof SourceError) || !["source_license_not_reusable", "source_retracted", "source_not_english", "source_fulltext_missing", "source_future_publication", "source_http_404"].includes(error.code)) throw error;
        }
      }
    }
    if (results.length < minimum) throw unavailable ?? new SourceError("source_insufficient");
    return results;
  }

  return { searchCandidates, searchPubmedCandidates, searchCaseCandidates, fetchSource, searchLearnSources };
}

export const sourceDocumentation = Object.freeze({
  checkedAt: "2026-09-22",
  pubmedEutilities: "https://www.ncbi.nlm.nih.gov/books/NBK25499/",
  pubmedSearch: "https://pubmed.ncbi.nlm.nih.gov/help/",
  pubmedMetadata: "https://pmc.ncbi.nlm.nih.gov/tools/get-metadata/",
  europePmcRest: "https://dev.europepmc.org/RestfulWebService",
  europePmcReuse: "https://europepmc.org/downloads/openaccess",
  pmcOai: "https://pmc.ncbi.nlm.nih.gov/tools/oai/",
});

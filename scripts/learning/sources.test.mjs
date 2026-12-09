import assert from "node:assert/strict";
import { test } from "node:test";
import { articleIdentityKeys, createSourceClient, deduplicateCandidates, parseFullTextXml, selectReusableLicense, sourceFromParsed, validateSourceUrl } from "./sources.mjs";

// Entirely synthetic publications. No real article text, patients, or licenses are copied.
const xml = ({ pmcid = "PMC900000001", license = "https://creativecommons.org/licenses/by/4.0/", title = "Synthetic corneal teaching case report", body = "Synthetic case content only.", articleType = "case-report", figureCredit = "" } = {}) => `<?xml version="1.0"?><article xmlns:xlink="http://www.w3.org/1999/xlink" xml:lang="en" article-type="${articleType}"><front><article-meta><article-id pub-id-type="pmc">${pmcid.slice(3)}</article-id><article-id pub-id-type="doi">10.9999/SYNTHETIC-${pmcid}</article-id><title-group><article-title>${title}</article-title></title-group><pub-date pub-type="epub"><year>2025</year><month>04</month><day>03</day></pub-date><permissions><license xlink:href="${license}"><license-p>Creative Commons synthetic license fixture.</license-p></license></permissions><abstract><p>Synthetic abstract.</p></abstract></article-meta></front><body><sec id="synthetic-sec"><title>Synthetic case presentation</title><p id="synthetic-p1">${body}</p><sec><title>Synthetic details</title><p>Another synthetic paragraph.</p></sec><table-wrap id="table1"><label>Table 1</label><caption><p>Synthetic table</p></caption><table><tr><th>Label</th><th>Value</th></tr><tr><td>Fixture</td><td>1</td></tr></table></table-wrap><fig id="fig1"><label>Figure 1</label><caption><p>Synthetic figure caption.</p></caption>${figureCredit ? `<attrib>${figureCredit}</attrib>` : ""}<graphic xlink:href="synthetic.jpg"/></fig></sec></body></article>`;
const candidate = { id: "pmcid:PMC900000001", pmcid: "PMC900000001", title: "Synthetic case report", specialty: "anterior-segment", topic: "synthetic-topic", publicationTypes: ["Case Reports"] };
const core = (pmcid, extra = {}) => ({ id: pmcid.slice(3), source: "MED", pmcid, title: "Synthetic corneal case report", isOpenAccess: "Y", language: "eng", doi: `10.9999/${pmcid}`, pubTypeList: { pubType: ["Case Reports"] }, ...extra });
const pubmed = (pmid, pmcid, extra = {}) => ({ uid: pmid, title: "Synthetic corneal case report", lang: ["eng"], pubtype: ["Case Reports"],
  pubdate: "2025 May", epubdate: "2025 Apr 3", fulljournalname: "Synthetic Ophthalmology", authors: [{ name: "Synthetic Author" }],
  articleids: [{ idtype: "pubmed", value: pmid }, { idtype: "doi", value: `10.9999/${pmcid ?? pmid}` }, ...(pmcid ? [{ idtype: "pmc", value: pmcid }] : [])], ...extra });

test("API URL allowlist refuses non-HTTPS, credentials, ports, hosts, and unapproved paths", () => {
  assert.equal(validateSourceUrl("https://www.ebi.ac.uk/europepmc/webservices/rest/PMC900000001/fullTextXML").hostname, "www.ebi.ac.uk");
  for (const endpoint of ["esearch", "esummary"]) assert.equal(validateSourceUrl(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/${endpoint}.fcgi?db=pubmed&retmode=json`).hostname, "eutils.ncbi.nlm.nih.gov");
  for (const url of ["http://www.ebi.ac.uk/europepmc/webservices/rest/search", "https://127.0.0.1/europepmc/webservices/rest/search", "https://www.ebi.ac.uk.evil.invalid/europepmc/webservices/rest/search", "https://user:secret@www.ebi.ac.uk/europepmc/webservices/rest/search", "https://www.ebi.ac.uk:444/europepmc/webservices/rest/search", "https://www.ebi.ac.uk/arbitrary", "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi", "https://eutils.ncbi.nlm.nih.gov.evil.invalid/entrez/eutils/esearch.fcgi", "file:///tmp/file"]) assert.throws(() => validateSourceUrl(url), /source_url/);
});

test("PubMed ESearch and ESummary map identifiers and dates without treating metadata as full text", async () => {
  const requested = [];
  const records = [pubmed("900001", "PMC900000001"), pubmed("900002", null, { epubdate: "", pubdate: "2025 May" }),
    pubmed("900003", "PMC900000003", { pubtype: ["Retracted Publication"] }), pubmed("900004", "PMC900000004", { pubdate: "2099 Jan 1", epubdate: "2099 Jan 1" })];
  const client = createSourceClient({ now: () => Date.parse("2026-09-22T00:00:00Z"), minIntervalMs: 0, retries: 0, fetchImpl: async (input) => {
    const url = new URL(input); requested.push(url);
    assert.equal(url.hostname, "eutils.ncbi.nlm.nih.gov");
    assert.equal(url.searchParams.get("db"), "pubmed");
    assert.equal(url.searchParams.get("retmode"), "json");
    if (url.pathname.endsWith("esearch.fcgi")) return Response.json({ esearchresult: { count: "6", idlist: records.map(({ uid }) => uid) } });
    assert.equal(url.searchParams.get("id"), "900001,900002,900003,900004");
    return Response.json({ result: { uids: records.map(({ uid }) => uid), ...Object.fromEntries(records.map((record) => [record.uid, record])) } });
  } });
  const found = await client.searchPubmedCandidates({ query: "cornea[Title]", limit: 4, specialty: "anterior-segment" });
  assert.deepEqual(found.candidates.map(({ pmid }) => pmid), ["900001", "900002"]);
  assert.equal(found.nextStart, 4);
  assert.equal(found.candidates[0].doi, "10.9999/pmc900000001");
  assert.equal(found.candidates[0].publicationDate, "2025-04-03");
  assert.equal(found.candidates[0].journal, "Synthetic Ophthalmology");
  assert.deepEqual(found.candidates[0].authors, ["Synthetic Author"]);
  assert.equal(found.candidates[1].publicationDate, "2025-05", "missing day must not be invented");
  assert.equal(found.candidates[1].id, "pmid:900002");
  assert.equal(found.candidates[1].pmcid, null);
  await assert.rejects(client.fetchSource(found.candidates[1]), /source_identity_invalid/);
  assert.equal(requested.length, 2, "citation without a supported full-text identifier must not trigger a full-text request");
  const daily = await client.searchPubmedCandidates({ query: "cornea[Title]", limit: 4, requirePmcid: true });
  assert.deepEqual(daily.candidates.map(({ pmid }) => pmid), ["900001"]);
  assert.match(requested[2].searchParams.get("term"), /"pubmed pmc"\[sb\]/);
  assert.equal(requested[0].searchParams.get("retmax"), "4");
  assert.equal(requested[0].searchParams.get("sort"), "pub_date");
});

test("PubMed Case results are preferred and an insufficient page is supplemented without duplicate identities", async () => {
  const requested = [];
  const records = [pubmed("900001", "PMC900000001"), pubmed("900002", "PMC900000002", { title: "Two cases of synthetic corneal disease" })];
  const client = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async (input) => {
    const url = new URL(input); requested.push(url);
    if (url.pathname.endsWith("esearch.fcgi")) return Response.json({ esearchresult: { count: "2", idlist: records.map(({ uid }) => uid) } });
    if (url.pathname.endsWith("esummary.fcgi")) return Response.json({ result: { uids: records.map(({ uid }) => uid), ...Object.fromEntries(records.map((record) => [record.uid, record])) } });
    return Response.json({ resultList: { result: [core("PMC900000099", { doi: "10.9999/PMC900000001" }), core("PMC900000003")] } });
  } });
  const found = await client.searchCaseCandidates({ specialty: "anterior-segment", limit: 2 });
  assert.deepEqual(found.map(({ pmcid }) => pmcid), ["PMC900000001", "PMC900000003"]);
  assert.deepEqual(requested.map(({ hostname }) => hostname), ["eutils.ncbi.nlm.nih.gov", "eutils.ncbi.nlm.nih.gov", "www.ebi.ac.uk"]);
  assert.match(requested[0].searchParams.get("term"), /corneal\[Title\/Abstract\]/);
  assert.match(requested[0].searchParams.get("term"), /"Case Reports"\[Publication Type\]/);
  assert.ok(!requested[0].searchParams.get("term").includes("TITLE_ABS:"));
});

test("institutional full-text routing keeps public access first and never bypasses a retraction", async () => {
  const withoutPmc = { ...candidate, id: "pmid:900009", pmcid: null, pmid: "900009", doi: "10.9999/synthetic-subscription" };
  const institutionalSource = { ...withoutPmc, title: "Synthetic authorized complete article", url: "https://doi.org/10.9999/synthetic-subscription",
    text: "Synthetic full article fixture.", sections: [{ id: "synthetic-section", locator: "article:section-1", text: "Synthetic full article fixture." }], figures: [] };
  let publicCalls = 0; let institutionalCalls = 0; let mode = "open";
  const client = createSourceClient({ minIntervalMs: 0, retries: 0,
    institutionalClient: { async fetchSource() { institutionalCalls++; return institutionalSource; } },
    fetchImpl: async () => {
      publicCalls++;
      if (mode === "missing") return new Response(null, { status: 404 });
      return new Response(xml({ license: mode === "restricted" ? "https://creativecommons.org/licenses/by-nc/4.0/" : undefined,
        title: mode === "retracted" ? "Retracted: synthetic article" : undefined }));
    },
  });
  assert.equal(await client.fetchSource(withoutPmc), institutionalSource);
  assert.equal(publicCalls, 0);
  assert.equal((await client.fetchSource(candidate)).license.name, "CC BY 4.0");
  assert.equal(institutionalCalls, 1, "usable open text must not consume institutional retrieval");
  mode = "restricted";
  assert.equal(await client.fetchSource(candidate), institutionalSource);
  mode = "missing";
  assert.equal(await client.fetchSource(candidate), institutionalSource);
  assert.equal(institutionalCalls, 3);
  mode = "retracted";
  await assert.rejects(client.fetchSource(candidate), /source_retracted/);
  assert.equal(institutionalCalls, 3);
  await assert.rejects(createSourceClient().fetchSource(withoutPmc), /source_identity_invalid/);
});

test("institutional Case search includes non-PMC citations and reserves open candidates inside its limit", async () => {
  const records = ["900001", "900002", "900003", "900004"].map((id) => pubmed(id, null));
  let pubmedQuery;
  const client = createSourceClient({ minIntervalMs: 0, retries: 0,
    institutionalClient: { async fetchSource() { assert.fail("candidate lookup must not download subscription text"); } },
    fetchImpl: async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("esearch.fcgi")) { pubmedQuery = url.searchParams.get("term"); return Response.json({ esearchresult: { count: "4", idlist: records.map(({ uid }) => uid) } }); }
      if (url.pathname.endsWith("esummary.fcgi")) return Response.json({ result: { uids: records.map(({ uid }) => uid), ...Object.fromEntries(records.map((record) => [record.uid, record])) } });
      return Response.json({ resultList: { result: [core("PMC900000091"), core("PMC900000092")] } });
    },
  });
  const found = await client.searchCaseCandidates({ specialty: "anterior-segment", limit: 4 });
  assert.equal(pubmedQuery.includes('"pubmed pmc"[sb]'), false);
  assert.deepEqual(found.map(({ id }) => id), ["pmid:900001", "pmid:900002", "pmcid:PMC900000091", "pmcid:PMC900000092"]);
});

test("institutional Learn unavailability and daily limit continue to complete open sources", async () => {
  const records = ["900001", "900002"].map((id) => pubmed(id, null, { title: "Synthetic learning review", pubtype: ["Review"] }));
  const institutionalIds = [];
  let pubmedQuery;
  const client = createSourceClient({ minIntervalMs: 0, retries: 0,
    institutionalClient: { async fetchSource(record) {
      institutionalIds.push(record.pmid);
      throw Object.assign(new Error("Unavailable synthetic fixture"), { code: institutionalIds.length === 1 ? "source_institutional_unavailable" : "source_institutional_limit" });
    } },
    fetchImpl: async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("esearch.fcgi")) { pubmedQuery = url.searchParams.get("term"); return Response.json({ esearchresult: { count: "2", idlist: records.map(({ uid }) => uid) } }); }
      if (url.pathname.endsWith("esummary.fcgi")) return Response.json({ result: { uids: records.map(({ uid }) => uid), ...Object.fromEntries(records.map((record) => [record.uid, record])) } });
      if (url.pathname.endsWith("/search")) return Response.json({ resultList: { result: [core("PMC900000091", { pubTypeList: { pubType: ["Review"] } }), core("PMC900000092", { pubTypeList: { pubType: ["Review"] } })] } });
      return new Response(xml({ pmcid: url.pathname.match(/PMC\d+/)[0] }));
    },
  });
  const sources = await client.searchLearnSources({ topic: { id: "synthetic-topic", query: '"synthetic learning"', specialty: "retina" }, limit: 2 });
  assert.equal(pubmedQuery.includes('"pubmed pmc"[sb]'), false);
  assert.deepEqual(institutionalIds, ["900001", "900002"]);
  assert.deepEqual(sources.map(({ pmcid }) => pmcid), ["PMC900000091", "PMC900000092"]);
  assert.ok(sources.every(({ sections, license }) => sections.length > 0 && license.name === "CC BY 4.0"));
});

test("licenses allow CC BY, CC BY-SA, CC0 but reject NC, ND, deceptive and unknown URLs", () => {
  for (const suffix of ["licenses/by/4.0/", "licenses/by/4.0/legalcode", "licenses/by-sa/3.0/", "publicdomain/zero/1.0/"]) assert.ok(selectReusableLicense([{ urls: [`https://creativecommons.org/${suffix}`], statement: "Synthetic terms" }]));
  for (const suffix of ["licenses/by-nc/4.0/", "licenses/by-nd/4.0/", "licenses/by-nc-nd/4.0/", "unknown"]) assert.equal(selectReusableLicense([{ urls: [`https://creativecommons.org/${suffix}`] }]), null);
  assert.equal(selectReusableLicense([{ urls: ["https://creativecommons.org.evil.invalid/licenses/by/4.0/"] }]), null);
  assert.equal(selectReusableLicense([{ urls: ["https://creativecommons.org/licenses/by/4.0/"], statement: "Non-commercial use only." }]), null);
  assert.equal(selectReusableLicense([{ urls: [], statement: "Open access, terms unspecified" }]), null);
});

test("JATS preserves paragraph locators, nested headings, table boundaries, and figure metadata", async () => {
  const parsed = await parseFullTextXml(xml());
  const source = sourceFromParsed(parsed, candidate, "2026-09-16T00:00:00Z");
  assert.equal(source.pmcid, candidate.pmcid);
  assert.equal(source.doi, "10.9999/synthetic-pmc900000001");
  assert.equal(source.publicationDate, "2025-04-03");
  assert.ok(source.sections.some((section) => section.originalId === "synthetic-p1" && section.text === "Synthetic case content only."));
  assert.ok(source.sections.some((section) => section.title === "Synthetic case presentation / Synthetic details"));
  assert.ok(source.sections.some((section) => section.text.includes("Label | Value\nFixture | 1")));
  assert.equal(new Set(source.sections.map((section) => section.id)).size, source.sections.length);
  assert.ok(source.sections.every((section) => section.locator.startsWith("jats:/article/")));
  assert.equal(source.figures[0].imageUrl, null);
  assert.equal(source.figures[0].licenseBasis, "article");
  assert.equal(source.figures[0].url, "https://pmc.ncbi.nlm.nih.gov/articles/PMC900000001/#fig1");
  const thirdParty = sourceFromParsed(await parseFullTextXml(xml({ figureCredit: "Reproduced with permission from synthetic fixture holder." })), candidate);
  assert.equal(thirdParty.figures[0].license, null);
});

test("JATS rejects entity expansion, wrong identity, retractions and unusable licenses", async () => {
  await assert.rejects(parseFullTextXml('<!DOCTYPE article [<!ENTITY x "secret">]><article>&x;</article>'), /source_xml_invalid/);
  assert.throws(() => sourceFromParsed({ licenses: [], sections: [] }, candidate), /license/);
  const wrong = await parseFullTextXml(xml({ pmcid: "PMC900000002" }));
  assert.throws(() => sourceFromParsed(wrong, candidate), /identity_mismatch/);
  const retraction = await parseFullTextXml(xml({ title: "Retracted: synthetic case", articleType: "retraction" }));
  assert.throws(() => sourceFromParsed(retraction, candidate), /source_retracted/);
  const clinical = await parseFullTextXml(xml({ title: "Upper eyelid retraction: a synthetic case report" }));
  assert.ok(sourceFromParsed(clinical, candidate));
});

test("JATS preserves scientific exponents, chemical subscripts, dose units, and inline tails", async () => {
  const body = "Synthetic assay: 6.25 × 10<sup>3</sup> copies/mL. Synthetic dose: 2 mg·kg<sup>−1</sup>·day<sup>−1</sup>. H<sub>2</sub>O and <italic>O<sub>2</sub></italic> remain distinct. The formula is x<sup><italic>n</italic> + 1</sup> + y<sub>i + 1</sub>.";
  const expected = "Synthetic assay: 6.25 × 10^3 copies/mL. Synthetic dose: 2 mg·kg^−1·day^−1. H_2O and O_2 remain distinct. The formula is x^(n + 1) + y_(i + 1).";
  const source = sourceFromParsed(await parseFullTextXml(xml({ body })), candidate);
  const paragraph = source.sections.find((section) => section.originalId === "synthetic-p1");
  assert.equal(paragraph.text, expected);
  assert.ok(source.text.includes(expected), "generation and evidence validation share the canonical text");
  assert.equal(paragraph.locator, "jats:/article/body[1]/sec[1]/p[1]");
});

test("future publication is rejected using Shanghai date while earlier online-first remains usable", async () => {
  const parsed = await parseFullTextXml(xml());
  parsed.dates = [{ type: "epub", date: "2026-09-17" }];
  assert.throws(() => sourceFromParsed(parsed, candidate, "2026-09-16T08:00:00Z"), /source_future_publication/);
  assert.equal(sourceFromParsed(parsed, candidate, "2026-09-16T18:00:00Z").publicationDate, "2026-09-17");
  assert.equal(sourceFromParsed(parsed, { ...candidate, publicationDate: "2026-09-15" }, "2026-09-16T08:00:00Z").publicationDate, "2026-09-15");
});

test("identifiers deduplicate DOI aliases, PMCID aliases and PMID across candidates", () => {
  const items = [{ pmcid: "PMC900000001", doi: "https://doi.org/10.9999/ABC", pmid: "900000001" }, { pmcid: "PMC900000002", doi: "10.9999/abc" }, { pmcid: "PMC900000003", pmid: "900000001" }, { pmcid: "PMC900000004" }];
  assert.equal(deduplicateCandidates(items).length, 2);
  assert.equal(deduplicateCandidates(items, ["PMC900000001", "PMC900000004", "doi:10.9999/abc", "pmid:900000001"]).length, 0);
  assert.ok(articleIdentityKeys(items[0]).includes("doi:10.9999/abc"));
});

test("PubMed unavailability falls back to Europe PMC with retraction and single-case filtering", async () => {
  let requested;
  const client = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async (url) => {
    requested = new URL(url);
    if (requested.hostname === "eutils.ncbi.nlm.nih.gov") return new Response(null, { status: 503 });
    return Response.json({ resultList: { result: [core("PMC900000001", { title: "Synthetic single-eye presentation" }), core("PMC900000002"), core("PMC900000003", { title: "Retraction: synthetic case report" }), core("PMC900000004", { title: "Two cases of synthetic corneal disease" }), core("PMC900000005", { isRetracted: "Y" }), core("PMC900000006", { isOpenAccess: "N" }), core("PMC900000007", { title: "Synthetic corneal disease in a rabbit: a case report" }), core("PMC900000008", { title: "Synthetic corneal feasibility study", pubTypeList: { pubType: ["Clinical Trial", "Case Reports"] } })] } });
  } });
  const found = await client.searchCaseCandidates({ specialty: "anterior-segment" });
  assert.deepEqual(found.map((item) => item.pmcid), ["PMC900000002", "PMC900000001"]);
  assert.equal(requested.searchParams.get("resultType"), "core");
  assert.match(requested.searchParams.get("query"), /TITLE_ABS:corneal/);
});

test("requests retry 429 using Retry-After and serialize rate-limited concurrent calls", async () => {
  let time = 0; let calls = 0; let active = 0; let maxActive = 0;
  const delays = [];
  const client = createSourceClient({ now: () => time, minIntervalMs: 400, sleep: async (ms) => { delays.push(ms); time += ms; }, fetchImpl: async () => {
    calls++; active++; maxActive = Math.max(maxActive, active);
    await Promise.resolve(); active--;
    return calls === 1 ? new Response("", { status: 429, headers: { "Retry-After": "1" } }) : Response.json({ resultList: { result: [] } });
  } });
  await Promise.all([client.searchCandidates({ query: "synthetic" }), client.searchCandidates({ query: "synthetic" })]);
  assert.equal(calls, 3);
  assert.equal(maxActive, 1);
  assert.ok(delays.includes(1000));
  assert.ok(delays.includes(400));
});

test("redirects never reach an unapproved host and permanent HTTP failures do not retry", async () => {
  let calls = 0;
  const client = createSourceClient({ minIntervalMs: 0, fetchImpl: async () => { calls++; return new Response(null, { status: 302, headers: { Location: "https://127.0.0.1/private" } }); } });
  await assert.rejects(client.searchCandidates({ query: "synthetic" }), /source_url_forbidden/);
  assert.equal(calls, 1);
  const missing = createSourceClient({ minIntervalMs: 0, fetchImpl: async () => { calls++; return new Response(null, { status: 400 }); } });
  await assert.rejects(missing.searchCandidates({ query: "synthetic" }), /source_http_400/);
  assert.equal(calls, 2);
});

test("full-text falls back only to official PMC OAI and remains license checked", async () => {
  const requested = [];
  const client = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async (url) => {
    requested.push(url);
    return requested.length === 1 ? new Response(null, { status: 404 }) : new Response(`<OAI-PMH><GetRecord><record><metadata>${xml().replace('<?xml version="1.0"?>', "")}</metadata></record></GetRecord></OAI-PMH>`);
  } });
  assert.equal((await client.fetchSource(candidate)).pmcid, candidate.pmcid);
  assert.equal(new URL(requested[1]).hostname, "pmc.ncbi.nlm.nih.gov");
  assert.equal(new URL(requested[1]).searchParams.get("identifier"), "oai:pubmedcentral.nih.gov:900000001");
});

test("PubMed Learn falls back when unavailable and still requires two reusable complete publications", async () => {
  let searchQuery;
  const client = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async (url) => {
    if (new URL(url).hostname === "eutils.ncbi.nlm.nih.gov") return new Response(null, { status: 503 });
    if (new URL(url).pathname.endsWith("/search")) {
      searchQuery = new URL(url).searchParams.get("query");
      return Response.json({ resultList: { result: [core("PMC900000001", { pubTypeList: { pubType: ["Review"] } }), core("PMC900000002", { pubTypeList: { pubType: ["Review"] } }), core("PMC900000003", { pubTypeList: { pubType: ["Review"] } })] } });
    }
    const pmcid = url.match(/PMC\d+/)[0];
    return new Response(xml({ pmcid, license: pmcid === "PMC900000001" ? "https://creativecommons.org/licenses/by-nd/4.0/" : "https://creativecommons.org/licenses/by/4.0/" }));
  } });
  const documents = await client.searchLearnSources({ topic: { id: "synthetic-topic", query: '"synthetic topic"', specialty: "retina" }, limit: 2 });
  assert.deepEqual(documents.map((document) => document.pmcid), ["PMC900000002", "PMC900000003"]);
  assert.match(searchQuery, /^TITLE:\("synthetic topic"\)/);
  await assert.rejects(client.searchLearnSources({ topic: { id: "synthetic-topic", query: '"synthetic topic"', specialty: "retina" }, excludeIds: ["PMC900000003"] }), /source_insufficient/);
});

test("response size limits stop oversized downloads and timeout errors reveal no URLs or text", async () => {
  const oversized = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async () => new Response("fixture", { headers: { "Content-Length": String(13 * 1024 * 1024) } }) });
  await assert.rejects(oversized.searchCandidates({ query: "synthetic" }), /source_too_large/);
  const unavailable = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async () => { throw new Error("Network details and secret clinical text must be discarded"); } });
  await assert.rejects(unavailable.searchCandidates({ query: "synthetic" }), (error) => error.message === "source_network_unavailable");
});

test("Learn retains two verified sources when an optional third is unavailable", async () => {
  let usable = 2;
  const client = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async (input) => {
    const url = new URL(input);
    if (url.hostname === "eutils.ncbi.nlm.nih.gov") return Response.json({ esearchresult: { count: "0", idlist: [] } });
    if (url.pathname.endsWith("/search")) return Response.json({ resultList: { result: [1, 2, 3].map((n) => core(`PMC90000000${n}`, { pubTypeList: { pubType: ["Review"] } })) } });
    const pmcid = url.pathname.match(/PMC\d+/)[0];
    return Number(pmcid.at(-1)) <= usable ? new Response(xml({ pmcid })) : new Response(null, { status: 500 });
  } });
  const topic = { id: "synthetic-topic", query: '"synthetic topic"', specialty: "retina" };
  assert.equal((await client.searchLearnSources({ topic })).length, 2);
  usable = 1;
  await assert.rejects(client.searchLearnSources({ topic }), /source_http_500/, "insufficient verified text must retain the upstream failure");
});

test("Learn fallback topics share the original metadata and full-text retrieval budget", async () => {
  const budget = { candidateRecords: 5, fullTexts: 3 };
  let topicNumber = 0;
  const requests = [];
  const client = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async (input) => {
    const url = new URL(input); requests.push(url);
    if (url.hostname === "eutils.ncbi.nlm.nih.gov") return Response.json({ esearchresult: { count: "0", idlist: [] } });
    if (url.pathname.endsWith("/search")) return Response.json({ resultList: { result: [1, 2].map((n) => core(`PMC9000000${topicNumber}${n}`, { pubTypeList: { pubType: ["Review"] } })) } });
    const pmcid = url.pathname.match(/PMC\d+/)[0];
    return new Response(xml({ pmcid, license: topicNumber === 0 ? "https://creativecommons.org/licenses/by-nc/4.0/" : undefined }));
  } });
  const topic = { id: "synthetic-topic", query: '"synthetic topic"', specialty: "retina" };
  await assert.rejects(client.searchLearnSources({ topic, retrievalBudget: budget }), /source_insufficient/);
  assert.deepEqual(budget, { candidateRecords: 3, fullTexts: 1 });
  topicNumber = 1;
  await assert.rejects(client.searchLearnSources({ topic, retrievalBudget: budget }), /source_insufficient/);
  assert.deepEqual(budget, { candidateRecords: 1, fullTexts: 0 });
  const calls = requests.length;
  await assert.rejects(client.searchLearnSources({ topic, retrievalBudget: budget }), /source_insufficient/);
  assert.equal(requests.length, calls, "an exhausted shared budget must make no further requests");
  assert.equal(requests.filter((url) => url.pathname.endsWith("/fullTextXML")).length, 3);
  await assert.rejects(client.searchLearnSources({ topic, retrievalBudget: { candidateRecords: 41, fullTexts: 12 } }), /source_query_invalid/);
});

test("a saturated PubMed page reserves metadata and full texts for the open supplement", async () => {
  const records = Array.from({ length: 7 }, (_, index) => pubmed(String(900001 + index), `PMC${900000001 + index}`, { pubtype: ["Review"] }));
  const budget = { candidateRecords: 14, fullTexts: 4 };
  const requests = [];
  const client = createSourceClient({ minIntervalMs: 0, retries: 0, fetchImpl: async (input) => {
    const url = new URL(input); requests.push(url);
    if (url.pathname.endsWith("esearch.fcgi")) {
      assert.equal(url.searchParams.get("retmax"), "7");
      return Response.json({ esearchresult: { count: "100", idlist: records.map(({ uid }) => uid) } });
    }
    if (url.pathname.endsWith("esummary.fcgi")) return Response.json({ result: { uids: records.map(({ uid }) => uid), ...Object.fromEntries(records.map((record) => [record.uid, record])) } });
    if (url.pathname.endsWith("/search")) {
      assert.equal(url.searchParams.get("pageSize"), "7");
      return Response.json({ resultList: { result: Array.from({ length: 7 }, (_, index) => core(`PMC${900000091 + index}`, { pubTypeList: { pubType: ["Review"] } })) } });
    }
    const pmcid = url.pathname.match(/PMC\d+/)[0];
    return new Response(xml({ pmcid, license: "https://creativecommons.org/licenses/by-nc/4.0/" }));
  } });
  await assert.rejects(client.searchLearnSources({ topic: { id: "synthetic-topic", query: '"synthetic topic"', specialty: "retina" }, retrievalBudget: budget }), /source_insufficient/);
  assert.deepEqual(budget, { candidateRecords: 0, fullTexts: 0 });
  const fulltexts = requests.filter((url) => url.pathname.endsWith("/fullTextXML")).map((url) => url.pathname.match(/PMC\d+/)[0]);
  assert.deepEqual(fulltexts, ["PMC900000001", "PMC900000002", "PMC900000091", "PMC900000092"]);
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { assembleEntry, buildCodexArguments, CASE_SECTIONS, cleanChildEnvironment, CodexProviderError, collectCodexProcess, createCodexProvider, createEventCollector, createIsolatedRunner,
  DISABLED_FEATURES, economicCandidates, LESSON_SECTIONS, preparePublicInput, redactedCodexErrorEvent, validateExtraction } from "./codex-provider.mjs";
import { INSTITUTIONAL_LICENSE, isInstitutionalPublisherUrl } from "./source-contract.mjs";

const timestamp = "2026-09-16T08:00:00.000Z";
const syntheticQuote = "SIMULATED PUBLIC TEST RECORD: A 42-year-old adult had left eye (OS) findings involving cornea, retina, optic nerve, glaucoma and lens; follow-up was 7 days later.";
const qualification = { age: 42, laterality: "OS", visitDays: 7, dose: null,
  quote: "A 42-year-old adult reported symptoms in the left eye (OS).", summaryZh: "合成教育病例为42岁成人，左眼出现症状，7天后复查；药物剂量未报告。" };
const source = (pmcid = "PMC123456") => ({
  id: `pmcid:${pmcid}`, title: "Synthetic ophthalmology learning fixture", url: `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`,
  doi: null, pmid: null, pmcid, publicationDate: "2025-01-02", accessedAt: timestamp,
  license: { name: "CC BY 4.0", allowsDerivatives: true },
  sections: [{ id: `${pmcid}:section-0001`, title: "Synthetic findings", locator: "jats:/article/body/sec[1]/p[1]", text: syntheticQuote }], figures: [],
});
const model = (slug = "gpt-5.6-luna", extra = {}) => ({ slug, description: "Fast and affordable model", visibility: "list", supported_reasoning_levels: [{ effort: "low" }, { effort: "max" }], ...extra });
const input = (kind = "case", overrides = {}) => ({ kind, date: "2026-09-16", id: `daily-${kind}-2026-09-16-0123456789ab`, specialty: "anterior-segment",
  ...(kind === "lesson" ? { topic: { id: "synthetic-eye-topic", title: "Synthetic eye topic" } } : {}), sources: kind === "case" ? [source()] : [source(), source("PMC123457")], ...overrides });
const templates = (kind) => kind === "case" ? CASE_SECTIONS : LESSON_SECTIONS;
function rawExtraction(task) {
  return { topicKey: task.kind === "lesson" ? task.topicKey : "synthetic-eye-disease", sections: templates(task.kind).map(([key], index) => ({
    key, findings: [{ sourceId: task.sources[index % task.sources.length].metadata.id, locator: task.sources[index % task.sources.length].sections[0].locator, quote: syntheticQuote }],
  })) };
}
function rawSelection(task) {
  return { topicKey: task.kind === "lesson" ? task.topicKey : "synthetic-eye-disease", sections: templates(task.kind).map(([key], index) => ({
    key, refs: [task.sources[index % task.sources.length].sections[0].ref],
  })) };
}
function rawComposition(extraction, kind) {
  const vocabulary = ["cornea", "retina", "optic nerve", "glaucoma", "lens"].map((term, i) => ({ term, meaningZh: ["角膜", "视网膜", "视神经", "青光眼", "晶状体"][i] }));
  return { title: "合成眼科学习卡", englishTitle: "Synthetic eye learning", summary: "原文描述眼部表现与复查情况。", summaryEvidenceIds: [extraction.evidence[0].id],
    vocabulary: kind === "case" ? vocabulary : [],
    sections: extraction.sections.map((section) => ({ key: section.key, title: section.title,
      items: section.evidenceIds.length ? Array.from({ length: kind === "case" && section.key === "takeaways" ? 3 : kind === "case" && section.key === "vocabulary" ? 5 : 1 },
        () => ({ text: "原文描述眼部检查与复查情况。", evidenceIds: section.evidenceIds })) : [{ text: "原文未报告", evidenceIds: [] }],
    })),
    quiz: kind === "lesson" ? Array.from({ length: 5 }, (_, i) => ({ prompt: `合成自测题${i + 1}：哪项符合原文？`, choices: ["原文描述眼部表现", "未检查眼部", "未提及复查", "所有资料缺失"], correctChoiceIndex: 0,
      explanation: "原文记载眼部表现与复查。", evidenceIds: [extraction.evidence[i % extraction.evidence.length].id] })) : [],
  };
}
function parsePrompt(prompt, start, end) { return JSON.parse(prompt.split(`${start}\n`)[1].split(`\n${end}`)[0]); }
function mockRunner(calls, intercept) {
  return async (request) => {
    calls.push(request);
    if (intercept) {
      const intercepted = await intercept(request);
      if (intercepted !== undefined) return intercepted;
    }
    let value;
    if (request.stage === "qualification") value = qualification;
    else if (request.stage === "extract") {
      const sources = parsePrompt(request.prompt, "PUBLIC_SOURCE_DATA_BEGIN", "PUBLIC_SOURCE_DATA_END");
      const kind = sources.length === 1 ? "case" : "lesson";
      value = rawSelection({ kind, sources, topicKey: "synthetic-eye-topic" });
    } else {
      const extraction = parsePrompt(request.prompt, "VERIFIED_EVIDENCE_BEGIN", "VERIFIED_EVIDENCE_END");
      value = rawComposition(extraction, extraction.sections.length === 15 ? "case" : "lesson");
    }
    return { value, usage: { inputTokens: 100, outputTokens: 200 } };
  };
}
// Synthetic fixtures remain in the caller's registered task-temp directory.
async function harness(options = {}) {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-codex-provider-test-"));
  const modelsCachePath = path.join(runtimeDir, "source-models.json");
  await writeFile(modelsCachePath, JSON.stringify({ models: [model()] }));
  const calls = [];
  const provider = createCodexProvider({ runtimeDir, modelsCachePath, now: () => Date.parse(timestamp), runner: mockRunner(calls, options.intercept), ...options });
  return { runtimeDir, modelsCachePath, calls, provider };
}

test("generates valid Case and Learn from exact paragraph selections and preserves legacy cache evidence IDs", async () => {
  const h = await harness();
  const caseEntry = await h.provider.generate(input());
  const lessonEntry = await h.provider.generate(input("lesson"));
  assert.deepEqual(h.calls.map((call) => call.stage), ["qualification", "extract", "compose", "extract", "compose"]);
  assert.ok(h.calls.every((call) => call.model === "gpt-5.6-luna" && call.effort === "max"));
  assert.equal(caseEntry.sections.length, 15); assert.equal(caseEntry.vocabulary.length, 5); assert.equal(caseEntry.quiz.length, 0);
  assert.equal(lessonEntry.sections.length, 12); assert.equal(lessonEntry.quiz.length, 5); assert.equal(lessonEntry.vocabulary.length, 0);
  assert.equal(caseEntry.generation.effort, "max"); assert.deepEqual(caseEntry.figures, []);
  const casePrompt = h.calls.find((call) => call.stage === "compose").prompt;
  assert.match(casePrompt, /clinical story in connected Chinese paragraphs/);
  assert.match(casePrompt, /do not reveal post-treatment improvement in the initial history or examination/);
  assert.match(casePrompt, /where to look, what is seen, and why it matters/);
  assert.match(casePrompt, /invented dialogue, emotions, scenery or dramatic suspense/);
  assert.match(casePrompt, /exact narrative item explaining that examination/);
  assert.match(casePrompt, /Match the figure catalog to allocated caption evidence/);
  assert.match(casePrompt, /progressively narrow/);
  assert.match(casePrompt, /相似点 and 不支持或仍待核实/);
  assert.match(casePrompt, /one item per action/);
  assert.match(casePrompt, /do not turn an old normal test into a current negative result/);
  assert.equal(lessonEntry.sources.length, 2); assert.equal(caseEntry.sources[0].accessedAt, "2026-09-16");
  const lessonPrompt = h.calls.filter((call) => call.stage === "compose").at(-1).prompt;
  assert.doesNotMatch(lessonPrompt, /clinical story in connected Chinese paragraphs/);
  assert.match(lessonPrompt, /progressively narrow/);
  assert.match(lessonPrompt, /shared features and the finding or examination that separates it/);
  assert.match(lessonPrompt, /never invent negative findings/);
  assert.match(lessonPrompt, /one item per action/);
  assert.match(lessonPrompt, /Lead with the specific intervention/);
  assert.match(lessonPrompt, /self-contained clinical introduction, longer than the catalog summary/);
  assert.match(lessonPrompt, /Use evidenceIds for attribution/);
  assert.match(lessonPrompt, /Write unnumbered item text/);
  assert.match(lessonPrompt, /If a clinical detail is unsupported, omit that detail/);
  assert.equal(caseEntry.evidence.length, 1);
  assert.equal(caseEntry.evidence[0].quote, syntheticQuote);
  assert.ok(caseEntry.sections.every((section) => section.items.every((item) => item.evidenceIds.every((id) => id === "e001"))));
  assert.equal(lessonEntry.evidence.length, 2);
  lessonEntry.sections.forEach((section, index) => {
    assert.ok(section.items.every((item) => item.evidenceIds.length === 1 && item.evidenceIds[0] === `e00${index % 2 + 1}`));
  });
  assert.deepEqual(await h.provider.generate(input()), caseEntry, "new selection caches keep their deduplicated references on replay");
  const extractionRequest = h.calls.find(({ stage }) => stage === "extract");
  const transmittedSources = parsePrompt(extractionRequest.prompt, "PUBLIC_SOURCE_DATA_BEGIN", "PUBLIC_SOURCE_DATA_END");
  assert.equal(transmittedSources[0].sections[0].text, syntheticQuote);
  assert.equal(transmittedSources[0].sections[0].ref, "r00001");
  assert.ok(extractionRequest.schema.properties.sections.items.properties.refs);
  assert.equal(Object.hasOwn(extractionRequest.schema.properties.sections.items.properties, "findings"), false);
  for (const file of await readdir(path.join(h.runtimeDir, "generation-cache"))) {
    const cachePath = path.join(h.runtimeDir, "generation-cache", file);
    const cached = JSON.parse(await readFile(cachePath, "utf8"));
    if (cached.rawExtraction.sections.length !== 15) continue;
    const legacyRaw = rawExtraction(preparePublicInput(input()));
    const legacyEvidence = validateExtraction(legacyRaw, preparePublicInput(input()));
    await writeFile(cachePath, JSON.stringify({ version: 1, rawExtraction: legacyRaw, rawComposition: rawComposition(legacyEvidence, "case"), generatedAt: timestamp }), { mode: 0o600 });
  }
  const legacyEntry = await h.provider.generate(input());
  assert.equal(legacyEntry.evidence.length, 15);
  assert.deepEqual(legacyEntry.sections[1].items[0].evidenceIds, ["e002"]);
  assert.equal(h.calls.length, 5, "legacy and new successful caches replay without new calls");
  const require = createRequire(new URL("../../packages/shared/package.json", import.meta.url));
  const ts = require("typescript");
  const code = ts.transpileModule(await readFile(new URL("../../packages/shared/src/daily-learning.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  const { isDailyLearningEntry } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  assert.equal(isDailyLearningEntry(caseEntry), true); assert.equal(isDailyLearningEntry(lessonEntry), true);
});

test("passes exact, located figure captions to Case and Learn as evidence and a figure catalog", async () => {
  const published = source();
  published.figures = [{ id: "f1", title: "Figure 1", caption: "Synthetic visual field, not an axial-length measurement.", sourceLocator: "jats:/article/body[1]/fig[1]", secret: "must-not-be-transmitted" }];
  const h = await harness();
  await h.provider.generate(input("case", { sources: [published] }));
  await h.provider.generate(input("lesson", { sources: [published, source("PMC123457")] }));
  for (const extract of h.calls.filter((call) => call.stage === "extract")) {
    const sections = parsePrompt(extract.prompt, "PUBLIC_SOURCE_DATA_BEGIN", "PUBLIC_SOURCE_DATA_END")[0].sections;
    assert.equal(sections[1].text, published.figures[0].caption);
    assert.equal(sections[1].locator, "jats:/article/body[1]/fig[1]/caption[1]");
    assert.equal(sections[1].selectable, true);
  }
  for (const compose of h.calls.filter((call) => call.stage === "compose")) {
    const catalog = parsePrompt(compose.prompt, "FIGURE_CATALOG_DATA_BEGIN", "FIGURE_CATALOG_DATA_END");
    assert.equal(catalog[0].sourceId, published.id);
    assert.equal(catalog[0].figureNumber, "Figure 1");
    assert.equal(catalog[0].caption, published.figures[0].caption);
    assert.match(compose.prompt, /one Chinese item per distinct image or panel/);
  }
  assert.ok(h.calls.every((call) => !call.prompt.includes("must-not-be-transmitted")));
});

test("composition schema fixes kind-specific counts and rejects repeated or reordered lesson sections", async () => {
  const h = await harness();
  await h.provider.generate(input());
  await h.provider.generate(input("lesson"));
  const requests = h.calls.filter(({ stage }) => stage === "compose");
  for (const [index, kind] of ["case", "lesson"].entries()) {
    const request = requests[index];
    const properties = request.schema.properties;
    for (const [field, count] of [["sections", templates(kind).length], ["vocabulary", kind === "case" ? 5 : 0], ["quiz", kind === "case" ? 0 : 5]]) {
      assert.equal(properties[field].minItems, count); assert.equal(properties[field].maxItems, count);
    }
    const keys = templates(kind).map(([key]) => key);
    assert.deepEqual(properties.sections.items.properties.key.enum, keys);
    assert.ok(request.prompt.includes(`exact order: ${JSON.stringify(keys)}`));
    assert.equal(properties.quiz.items.properties.choices.minItems, 4);
    assert.equal(properties.quiz.items.properties.choices.maxItems, 4);
    assert.deepEqual(properties.quiz.items.properties.correctChoiceIndex.enum, [0, 1, 2, 3]);
  }
  const task = preparePublicInput(input("lesson"));
  const extraction = parsePrompt(requests[1].prompt, "VERIFIED_EVIDENCE_BEGIN", "VERIFIED_EVIDENCE_END");
  const duplicate = rawComposition(extraction, "lesson");
  duplicate.sections.push({ key: "recognition", title: "一句话识别", items: [{ text: "原文未报告", evidenceIds: [] }] });
  assert.throws(() => assembleEntry(duplicate, extraction, task, "gpt-5.6-luna", timestamp), { code: "provider_entry_invalid" });
  const reordered = rawComposition(extraction, "lesson");
  [reordered.sections[0], reordered.sections[1]] = [reordered.sections[1], reordered.sections[0]];
  assert.throws(() => assembleEntry(reordered, extraction, task, "gpt-5.6-luna", timestamp), { code: "provider_entry_invalid" });
});

test("qualify is a single bounded call, repeated valid tasks reuse stage caches without calls", async () => {
  const h = await harness();
  assert.equal((await h.provider.qualify()).qualified, true);
  assert.equal(h.calls.length, 1);
  const first = await h.provider.generate(input());
  const second = await h.provider.generate(input());
  assert.deepEqual(second, first);
  assert.equal(h.calls.length, 3);
});

test("max-effort content stages receive fifteen minutes while qualification stays within five", async () => {
  const h = await harness();
  await h.provider.generate(input());
  assert.deepEqual(h.calls.map(({ stage, timeoutMs }) => [stage, timeoutMs]), [["qualification", 300_000], ["extract", 900_000], ["compose", 900_000]]);
  assert.ok(h.calls.every(({ effort }) => effort === "max"));
  assert.throws(() => createCodexProvider({ runtimeDir: h.runtimeDir, timeoutMs: 900_001 }), { code: "provider_config_invalid" });
  const short = await harness({ timeoutMs: 2000 });
  await short.provider.generate(input());
  assert.ok(short.calls.every(({ timeoutMs }) => timeoutMs === 2000));
});

test("generation output limits reserve their full amount and count measured usage independently of qualification", async () => {
  let h;
  const reservations = [];
  h = await harness({ generationOutputTokenLimit: 24_000, async intercept(request) {
    const state = JSON.parse(await readFile(path.join(h.runtimeDir, "provider-state.json"), "utf8"));
    reservations.push([request.stage, state.budget.outputTokens]);
    if (request.stage === "extract") return { value: rawSelection({ kind: "case", sources: parsePrompt(request.prompt, "PUBLIC_SOURCE_DATA_BEGIN", "PUBLIC_SOURCE_DATA_END") }), usage: { inputTokens: 100, outputTokens: 15_000 } };
  } });
  assert.equal((await h.provider.generate(input())).kind, "case");
  assert.deepEqual(h.calls.map(({ stage, maxOutputTokens }) => [stage, maxOutputTokens]), [["qualification", 1200], ["extract", 24_000], ["compose", 24_000]]);
  assert.deepEqual(reservations, [["qualification", 1200], ["extract", 24_200], ["compose", 39_200]]);
  const state = JSON.parse(await readFile(path.join(h.runtimeDir, "provider-state.json"), "utf8"));
  assert.equal(state.budget.outputTokens, 15_400);
  assert.equal(state.budget.calls, 3);
});

test("generation output configuration is bounded and never increases the separate daily budget", async () => {
  const h = await harness({ generationOutputTokenLimit: 24_000, dailyOutputTokenLimit: 24_000 });
  await assert.rejects(h.provider.generate(input()), { code: "provider_budget_exhausted" });
  assert.equal(h.calls.length, 1, "qualification succeeds but the content-stage reservation exceeds the daily limit");
  for (const generationOutputTokenLimit of [999, 32_001, 1200.5, NaN]) {
    assert.throws(() => createCodexProvider({ runtimeDir: h.runtimeDir, generationOutputTokenLimit }), { code: "provider_config_invalid" });
  }
  const defaults = await harness();
  await defaults.provider.generate(input());
  assert.deepEqual(defaults.calls.map(({ maxOutputTokens }) => maxOutputTokens), [1200, 12_000, 12_000]);
});

test("a failed composition keeps verified extraction for the next run", async () => {
  let failed = false;
  const h = await harness({ intercept(request) {
    if (request.stage === "compose" && !failed) { failed = true; throw new CodexProviderError("provider_timeout"); }
  } });
  await assert.rejects(h.provider.generate(input()), { code: "provider_timeout" });
  const entry = await h.provider.generate(input());
  assert.equal(entry.kind, "case");
  assert.deepEqual(h.calls.map((call) => call.stage), ["qualification", "extract", "compose", "compose"]);
});

test("a failed initial qualification cannot repeat for every literature candidate", async () => {
  for (const failure of ["provider_process_failed", "provider_output_invalid"]) {
    const h = await harness({ intercept(request) {
      if (request.stage === "qualification") throw new CodexProviderError(failure);
    } });
    await assert.rejects(h.provider.generate(input()), { code: failure, stage: "qualification" });
    await assert.rejects(h.provider.generate(input("lesson")), { code: failure, stage: "qualification" });
    await assert.rejects(h.provider.qualify(), { code: failure, stage: "qualification" });
    assert.equal(h.calls.length, 1);
    const state = JSON.parse(await readFile(path.join(h.runtimeDir, "provider-state.json"), "utf8"));
    assert.equal(state.budget.calls, 1);
  }
});

test("only public-source allowlisted fields enter prompts, never caller state or environment", async () => {
  const h = await harness();
  const offered = input();
  offered.wardEncounters = [{ patientName: "SYNTHETIC_PRIVATE_SENTINEL" }];
  offered.sources[0].databasePassword = "test-private-secret";
  offered.sources[0].sections[0].clinical_private = "SYNTHETIC_PRIVATE_SECTION";
  process.env.OPHTH_TEST_SECRET = "test-private-env";
  try {
    await h.provider.generate(offered);
    const prompts = h.calls.map((call) => call.prompt).join("\n");
    for (const secret of ["SYNTHETIC_PRIVATE_SENTINEL", "test-private-secret", "SYNTHETIC_PRIVATE_SECTION", "test-private-env"]) assert.ok(!prompts.includes(secret));
    assert.deepEqual(Object.keys(cleanChildEnvironment()).sort(), ["LANG", "LC_ALL", "PATH", "TERM"]);
  } finally { delete process.env.OPHTH_TEST_SECRET; }
});

test("institutional publication inputs retain the explicit authorization and reject unrelated hosts or licenses", async () => {
  const licensed = { ...source(), id: "pmid:12345678", pmid: "12345678", pmcid: null, url: "https://doi.org/10.9999/synthetic",
    license: { ...INSTITUTIONAL_LICENSE }, sections: [{ id: "pmid:12345678:section-1", locator: "publisher:pdf:page-1", title: "Synthetic publication", text: syntheticQuote }], figures: [] };
  const task = input("case", { sources: [licensed] });
  const h = await harness();
  const result = await h.provider.generate(task);
  assert.equal(result.sources[0].id, licensed.id);
  assert.equal(result.sources[0].pmcid, null);
  assert.equal(result.sources[0].license, INSTITUTIONAL_LICENSE.name);
  assert.deepEqual(result.figures, []);
  assert.match(h.calls.find(({ stage }) => stage === "extract").prompt, /authorized published ophthalmology literature/);
  assert.ok(isInstitutionalPublisherUrl("https://link.springer.com/article/10.9999/synthetic"));
  for (const url of ["https://nature.com.attacker.invalid/article", "http://nature.com/article", "https://user:secret@nature.com/article", "https://nature.com:8443/article", "https://127.0.0.1/article", "https://localhost/article"]) {
    assert.equal(isInstitutionalPublisherUrl(url), false, url);
  }
  for (const change of [
    { url: "https://example.org/article" },
    { license: { ...INSTITUTIONAL_LICENSE, basis: "unspecified" } },
    { license: { name: "CC BY 4.0", allowsDerivatives: true } },
    { id: "pmid:87654321" },
    { sections: [{ ...licensed.sections[0], locator: "jats:/article/body" }] },
    { figures: [{ id: "not-authorized" }] },
  ]) {
    assert.throws(() => preparePublicInput(input("case", { sources: [{ ...licensed, ...change }] })), { code: "provider_input_invalid" });
  }
  assert.equal(h.calls.length, 3, "invalid contracts do not reach a runner");
});

test("unlicensed, oversized, or insufficient public source input fails before any model call", async () => {
  const h = await harness();
  const unlicensed = input(); unlicensed.sources[0].license.allowsDerivatives = false;
  await assert.rejects(h.provider.generate(unlicensed), { code: "provider_source_unlicensed" });
  await assert.rejects(h.provider.generate(input("lesson", { sources: [source()] })), { code: "provider_input_invalid" });
  const large = input("lesson"); large.sources.forEach((item) => { item.sections[0].text = "x".repeat(100_000); });
  await assert.rejects(h.provider.generate(large), { code: "provider_source_too_large" });
  assert.equal(h.calls.length, 0);
});

test("quotes and locators must match source text and missing sections remain explicit", () => {
  const task = preparePublicInput(input());
  const raw = rawExtraction(task);
  raw.sections[0].findings[0].quote = "A made-up outcome was observed.";
  assert.throws(() => validateExtraction(raw, task), { code: "provider_evidence_invalid" });
  const validRaw = rawExtraction(task); validRaw.sections[3].findings = null;
  const extracted = validateExtraction(validRaw, task);
  const composed = rawComposition(extracted, "case");
  const entry = assembleEntry(composed, extracted, task, "gpt-5.6-luna", timestamp);
  assert.deepEqual(entry.sections[3].items, [{ text: "原文未报告", evidenceIds: [] }]);
  composed.sections[3].items = [{ text: "未见异常", evidenceIds: [] }];
  assert.throws(() => assembleEntry(composed, extracted, task, "gpt-5.6-luna", timestamp), { code: "provider_evidence_invalid" });
});

test("an unknown evidence selection records safe validation metadata and saves its public output only when requested", async () => {
  const intercept = (request) => {
    if (request.stage !== "extract") return;
    const value = rawSelection({ kind: "case", sources: parsePrompt(request.prompt, "PUBLIC_SOURCE_DATA_BEGIN", "PUBLIC_SOURCE_DATA_END") });
    value.sections[0].refs[0] = "r99999";
    return { value, usage: { inputTokens: 100, outputTokens: 200 } };
  };
  const h = await harness({ capturePublicGenerationAttempts: true, intercept });
  await assert.rejects(h.provider.generate(input()), { code: "provider_evidence_invalid" });
  const diagnosticPath = path.join(h.runtimeDir, "generation-validation.json");
  const diagnostic = JSON.parse(await readFile(diagnosticPath, "utf8"));
  assert.deepEqual(diagnostic, { version: 1, at: timestamp, code: "provider_evidence_invalid", stage: "extract", reason: "selection_ref_unknown",
    sectionKey: "patient", findingIndex: 0, quoteLength: null, sourceExists: null, locatorExists: null, quoteMatches: null });
  assert.doesNotMatch(JSON.stringify(diagnostic), /SYNTHETIC|PMC123456|jats:|prompt/);
  assert.equal((await stat(diagnosticPath)).mode & 0o777, 0o600);
  const artifacts = await readdir(path.join(h.runtimeDir, "generation-attempts"));
  assert.deepEqual(artifacts, ["2026-09-16-002-extract.json"]);
  const artifactPath = path.join(h.runtimeDir, "generation-attempts", artifacts[0]);
  const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
  assert.equal(artifact.rawOutput.sections[0].refs[0], "r99999");
  assert.deepEqual(artifact.sourceIds, ["pmcid:PMC123456"]);
  assert.equal((await stat(artifactPath)).mode & 0o777, 0o600);
  assert.equal(Object.hasOwn(artifact, "prompt"), false);
  assert.deepEqual(h.calls.map(({ stage }) => stage), ["qualification", "extract"]);
  const normal = await harness({ intercept });
  await assert.rejects(normal.provider.generate(input()), { code: "provider_evidence_invalid" });
  await assert.rejects(stat(path.join(normal.runtimeDir, "generation-attempts")), { code: "ENOENT" });
});

test("unsupported evidence IDs and invented vocabulary are rejected", () => {
  const task = preparePublicInput(input()); const extracted = validateExtraction(rawExtraction(task), task);
  for (const mutate of [
    (entry) => { entry.sections[0].items[0].evidenceIds = ["e999"]; },
    (entry) => { entry.vocabulary[0].term = "invented ophthalmic term"; },
  ]) {
    const composed = rawComposition(extracted, "case"); mutate(composed);
    assert.throws(() => assembleEntry(composed, extracted, task, "gpt-5.6-luna", timestamp), { code: "provider_evidence_invalid" });
  }
});

test("duplicate disease topics stop after extraction without paying for composition", async () => {
  const h = await harness();
  await assert.rejects(h.provider.generate(input("case", { avoidTopicKeys: ["synthetic-eye-disease"] })), { code: "provider_topic_duplicate" });
  assert.deepEqual(h.calls.map((call) => call.stage), ["qualification", "extract"]);
});

test("cached source identity ignores new unrelated exclusions but rechecks duplicate topics without calls", async () => {
  const h = await harness();
  const original = await h.provider.generate(input());
  const calls = h.calls.length;
  const unrelated = input("case", { avoidTopicKeys: ["unrelated-topic"] });
  assert.deepEqual(await h.provider.generate(unrelated), original);
  assert.equal(h.calls.length, calls);
  await assert.rejects(h.provider.generate(input("case", { avoidTopicKeys: [original.topicKey] })), { code: "provider_topic_duplicate" });
  assert.equal(h.calls.length, calls, "a cached duplicate is rejected without extraction or composition");

  const cacheDir = path.join(h.runtimeDir, "generation-cache");
  const [cacheFile] = await readdir(cacheDir);
  const legacyKey = createHash("sha256").update(JSON.stringify({ version: 1, model: "gpt-5.6-luna", effort: "max", input: preparePublicInput(unrelated) })).digest("hex");
  await rename(path.join(cacheDir, cacheFile), path.join(cacheDir, `${legacyKey}.json`));
  assert.deepEqual(await h.provider.generate(unrelated), original, "the old full-input hash remains readable");
  assert.ok((await readdir(cacheDir)).includes(cacheFile), "only a validated legacy entry is promoted to the source key");
  assert.deepEqual(await h.provider.generate(input("case", { avoidTopicKeys: ["another-unrelated-topic"] })), original);
  await assert.rejects(h.provider.generate(input("case", { avoidTopicKeys: [original.topicKey] })), { code: "provider_topic_duplicate" });
  assert.equal(h.calls.length, calls);
});

test("call budget includes failed requests and uses execution date in Shanghai, not backfill date", async () => {
  const h = await harness({ dailyCallLimit: 2, now: () => Date.parse("2026-09-16T17:00:00Z") });
  await assert.rejects(h.provider.generate(input()), { code: "provider_budget_exhausted" });
  const state = JSON.parse(await readFile(path.join(h.runtimeDir, "provider-state.json"), "utf8"));
  assert.equal(state.budget.date, "2026-09-17"); assert.equal(state.budget.calls, 2);
  await assert.rejects(h.provider.generate(input("case", { date: "2026-08-01", id: "daily-case-2026-08-01-0123456789ab" })), { code: "provider_budget_exhausted" });
  assert.equal(h.calls.length, 2);
});

test("unlimited calls preserve the existing ledger and still enforce the output-token budget", async () => {
  const h = await harness({ dailyCallLimit: null });
  const statePath = path.join(h.runtimeDir, "provider-state.json");
  await writeFile(statePath, JSON.stringify({ version: 1, qualified: {}, selected: null, lastProbeAt: null,
    budget: { date: "2026-09-16", calls: 40, outputTokens: 500 } }), { mode: 0o600 });
  await h.provider.generate(input());
  const state = JSON.parse(await readFile(statePath, "utf8"));
  assert.equal(state.budget.calls, 43);
  assert.equal(state.budget.outputTokens, 1100);
  const blocked = createCodexProvider({ runtimeDir: h.runtimeDir, modelsCachePath: h.modelsCachePath, dailyCallLimit: null,
    dailyOutputTokenLimit: 1200, now: () => Date.parse(timestamp), runner: mockRunner(h.calls) });
  await assert.rejects(blocked.generate(input("lesson")), { code: "provider_budget_exhausted" });
  assert.equal(h.calls.length, 3);
  assert.equal(JSON.parse(await readFile(statePath, "utf8")).budget.calls, 43);
});

test("an explicitly configured Sol model is qualified and stays pinned instead of using a qualified economic model", async () => {
  const h = await harness();
  await h.provider.qualify();
  await writeFile(h.modelsCachePath, JSON.stringify({ models: [model(), model("gpt-6.1-sol"), model("gpt-6-luna")] }));
  const calls = [];
  const pinned = createCodexProvider({ runtimeDir: h.runtimeDir, modelsCachePath: h.modelsCachePath, model: "gpt-6.1-sol",
    dailyCallLimit: null, now: () => Date.parse(timestamp), runner: mockRunner(calls) });
  const entry = await pinned.generate(input());
  assert.equal(entry.generation.model, "gpt-6.1-sol");
  assert.deepEqual(calls.map(({ stage, model }) => [stage, model]), [
    ["qualification", "gpt-6.1-sol"], ["extract", "gpt-6.1-sol"], ["compose", "gpt-6.1-sol"],
  ]);
  assert.equal((await pinned.qualify()).model, "gpt-6.1-sol");
  assert.equal(calls.length, 3);
  for (const candidate of [null, model("gpt-6.1-sol", { visibility: "hide" }), model("gpt-6.1-sol", { supported_reasoning_levels: [{ effort: "low" }] })]) {
    await writeFile(h.modelsCachePath, JSON.stringify({ models: [model(), ...(candidate ? [candidate] : [])] }));
    await assert.rejects(pinned.qualify(), { code: "provider_model_unavailable" });
  }
  await writeFile(h.modelsCachePath, JSON.stringify({ models: [model("gpt-6.1-sol")] }));
  await writeFile(path.join(h.runtimeDir, "model-catalog.json"), JSON.stringify({ models: [model("gpt-6.1-sol", { visibility: "hide" }), model()] }));
  await assert.rejects(pinned.qualify(), { code: "provider_model_unavailable" }, "a stale host catalog cannot override current account availability");
  assert.equal(calls.length, 3, "unavailable explicit targets never silently fall back or call another model");
});

test("new economic models must pass a fixture; hidden, flagship and unsupported effort models never qualify", async () => {
  const h = await harness();
  await h.provider.qualify();
  const newer = model("gpt-5.7-luna");
  await writeFile(h.modelsCachePath, JSON.stringify({ models: [model(), newer, model("gpt-6-astra"), model("gpt-5.8-mini", { visibility: "hide" }), model("gpt-5.9-mini", { supported_reasoning_levels: [{ effort: "low" }] })] }));
  const calls = [];
  const future = createCodexProvider({ runtimeDir: h.runtimeDir, modelsCachePath: h.modelsCachePath, now: () => Date.parse(timestamp) + 8 * 86_400_000, runner: mockRunner(calls) });
  assert.equal((await future.qualify()).model, "gpt-5.7-luna");
  assert.deepEqual(calls.map((call) => [call.stage, call.model]), [["qualification", "gpt-5.7-luna"]]);
  assert.deepEqual(economicCandidates({ models: [model(), newer, model("gpt-6-astra")] }).map((item) => item.slug), ["gpt-5.7-luna", "gpt-5.6-luna"]);
});

test("a failed economical candidate retains a known passing model without retrying every day", async () => {
  const h = await harness(); await h.provider.qualify();
  await writeFile(h.modelsCachePath, JSON.stringify({ models: [model(), model("gpt-5.7-luna")] }));
  const calls = [];
  const future = createCodexProvider({ runtimeDir: h.runtimeDir, modelsCachePath: h.modelsCachePath, now: () => Date.parse(timestamp) + 8 * 86_400_000,
    runner: mockRunner(calls, (request) => request.model === "gpt-5.7-luna" ? { value: { ...qualification, laterality: "OD" }, usage: { inputTokens: 100, outputTokens: 100 } } : undefined) });
  assert.equal((await future.qualify()).model, "gpt-5.6-luna");
  assert.equal((await future.qualify()).model, "gpt-5.6-luna");
  assert.equal(calls.length, 1);
});

test("JSONL parser rejects tool calls, extra turns, malformed output, and excessive token usage", () => {
  for (const type of ["command_execution", "file_change", "mcp_tool_call", "web_search", "todo_list", "unknown_tool"]) {
    const collector = createEventCollector();
    assert.throws(() => collector.push(JSON.stringify({ type: "item.started", item: { type } }) + "\n"), { code: "provider_tool_call_forbidden" });
  }
  const turns = createEventCollector(); turns.push('{"type":"turn.started"}\n');
  assert.throws(() => turns.push('{"type":"turn.started"}\n'), { code: "provider_output_limit" });
  const tokens = createEventCollector({ maxOutputTokens: 100 });
  assert.throws(() => tokens.push('{"type":"turn.completed","usage":{"output_tokens":101}}\n'), { code: "provider_output_limit" });
  assert.throws(() => createEventCollector().push("not json\n"), { code: "provider_output_invalid" });
  assert.throws(() => createEventCollector({ maxBytes: 10 }).push("a".repeat(11)), { code: "provider_output_limit" });
});

test("JSONL parser preserves Chinese across byte chunk boundaries and ignores reasoning in final result", () => {
  const collector = createEventCollector();
  const stream = Buffer.from([
    { type: "thread.started", thread_id: "test" }, { type: "turn.started" },
    { type: "item.completed", item: { type: "reasoning", text: "SYNTHETIC-REASONING-MUST-NOT-PERSIST" } },
    { type: "item.completed", item: { type: "agent_message", text: JSON.stringify({ summary: "合成中文输出" }) } },
    { type: "turn.completed", usage: { input_tokens: 20, output_tokens: 10, reasoning_output_tokens: 3 } },
  ].map(JSON.stringify).join("\n"));
  for (let index = 0; index < stream.length; index += 2) collector.push(stream.subarray(index, index + 2));
  assert.deepEqual(collector.finish(), { value: { summary: "合成中文输出" }, usage: { inputTokens: 20, outputTokens: 10 } });
});

test("fatal CLI errors report a safe cause and never become forbidden tool calls", () => {
  for (const [message, code, errorClass] of [
    ["You have hit your usage limit. SYNTHETIC-PRIVATE-SENTINEL", "provider_budget_exhausted", "quota"],
    ["HTTP 401 authentication failed. SYNTHETIC-PRIVATE-SENTINEL", "provider_auth_required", "authentication"],
    ["The model does not exist. SYNTHETIC-PRIVATE-SENTINEL", "provider_model_unavailable", "model"],
    ["Invalid value for model_reasoning_effort. SYNTHETIC-PRIVATE-SENTINEL", "provider_config_invalid", "configuration"],
    ["Error sending request: connection closed. SYNTHETIC-PRIVATE-SENTINEL", "provider_process_failed", "network"],
    ["Remote request failed. SYNTHETIC-PRIVATE-SENTINEL", "provider_process_failed", "remote_error"],
  ]) {
    const diagnostics = [];
    const collector = createEventCollector({ onRejectedEvent: (value) => diagnostics.push(value) });
    assert.throws(() => collector.push(JSON.stringify({ type: "error", message }) + "\n"), { code });
    assert.equal(diagnostics[0].code, code);
    assert.equal(diagnostics[0].errorClass, errorClass);
    assert.equal(diagnostics[0].fatal, true);
    assert.doesNotMatch(JSON.stringify(diagnostics), /SYNTHETIC-PRIVATE-SENTINEL/);
  }
  for (const event of [{ type: "error", message: "HTTP 429 too many requests" }, { type: "turn.failed", error: { message: "HTTP 429 too many requests" } }]) {
    const collector = createEventCollector();
    assert.throws(() => collector.push(JSON.stringify(event) + "\n"), { code: "provider_budget_exhausted" });
  }
  const alternate = createEventCollector();
  assert.throws(() => alternate.push(JSON.stringify({ type: "error", text: "HTTP 401 authentication failed" }) + "\n"), { code: "provider_auth_required" });
});

test("opt-in error details preserve the reason while removing credential values and source fields", () => {
  const value = redactedCodexErrorEvent({ type: "item.completed", item: { type: "error", text: "Could not create a session: https://example.test/private?key=secret-value Bearer private-bearer-value aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa user@example.test", token: "private-token-value", content: "private-source-value" } });
  const serialized = JSON.stringify(value);
  assert.match(serialized, /Could not create a session/);
  assert.doesNotMatch(serialized, /example\.test|secret-value|private-bearer-value|aaaaaa|user@|private-token-value|private-source-value/);
});

test("non-fatal completed error items record safe diagnostics and permit a valid result", () => {
  const diagnostics = [];
  const collector = createEventCollector({ onRejectedEvent: (value) => diagnostics.push(value) });
  for (const event of [
    { type: "item.completed", item: { type: "error", message: "Synthetic startup warning with private-sentinel" } },
    { type: "turn.started" },
    { type: "item.completed", item: { type: "error", message: "Synthetic recoverable network warning" } },
    { type: "item.completed", item: { type: "agent_message", text: '{"ok":true}' } },
    { type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } },
  ]) collector.push(JSON.stringify(event) + "\n");
  assert.deepEqual(collector.finish().value, { ok: true });
  assert.equal(diagnostics.length, 2);
  assert.ok(diagnostics.every((item) => item.fatal === false));
  assert.doesNotMatch(JSON.stringify(diagnostics), /private-sentinel/);
  assert.ok(buildCodexArguments("gpt-5.6-luna").includes("suppress_unstable_features_warning=true"));
  assert.ok(buildCodexArguments("gpt-5.6-luna").includes("features.skip_host_skill_discovery=true"));
});

test("non-fatal items never bypass final output, fatal errors, tool rejection, or schema checks", () => {
  const message = "A synthetic non-fatal startup notice";
  const warning = JSON.stringify({ type: "item.completed", item: { type: "error", message } }) + "\n";
  for (const suffix of ["", '{"type":"turn.completed","usage":{"output_tokens":0}}\n', '{"type":"item.completed","item":{"type":"agent_message","text":"{\\"ok\\":true}"}}\n']) {
    const collector = createEventCollector();
    collector.push(warning + suffix);
    assert.throws(() => collector.finish(), { code: "provider_output_invalid" });
  }
  const toolAttempt = createEventCollector();
  toolAttempt.push(warning);
  assert.throws(() => toolAttempt.push('{"type":"item.started","item":{"type":"command_execution"}}\n'), { code: "provider_tool_call_forbidden" });
  for (const event of [{ type: "error", message: "fatal session failure" }, { type: "turn.failed", error: { message: "fatal turn failure" } }]) {
    const collector = createEventCollector(); collector.push(warning);
    assert.throws(() => collector.push(JSON.stringify(event) + "\n"), { code: "provider_process_failed" });
  }
  for (const type of ["item.started", "item.updated"]) {
    assert.throws(() => createEventCollector().push(JSON.stringify({ type, item: { type: "error", message } }) + "\n"), { code: "provider_tool_call_forbidden" });
  }
  assert.throws(() => createEventCollector().push('{"type":"item.completed","item":{"type":"error","message":null}}\n'), { code: "provider_output_invalid" });
  for (const feature of ["code_mode", "code_mode_host", "code_mode_only", "code_mode_prewarm"]) {
    assert.ok(buildCodexArguments("gpt-5.6-luna").includes(`features.${feature}=false`));
  }
});

test("JSONL parser rejects invalid usage fields before they can reduce the token budget", () => {
  for (const usage of [
    { output_tokens: 101, reasoning_output_tokens: -100 },
    { output_tokens: 10, reasoning_output_tokens: 0.5 },
    { output_tokens: 10, reasoning_output_tokens: "1" },
    { output_tokens: 10, reasoning_output_tokens: 11 },
    { output_tokens: 10, input_tokens: -1 },
    { output_tokens: 10, input_tokens: "10" },
  ]) {
    const collector = createEventCollector({ maxOutputTokens: 100 });
    assert.throws(() => collector.push(JSON.stringify({ type: "turn.completed", usage }) + "\n"), { code: "provider_output_invalid" });
  }
  const collector = createEventCollector({ maxOutputTokens: 100 });
  assert.throws(() => collector.push(JSON.stringify({ type: "turn.completed", usage: { output_tokens: 101, reasoning_output_tokens: 21 } }) + "\n"), { code: "provider_output_limit" });
});

test("Codex Responses usage counts reasoning within output tokens instead of adding it again", () => {
  const collector = createEventCollector({ maxOutputTokens: 10 });
  collector.push('{"type":"item.completed","item":{"type":"agent_message","text":"{\\"ok\\":true}"}}\n');
  // Matches Codex's ResponseCompletedUsage conversion fixture: 100 + 10 = 110;
  // the 5 reasoning tokens are already part of those 10 output tokens.
  collector.push('{"type":"turn.completed","usage":{"input_tokens":100,"output_tokens":10,"reasoning_output_tokens":5,"total_tokens":110}}\n');
  assert.deepEqual(collector.finish(), { value: { ok: true }, usage: { inputTokens: 100, outputTokens: 10 } });
});

test("output-limit diagnostics contain only the measured counts and fixed reason", () => {
  const tokens = [];
  const tokenCollector = createEventCollector({ maxOutputTokens: 10, onRejectedEvent: (value) => tokens.push(value) });
  assert.throws(() => tokenCollector.push('{"type":"turn.completed","usage":{"output_tokens":11,"reasoning_output_tokens":8}}\n'), { code: "provider_output_limit" });
  assert.deepEqual(tokens, [{ eventType: "turn.completed", code: "provider_output_limit", reason: "tokens", outputTokens: 11, reasoningTokens: 8, limit: 10 }]);
  const bytes = [];
  const byteCollector = createEventCollector({ maxBytes: 10, onRejectedEvent: (value) => bytes.push(value) });
  assert.throws(() => byteCollector.push("SYNTHETIC-PRIVATE-OUTPUT"), { code: "provider_output_limit" });
  assert.deepEqual(bytes, [{ code: "provider_output_limit", reason: "bytes", byteCount: 24, limit: 10 }]);
  assert.doesNotMatch(JSON.stringify([...tokens, ...bytes]), /SYNTHETIC-PRIVATE-OUTPUT/);
});

test("JSONL parser rejects output and usage replacement after a completed turn", () => {
  for (const trailing of [
    { type: "item.completed", item: { type: "agent_message", text: '{"replaced":true}' } },
    { type: "turn.completed", usage: { output_tokens: 0 } },
  ]) {
    const collector = createEventCollector();
    collector.push(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: '{"valid":true}' } }) + "\n");
    collector.push(JSON.stringify({ type: "turn.completed", usage: { output_tokens: 30 } }) + "\n");
    assert.throws(() => collector.push(JSON.stringify(trailing) + "\n"), { code: "provider_output_invalid" });
  }
});

function syntheticChild() {
  const child = new EventEmitter();
  child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.killSignals = [];
  child.kill = (signal) => { child.killSignals.push(signal); return true; };
  return child;
}

test("isolated process returns validated JSON only after a successful close", async () => {
  const child = syntheticChild();
  const pending = collectCodexProcess(child, { prompt: "SYNTHETIC PUBLIC FIXTURE", timeoutMs: 1000 });
  let settled = false;
  const tracked = pending.then(() => { settled = true; });
  try {
    child.stdout.write([
      { type: "turn.started" },
      { type: "item.completed", item: { type: "agent_message", text: '{"summary":"合成结果"}' } },
      { type: "turn.completed", usage: { input_tokens: 20, output_tokens: 10 } },
    ].map(JSON.stringify).join("\n"));
    await new Promise(setImmediate);
    assert.equal(settled, false);
  } finally { child.emit("close", 0); }
  assert.deepEqual(await pending, { value: { summary: "合成结果" }, usage: { inputTokens: 20, outputTokens: 10 } });
  assert.deepEqual(child.killSignals, []);
  await tracked;
});

test("non-fatal warnings with valid final output still require a zero process exit", async () => {
  for (const exitCode of [0, 2]) {
    const child = syntheticChild();
    const pending = collectCodexProcess(child, { prompt: "SYNTHETIC PUBLIC FIXTURE", timeoutMs: 1000 });
    child.stdout.write([
      { type: "item.completed", item: { type: "error", message: "A recoverable startup notice" } },
      { type: "item.completed", item: { type: "agent_message", text: '{"ok":true}' } },
      { type: "turn.completed", usage: { output_tokens: 1 } },
    ].map(JSON.stringify).join("\n") + "\n");
    child.emit("close", exitCode);
    if (exitCode === 0) assert.deepEqual((await pending).value, { ok: true });
    else await assert.rejects(pending, { code: "provider_process_failed" });
  }
});

test("failed isolated processes settle only after close and remove signal listeners", async () => {
  for (const [expected, trigger] of [
    ["provider_tool_call_forbidden", (child) => child.stdout.write('{"type":"item.started","item":{"type":"command_execution"}}\n')],
    ["provider_process_failed", (child) => child.stdin.emit("error", new Error("synthetic pipe failure"))],
    ["provider_process_failed", (child) => child.stdout.emit("error", new Error("synthetic read failure"))],
    ["provider_isolation_unavailable", (child) => child.emit("error", new Error("synthetic spawn failure"))],
    ["provider_output_limit", (child) => child.stderr.write("x".repeat(80_001))],
  ]) {
    const child = syntheticChild();
    const before = [process.listenerCount("SIGTERM"), process.listenerCount("SIGINT")];
    let settled = false;
    const pending = collectCodexProcess(child, { prompt: "SYNTHETIC PUBLIC FIXTURE", timeoutMs: 1000 });
    const tracked = pending.then(() => { settled = true; }, () => { settled = true; });
    try {
      trigger(child);
      await new Promise(setImmediate);
      assert.equal(settled, false, "runtime cleanup must wait until the child closes");
      assert.deepEqual(child.killSignals, ["SIGKILL"]);
    } finally { child.emit("close", null); }
    await assert.rejects(pending, { code: expected });
    await tracked;
    assert.deepEqual([process.listenerCount("SIGTERM"), process.listenerCount("SIGINT")], before);
  }
});

test("isolated process timeout remains the reported failure until the child closes", async () => {
  const child = syntheticChild();
  const pending = collectCodexProcess(child, { prompt: "SYNTHETIC PUBLIC FIXTURE", timeoutMs: 5 });
  let settled = false;
  const tracked = pending.then(() => { settled = true; }, () => { settled = true; });
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(settled, false);
    assert.deepEqual(child.killSignals, ["SIGKILL"]);
    child.stdin.emit("error", new Error("synthetic late pipe failure"));
  } finally { child.emit("close", null); }
  await assert.rejects(pending, { code: "provider_timeout" });
  await tracked;
});

test("diagnostic-write failure preserves the original error and trashes the private synthetic credential run", { skip: process.platform !== "linux" }, async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-codex-process-test-"));
  const codexHome = path.join(runtimeDir, "synthetic-home");
  await mkdir(codexHome, { mode: 0o700 });
  await writeFile(path.join(codexHome, "auth.json"), JSON.stringify({ auth_mode: "chatgpt", tokens: { access_token: "fixture", refresh_token: "fixture" } }), { mode: 0o600 });
  await mkdir(path.join(runtimeDir, "provider-diagnostic.json"));
  const marker = path.join(runtimeDir, "synthetic-child-cwd.txt");
  const fakeBwrap = path.join(runtimeDir, "synthetic-bwrap.mjs");
  await writeFile(fakeBwrap, `#!${process.execPath}\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, process.cwd());\nprocess.stdout.write('{"type":"item.started","item":{"type":"command_execution"}}\\n');\nsetInterval(() => {}, 1000);\n`, { mode: 0o700 });
  const run = createIsolatedRunner({ runtimeDir, codexHome, codexPath: process.execPath, bwrapPath: fakeBwrap, timeoutMs: 2000 });
  await assert.rejects(run({ model: "gpt-5.6-luna", prompt: "SYNTHETIC PUBLIC FIXTURE", schema: { type: "object" } }), { code: "provider_tool_call_forbidden" });
  const temporaryRuntime = await readFile(marker, "utf8");
  assert.equal(path.dirname(temporaryRuntime), path.join(runtimeDir, "provider-runs"));
  await assert.rejects(stat(temporaryRuntime), { code: "ENOENT" });
});

test("CLI spec enforces empty working root, current ChatGPT auth, disabled tools, max effort, and no fast/priority tier", () => {
  const args = buildCodexArguments("gpt-5.6-luna");
  for (const expected of ["--ignore-user-config", "--ignore-rules", "--ephemeral", "--strict-config", "--json", "--output-schema", "read-only", "/work", 'model_reasoning_effort="max"', 'forced_login_method="chatgpt"', "features.fast_mode=false"]) assert.ok(args.includes(expected));
  for (const feature of DISABLED_FEATURES) assert.ok(args.includes(`features.${feature}=false`));
  assert.ok(!args.some((arg) => arg.includes("priority") || arg.includes("max_output_tokens")));
  assert.equal(args.at(-1), "-");
});

test("concurrent provider calls fail closed rather than exceeding a shared budget", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const h = await harness({ intercept: async (request) => { if (request.stage === "qualification") await gate; } });
  const first = h.provider.qualify();
  await assert.rejects(h.provider.qualify(), { code: "provider_busy" });
  release(); await first;
});

test("cancelling an image request waits for child shutdown", async () => {
  const child = syntheticChild();
  const controller = new AbortController();
  const pending = collectCodexProcess(child, { prompt: "SYNTHETIC TABLE", timeoutMs: 1000, signal: controller.signal });
  let settled = false;
  const tracked = pending.catch(() => { settled = true; });
  controller.abort();
  await new Promise(setImmediate);
  assert.equal(settled, false);
  assert.deepEqual(child.killSignals, ["SIGKILL"]);
  child.emit("close", null);
  await assert.rejects(pending, { code: "provider_process_failed" });
  await tracked;
});

test("private image runs mount only the supplied image and delete their temporary session", { skip: process.platform !== "linux" }, async () => {
  const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "ophth-private-image-test-"));
  const codexHome = path.join(runtimeDir, "synthetic-home");
  await mkdir(codexHome, { mode: 0o700 });
  await writeFile(path.join(codexHome, "auth.json"), JSON.stringify({ auth_mode: "chatgpt", tokens: { access_token: "fixture", refresh_token: "fixture" } }), { mode: 0o600 });
  const marker = path.join(runtimeDir, "synthetic-image-args.json");
  const fakeBwrap = path.join(runtimeDir, "synthetic-bwrap.mjs");
  await writeFile(fakeBwrap, `#!${process.execPath}\nimport {writeFileSync} from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2)}));\nprocess.stdout.write(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:'{"ok":true}'}})+"\\n"+JSON.stringify({type:"turn.completed",usage:{output_tokens:1}})+"\\n");\nprocess.stdin.resume();\n`, { mode: 0o700 });
  const run = createIsolatedRunner({ runtimeDir, codexHome, codexPath: process.execPath, bwrapPath: fakeBwrap, timeoutMs: 2000 });
  const result = await run({ stage: "ward", model: "gpt-6.1-sol", prompt: "SYNTHETIC TABLE", schema: { type: "object" }, image: { bytes: Buffer.from("SYNTHETIC IMAGE"), extension: "png" } });
  assert.deepEqual(result.value, { ok: true });
  const info = JSON.parse(await readFile(marker, "utf8"));
  assert.ok(info.args.includes("--image"));
  assert.ok(info.args.includes("/runtime/table.png"));
  assert.ok(info.args.includes(path.join(info.cwd, "table.png")));
  assert.ok(!info.args.includes(codexHome));
  await assert.rejects(stat(info.cwd), { code: "ENOENT" });
});

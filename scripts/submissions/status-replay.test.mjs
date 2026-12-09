import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { readRenderedSubmissionSnapshot } from "./reader.mjs";
import { parseSubmissionSnapshots } from "./parser.mjs";
import { processJob } from "./worker.mjs";

const { JSDOM } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("jsdom");
const html = await readFile(new URL("./fixtures/snapp-peer-review.html", import.meta.url), "utf8");
const url = "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555";
const target = { id: "synthetic-status-replay", provider: "bmmb", title: "Synthetic corneal mechanics manuscript", manuscriptId: null, firstAuthorConfirmed: true, updatedAt: "2026-10-20T00:00:00.000Z" };

// Replay the production DOM extraction and parser. Only jsdom's absent layout
// is supplied; statuses, semantic fields and manuscript matching are real code.
function replay(documentHtml = html) {
  const dom = new JSDOM(documentHtml, { url, runScripts: "outside-only" });
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 100, height: 30 }];
  Object.defineProperty(dom.window.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  try {
    const snapshot = dom.window.eval(`(${readRenderedSubmissionSnapshot.toString()})()`);
    return parseSubmissionSnapshots("bmmb", [target], [snapshot]);
  } finally { dom.window.close(); }
}

test("the same synthetic DOM deterministically yields the current status, not the stale progress entry", () => {
  const expected = [{ id: target.id, rawStatus: "Your submission is in peer review", status: "under-review", statusDate: "2026-10-20", manuscriptId: null, detailUrl: url }];
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = replay();
    assert.equal(result.connectionState, "connected");
    assert.deepEqual(result.observations, expected);
    assert.deepEqual(result.errors, []);
  }
});

test("changing the semantic status field changes the result without changing fixture identity or parsing rules", () => {
  const editor = replay(html.replace("Your submission is in peer review", "You have an editor assessing your submission"));
  assert.equal(editor.observations[0].status, "with-editor");
  const unknown = replay(html.replace("Your submission is in peer review", "Your submission is in a new workflow stage"));
  assert.equal(unknown.observations[0].status, "unknown");
  assert.equal(unknown.observations[0].rawStatus, "Your submission is in a new workflow stage");
});

test("page prose, missing status markers and mismatched manuscript identities cannot supply a replacement status", () => {
  for (const documentHtml of [
    html.replace("CURRENT STATUS", "PREVIOUS STATUS"),
    html.replace("Synthetic corneal mechanics manuscript</h1>", "Another synthetic manuscript</h1>"),
    html.replace("Your submission is in peer review", "The manuscript may enter peer review later"),
  ]) assert.deepEqual(replay(documentHtml).observations, []);
});

test("the worker passes repeated DOM-derived observations and original dates to persistence without a manual override", async () => {
  const writes = [];
  let reads = 0;
  const operations = {
    listEnabledTargets: async () => [target],
    applyObservations: async (_db, value) => writes.push(value),
    markTargetErrors: async () => assert.fail("Valid source produced a target error"),
    markProviderError: async () => assert.fail("Valid source produced a provider error"),
    finishJob: async (_db, value) => assert.equal(value.errorCode, undefined),
  };
  const reader = { refresh: async (provider, targets) => {
    reads++;
    assert.equal(provider, "bmmb");
    assert.deepEqual(targets, [target]);
    return replay();
  } };
  for (let attempt = 0; attempt < 2; attempt++) {
    await processJob({ db: {}, operations, reader, job: { id: "synthetic-replay-job", provider: "bmmb", action: "refresh" }, now: () => new Date("2026-10-21T01:00:00.000Z") });
  }
  assert.equal(reads, 2);
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[0], writes[1]);
  assert.deepEqual(writes[0].expectedTargets, [target]);
  assert.equal(writes[0].observations[0].rawStatus, "Your submission is in peer review");
  assert.equal(writes[0].observations[0].status, "under-review");
  assert.equal(writes[0].observations[0].statusDate, "2026-10-20");
  assert.equal(writes[0].observedAt, "2026-10-21T01:00:00.000Z");
});

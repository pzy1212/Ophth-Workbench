import assert from "node:assert/strict";
import { test } from "node:test";
import { processJob } from "./worker.mjs";

const job = { id: "job", provider: "bmmb", action: "refresh" };
const targets = [{ id: "target", title: "Synthetic title", updatedAt: "2026-10-25T00:00:00Z" }];
function harness() {
  const calls = [];
  const operations = { listEnabledTargets: async () => targets };
  for (const name of ["applyObservations", "markTargetErrors", "markProviderError", "finishJob", "saveDiscovery"]) operations[name] = async (_db, value) => calls.push([name, value]);
  return { calls, operations, db: {}, now: () => new Date("2026-10-25T01:00:00Z") };
}
test("successful read binds observations to original target identity and records per-target errors", async () => {
  const h = harness();
  await processJob({ ...h, job, reader: { refresh: async () => ({ connectionState: "connected", observations: [], errors: [{ id: "target", code: "ambiguous_match" }] }) } });
  assert.equal(h.calls[0][0], "applyObservations");
  assert.equal(h.calls[0][1].expectedTargets, targets);
  assert.deepEqual(h.calls[1], ["markTargetErrors", { provider: "bmmb", errors: [{ id: "target", errorCode: "ambiguous_match" }], expectedTargets: targets, observedAt: "2026-10-25T01:00:00.000Z" }]);
  assert.equal(h.calls[2][0], "finishJob");
});
test("discover job saves portal candidates and finishes cleanly", async () => {
  const h = harness();
  const candidates = [{ title: "Synthetic discovered manuscript", manuscriptId: "SYN-01", journal: "Ophthalmology", rawStatus: "Under Review", status: "under-review", statusDate: "2026-10-24", detailUrl: null }];
  await processJob({ ...h, job: { id: "disc-job", provider: "em-ophtha", action: "discover" }, reader: { discover: async () => ({ connectionState: "connected", candidates }) } });
  assert.deepEqual(h.calls[0], ["saveDiscovery", { provider: "em-ophtha", candidates, observedAt: "2026-10-25T01:00:00.000Z" }]);
  assert.equal(h.calls[1][0], "finishJob");
});
test("login challenge retains status and finishes the job without observations", async () => {
  const h = harness();
  await processJob({ ...h, job, reader: { refresh: async () => ({ connectionState: "login_required", errorCode: "verification_required" }) } });
  assert.deepEqual(h.calls.map(([name]) => name), ["markProviderError", "finishJob"]);
  assert.equal(h.calls[0][1].connectionState, "login_required");
});
test("connect verifies registered targets only after authenticated page detection", async () => {
  const h = harness(); let refreshed = 0;
  await processJob({ ...h, job: { ...job, action: "connect" }, reader: { connect: async (provider, supplied) => { assert.equal(provider, "bmmb"); assert.equal(supplied, targets); return { connectionState: "connected" }; }, refresh: async (_provider, supplied) => { refreshed++; assert.equal(supplied, targets); return { connectionState: "connected", observations: [] }; } } });
  assert.equal(refreshed, 1);
  assert.equal(h.calls[0][0], "applyObservations");
});
test("unexpected browser errors cannot leak text through stored error codes", async () => {
  const h = harness();
  await processJob({ ...h, job, reader: { refresh: async () => { throw Object.assign(new Error("private text"), { code: "secret_token" }); } } });
  assert.equal(h.calls[0][1].errorCode, "provider_error");
  assert.ok(!JSON.stringify(h.calls).includes("private text"));
});

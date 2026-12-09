import assert from "node:assert/strict";
import test from "node:test";
import { discoverCandidatesFromSnapshots, normalizeStatusDate, normalizeSubmissionStatus, parseSubmissionSnapshots } from "./parser.mjs";

const target = (overrides = {}) => ({ id: "tracked-synthetic", provider: "bmmb", journalName: "BMMB", title: "Synthetic corneal mechanics study", manuscriptId: null, autoFillIdentity: false, ...overrides });
const page = (rows, extra = {}) => ({ tables: [{ headers: ["Manuscript ID", "Title", "Current status", "Status date", "Journal"], rows }], ...extra });
const row = (status = "Under review", id = "BMMB-SYNTHETIC-001", title = "Synthetic corneal mechanics study", journal = "Biomechanics and Modeling in Mechanobiology") => [id, title, status, "20 October 2026", journal];

test("semantic table matches a tracked target without requiring first-author confirmation and preserves the website date", () => {
  const result = parseSubmissionSnapshots("bmmb", [target()], [page([row()])]);
  assert.deepEqual(result.observations, [{ id: "tracked-synthetic", rawStatus: "Under review", status: "under-review", statusDate: "2026-10-20", manuscriptId: "BMMB-SYNTHETIC-001", journal: "BMMB" }]);
  assert.equal(result.connectionState, "connected");
});

test("multi-journal Springer Nature accounts match each target to its own journal", () => {
  const bmcTarget = target({ id: "bmc-synthetic", journalName: "BMC Ophthalmology", title: "Synthetic OCT study" });
  const rows = [row("Under review", "BMMB-001", "Synthetic corneal mechanics study", "Biomechanics and Modeling in Mechanobiology"), row("With editor", "BMCO-002", "Synthetic OCT study", "BMC Ophthalmology")];
  const result = parseSubmissionSnapshots("bmmb", [target(), bmcTarget], [page(rows)]);
  assert.equal(result.observations.length, 2);
  assert.equal(result.observations[0].journal, "BMMB");
  assert.equal(result.observations[1].journal, "BMC Ophthalmology");
  assert.equal(result.observations[1].status, "with-editor");
});

test("URL-only Snapp target auto-fills title, journal and manuscript ID from a bound detail page", () => {
  const detailUrl = "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555";
  const pending = target({ journalName: null, title: "待自动读取（11111111）", autoFillIdentity: true });
  const snap = { cards: [{ detailUrl, fields: { Title: "Synthetic Discovered Title", Journal: "BMC Ophthalmology", "Manuscript ID": "BMCO-D-26-00999", "Current status": "Your submission is in peer review", "Last update": "20 October 2026" } }] };
  const result = parseSubmissionSnapshots("bmmb", [pending], [snap], { boundDetail: true });
  assert.deepEqual(result.observations, [{
    id: pending.id,
    rawStatus: "Your submission is in peer review",
    status: "under-review",
    statusDate: "2026-10-20",
    manuscriptId: "BMCO-D-26-00999",
    title: "Synthetic Discovered Title",
    journal: "BMC Ophthalmology",
    detailUrl,
  }]);
});

test("discoverCandidatesFromSnapshots extracts ScholarOne and Editorial Manager queues", () => {
  const s1Snapshot = {
    tables: [{
      headers: ["ID", "Title", "Status", "Status Date"],
      rows: [["BJO-2026-001", "Synthetic ScholarOne paper", "ADM: Smith, Jane\nUnder Review", "24 Oct 2026"]],
    }],
  };
  const discovered = discoverCandidatesFromSnapshots({ id: "s1-bjo", platform: "scholarone" }, [s1Snapshot]);
  assert.equal(discovered.connectionState, "connected");
  assert.deepEqual(discovered.candidates, [{
    title: "Synthetic ScholarOne paper",
    manuscriptId: "BJO-2026-001",
    journal: null,
    rawStatus: "Under Review",
    status: "under-review",
    statusDate: "2026-10-24",
    detailUrl: null,
  }]);
});

test("a supplied manuscript ID must match; title is not a fallback", () => {
  const result = parseSubmissionSnapshots("bmmb", [target({ manuscriptId: "WRONG-ID" })], [page([row()])]);
  assert.equal(result.errors[0].code, "manuscript_not_found");
});

test("duplicate titles across manuscript IDs require disambiguation", () => {
  const result = parseSubmissionSnapshots("bmmb", [target()], [page([row(), row("With editor", "BMMB-SYNTHETIC-002")])]);
  assert.equal(result.errors[0].code, "ambiguous_match");
  assert.equal(parseSubmissionSnapshots("bmmb", [target({ manuscriptId: "BMMB-SYNTHETIC-002" })], [page([row(), row("With editor", "BMMB-SYNTHETIC-002")])]).observations[0].status, "with-editor");
});

test("publisher spacing around hyphens is normalized without weakening title identity or ambiguity checks", () => {
  const tracked = target({ title: "Synthetic low-frequency mechanics study" });
  const observed = page([row("With editor", "BMMB-SYNTHETIC-001", "Synthetic low- frequency mechanics study")]);
  assert.equal(parseSubmissionSnapshots("bmmb", [tracked], [observed]).observations[0].status, "with-editor");
  assert.equal(parseSubmissionSnapshots("bmmb", [tracked], [page([row("With editor", "OTHER", "Synthetic high-frequency mechanics study")])]).errors[0].code, "manuscript_not_found");
  const ambiguous = page([row("With editor", "ONE", "Synthetic low- frequency mechanics study"), row("With editor", "TWO", "Synthetic low-frequency mechanics study")]);
  assert.equal(parseSubmissionSnapshots("bmmb", [tracked], [ambiguous]).errors[0].code, "ambiguous_match");
});

test("unknown status is preserved without guessing a project phase", () => {
  const result = parseSubmissionSnapshots("bmmb", [target()], [page([row("Editorial specialist routing")])]);
  assert.equal(result.observations[0].rawStatus, "Editorial specialist routing");
  assert.equal(result.observations[0].status, "unknown");
});

test("Snapp peer-review sentence is normalized while preserving the raw status and journal date", () => {
  const rawStatus = "Your submission is in peer review";
  const result = parseSubmissionSnapshots("bmmb", [target()], [page([row(rawStatus)])]);
  assert.equal(result.observations[0].rawStatus, rawStatus);
  assert.equal(result.observations[0].status, "under-review");
  assert.equal(result.observations[0].statusDate, "2026-10-20");
  assert.equal(normalizeSubmissionStatus("  YOUR submission is in\npeer review  "), "under-review");
  assert.equal(normalizeSubmissionStatus("Your manuscript is under review"), "under-review");
  for (const other of ["Your submission is not in peer review", "Your submission is in peer review or awaiting a decision", "Your submission will be in peer review", "Your submission is accepted for review", "Your reviewer is accepted"]) {
    assert.equal(normalizeSubmissionStatus(other), "unknown");
  }
});

test("reviewer acceptance and decision in process do not imply manuscript acceptance", () => {
  assert.equal(normalizeSubmissionStatus("Reviewer accepted"), "reviewer-invited");
  assert.equal(normalizeSubmissionStatus("Decision in Process"), "decision-pending");
  assert.equal(normalizeSubmissionStatus("Awaiting Editor Decision"), "decision-pending");
  assert.equal(normalizeSubmissionStatus("Submitted to Journal"), "submitted");
  assert.equal(normalizeSubmissionStatus("Completed - Accept"), "accepted");
  assert.equal(normalizeSubmissionStatus("Completed - Reject"), "rejected");
  assert.equal(normalizeSubmissionStatus("Sent Back to Author"), "revision-requested");
  assert.equal(normalizeSubmissionStatus("Awaiting decision: accepted"), "unknown");
  assert.equal(normalizeSubmissionStatus("Rejected, resubmit elsewhere"), "unknown");
  assert.equal(normalizeSubmissionStatus("Reject and resubmit"), "rejected");
  assert.equal(normalizeSubmissionStatus("Accepted for publication"), "accepted");
});

test("status dates normalize only explicit valid calendar dates", () => {
  for (const value of ["2026-10-20", "20 October 2026", "20 Oct 2026", "October 20, 2026", "20-Oct-2026", "2026年10月20日", "2026-10-20T14:30:00Z"]) assert.equal(normalizeStatusDate(value), "2026-10-20");
  for (const value of [null, "", "10/11/2026", "Yesterday", "2026-02-30", "20 Octopus 2026", "20 Oct 26", "2026-13-20"]) assert.equal(normalizeStatusDate(value), null);
});

test("IOVS labelled cards are supported and a missing date remains null", () => {
  const result = parseSubmissionSnapshots("iovs", [target({ provider: "iovs", journalName: "IOVS" })], [{ cards: [{ fields: { "Article title": "Synthetic corneal mechanics study", "Manuscript status": "Awaiting Reviewer Scores", "Manuscript number": "IOVS-SYNTHETIC-001" } }] }]);
  assert.equal(result.observations[0].status, "under-review");
  assert.equal(result.observations[0].statusDate, null);
});

test("a matching title in a different known journal is excluded from a BMMB-scoped target", () => {
  const other = row(); other[4] = "Another synthetic journal";
  const result = parseSubmissionSnapshots("bmmb", [target()], [page([other])]);
  assert.equal(result.observations.length, 0);
});

test("login, verification and incomplete reads remain distinct and preserve old state", () => {
  for (const [extra, code] of [[{ loginRequired: true }, "login_required"], [{ challengeRequired: true }, "verification_required"], [{ incomplete: true }, "page_unrecognized"]]) {
    const result = parseSubmissionSnapshots("bmmb", [target()], [page([row()], extra)]);
    assert.equal(result.observations.length, 0);
    assert.equal(result.errors[0].code, code);
  }
});

test("unsupported layout cannot be reported as an empty author queue", () => {
  assert.equal(parseSubmissionSnapshots("bmmb", [target()], [{ tables: [] }]).errors[0].code, "page_unrecognized");
  assert.equal(parseSubmissionSnapshots("bmmb", [target()], [{ emptyAuthorQueue: true }]).errors[0].code, "manuscript_not_found");
});

test("duplicate DOM captures collapse, but inconsistent statuses do not", () => {
  const result = parseSubmissionSnapshots("bmmb", [target()], [page([row()]), page([row()])]);
  assert.equal(result.observations.length, 1);
  assert.equal(parseSubmissionSnapshots("bmmb", [target()], [page([row()]), page([row("With editor")])]).errors[0].code, "ambiguous_match");
});

test("rows with different columns and reviewer/decision prose are not status observations", () => {
  const result = parseSubmissionSnapshots("bmmb", [target()], [{ tables: [{ headers: ["Title", "Reviewer response"], rows: [["Synthetic corneal mechanics study", "Accepted"]] }] }]);
  assert.equal(result.observations.length, 0);
  assert.equal(result.errors[0].code, "page_unrecognized");
});

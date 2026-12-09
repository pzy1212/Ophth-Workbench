import assert from "node:assert/strict";
import { test } from "node:test";
import { CASE_SPECIALTIES, LEARN_CURRICULUM, nextLearnTopic, rankLearnTopics, rankCaseSpecialties } from "./curriculum.mjs";

const NOW = new Date("2026-09-16T04:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1_000;
const daysAgo = (days) => new Date(NOW.getTime() - days * DAY_MS).toISOString();
const publication = (entry, days = 0, kind = "learn") => ({
  topic: entry.id,
  specialty: entry.specialty,
  publishedAt: daysAgo(days),
  kind,
});

test("curriculum contains 30 immutable bilingual search topics with supported specialties", () => {
  assert.equal(LEARN_CURRICULUM.length, 30);
  assert.equal(new Set(LEARN_CURRICULUM.map((entry) => entry.id)).size, 30);
  assert.equal(new Set(LEARN_CURRICULUM.map((entry) => entry.query)).size, 30);
  assert.equal(new Set(LEARN_CURRICULUM.map((entry) => entry.priority)).size, 30);
  assert.ok(Object.isFrozen(LEARN_CURRICULUM));
  assert.ok(Object.isFrozen(CASE_SPECIALTIES));
  for (const entry of LEARN_CURRICULUM) {
    assert.ok(Object.isFrozen(entry));
    assert.match(entry.id, /^[a-z]+(?:-[a-z]+)*$/);
    assert.match(entry.title, /^[A-Za-z]/);
    assert.match(entry.label, /[\u4e00-\u9fff]/);
    assert.ok(entry.query.length > 0);
    assert.ok(CASE_SPECIALTIES.includes(entry.specialty));
    assert.ok(Number.isInteger(entry.priority) && entry.priority > 0);
  }
});

test("first pass follows emergency priority before foundations and common diseases", () => {
  const history = [];
  for (const expected of LEARN_CURRICULUM) {
    const selected = nextLearnTopic(history, NOW);
    assert.equal(selected, expected);
    history.push(publication(selected));
  }
  assert.equal(LEARN_CURRICULUM[0].id, "acute-angle-closure");
  assert.equal(LEARN_CURRICULUM[1].id, "sudden-vision-loss");
  assert.equal(LEARN_CURRICULUM[10].id, "ocular-anatomy");
  assert.equal(nextLearnTopic(history, NOW), null);
});

test("daily selection rotates without repeating a topic within 30 days", () => {
  const history = [];
  const selections = [];
  for (let day = 0; day < 60; day += 1) {
    const now = new Date(NOW.getTime() + day * DAY_MS);
    const selected = nextLearnTopic(history, now);
    assert.ok(selected);
    assert.equal(selected.id, LEARN_CURRICULUM[day % 30].id);
    selections.push(selected.id);
    history.push({ topic: selected.id, specialty: selected.specialty, publishedAt: now.toISOString(), kind: "learn" });
  }
  assert.equal(new Set(selections.slice(0, 30)).size, 30);
  assert.deepEqual(selections.slice(30), selections.slice(0, 30));
});

test("unpublished topics are selected before older published topics", () => {
  const history = [publication(LEARN_CURRICULUM[0], 100)];
  assert.equal(nextLearnTopic(history, NOW), LEARN_CURRICULUM[1]);
});

test("fallback topics retain priority and omit every recently published topic", () => {
  const history = [publication(LEARN_CURRICULUM[0], 100), publication(LEARN_CURRICULUM[2], 1)];
  const ranked = rankLearnTopics(history, NOW);
  assert.deepEqual(ranked.slice(0, 3), [LEARN_CURRICULUM[1], LEARN_CURRICULUM[3], LEARN_CURRICULUM[4]]);
  assert.equal(ranked.at(-1), LEARN_CURRICULUM[0]);
  assert.equal(ranked.includes(LEARN_CURRICULUM[2]), false);
  assert.equal(nextLearnTopic(history, NOW), ranked[0]);
});

test("rotation uses the latest publication for each topic and ignores input order", () => {
  const history = LEARN_CURRICULUM.map((entry, index) => publication(entry, 40 + index));
  history.push(publication(LEARN_CURRICULUM[29], 1));
  const before = JSON.stringify(history);
  assert.equal(nextLearnTopic(history, NOW), LEARN_CURRICULUM[28]);
  assert.equal(nextLearnTopic([...history].reverse(), NOW), LEARN_CURRICULUM[28]);
  assert.equal(JSON.stringify(history), before);
});

test("30-day exclusion has an exact boundary and returns null when no topic is eligible", () => {
  const history = LEARN_CURRICULUM.map((entry) => publication(entry, 1));
  history[0].publishedAt = new Date(NOW.getTime() - 30 * DAY_MS + 1).toISOString();
  assert.equal(nextLearnTopic(history, NOW), null);
  history[0].publishedAt = daysAgo(30);
  assert.equal(nextLearnTopic(history, NOW), LEARN_CURRICULUM[0]);
});

test("Case specialty rotation is deterministic and separate from Learn history", () => {
  assert.deepEqual(rankCaseSpecialties([], NOW), CASE_SPECIALTIES);
  const history = CASE_SPECIALTIES.map((specialty, index) => ({
    kind: "case", specialty, publishedAt: daysAgo(index + 1),
  }));
  history.push({ kind: "case", specialty: "orbit", publishedAt: daysAgo(0) });
  history.push({ kind: "learn", specialty: "pediatric", publishedAt: daysAgo(0) });
  const before = JSON.stringify(history);
  assert.deepEqual(rankCaseSpecialties(history, NOW), [
    "pediatric", "uveitis", "neuro-ophthalmology", "glaucoma", "retina", "anterior-segment", "orbit",
  ]);
  assert.deepEqual(rankCaseSpecialties([...history].reverse(), NOW), rankCaseSpecialties(history, NOW));
  assert.equal(JSON.stringify(history), before);
  assert.equal(nextLearnTopic([publication(LEARN_CURRICULUM[0], 0, "case")], NOW), LEARN_CURRICULUM[0]);
});

test("Case specialties with no published item come before previously published specialties", () => {
  assert.deepEqual(rankCaseSpecialties([
    { kind: "case", specialty: "anterior-segment", publishedAt: daysAgo(100) },
  ], NOW), [...CASE_SPECIALTIES.slice(1), "anterior-segment"]);
  const history = CASE_SPECIALTIES.map((specialty) => ({ kind: "case", specialty, publishedAt: daysAgo(1) }));
  assert.deepEqual(rankCaseSpecialties(history, NOW), CASE_SPECIALTIES);
});

test("malformed or future history entries do not count as published", () => {
  const invalidHistory = [
    null,
    false,
    "invalid",
    { ...publication(LEARN_CURRICULUM[0]), publishedAt: "invalid-date" },
    { ...publication(LEARN_CURRICULUM[0]), publishedAt: null },
    { ...publication(LEARN_CURRICULUM[0]), publishedAt: "" },
    { ...publication(LEARN_CURRICULUM[0]), publishedAt: daysAgo(-1) },
    { ...publication(LEARN_CURRICULUM[0]), kind: "pending" },
    { ...publication(LEARN_CURRICULUM[0]), topic: "unknown-topic" },
    { kind: "case", specialty: "anterior-segment", publishedAt: "invalid-date" },
    { kind: "case", specialty: "retina", publishedAt: daysAgo(-1) },
    { kind: "case", specialty: "unknown-specialty", publishedAt: daysAgo(0) },
  ];
  assert.equal(nextLearnTopic(invalidHistory, NOW), LEARN_CURRICULUM[0]);
  assert.deepEqual(rankCaseSpecialties(invalidHistory, NOW), CASE_SPECIALTIES);
});

test("invalid current time and invalid history containers are rejected", () => {
  for (const invalid of [new Date("invalid"), "invalid-date", "", null, false, {}, Number.NaN, Infinity]) {
    assert.throws(() => nextLearnTopic([], invalid), RangeError);
    assert.throws(() => rankCaseSpecialties([], invalid), RangeError);
  }
  for (const invalid of [null, {}, "history"]) {
    assert.throws(() => nextLearnTopic(invalid, NOW), TypeError);
    assert.throws(() => rankCaseSpecialties(invalid, NOW), TypeError);
  }
  assert.equal(nextLearnTopic([], NOW.toISOString()), nextLearnTopic([], NOW.getTime()));
  assert.deepEqual(rankCaseSpecialties([], NOW.toISOString()), rankCaseSpecialties([], NOW.getTime()));
  assert.ok(nextLearnTopic());
  assert.deepEqual(rankCaseSpecialties(), CASE_SPECIALTIES);
});

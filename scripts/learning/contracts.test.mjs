import assert from "node:assert/strict";
import test from "node:test";
import { isDailyLearningId, isDailyLearningSummary, isDailyRunStatus, isDailyRunStalled, learningScheduleForDate } from "./contracts.mjs";

test("lesson previews retain full item arrays while reading older text-only catalogs", () => {
  const summary = { id: "daily-lesson-2026-10-27-012345abcdef", kind: "lesson", date: "2026-10-27", title: "合成疾病主题", englishTitle: "Synthetic learning topic", specialty: "retina", summary: "合成摘要", vocabulary: [],
    preview: { sources: [], figures: [], sections: [{ key: "treatment", title: "治疗", text: "旧版首项", items: ["合成首项", "合成末项"] }] } };
  assert.equal(isDailyLearningSummary(summary), true);
  assert.equal(isDailyLearningSummary({ ...summary, preview: { ...summary.preview, sections: [{ key: "treatment", title: "治疗", text: "旧版首项" }] } }), true);
  assert.equal(isDailyLearningSummary({ ...summary, preview: { ...summary.preview, sections: [{ ...summary.preview.sections[0], items: [123] }] } }), false);
});

test("two-day issues remain stable on the rest day and cross month/year boundaries without extra issues", () => {
  const first = learningScheduleForDate("2026-10-27", 2, "2026-10-27");
  assert.deepEqual(first, { intervalDays: 2, anchorDate: "2026-10-27", issueDate: "2026-10-27", nextUpdateDate: "2026-10-29" });
  assert.deepEqual(learningScheduleForDate("2026-10-28", 2, "2026-10-27"), first);
  assert.equal(learningScheduleForDate("2026-11-01", 2, "2026-10-27").issueDate, "2026-10-31");
  assert.equal(learningScheduleForDate("2027-01-01", 2, "2026-12-31").nextUpdateDate, "2027-01-02");
  assert.equal(learningScheduleForDate("2028-03-01", 2, "2028-02-28").issueDate, "2028-03-01");
  assert.throws(() => learningScheduleForDate("2026-10-27", 0), /learning_schedule_invalid/);
  assert.throws(() => learningScheduleForDate("2026-02-30", 2), /learning_schedule_invalid/);
});

test("worker loads the shared boundary without native TypeScript support", () => {
  assert.equal(isDailyLearningId("daily-case-2026-09-16-012345abcdef", "case"), true);
  assert.equal(isDailyLearningId("daily-case-2026-02-30-012345abcdef"), false);
  assert.equal(isDailyRunStatus({ date: "2026-09-16", status: "completed", startedAt: "2026-09-16T00:00:00Z", finishedAt: "2026-09-16T00:01:00Z", caseCount: 1, lessonCount: 1, message: null }), false);
});

test("a stalled run requires five minutes of missed heartbeats and preserves the recorded state", () => {
  const run = { date: "2026-09-16", status: "running", startedAt: "2026-09-16T00:00:00Z", finishedAt: null,
    heartbeatAt: "2026-09-16T00:01:00Z", caseCount: 1, lessonCount: 0, message: null };
  const now = Date.parse("2026-09-16T00:06:00Z");
  assert.equal(isDailyRunStatus(run), true);
  assert.equal(isDailyRunStalled(run, now - 1), false);
  assert.equal(isDailyRunStalled(run, now), true);
  assert.equal(isDailyRunStalled({ ...run, heartbeatAt: "2026-09-16T00:07:00Z" }, now), false);
  assert.equal(isDailyRunStalled({ ...run, status: "partial", finishedAt: run.heartbeatAt }, now), false);
  assert.equal(isDailyRunStalled({ ...run, status: "completed", caseCount: 2, lessonCount: 1, finishedAt: run.heartbeatAt }, now), false);
  assert.equal(isDailyRunStalled({ ...run, heartbeatAt: undefined }, now), false);
  assert.equal(isDailyRunStatus({ ...run, heartbeatAt: undefined }), true);
  assert.equal(isDailyRunStatus({ ...run, heartbeatAt: "invalid" }), false);
  assert.equal(isDailyRunStalled(null, now), false);
  assert.equal(run.status, "running");
  assert.equal(run.finishedAt, null);
});

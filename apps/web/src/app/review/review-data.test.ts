import {
  calendarEvents,
  caseReports,
  diseaseLessons,
  inboxItems,
  projects,
  reminders,
  wardEncounters,
  type PersonalKnowledgeEntry,
  type ReadingRecord,
  type WardEncounter,
} from "@ophth-workbench/shared";
import { describe, expect, it } from "vitest";

import {
  createReviewText,
  getReviewPeriod,
  isReviewDate,
  selectReviewReadings,
  selectReviewWard,
  shiftReviewDate,
  type ReviewTextInput,
} from "./review-data";

const period = getReviewPeriod("2026-09-12");

it("exports saved daily titles and dated fallbacks without resolving the server catalog", () => {
  const lessonId = "daily-lesson-2026-09-12-abcdef123456";
  const caseId = "daily-case-2026-09-12-abcdef123456";
  const text = createReviewText(reportInput({ readings: [
    reading({ contentId: lessonId, contentTitle: "合成每日课程" }),
    reading({ id: "daily-case-reading", kind: "case", contentId: caseId }),
    reading({ id: "invalid-daily", kind: "case", contentId: "daily-case-2026-02-30-abcdef123456", contentTitle: "无效日期标题" }),
  ] }));
  expect(text).toContain("疾病学习：1 项；病例精读：1 项");
  expect(text).toContain("合成每日课程");
  expect(text).toContain("每日病例 · 2026-09-12");
  expect(text).not.toContain("无效日期标题");
});

function reading(overrides: Partial<ReadingRecord> = {}): ReadingRecord {
  return {
    id: "reading-synthetic-default",
    contentId: diseaseLessons[0]!.id,
    kind: "lesson",
    status: "completed",
    bookmarked: false,
    note: "合成阅读笔记正文，不应导出",
    startedAt: "2026-09-05T08:00:00+08:00",
    completedAt: "2026-09-09T12:00:00+08:00",
    updatedAt: "2026-09-09T12:00:00+08:00",
    quizAnswers: {},
    ...overrides,
  };
}

function reportInput(overrides: Partial<ReviewTextInput> = {}): ReviewTextInput {
  return {
    period,
    readings: [],
    personalEntries: [],
    wardEncounters: [],
    projects: [],
    inboxItems: [],
    reminders: [],
    calendarEvents: [],
    today: "2026-09-12",
    ...overrides,
  };
}

describe("Review period selection", () => {
  it("includes exactly seven dates across year and leap-year boundaries", () => {
    expect(getReviewPeriod("2027-01-03")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect(getReviewPeriod("2028-03-02")).toEqual({ start: "2028-02-25", end: "2028-03-02" });
    expect(getReviewPeriod("2026-03-02")).toEqual({ start: "2026-02-24", end: "2026-03-02" });
    expect(shiftReviewDate("2028-02-28", 1)).toBe("2028-02-29");
    expect(shiftReviewDate("2026-12-31", 7)).toBe("2027-01-07");
    expect(shiftReviewDate("2026-09-12", -7)).toBe("2026-09-05");
  });

  it("rejects nonexistent dates and non-integral date shifts", () => {
    expect(isReviewDate("2028-02-29")).toBe(true);
    for (const value of ["2026-02-29", "2026-04-31", "2026-13-01", "2026-9-2", "", "invalid"]) {
      expect(isReviewDate(value)).toBe(false);
      expect(() => getReviewPeriod(value)).toThrow(RangeError);
    }
    expect(() => shiftReviewDate("2026-09-12", 0.5)).toThrow(RangeError);
    expect(() => shiftReviewDate("2026-09-12", Infinity)).toThrow(RangeError);
    expect(() => selectReviewReadings([], { start: "2026-09-13", end: "2026-09-12" })).toThrow(RangeError);
  });

  it("uses Shanghai completion dates, includes both bounds and sorts by completion instant", () => {
    const records = [
      reading({ id: "first", completedAt: "2026-09-05T16:00:00Z" }),
      reading({ id: "before", completedAt: "2026-09-05T15:59:59Z" }),
      reading({ id: "last", completedAt: "2026-09-12T15:59:59Z" }),
      reading({ id: "after", completedAt: "2026-09-12T16:00:00Z" }),
      reading({ id: "offset", completedAt: "2026-09-12T22:00:00+08:00" }),
    ];
    const original = structuredClone(records);
    expect(selectReviewReadings(records, period).map((item) => item.id)).toEqual(["last", "offset", "first"]);
    expect(records).toEqual(original);
  });

  it("counts only saved completed records, without inferring completion from other timestamps", () => {
    const records = [
      reading({ id: "completed" }),
      reading({ id: "queued", status: "queued" }),
      reading({ id: "rereading", status: "in-progress" }),
      reading({ id: "missing-time", completedAt: null }),
      reading({ id: "invalid-time", completedAt: "invalid" as ReadingRecord["completedAt"] }),
      reading({ id: "earlier", completedAt: "2026-08-01T12:00:00+08:00" }),
      reading({ id: "later", completedAt: "2026-09-13T12:00:00+08:00" }),
    ];
    expect(selectReviewReadings(records, period).map((item) => item.id)).toEqual(["completed"]);
  });

  it("filters Ward by encounter date, including backfilled entries, without changing input", () => {
    const base = wardEncounters[0]!;
    const records: WardEncounter[] = [
      { ...base, id: "first", date: "2026-09-06", createdAt: "2026-09-20T12:00:00+08:00" },
      { ...base, id: "before", date: "2026-09-05" },
      { ...base, id: "last-earlier", date: "2026-09-12", createdAt: "2026-09-12T09:00:00+08:00" },
      { ...base, id: "after", date: "2026-09-13" },
      { ...base, id: "last-later", date: "2026-09-12", createdAt: "2026-09-12T02:00:00Z" },
    ];
    const original = structuredClone(records);
    expect(selectReviewWard(records, period).map((item) => item.id)).toEqual(["last-later", "last-earlier", "first"]);
    expect(records).toEqual(original);
  });
});

describe("Local Review text report", () => {
  it("lists completed library and personal titles with dates, skips missing content and preserves inputs", () => {
    const personal: PersonalKnowledgeEntry = {
      id: "personal-synthetic",
      kind: "lesson",
      title: "合成个人学习题目",
      englishTitle: null,
      specialty: "retina",
      body: "合成个人笔记正文，不应导出",
      sourceTitle: "合成来源，不应导出",
      sourceUrl: null,
      sourceDate: null,
      accessedAt: "2026-09-12",
      doi: null,
      pmid: null,
      createdAt: "2026-09-10T12:00:00+08:00",
      updatedAt: "2026-09-10T12:00:00+08:00",
    };
    const input = reportInput({
      readings: [
        reading(),
        reading({ id: "case-completed", kind: "case", contentId: caseReports[0]!.id }),
        reading({ id: "personal-completed", contentId: personal.id, completedAt: "2026-09-10T16:00:00Z" }),
        reading({ id: "deleted", contentId: "missing-synthetic-content" }),
        reading({ id: "wrong-kind", kind: "case", contentId: personal.id }),
      ],
      personalEntries: [personal],
    });
    const original = structuredClone(input);
    const text = createReviewText(input);
    expect(text).toContain("回顾区间：2026-09-06 — 2026-09-12");
    expect(text).toContain("疾病学习：2 项；病例精读：1 项");
    expect(text).toContain(diseaseLessons[0]!.chineseName);
    expect(text).toContain(caseReports[0]!.chineseTitle);
    expect(text).toContain("2026-09-11 · 疾病学习 · 合成个人学习题目");
    expect(text).not.toContain(personal.body);
    expect(text).not.toContain(personal.sourceTitle);
    expect(text).not.toContain("合成阅读笔记正文");
    expect(text).not.toContain("missing-synthetic-content");
    expect(input).toEqual(original);
    expect(text.endsWith("\n")).toBe(true);
    expect(text).not.toMatch(/undefined|NaN|Invalid Date/);
  });

  it("exports only Ward counts by role and category, never clinical fields or identifiers", () => {
    const encounter: WardEncounter = {
      ...wardEncounters[0]!,
      id: "ward-sensitive-synthetic-id",
      patientName: "模拟患者敏感字段甲",
      primaryDiagnosis: "合成原始诊断敏感字段",
      note: "合成病房备注敏感字段",
      procedure: "合成手术敏感字段",
      role: "first-assistant",
      diagnosisCategory: "retina",
      date: "2026-09-06",
    };
    const text = createReviewText(reportInput({ wardEncounters: [
      encounter,
      { ...encounter, id: "ward-synthetic-second", date: "2026-09-12", role: "primary-care" },
      { ...encounter, date: "2026-09-13" },
    ] }));
    expect(text).toContain("记录总量：2 条");
    expect(text).toContain("管床：1 条");
    expect(text).toContain("一助：1 条");
    expect(text).toContain("眼底：2 条");
    for (const value of [encounter.id, encounter.patientName, encounter.primaryDiagnosis, encounter.note!, encounter.procedure!]) {
      expect(text).not.toContain(value);
    }
  });

  it("labels present-day state explicitly for historical reports and counts private tasks without text", () => {
    const text = createReviewText(reportInput({
      period: getReviewPeriod("2025-12-31"),
      projects: [{ ...projects[0]!, name: "合成科研题目", status: "revision", nextAction: "完善合成研究方案" }],
      inboxItems: [{ ...inboxItems[0]!, status: "unprocessed", content: "合成 Inbox 私人正文" }],
      reminders: [
        { ...reminders[0]!, title: "合成待办私人标题", completedAt: null },
        { ...reminders[0]!, id: "synthetic-done", completedAt: "2026-09-12T08:00:00+08:00" },
      ],
      calendarEvents: [
        { ...calendarEvents[0]!, title: "合成日程私人标题", startsAt: "2026-09-11T16:00:00Z", status: "scheduled" },
        { ...calendarEvents[0]!, startsAt: "2026-09-11T15:59:59Z", status: "scheduled" },
        { ...calendarEvents[0]!, status: "done" },
        { ...calendarEvents[0]!, status: "cancelled" },
      ],
    }));
    for (const heading of ["科研项目", "Inbox", "待办", "计划日程"]) expect(text).toContain(`${heading}（当前状态）`);
    expect(text).toContain("合成科研题目 · 返修");
    expect(text).toContain("下一步：完善合成研究方案");
    expect(text).toContain("待整理：1 条");
    expect(text).toContain("待完成：1 项；已完成：1 项");
    expect(text).toContain("已安排：2 项；已完成：1 项；已取消：1 项");
    expect(text).toContain("从 2026-09-12 起待进行：1 项");
    expect(text).not.toContain("合成 Inbox 私人正文");
    expect(text).not.toContain("合成待办私人标题");
    expect(text).not.toContain("合成日程私人标题");
  });

  it("reports an empty period without inventing completed readings or progress", () => {
    const text = createReviewText(reportInput({ readings: [reading({ status: "in-progress" })] }));
    expect(text).toContain("疾病学习：0 项；病例精读：0 项");
    expect(text).toContain("本区间暂无可列出的已完成阅读。");
    expect(text).toContain("当前暂无科研项目。");
    expect(text).toContain("记录总量：0 条");
  });
});

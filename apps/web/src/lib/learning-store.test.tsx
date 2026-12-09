import { act, cleanup, renderHook } from "@testing-library/react";
import { caseReports, diseaseLessons, type ReadingRecord } from "@ophth-workbench/shared";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isReadingRecord, normalizeStoredState, parseSnapshot } from "@/lib/snapshot-schema";
import { useWorkbench, WorkbenchProvider, type ReadingRecordPatch } from "@/lib/workbench-store";

const storageKey = "ophth-workbench:v1";
const report = caseReports[0]!;
const lesson = diseaseLessons[0]!;
const question = lesson.quiz[0]!;
const initialTime = "2026-09-12T08:00:00.000Z";
const dailyLessonId = "daily-lesson-2026-09-12-abcdef123456";
const dailyCaseId = "daily-case-2026-09-12-123456abcdef";

function readingRecord(patch: Partial<ReadingRecord> = {}): ReadingRecord {
  return {
    id: `lesson:${lesson.id}`,
    kind: "lesson",
    contentId: lesson.id,
    status: "queued",
    bookmarked: false,
    note: null,
    startedAt: null,
    completedAt: null,
    updatedAt: initialTime,
    quizAnswers: {},
    ...patch,
  };
}

function snapshot(readingRecords: unknown = []) {
  return { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], auditEvents: [], readingRecords, personalEntries: [] };
}

function freshStore() {
  const hook = renderHook(useWorkbench, {
    wrapper: ({ children }: { children: ReactNode }) => <WorkbenchProvider>{children}</WorkbenchProvider>,
  });
  act(() => hook.result.current.resetLocalData());
  return hook.result;
}

function storageChanged() {
  act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
});

describe("learning snapshot validation", () => {
  it("round trips daily progress without a catalog and validates its quiz and title boundaries", () => {
    const daily = readingRecord({ contentId: dailyLessonId, contentTitle: "合成每日课程", quizAnswers: { [`${dailyLessonId}:q1`]: 0, [`${dailyLessonId}:q5`]: 3 } });
    expect(parseSnapshot(JSON.stringify(snapshot([daily])))?.readingRecords).toEqual([daily]);
    expect(isReadingRecord(readingRecord({ kind: "case", contentId: dailyCaseId }))).toBe(true);
    expect(isReadingRecord(readingRecord({ contentId: dailyLessonId }))).toBe(true);
    for (const patch of [
      { contentId: dailyCaseId }, { contentId: "daily-lesson-2026-02-30-abcdef123456" },
      { contentId: "daily-lesson-2026-09-12-unknown" }, { contentId: `${dailyLessonId}/other` },
      { contentTitle: " " }, { contentTitle: null }, { contentTitle: 5 }, { contentTitle: "x".repeat(301) },
      { quizAnswers: { [`${dailyLessonId}:q0`]: 0 } }, { quizAnswers: { [`${dailyLessonId}:q6`]: 0 } },
      { quizAnswers: { [`${dailyLessonId}:q1`]: -1 } }, { quizAnswers: { [`${dailyLessonId}:q1`]: 4 } },
      { quizAnswers: { [`${dailyLessonId}:q1`]: 0.5 } }, { quizAnswers: { [`${dailyLessonId}:q1`]: "0" } },
      { quizAnswers: { [`${dailyCaseId}:q1`]: 0 } }, { quizAnswers: { [question.id]: 0 } },
      { kind: "case", contentId: dailyCaseId, quizAnswers: { [`${dailyCaseId}:q1`]: 0 } },
    ]) expect(normalizeStoredState(snapshot([{ ...daily, ...patch }]))).toBeNull();
  });

  it("migrates old snapshots without inventing reading progress", () => {
    const legacy = { version: 1, inboxItems: [], projects: [], wardEncounters: [], calendarEvents: [] };
    expect(normalizeStoredState(legacy)?.readingRecords).toEqual([]);
    expect(parseSnapshot(JSON.stringify(snapshot([readingRecord()])))).toEqual(snapshot([readingRecord()]));
  });

  it("rejects invalid content, payloads, timestamps and duplicate content records", () => {
    const invalid = [
      { id: "" }, { kind: "unknown" }, { contentId: "missing-content" }, { status: "read" },
      { bookmarked: "yes" }, { note: false }, { updatedAt: "2026-02-30T08:00:00Z" },
      { startedAt: "bad" }, { completedAt: "bad" }, { quizAnswers: [] },
      { quizAnswers: { [question.id]: -1 } }, { quizAnswers: { [question.id]: 0.5 } },
      { quizAnswers: { [question.id]: question.choices.length } },
      { quizAnswers: { [question.id]: "1" } }, { quizAnswers: { unknown: 0 } },
      { status: "in-progress", startedAt: null },
      { status: "completed", startedAt: initialTime, completedAt: null },
      { status: "queued", completedAt: initialTime },
      { status: "in-progress", startedAt: "2026-09-13T08:00:00Z" },
      { status: "completed", startedAt: initialTime, completedAt: "2026-09-11T08:00:00Z" },
      { status: "completed", startedAt: initialTime, completedAt: "2026-09-13T08:00:00Z" },
      { kind: "case", contentId: report.id, quizAnswers: { [question.id]: 0 } },
    ];
    for (const patch of invalid) {
      expect(normalizeStoredState(snapshot([{ ...readingRecord(), ...patch }]))).toBeNull();
    }
    for (const key of Object.keys(readingRecord())) {
      const incomplete: Record<string, unknown> = { ...readingRecord() };
      delete incomplete[key];
      expect(normalizeStoredState(snapshot([incomplete]))).toBeNull();
    }
    expect(normalizeStoredState(snapshot([readingRecord(), readingRecord({ id: "different-id" })]))).toBeNull();
    expect(normalizeStoredState(snapshot([readingRecord(), readingRecord({ kind: "case", contentId: report.id })]))).toBeNull();
  });

  it("accepts partial and complete submitted choices without storing quiz explanations", () => {
    const partial = readingRecord({ quizAnswers: { [question.id]: 0 } });
    const full = readingRecord({ quizAnswers: Object.fromEntries(lesson.quiz.map((item) => [item.id, 0])) });
    expect(isReadingRecord(partial)).toBe(true);
    expect(isReadingRecord(full)).toBe(true);
    expect(parseSnapshot(JSON.stringify(snapshot([full])))?.readingRecords[0]?.quizAnswers).toEqual(full.quizAnswers);
  });
});

describe("personal learning actions", () => {
  it("preserves a daily title through progress, quiz updates and snapshot import", () => {
    const store = freshStore();
    act(() => expect(store.current.updateReadingRecord("lesson", dailyLessonId, { contentTitle: "  合成每日课程  ", status: "in-progress" })).toBe(true));
    act(() => expect(store.current.updateReadingRecord("lesson", dailyLessonId, { quizAnswers: { [`${dailyLessonId}:q1`]: 2 } })).toBe(true));
    expect(store.current.readingRecords[0]).toMatchObject({ contentId: dailyLessonId, contentTitle: "合成每日课程", status: "in-progress", quizAnswers: { [`${dailyLessonId}:q1`]: 2 } });
    const saved = window.localStorage.getItem(storageKey)!;
    for (const contentTitle of [undefined, "", "x".repeat(301)]) {
      act(() => expect(store.current.updateReadingRecord("lesson", dailyLessonId, { contentTitle })).toBe(false));
    }
    expect(window.localStorage.getItem(storageKey)).toBe(saved);
    act(() => store.current.resetLocalData());
    act(() => expect(store.current.importSnapshot(JSON.parse(saved))).toBe(true));
    expect(store.current.readingRecords[0]?.contentTitle).toBe("合成每日课程");
  });

  it("keeps imported reading IDs while allocating an unused ID for new reading activity", () => {
    const store = freshStore();
    const importedReading = readingRecord({ id: `case:${report.id}`, note: "合成导入学习笔记" });
    act(() => expect(store.current.importSnapshot(snapshot([importedReading]))).toBe(true));

    act(() => expect(store.current.updateReadingRecord("case", report.id, { bookmarked: true })).toBe(true));
    const createdReading = store.current.readingRecords.find((record) => record.kind === "case")!;
    expect(createdReading.id).not.toBe(importedReading.id);
    expect(store.current.readingRecords[0]).toEqual(importedReading);

    act(() => expect(store.current.updateReadingRecord("case", report.id, { note: "  合成后续笔记  " })).toBe(true));
    expect(store.current.readingRecords[1]).toMatchObject({ id: createdReading.id, bookmarked: true, note: "合成后续笔记" });
    const saved = parseSnapshot(window.localStorage.getItem(storageKey)!);
    expect(saved?.readingRecords).toEqual(store.current.readingRecords);
    storageChanged();
    expect(store.current.persistenceStatus).toBe("saved");
    expect(store.current.readingRecords).toEqual(saved?.readingRecords);
  });

  it("creates records only on an explicit action and does not turn notes or bookmarks into reading activity", () => {
    vi.useFakeTimers();
    vi.setSystemTime(initialTime);
    const store = freshStore();
    expect(store.current.readingRecords).toEqual([]);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
    act(() => expect(store.current.updateReadingRecord("case", report.id, { bookmarked: true })).toBe(true));
    expect(store.current.readingRecords[0]).toMatchObject({ kind: "case", contentId: report.id, status: "queued", bookmarked: true, startedAt: null, completedAt: null });
    act(() => expect(store.current.updateReadingRecord("lesson", lesson.id, { note: "  合成学习笔记  " })).toBe(true));
    expect(store.current.readingRecords[1]).toEqual(readingRecord({ note: "合成学习笔记" }));
    act(() => expect(store.current.updateReadingRecord("lesson", lesson.id, { note: "  " })).toBe(true));
    expect(store.current.readingRecords[1]?.note).toBeNull();
    expect(store.current.readingRecords).toHaveLength(2);
  });

  it("preserves reading dates through notes, repeated completion and reopening", () => {
    vi.useFakeTimers();
    vi.setSystemTime(initialTime);
    const store = freshStore();
    act(() => store.current.updateReadingRecord("lesson", lesson.id, { status: "in-progress" }));
    expect(store.current.readingRecords[0]?.startedAt).toBe(initialTime);

    const completionTime = "2026-09-12T09:00:00.000Z";
    vi.setSystemTime(completionTime);
    act(() => store.current.updateReadingRecord("lesson", lesson.id, { status: "completed" }));
    expect(store.current.readingRecords[0]).toMatchObject({ startedAt: initialTime, completedAt: completionTime });

    vi.setSystemTime("2026-09-12T10:00:00.000Z");
    act(() => {
      store.current.updateReadingRecord("lesson", lesson.id, { note: "合成复习笔记", bookmarked: true });
      store.current.updateReadingRecord("lesson", lesson.id, { status: "completed" });
    });
    expect(store.current.readingRecords[0]).toMatchObject({ startedAt: initialTime, completedAt: completionTime, updatedAt: "2026-09-12T10:00:00.000Z" });
    act(() => store.current.updateReadingRecord("lesson", lesson.id, { status: "in-progress" }));
    expect(store.current.readingRecords[0]).toMatchObject({ startedAt: initialTime, completedAt: null });

    const recompletionTime = "2026-09-12T11:00:00.000Z";
    vi.setSystemTime(recompletionTime);
    act(() => store.current.updateReadingRecord("lesson", lesson.id, { status: "completed" }));
    expect(store.current.readingRecords[0]).toMatchObject({ startedAt: initialTime, completedAt: recompletionTime });
    act(() => store.current.updateReadingRecord("case", report.id, { status: "completed" }));
    expect(store.current.readingRecords[1]).toMatchObject({ startedAt: recompletionTime, completedAt: recompletionTime });
  });

  it("rejects invalid updates atomically and detaches submitted answer drafts", () => {
    const store = freshStore();
    const invalidPatches: unknown[] = [null, [], {}, { status: "read" }, { bookmarked: "yes" }, { note: 12 }, { quizAnswers: null }, { quizAnswers: { unknown: 0 } }, { quizAnswers: { [question.id]: question.choices.length } }, { completedAt: initialTime }, { status: undefined }];
    act(() => {
      expect(store.current.updateReadingRecord("lesson", "missing", { bookmarked: true })).toBe(false);
      expect(store.current.updateReadingRecord("case", report.id, { quizAnswers: { [question.id]: 0 } })).toBe(false);
      for (const patch of invalidPatches) expect(store.current.updateReadingRecord("lesson", lesson.id, patch as ReadingRecordPatch)).toBe(false);
    });
    expect(store.current.readingRecords).toEqual([]);
    expect(window.localStorage.getItem(storageKey)).toBeNull();

    const answers = { [question.id]: 0 };
    act(() => expect(store.current.updateReadingRecord("lesson", lesson.id, { quizAnswers: answers })).toBe(true));
    answers[question.id] = 1;
    expect(store.current.readingRecords[0]?.quizAnswers).toEqual({ [question.id]: 0 });
    const saved = window.localStorage.getItem(storageKey);
    act(() => expect(store.current.updateReadingRecord("lesson", lesson.id, { note: "不应保存", quizAnswers: { bad: 0 } })).toBe(false));
    expect(window.localStorage.getItem(storageKey)).toBe(saved);
    act(() => store.current.updateReadingRecord("lesson", lesson.id, { quizAnswers: {} }));
    expect(store.current.readingRecords[0]?.quizAnswers).toEqual({});
  });

  it("restores reading records from saved storage and imports, then clears them on reset", () => {
    const store = freshStore();
    act(() => store.current.updateReadingRecord("lesson", lesson.id, { status: "completed", note: "合成持久化笔记", quizAnswers: { [question.id]: 0 } }));
    const saved = window.localStorage.getItem(storageKey)!;
    const records = store.current.readingRecords;
    act(() => store.current.resetLocalData());
    expect(store.current.readingRecords).toEqual([]);
    window.localStorage.setItem(storageKey, saved);
    storageChanged();
    expect(store.current.readingRecords).toEqual(records);
    expect(store.current.persistenceStatus).toBe("saved");

    act(() => store.current.resetLocalData());
    act(() => expect(store.current.importSnapshot(JSON.parse(saved))).toBe(true));
    expect(store.current.readingRecords).toEqual(records);
    const imported = parseSnapshot(saved)!;
    act(() => expect(store.current.importSnapshot({ ...imported, readingRecords: [{ ...records[0], quizAnswers: { unknown: 0 } }] })).toBe(false));
    expect(store.current.readingRecords).toEqual(records);
    act(() => store.current.resetLocalData());
    expect(store.current.readingRecords).toEqual([]);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  });

  it("keeps learning edits in memory when storage fails and recovers them on retry", () => {
    const store = freshStore();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    });
    act(() => expect(store.current.updateReadingRecord("case", report.id, { status: "completed" })).toBe(true));
    expect(store.current.persistenceStatus).toBe("memory-only");
    const records = store.current.readingRecords;
    write.mockRestore();
    act(() => store.current.retryPersistence());
    expect(store.current.persistenceStatus).toBe("saved");
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.readingRecords).toEqual(records);
  });
});

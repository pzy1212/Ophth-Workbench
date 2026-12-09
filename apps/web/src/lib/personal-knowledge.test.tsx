import { act, cleanup, renderHook } from "@testing-library/react";
import { caseReports, diseaseLessons, type PersonalKnowledgeEntry, type ReadingRecord } from "@ophth-workbench/shared";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isPersonalKnowledgeEntry, normalizeStoredState, parseSnapshot } from "@/lib/snapshot-schema";
import {
  useWorkbench,
  WorkbenchProvider,
  type PersonalEntryInput,
  type RemovedPersonalEntry,
} from "@/lib/workbench-store";

const storageKey = "ophth-workbench:v1";
const initialTime = "2026-09-12T08:00:00.000Z";
const input: PersonalEntryInput = {
  kind: "lesson",
  title: "合成个人学习材料",
  englishTitle: null,
  specialty: "retina",
  body: "合成学习整理正文。\n只记录用户自行整理的材料。",
  sourceTitle: "合成来源题名",
  sourceUrl: "https://example.org/synthetic-source",
  sourceDate: null,
  accessedAt: "2026-09-12",
  doi: null,
  pmid: null,
};

function entry(patch: Partial<PersonalKnowledgeEntry> = {}): PersonalKnowledgeEntry {
  return { ...input, id: "personal-synthetic-lesson", createdAt: initialTime, updatedAt: initialTime, ...patch };
}

function reading(personalEntry = entry(), patch: Partial<ReadingRecord> = {}): ReadingRecord {
  return {
    id: `${personalEntry.kind}:${personalEntry.id}`, kind: personalEntry.kind, contentId: personalEntry.id,
    status: "completed", bookmarked: true, note: "合成阅读笔记", startedAt: initialTime,
    completedAt: initialTime, updatedAt: initialTime, quizAnswers: {}, ...patch,
  };
}

function snapshot(personalEntries: unknown = [entry()], readingRecords: unknown = [reading()]) {
  return { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], auditEvents: [], personalEntries, readingRecords };
}

function freshStore() {
  const hook = renderHook(useWorkbench, {
    wrapper: ({ children }: { children: ReactNode }) => <WorkbenchProvider>{children}</WorkbenchProvider>,
  });
  act(() => hook.result.current.resetLocalData());
  return hook.result;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
});

describe("personal learning material schema", () => {
  it("reserves daily catalog IDs even when malformed or imported as personal entries", () => {
    for (const id of ["daily-case-2026-09-12-abcdef123456", "daily-lesson-2026-09-12-abcdef123456", "daily-case-invalid", "daily-lesson-invalid"]) {
      expect(isPersonalKnowledgeEntry(entry({ id }))).toBe(false);
      expect(normalizeStoredState(snapshot([entry({ id })], []))).toBeNull();
    }
  });

  it("round trips source metadata with personal reading records and migrates older snapshots", () => {
    expect(parseSnapshot(JSON.stringify(snapshot()))).toEqual(snapshot());
    const legacy = { version: 1, inboxItems: [], projects: [], wardEncounters: [], calendarEvents: [] };
    expect(normalizeStoredState(legacy)?.personalEntries).toEqual([]);
    expect(isPersonalKnowledgeEntry(entry({ sourceUrl: null, sourceDate: null, doi: "10.0000/synthetic" }))).toBe(true);
    expect(isPersonalKnowledgeEntry(entry({ sourceUrl: "http://example.org/synthetic-source" }))).toBe(true);
  });

  it("rejects missing fields, unsafe source URLs, invalid dates and collisions with supplied materials", () => {
    const invalid = [
      { id: " " }, { id: caseReports[0]!.id }, { id: diseaseLessons[0]!.id },
      { kind: "unknown" }, { title: " " }, { englishTitle: 4 }, { specialty: "unknown" },
      { body: "\n " }, { sourceTitle: " " }, { sourceDate: "2026-02-30" },
      { accessedAt: "2026-02-30" }, { doi: false }, { pmid: 1234 },
      { createdAt: "invalid" }, { updatedAt: "2026-09-11T08:00:00Z" },
      { sourceUrl: "javascript:alert(1)" }, { sourceUrl: "data:text/plain,synthetic" },
      { sourceUrl: "file:///tmp/synthetic" }, { sourceUrl: "/relative-source" },
      { sourceUrl: "https://user:password@example.org/source" },
      { sourceUrl: "https://user@example.org/source" }, { sourceUrl: "https://" },
      { sourceUrl: "https://example.org/syn\nthetic" },
    ];
    for (const patch of invalid) expect(normalizeStoredState(snapshot([{ ...entry(), ...patch }], []))).toBeNull();
    for (const key of Object.keys(entry())) {
      const incomplete: Record<string, unknown> = { ...entry() };
      delete incomplete[key];
      expect(normalizeStoredState(snapshot([incomplete], []))).toBeNull();
    }
    expect(normalizeStoredState(snapshot([entry(), entry()], []))).toBeNull();
  });

  it("resolves personal reading references by both ID and kind and disallows invented quiz answers", () => {
    expect(normalizeStoredState(snapshot([], [reading()]))).toBeNull();
    expect(normalizeStoredState(snapshot([entry()], [reading(entry(), { kind: "case" })]))).toBeNull();
    expect(normalizeStoredState(snapshot([entry()], [reading(entry(), { quizAnswers: { [diseaseLessons[0]!.quiz[0]!.id]: 0 } })]))).toBeNull();
    const personalCase = entry({ kind: "case" });
    expect(normalizeStoredState(snapshot([personalCase], [reading(personalCase)]))?.readingRecords).toEqual([reading(personalCase)]);
  });
});

describe("personal learning material actions", () => {
  it("creates and revises source-backed materials while preserving identity, kind, reading and creation time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(initialTime);
    const store = freshStore();
    let created: PersonalKnowledgeEntry | null = null;
    act(() => { created = store.current.savePersonalEntry({ ...input, title: "  合成个人学习材料  ", body: `  ${input.body}  `, englishTitle: "  ", doi: " 10.0000/synthetic " }); });
    expect(created).toMatchObject({ ...input, id: expect.stringMatching(/^personal-/), doi: "10.0000/synthetic", createdAt: initialTime, updatedAt: initialTime });
    expect(store.current.readingRecords).toEqual([]);
    const original = store.current.personalEntries[0]!;
    act(() => expect(store.current.updateReadingRecord(original.kind, original.id, { status: "completed", bookmarked: true })).toBe(true));
    const originalReading = store.current.readingRecords[0];

    vi.setSystemTime("2026-09-12T10:00:00.000Z");
    const extraMetadata = { ...input, title: "合成材料修订", id: "forged", createdAt: "2000-01-01T00:00:00Z" };
    act(() => expect(store.current.savePersonalEntry(extraMetadata, original.id)).toMatchObject({ id: original.id, createdAt: initialTime, updatedAt: "2026-09-12T10:00:00.000Z", title: "合成材料修订" }));
    expect(store.current.personalEntries).toHaveLength(1);
    expect(store.current.readingRecords[0]).toEqual(originalReading);
    const saved = window.localStorage.getItem(storageKey);
    act(() => {
      expect(store.current.savePersonalEntry({ ...input, kind: "case" }, original.id)).toBeNull();
      expect(store.current.savePersonalEntry(input, "missing-id")).toBeNull();
      expect(store.current.savePersonalEntry({ ...input, title: " " }, original.id)).toBeNull();
      expect(store.current.savePersonalEntry({ ...input, sourceUrl: "https://user:password@example.org" }, original.id)).toBeNull();
    });
    expect(window.localStorage.getItem(storageKey)).toBe(saved);
  });

  it("deletes a material with its reading record and restores the complete records exactly once", () => {
    const store = freshStore();
    act(() => { store.current.savePersonalEntry(input); });
    const original = store.current.personalEntries[0]!;
    act(() => {
      store.current.updateReadingRecord(original.kind, original.id, { status: "completed", note: "合成关联笔记", bookmarked: true });
      store.current.updateReadingRecord("case", caseReports[0]!.id, { bookmarked: true });
    });
    const originalReading = store.current.readingRecords.find((record) => record.contentId === original.id)!;
    let removed: RemovedPersonalEntry | null = null;
    act(() => { removed = store.current.removePersonalEntry(original.id); });
    expect(removed).toEqual({ entry: original, reading: originalReading });
    expect(store.current.personalEntries).toEqual([]);
    expect(store.current.readingRecords).toHaveLength(1);
    expect(store.current.readingRecords[0]?.contentId).toBe(caseReports[0]!.id);
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)).not.toBeNull();
    act(() => {
      expect(store.current.updateReadingRecord(original.kind, original.id, { bookmarked: true })).toBe(false);
      expect(store.current.removePersonalEntry(original.id)).toBeNull();
      expect(store.current.restorePersonalEntry(removed!)).toBe(true);
      expect(store.current.restorePersonalEntry(removed!)).toBe(false);
    });
    expect(store.current.personalEntries).toEqual([original]);
    expect(store.current.readingRecords.find((record) => record.contentId === original.id)).toEqual(originalReading);
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.personalEntries).toEqual([original]);
  });

  it("validates undo payloads atomically and handles materials that have never been read", () => {
    const store = freshStore();
    const invalidRestores: unknown[] = [
      null, {}, { entry: entry(), reading: undefined },
      { entry: entry(), reading: reading(entry(), { contentId: "missing" }) },
      { entry: entry(), reading: reading(entry(), { kind: "case" }) },
      { entry: entry(), reading: reading(entry(), { quizAnswers: { invented: 1 } }) },
    ];
    act(() => {
      for (const value of invalidRestores) expect(store.current.restorePersonalEntry(value as RemovedPersonalEntry)).toBe(false);
    });
    expect(store.current.personalEntries).toEqual([]);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
    act(() => expect(store.current.restorePersonalEntry({ entry: entry(), reading: null })).toBe(true));
    expect(store.current.personalEntries).toEqual([entry()]);
    expect(store.current.readingRecords).toEqual([]);
    act(() => expect(store.current.updateReadingRecord("lesson", entry().id, { quizAnswers: { invented: 1 } })).toBe(false));
  });

  it("persists and imports complete materials and reading records and clears both on reset", () => {
    const store = freshStore();
    act(() => expect(store.current.importSnapshot(snapshot())).toBe(true));
    const saved = window.localStorage.getItem(storageKey)!;
    expect(store.current.personalEntries).toEqual([entry()]);
    expect(store.current.readingRecords).toEqual([reading()]);
    act(() => store.current.resetLocalData());
    expect(store.current.personalEntries).toEqual([]);
    expect(store.current.readingRecords).toEqual([]);
    window.localStorage.setItem(storageKey, saved);
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey })));
    expect(store.current.personalEntries).toEqual([entry()]);
    expect(store.current.readingRecords).toEqual([reading()]);
    act(() => expect(store.current.importSnapshot(snapshot([], [reading()]))).toBe(false));
    expect(window.localStorage.getItem(storageKey)).toBe(saved);
  });

  it("retains unsaved material changes in memory and persists the same values on retry", () => {
    const store = freshStore();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Storage quota exceeded", "QuotaExceededError"); });
    act(() => expect(store.current.savePersonalEntry(input)).not.toBeNull());
    expect(store.current.persistenceStatus).toBe("memory-only");
    const entries = store.current.personalEntries;
    write.mockRestore();
    act(() => store.current.retryPersistence());
    expect(store.current.persistenceStatus).toBe("saved");
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.personalEntries).toEqual(entries);
  });
});

import { act, cleanup, renderHook } from "@testing-library/react";
import { caseReports, type PersonalKnowledgeEntry, type ReadingRecord } from "@ophth-workbench/shared";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createKnowledgePackage, planKnowledgeImport } from "@/lib/knowledge-package";
import { getUnreadSnapshot, useWorkbench, WorkbenchProvider, type PersonalLibraryImportResult } from "@/lib/workbench-store";
import { parseSnapshot } from "@/lib/snapshot-schema";

const storageKey = "ophth-workbench:v1";
const timestamp = "2026-09-12T08:00:00.000Z";
const entry: PersonalKnowledgeEntry = {
  id: "personal-synthetic-import-1", kind: "lesson", title: "合成导入学习材料", englishTitle: null,
  specialty: "retina", body: "合成学习正文", sourceTitle: "合成来源", sourceUrl: "https://example.org/synthetic-source",
  sourceDate: null, accessedAt: "2026-09-12", doi: null, pmid: null, createdAt: timestamp, updatedAt: timestamp,
};
const reading: ReadingRecord = {
  id: "reading-synthetic-import-1", kind: entry.kind, contentId: entry.id, status: "completed", bookmarked: true,
  note: "合成个人笔记", startedAt: timestamp, completedAt: timestamp, updatedAt: timestamp, quizAnswers: {},
};

function freshStore() {
  const hook = renderHook(useWorkbench, {
    wrapper: ({ children }: { children: ReactNode }) => <WorkbenchProvider>{children}</WorkbenchProvider>,
  });
  act(() => hook.result.current.resetLocalData());
  return hook.result;
}

function workCollections(store: ReturnType<typeof useWorkbench>) {
  return { inboxItems: store.inboxItems, projects: store.projects, reminders: store.reminders, wardEncounters: store.wardEncounters, calendarEvents: store.calendarEvents, auditEvents: store.auditEvents };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("atomic personal library imports", () => {
  it("adds only personal material and its reading, preserving all work collections and builtin learning", () => {
    const store = freshStore();
    act(() => {
      store.current.addWardEncounter({ date: "2026-09-12", patientName: "模拟患者 PACKAGE-LOCAL", primaryDiagnosis: "合成诊断", diagnosisCategory: "other", laterality: null, role: "primary-care", procedure: "", note: "SYNTHETIC-WARD-LOCAL" });
      store.current.updateReadingRecord("case", caseReports[0]!.id, { bookmarked: true });
    });
    const work = workCollections(store.current);
    const builtin = store.current.readingRecords[0];
    const input = createKnowledgePackage([entry], [reading]);
    const publish = vi.fn();
    const write = vi.spyOn(Storage.prototype, "setItem");
    act(() => {
      const result = store.current.importPersonalLibrary({ ...input, wardEncounters: [] });
      publish(result);
    });
    expect(publish).toHaveBeenCalledWith({ ok: true, added: 1, skipped: 0, addedIds: [entry.id] });
    expect(workCollections(store.current)).toEqual(work);
    expect(store.current.personalEntries).toEqual([entry]);
    expect(store.current.readingRecords).toEqual([builtin, reading]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.personalEntries).toEqual([entry]);
    input.personalEntries[0] = { ...entry, body: "caller changed draft" };
    expect(store.current.personalEntries[0]?.body).toBe(entry.body);
  });

  it("skips existing and conflicting materials including their reading records and is idempotent", () => {
    const store = freshStore();
    act(() => expect(store.current.importPersonalLibrary(createKnowledgePackage([entry], []))).toEqual({ ok: true, added: 1, skipped: 0, addedIds: [entry.id] }));
    act(() => store.current.updateReadingRecord(entry.kind, entry.id, { bookmarked: false, note: "本机合成笔记" }));
    const localReading = store.current.readingRecords[0];
    const second = { ...entry, id: "personal-synthetic-import-2" };
    const secondReading = { ...reading, id: "reading-synthetic-import-2", contentId: second.id };
    const input = createKnowledgePackage([{ ...entry, body: "包内合成冲突正文" }, second], [reading, secondReading]);
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: true, added: 1, skipped: 1, addedIds: [second.id] }));
    expect(store.current.personalEntries).toEqual([entry, second]);
    expect(store.current.readingRecords).toEqual([localReading, secondReading]);
    const saved = window.localStorage.getItem(storageKey);
    const write = vi.spyOn(Storage.prototype, "setItem");
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: true, added: 0, skipped: 2, addedIds: [] }));
    act(() => expect(store.current.importPersonalLibrary(createKnowledgePackage([entry], [reading]))).toEqual({ ok: true, added: 0, skipped: 1, addedIds: [] }));
    expect(write).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(storageKey)).toBe(saved);
    expect(store.current.readingRecords[0]).toEqual(localReading);
  });

  it("remaps only colliding reading IDs while retaining entry IDs and all reading dates", () => {
    const store = freshStore();
    act(() => store.current.updateReadingRecord("case", caseReports[0]!.id, { status: "completed" }));
    const builtin = store.current.readingRecords[0]!;
    const second = { ...entry, id: "personal-synthetic-import-2" };
    const secondReading = { ...reading, id: `${entry.kind}:${entry.id}`, contentId: second.id };
    const collidingReading = { ...reading, id: builtin.id };
    act(() => expect(store.current.importPersonalLibrary(createKnowledgePackage([entry, second], [collidingReading, secondReading]))).toEqual({ ok: true, added: 2, skipped: 0, addedIds: [entry.id, second.id] }));
    expect(store.current.readingRecords[0]).toEqual(builtin);
    expect(store.current.readingRecords[1]).toEqual({ ...collidingReading, id: `${entry.kind}:${entry.id}:import-1` });
    expect(store.current.readingRecords[2]).toEqual(secondReading);
    expect(store.current.personalEntries).toEqual([entry, second]);
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)).not.toBeNull();
  });

  it("replans against changes made after preview and unobserved storage updates", () => {
    const store = freshStore();
    const input = createKnowledgePackage([entry], [reading]);
    expect(planKnowledgeImport(store.current.personalEntries, input).added).toBe(1);
    act(() => expect(store.current.restorePersonalEntry({ entry: { ...entry, body: "本机较新内容" }, reading: null })).toBe(true));
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: true, added: 0, skipped: 1, addedIds: [] }));
    expect(store.current.personalEntries[0]?.body).toBe("本机较新内容");

    const previous = parseSnapshot(window.localStorage.getItem(storageKey)!)!;
    const external = { ...previous, inboxItems: [], personalEntries: [{ ...entry, body: "另一个标签页合成内容" }] };
    window.localStorage.setItem(storageKey, JSON.stringify(external));
    const second = { ...entry, id: "personal-synthetic-import-2" };
    act(() => expect(store.current.importPersonalLibrary(createKnowledgePackage([entry, second], []))).toEqual({ ok: true, added: 1, skipped: 1, addedIds: [second.id] }));
    expect(store.current.inboxItems).toEqual([]);
    expect(store.current.personalEntries).toEqual([...external.personalEntries, second]);
  });

  it("rejects invalid packages and leaves both the store and stored bytes unchanged", () => {
    const store = freshStore();
    act(() => store.current.addReminder({ title: "合成现有事项", dueAt: "", location: "" }));
    const before = store.current;
    const raw = window.localStorage.getItem(storageKey);
    const input = createKnowledgePackage([entry], [reading]);
    act(() => {
      expect(store.current.importPersonalLibrary({ ...input, version: 2 })).toEqual({ ok: false, reason: "invalid" });
      expect(store.current.importPersonalLibrary({ ...input, personalEntries: [] })).toEqual({ ok: false, reason: "invalid" });
    });
    expect(store.current).toBe(before);
    expect(window.localStorage.getItem(storageKey)).toBe(raw);
  });

  it("does not publish any partial merge when reading or writing browser storage fails", () => {
    const store = freshStore();
    act(() => store.current.addReminder({ title: "合成保留事项", dueAt: "", location: "" }));
    const before = store.current;
    const raw = window.localStorage.getItem(storageKey);
    const input = createKnowledgePackage([entry], [reading]);
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Read denied", "SecurityError"); });
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: false, reason: "storage" }));
    expect(store.current).toBe(before);
    read.mockRestore();
    expect(window.localStorage.getItem(storageKey)).toBe(raw);
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Storage full", "QuotaExceededError"); });
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: false, reason: "storage" }));
    expect(store.current).toBe(before);
    expect(window.localStorage.getItem(storageKey)).toBe(raw);
    write.mockRestore();
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: true, added: 1, skipped: 0, addedIds: [entry.id] }));
  });

  it("preserves unreadable snapshot bytes until Settings explicitly restores them", () => {
    const store = freshStore();
    const input = createKnowledgePackage([entry], [reading]);
    for (const raw of ["{synthetic-broken-snapshot", JSON.stringify({ version: 999 })]) {
      act(() => store.current.resetLocalData());
      window.localStorage.setItem(storageKey, raw);
      const before = workCollections(store.current);
      act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: false, reason: "recovery-needed" }));
      expect(workCollections(store.current)).toEqual(before);
      expect(store.current.personalEntries).toEqual([]);
      expect(store.current.persistenceStatus).toBe("recovery-needed");
      expect(getUnreadSnapshot()).toBe(raw);
      act(() => store.current.savePersonalEntry({ ...entry, title: "合成保留在内存的材料" }));
      expect(window.localStorage.getItem(storageKey)).toBe(raw);
    }
    expect(store.current.persistenceStatus).toBe("recovery-needed");
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: false, reason: "recovery-needed" }));
    act(() => store.current.resetLocalData());
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: true, added: 1, skipped: 0, addedIds: [entry.id] }));
  });

  it("keeps pending local edits when a recovered write saves the merged import", () => {
    const store = freshStore();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Storage full", "QuotaExceededError"); });
    act(() => store.current.addReminder({ title: "合成尚未保存事项", dueAt: "", location: "" }));
    expect(store.current.persistenceStatus).toBe("memory-only");
    const pending = store.current.reminders;
    const input = createKnowledgePackage([entry], [reading]);
    let failed: PersonalLibraryImportResult | undefined;
    act(() => { failed = store.current.importPersonalLibrary(input); });
    expect(failed).toEqual({ ok: false, reason: "storage" });
    expect(store.current.reminders).toEqual(pending);
    expect(store.current.personalEntries).toEqual([]);
    write.mockRestore();
    act(() => expect(store.current.importPersonalLibrary(input)).toEqual({ ok: true, added: 1, skipped: 0, addedIds: [entry.id] }));
    expect(store.current.reminders).toEqual(pending);
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.reminders).toEqual(pending);
    expect(store.current.persistenceStatus).toBe("saved");
  });
});

import { act, cleanup, renderHook } from "@testing-library/react";
import { calendarEvents, wardEncounters } from "@ophth-workbench/shared";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getUnreadSnapshot,
  parseSnapshot,
  useWorkbench,
  WorkbenchProvider,
  type PersistedState,
  type ProjectInput,
} from "@/lib/workbench-store";

const storageKey = "ophth-workbench:v1";
const projectInput: ProjectInput = {
  name: " 合成研究计划 ", shortCode: " SYNTH ", researchQuestion: " 合成研究问题 ",
  status: "idea", nextAction: " 完成合成方案 ", targetJournal: "", deadline: "2026-09-20", blocker: "", note: "",
};
const wardInput = {
  date: "2026-09-12", patientName: "模拟患者 STORE-UPDATE", primaryDiagnosis: "合成诊断",
  diagnosisCategory: "other", laterality: null, role: "primary-care", procedure: "合成操作", note: "SYNTHETIC-PRIVATE-NOTE",
} as const;
const calendarInput = { title: "合成日程", type: "schedule", date: "2026-09-12", time: "09:30", location: "合成会议室" } as const;

function freshStore() {
  const hook = renderHook(useWorkbench, { wrapper: ({ children }: { children: ReactNode }) => <WorkbenchProvider>{children}</WorkbenchProvider> });
  act(() => hook.result.current.resetLocalData());
  return hook.result;
}

function snapshotOf(store: ReturnType<typeof useWorkbench>): PersistedState {
  return {
    version: 1, inboxItems: [...store.inboxItems], projects: [...store.projects], reminders: [...store.reminders],
    wardEncounters: [...store.wardEncounters], calendarEvents: [...store.calendarEvents], auditEvents: [...store.auditEvents],
    readingRecords: [...store.readingRecords],
    personalEntries: [...store.personalEntries],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("complete local workbench actions", () => {
  it("creates, edits, advances and reversibly removes projects", () => {
    const store = freshStore();
    act(() => {
      expect(store.current.addProject({ ...projectInput, name: " " })).toBeNull();
      expect(store.current.addProject({ ...projectInput, deadline: "2026-02-30" })).toBeNull();
      expect(store.current.addProject(projectInput)).toMatchObject({ name: "合成研究计划", progress: { completedItems: 0, totalItems: 5, blockedItems: 0 } });
    });
    const project = store.current.projects[0]!;
    act(() => {
      expect(store.current.updateProject(project.id, { ...projectInput, status: "analysis" })).toBe(true);
      expect(store.current.updateProjectSection(project.id, project.sections[0]!.id, "final")).toBe(true);
      expect(store.current.updateProjectSection(project.id, project.sections[1]!.id, "blocked")).toBe(true);
    });
    const updated = store.current.projects[0]!;
    expect(updated).toMatchObject({ id: project.id, status: "analysis", progress: { completedItems: 1, totalItems: 5, blockedItems: 1 } });
    expect(updated.sections).toHaveLength(5);
    act(() => {
      expect(store.current.removeProject(project.id)).toEqual(updated);
      expect(store.current.removeProject(project.id)).toBeNull();
      expect(store.current.restoreProject(updated)).toBe(true);
      expect(store.current.restoreProject(updated)).toBe(false);
    });
    expect(store.current.projects[0]).toEqual(updated);
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)).not.toBeNull();
  });

  it("edits Inbox content and literature identifiers without losing capture metadata", () => {
    const store = freshStore();
    act(() => { store.current.addInboxItem("todo", " 合成收集内容 "); });
    const item = store.current.inboxItems[0]!;
    act(() => {
      expect(store.current.updateInboxItem(item.id, "literature-id", " SYNTHETIC-ID ")).toBe(true);
      store.current.updateInboxStatus(item.id, "filed");
    });
    const updated = store.current.inboxItems[0]!;
    expect(updated).toMatchObject({ content: "SYNTHETIC-ID", kind: "literature-id", externalIdentifier: "SYNTHETIC-ID", capturedAt: item.capturedAt, status: "filed" });
    act(() => {
      expect(store.current.removeInboxItem(item.id)).toEqual(updated);
      expect(store.current.restoreInboxItem(updated)).toBe(true);
      expect(store.current.restoreInboxItem(updated)).toBe(false);
      expect(store.current.updateInboxItem(item.id, "todo", " ")).toBe(false);
    });
    expect(store.current.inboxItems[0]).toEqual(updated);
  });

  it("edits and restores Ward records with only metadata in every audit event", () => {
    const store = freshStore();
    act(() => { store.current.addWardEncounter(wardInput); });
    const record = store.current.wardEncounters[0]!;
    act(() => {
      expect(store.current.updateWardEncounter(record.id, { ...wardInput, date: "2026-02-30" })).toBe(false);
      expect(store.current.removeWardEncounter("missing-record")).toBeNull();
      expect(store.current.updateWardEncounter(record.id, { ...wardInput, laterality: "OU", role: "surgeon" })).toBe(true);
    });
    const updated = store.current.wardEncounters[0]!;
    expect(updated).toMatchObject({ createdAt: record.createdAt, synthetic: false, laterality: "OU", role: "surgeon" });
    act(() => {
      expect(store.current.removeWardEncounter(record.id)).toEqual(updated);
      expect(store.current.restoreWardEncounter(updated)).toBe(true);
      expect(store.current.restoreWardEncounter(updated)).toBe(false);
    });
    expect(store.current.wardEncounters[0]).toEqual(updated);
    expect(store.current.auditEvents.map((event) => event.action)).toEqual(["ward.restore", "ward.delete", "ward.update", "ward.create"]);
    for (const event of store.current.auditEvents) {
      expect(Object.keys(event).sort()).toEqual(["action", "id", "occurredAt", "recordId"]);
    }
    const auditText = JSON.stringify(store.current.auditEvents);
    for (const privateValue of [wardInput.patientName, wardInput.primaryDiagnosis, wardInput.procedure, wardInput.note]) {
      expect(auditText).not.toContain(privateValue);
    }
  });

  it("marks an edited Ward sample as a local record", () => {
    const store = freshStore();
    const sample = wardEncounters[0]!;
    act(() => { expect(store.current.restoreWardEncounter(sample)).toBe(true); });
    act(() => { expect(store.current.updateWardEncounter(sample.id, wardInput)).toBe(true); });
    expect(store.current.wardEncounters.find((record) => record.id === sample.id)).toMatchObject({
      patientName: wardInput.patientName, synthetic: false, createdAt: sample.createdAt,
    });
  });

  it("imports selected Ward work once, merges roles, and round trips professor names", () => {
    const store = freshStore();
    const first = { ...wardInput, supervisingProfessor: "模拟教授 IMPORT", role: "first-assistant" as const, roles: ["first-assistant" as const] };
    act(() => { expect(store.current.importWardEncounters([first])).toEqual({ added: 1, updated: 0, skipped: 0 }); });
    const id = store.current.wardEncounters[0]!.id;
    act(() => { expect(store.current.importWardEncounters([first])).toEqual({ added: 0, updated: 0, skipped: 1 }); });
    act(() => { expect(store.current.importWardEncounters([{ ...first, role: "primary-care", roles: ["primary-care"] }])).toEqual({ added: 0, updated: 1, skipped: 0 }); });
    expect(store.current.wardEncounters).toHaveLength(1);
    expect(store.current.wardEncounters[0]).toMatchObject({ id, supervisingProfessor: first.supervisingProfessor, role: "primary-care", roles: ["primary-care", "first-assistant"] });
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.wardEncounters).toEqual(store.current.wardEncounters);
    const before = window.localStorage.getItem(storageKey);
    act(() => { expect(() => store.current.importWardEncounters([first, { ...first, patientName: "" }])).toThrow(); });
    expect(window.localStorage.getItem(storageKey)).toBe(before);
    expect(store.current.auditEvents.map((event) => event.action)).toEqual(["ward.update", "ward.create"]);
    for (const value of [first.patientName, first.primaryDiagnosis, first.supervisingProfessor]) expect(JSON.stringify(store.current.auditEvents)).not.toContain(value);
  });

  it("moves calendar events while retaining their duration and imported metadata", () => {
    const store = freshStore();
    act(() => { store.current.addCalendarEvent(calendarInput); });
    const snapshot = snapshotOf(store.current);
    const index = snapshot.calendarEvents.length - 1;
    const original = { ...snapshot.calendarEvents[index]!, endsAt: "2026-09-12T11:00:00+08:00" as const, recurrence: "每周六", note: "合成备注", linkedEntityId: "synthetic-linked-project" };
    snapshot.calendarEvents[index] = original;
    act(() => {
      expect(store.current.importSnapshot(snapshot)).toBe(true);
      expect(store.current.updateCalendarEvent(original.id, { ...calendarInput, date: "2026-09-19", time: "13:00" })).toBe(true);
      expect(store.current.updateCalendarStatus(original.id, "done")).toBe(true);
    });
    const updated = store.current.calendarEvents.find((event) => event.id === original.id)!;
    expect(updated).toMatchObject({ startsAt: "2026-09-19T13:00:00+08:00", endsAt: "2026-09-19T06:30:00.000Z", status: "done", recurrence: original.recurrence, linkedEntityId: original.linkedEntityId, note: original.note });
    act(() => {
      expect(store.current.removeCalendarEvent(original.id)).toEqual(updated);
      expect(store.current.restoreCalendarEvent(updated)).toBe(true);
      expect(store.current.restoreCalendarEvent(updated)).toBe(false);
    });
  });

  it.each([false, true])("preserves exact imported timestamps when editing only a calendar title (allDay=%s)", (allDay) => {
    const store = freshStore();
    const snapshot = snapshotOf(store.current);
    const event = {
      ...calendarEvents[0]!, startsAt: "2026-09-11T16:00:12.345Z" as const,
      endsAt: "2026-09-11T17:00:12.345Z" as const, allDay,
    };
    snapshot.calendarEvents[0] = event;
    act(() => {
      expect(store.current.importSnapshot(snapshot)).toBe(true);
      expect(store.current.updateCalendarEvent(event.id, {
        title: "合成标题调整", type: event.type, date: "2026-09-12", time: allDay ? "" : "00:00", location: event.location ?? "",
      })).toBe(true);
    });
    expect(store.current.calendarEvents[0]).toMatchObject({ title: "合成标题调整", startsAt: event.startsAt, endsAt: event.endsAt, allDay });
  });

  it("edits completed reminders with Shanghai wall time and preserves completion metadata", () => {
    const store = freshStore();
    act(() => { store.current.addReminder({ title: "合成提醒", dueAt: "2026-09-12T09:30", location: "" }); });
    const reminder = store.current.reminders[0]!;
    expect(reminder.dueAt).toBe("2026-09-12T01:30:00.000Z");
    act(() => { store.current.toggleReminder(reminder.id); });
    const completedAt = store.current.reminders[0]!.completedAt;
    act(() => {
      expect(store.current.updateReminder(reminder.id, { title: " 合成提醒修改 ", dueAt: "2026-09-13T01:30:12.123Z", location: " 合成资料室 " })).toBe(true);
      expect(store.current.updateReminder(reminder.id, { title: "合成提醒", dueAt: "2026-02-30T09:30", location: "" })).toBe(false);
    });
    expect(store.current.reminders[0]).toMatchObject({ createdAt: reminder.createdAt, completedAt, title: "合成提醒修改", dueAt: "2026-09-13T01:30:12.123Z", location: "合成资料室" });
  });

  it("rejects invalid add inputs before any persistent mutation", () => {
    const store = freshStore();
    const before = snapshotOf(store.current);
    expect(() => store.current.addInboxItem("todo", " ")).toThrow("请填写有效的收集内容。");
    expect(() => store.current.addWardEncounter({ ...wardInput, date: "2026-02-30" })).toThrow("请检查病房记录的必填内容和日期。");
    expect(() => store.current.addCalendarEvent({ ...calendarInput, time: "24:00" })).toThrow("请检查日程标题、日期和时间。");
    expect(snapshotOf(store.current)).toEqual(before);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  });
});

describe("snapshot import transaction", () => {
  it("rejects bad snapshots and failed writes without replacing memory or storage", () => {
    const store = freshStore();
    act(() => { store.current.addInboxItem("todo", "合成原始内容"); });
    const before = snapshotOf(store.current);
    const beforeRaw = window.localStorage.getItem(storageKey);
    const candidate: PersistedState = { ...before, inboxItems: [] };
    act(() => { expect(store.current.importSnapshot({ ...candidate, wardEncounters: [{}] })).toBe(false); });
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Synthetic storage failure", "QuotaExceededError"); });
    act(() => { expect(store.current.importSnapshot(candidate)).toBe(false); });
    expect(snapshotOf(store.current)).toEqual(before);
    expect(store.current.persistenceStatus).toBe("saved");
    expect(window.localStorage.getItem(storageKey)).toBe(beforeRaw);
    write.mockRestore();
    act(() => { expect(store.current.importSnapshot(candidate)).toBe(true); });
    expect(store.current.inboxItems).toEqual([]);
    candidate.inboxItems.push(before.inboxItems[0]!);
    expect(store.current.inboxItems).toEqual([]);
  });

  it("keeps unread bytes recoverable until an explicit successful import", () => {
    const store = freshStore();
    const candidate = snapshotOf(store.current);
    const brokenRaw = "{SYNTHETIC-BROKEN-SNAPSHOT";
    window.localStorage.setItem(storageKey, brokenRaw);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: storageKey })); });
    expect(store.current.persistenceStatus).toBe("recovery-needed");
    expect(getUnreadSnapshot()).toBe(brokenRaw);
    act(() => { store.current.addInboxItem("todo", "合成未持久化内容"); });
    const before = snapshotOf(store.current);
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Synthetic storage failure", "QuotaExceededError"); });
    act(() => { expect(store.current.importSnapshot(candidate)).toBe(false); });
    expect(snapshotOf(store.current)).toEqual(before);
    expect(getUnreadSnapshot()).toBe(brokenRaw);
    expect(store.current.persistenceStatus).toBe("recovery-needed");
    write.mockRestore();
    act(() => { expect(store.current.importSnapshot(candidate)).toBe(true); });
    expect(store.current.persistenceStatus).toBe("saved");
    expect(getUnreadSnapshot()).toBeNull();
    expect(snapshotOf(store.current)).toEqual(parseSnapshot(window.localStorage.getItem(storageKey)!));
  });
});

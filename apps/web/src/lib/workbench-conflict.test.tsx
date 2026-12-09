import { act, cleanup, renderHook } from "@testing-library/react";
import type { PersonalKnowledgeEntry, Reminder } from "@ophth-workbench/shared";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createKnowledgePackage } from "@/lib/knowledge-package";
import { getStoredSnapshot, parseSnapshot, useWorkbench, WorkbenchProvider } from "@/lib/workbench-store";

const storageKey = "ophth-workbench:v1";
const emptySnapshot = { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [] };
const remoteReminder: Reminder = {
  id: "reminder-synthetic-tab-b", title: "合成 B 页已保存事项", createdAt: "2026-09-12T08:00:00Z", dueAt: null, location: null, completedAt: null,
};
const entry: PersonalKnowledgeEntry = {
  id: "personal-synthetic-conflict", kind: "lesson", title: "合成冲突导入材料", englishTitle: null,
  specialty: "retina", body: "合成学习正文", sourceTitle: "合成来源", sourceUrl: null, sourceDate: null,
  accessedAt: "2026-09-12", doi: null, pmid: null, createdAt: "2026-09-12T08:00:00Z", updatedAt: "2026-09-12T08:00:00Z",
};

function freshStore() {
  const hook = renderHook(useWorkbench, { wrapper: ({ children }: { children: ReactNode }) => <WorkbenchProvider>{children}</WorkbenchProvider> });
  act(() => expect(hook.result.current.importSnapshot(emptySnapshot)).toBe(true));
  return hook.result;
}

function pendingChangesWithRemoteSave(store: ReturnType<typeof freshStore>) {
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new DOMException("Storage full", "QuotaExceededError");
  });
  act(() => store.current.addReminder({ title: "合成 A 页未保存事项", dueAt: "", location: "" }));
  expect(store.current.persistenceStatus).toBe("memory-only");
  write.mockRestore();
  const remoteRaw = JSON.stringify({ ...emptySnapshot, reminders: [remoteReminder] });
  window.localStorage.setItem(storageKey, remoteRaw);
  return remoteRaw;
}

function localStorageChanged() {
  act(() => window.dispatchEvent(new StorageEvent("storage", { key: storageKey, storageArea: window.localStorage })));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("conservative cross-tab persistence", () => {
  it.each(["retry", "edit", "import"] as const)("preserves both versions when %s follows a failed A write and an unobserved B save", (action) => {
    const store = freshStore();
    const remoteRaw = pendingChangesWithRemoteSave(store);
    const pending = store.current.reminders[0]!;
    act(() => {
      if (action === "retry") store.current.retryPersistence();
      if (action === "edit") store.current.addReminder({ title: "合成 A 页继续编辑", dueAt: "", location: "" });
      if (action === "import") expect(store.current.importPersonalLibrary(createKnowledgePackage([entry], []))).toEqual({ ok: false, reason: "conflict" });
    });
    expect(store.current.persistenceStatus).toBe("conflict");
    expect(store.current.reminders).toContainEqual(pending);
    expect(store.current.reminders).not.toContainEqual(remoteReminder);
    expect(store.current.personalEntries).toEqual([]);
    expect(window.localStorage.getItem(storageKey)).toBe(remoteRaw);
    expect(getStoredSnapshot()).toBe(remoteRaw);

    localStorageChanged();
    act(() => {
      store.current.retryPersistence();
      store.current.addReminder({ title: "合成冲突后的本页更改", dueAt: "", location: "" });
      expect(store.current.importPersonalLibrary(createKnowledgePackage([entry], []))).toEqual({ ok: false, reason: "conflict" });
    });
    expect(store.current.reminders).toContainEqual(pending);
    expect(store.current.reminders[0]?.title).toBe("合成冲突后的本页更改");
    expect(window.localStorage.getItem(storageKey)).toBe(remoteRaw);
    expect(store.current.persistenceStatus).toBe("conflict");
  });

  it("detects a different stored version before an ordinary edit even without a previous failed write", () => {
    const store = freshStore();
    const remoteRaw = JSON.stringify({ ...emptySnapshot, reminders: [remoteReminder] });
    window.localStorage.setItem(storageKey, remoteRaw);
    act(() => store.current.addReminder({ title: "合成尚未接收更新的 A 页更改", dueAt: "", location: "" }));
    expect(store.current.persistenceStatus).toBe("conflict");
    expect(store.current.reminders[0]?.title).toBe("合成尚未接收更新的 A 页更改");
    expect(window.localStorage.getItem(storageKey)).toBe(remoteRaw);
  });

  it("reports conflict on a localStorage event and loads the durable version only when explicitly requested", () => {
    const store = freshStore();
    const remoteRaw = pendingChangesWithRemoteSave(store);
    localStorageChanged();
    expect(store.current.persistenceStatus).toBe("conflict");
    expect(store.current.reminders[0]?.title).toBe("合成 A 页未保存事项");
    const write = vi.spyOn(Storage.prototype, "setItem");
    act(() => expect(store.current.loadStoredSnapshot()).toBe(true));
    expect(write).not.toHaveBeenCalled();
    expect(store.current.persistenceStatus).toBe("saved");
    expect(store.current.reminders).toEqual([remoteReminder]);
    expect(window.localStorage.getItem(storageKey)).toBe(remoteRaw);
    act(() => store.current.addReminder({ title: "合成载入后的新事项", dueAt: "", location: "" }));
    expect(store.current.persistenceStatus).toBe("saved");
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.reminders).toEqual(store.current.reminders);
  });

  it.each([storageKey, null])("ignores sessionStorage events for key %s without reloading or flagging conflict", (key) => {
    const store = freshStore();
    const remoteRaw = pendingChangesWithRemoteSave(store);
    const pending = store.current.reminders;
    act(() => window.dispatchEvent(new StorageEvent("storage", { key, storageArea: window.sessionStorage })));
    expect(store.current.persistenceStatus).toBe("memory-only");
    expect(store.current.reminders).toBe(pending);
    expect(window.localStorage.getItem(storageKey)).toBe(remoteRaw);
    localStorageChanged();
    expect(store.current.persistenceStatus).toBe("conflict");
  });

  it("keeps the current page when loading storage fails or the stored snapshot becomes unreadable", () => {
    const store = freshStore();
    const remoteRaw = pendingChangesWithRemoteSave(store);
    localStorageChanged();
    const pending = store.current.reminders;
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new DOMException("Read denied", "SecurityError"); });
    act(() => expect(store.current.loadStoredSnapshot()).toBe(false));
    expect(store.current.reminders).toBe(pending);
    expect(store.current.persistenceStatus).toBe("memory-only");
    read.mockRestore();
    act(() => store.current.retryPersistence());
    expect(store.current.persistenceStatus).toBe("conflict");
    expect(window.localStorage.getItem(storageKey)).toBe(remoteRaw);
    const unread = "{synthetic-unreadable-snapshot";
    window.localStorage.setItem(storageKey, unread);
    act(() => expect(store.current.loadStoredSnapshot()).toBe(false));
    expect(store.current.persistenceStatus).toBe("recovery-needed");
    expect(store.current.reminders).toBe(pending);
    act(() => store.current.addReminder({ title: "合成保留原始快照的更改", dueAt: "", location: "" }));
    expect(window.localStorage.getItem(storageKey)).toBe(unread);
  });

  it.each(["import", "reset"] as const)("allows an explicitly confirmed %s to replace conflicting versions", (action) => {
    const store = freshStore();
    pendingChangesWithRemoteSave(store);
    localStorageChanged();
    act(() => {
      if (action === "import") expect(store.current.importSnapshot(emptySnapshot)).toBe(true);
      else store.current.resetLocalData();
    });
    expect(store.current.persistenceStatus).toBe("saved");
    expect(store.current.reminders).not.toContainEqual(remoteReminder);
    act(() => store.current.addReminder({ title: "合成明确替换后的更改", dueAt: "", location: "" }));
    expect(store.current.persistenceStatus).toBe("saved");
    expect(parseSnapshot(window.localStorage.getItem(storageKey)!)?.reminders).toEqual(store.current.reminders);
  });

  it.each(["memory-only", "conflict", "recovery-needed"] as const)("keeps %s content and recovery state intact when reset fails", (status) => {
    const store = freshStore();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Storage full", "QuotaExceededError");
    });
    act(() => store.current.addReminder({ title: "合成重置失败后应保留的内容", dueAt: "", location: "" }));
    write.mockRestore();
    if (status !== "memory-only") {
      window.localStorage.setItem(storageKey, status === "conflict"
        ? JSON.stringify({ ...emptySnapshot, reminders: [remoteReminder] })
        : "{synthetic-unreadable-reset");
      localStorageChanged();
    }
    const pending = store.current.reminders;
    const stored = window.localStorage.getItem(storageKey);
    expect(store.current.persistenceStatus).toBe(status);
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementationOnce(() => {
      throw new DOMException("Reset denied", "SecurityError");
    });
    act(() => expect(store.current.resetLocalData()).toBe(false));
    expect(store.current.reminders).toBe(pending);
    expect(store.current.persistenceStatus).toBe(status);
    expect(window.localStorage.getItem(storageKey)).toBe(stored);
    remove.mockRestore();
    act(() => expect(store.current.resetLocalData()).toBe(true));
    expect(store.current.persistenceStatus).toBe("saved");
    expect(store.current.reminders).not.toBe(pending);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  });
});

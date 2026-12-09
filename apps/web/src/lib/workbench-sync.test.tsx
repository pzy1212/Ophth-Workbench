import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canonicalSnapshot, toSyncPayload, type SyncBinding } from "@/lib/sync-contract";
import {
  applyRemoteSyncSnapshot, commitSyncBinding, getSyncLocalState, parseSnapshot,
  useWorkbench, WorkbenchProvider,
} from "@/lib/workbench-store";

const empty = { version: 1 as const, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [] };
const binding: SyncBinding = { serverId: "00000000-0000-4000-8000-000000000001", revision: 1, contentHash: "a".repeat(64), syncedAt: "2026-09-16T00:00:00Z" };
const key = "ophth-workbench:v1";

function fresh() {
  const hook = renderHook(useWorkbench, { wrapper: ({ children }: { children: ReactNode }) => <WorkbenchProvider>{children}</WorkbenchProvider> });
  act(() => { expect(hook.result.current.importSnapshot(empty)).toBe(true); });
  return hook.result;
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.localStorage.clear(); });

describe("atomic sync binding and snapshot application", () => {
  it("acknowledges an upload without discarding edits made while it was in flight", () => {
    const store = fresh();
    const before = getSyncLocalState();
    act(() => store.current.addReminder({ title: "合成上传途中修改", dueAt: "", location: "" }));
    act(() => expect(commitSyncBinding(binding, before)).toBe(true));
    expect(store.current.reminders[0]?.title).toBe("合成上传途中修改");
    expect(parseSnapshot(window.localStorage.getItem(key)!)?.syncBinding).toEqual(binding);
    expect(getSyncLocalState().binding).toEqual(binding);
  });

  it.each(["import", "reset"] as const)("invalidates pending initial acknowledgement after %s even when both bindings are null", (action) => {
    const store = fresh();
    const before = getSyncLocalState();
    act(() => { if (action === "import") store.current.importSnapshot(empty); else store.current.resetLocalData(); });
    act(() => expect(commitSyncBinding(binding, before)).toBe(false));
    expect(getSyncLocalState().binding).toBeNull();
  });

  it.each(["import", "reset"] as const)("keeps automatic connection paused after %s and reload until explicitly connected", async (action) => {
    const store = fresh();
    act(() => expect(commitSyncBinding(binding, getSyncLocalState())).toBe(true));
    expect(getSyncLocalState().autoConnect).toBe(true);
    act(() => expect(action === "import" ? store.current.importSnapshot(empty) : store.current.resetLocalData()).toBe(true));

    // A new module instance reads only durable state, as a page reload does.
    vi.resetModules();
    const reloaded = await import("@/lib/workbench-store");
    const paused = reloaded.getSyncLocalState();
    expect(paused.autoConnect).toBe(false);
    expect(paused.binding).toBeNull();
    expect(window.localStorage.getItem("ophth-workbench:auto-connect-paused:v1")).toBe("true");
    expect(toSyncPayload(paused.snapshot)).not.toHaveProperty("autoConnect");
    expect(window.localStorage.getItem(key) ?? "").not.toContain("auto-connect-paused");

    expect(action === "import" ? reloaded.commitSyncBinding(binding, paused)
      : reloaded.applyRemoteSyncSnapshot(empty, binding, paused)).toBe(true);
    expect(reloaded.getSyncLocalState().autoConnect).toBe(true);
    expect(window.localStorage.getItem("ophth-workbench:auto-connect-paused:v1")).toBeNull();
  });

  it("detaches an imported snapshot from its original server", () => {
    const store = fresh();
    act(() => expect(store.current.importSnapshot({ ...empty, syncBinding: binding })).toBe(true));
    expect(getSyncLocalState().binding).toBeNull();
    expect(window.localStorage.getItem(key)).not.toContain("syncBinding");
  });

  it("never applies a downloaded snapshot over a new local edit", () => {
    const store = fresh();
    const before = getSyncLocalState();
    act(() => store.current.addReminder({ title: "合成下载途中修改", dueAt: "", location: "" }));
    act(() => expect(applyRemoteSyncSnapshot(empty, binding, before)).toBe(false));
    expect(store.current.reminders[0]?.title).toBe("合成下载途中修改");
  });

  it("retains memory and durable data when persisting a download or acknowledgement fails", () => {
    fresh();
    const before = getSyncLocalState();
    const raw = window.localStorage.getItem(key);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Quota", "QuotaExceededError"); });
    act(() => expect(applyRemoteSyncSnapshot(empty, binding, before)).toBe(false));
    act(() => expect(commitSyncBinding(binding, before)).toBe(false));
    expect(getSyncLocalState().snapshot).toBe(before.snapshot);
    expect(getSyncLocalState().binding).toBeNull();
    expect(window.localStorage.getItem(key)).toBe(raw);
  });

  it("detects an unobserved cross-tab change before applying server state", () => {
    fresh();
    const before = getSyncLocalState();
    const raw = JSON.stringify({ ...empty, syncBinding: binding });
    window.localStorage.setItem(key, raw);
    act(() => expect(applyRemoteSyncSnapshot(empty, binding, before)).toBe(false));
    expect(getSyncLocalState().persistence).toBe("conflict");
    expect(window.localStorage.getItem(key)).toBe(raw);
  });

  it("persists downloaded content and its binding together, but excludes binding from wire/export content", () => {
    fresh();
    const before = getSyncLocalState();
    act(() => expect(applyRemoteSyncSnapshot(empty, binding, before)).toBe(true));
    const stored = parseSnapshot(window.localStorage.getItem(key)!)!;
    expect(stored.syncBinding).toEqual(binding);
    expect(toSyncPayload(stored)).not.toHaveProperty("syncBinding");
    expect(canonicalSnapshot(stored)).toBe(canonicalSnapshot(empty));
    expect(parseSnapshot(JSON.stringify({ ...empty, syncBinding: { ...binding, revision: -1 } }))).toBeNull();
  });
});

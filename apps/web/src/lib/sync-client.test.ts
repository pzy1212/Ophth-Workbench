// @vitest-environment node
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SyncClient, type SyncLocalState, type SyncLocalAdapter } from "./sync-client";
import { canonicalSnapshot, type RemoteSnapshot, type SyncBinding, type SyncWriteRequest } from "./sync-contract";
import type { PersistedState } from "./snapshot-schema";

const timestamp = "2026-09-16T08:00:00.000Z";
const serverId = "12345678-1234-4234-8234-123456789abc";
const empty = (): PersistedState => ({ version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [] });
const hash = async (snapshot: PersistedState) => createHash("sha256").update(canonicalSnapshot(snapshot)).digest("hex");
const changed = (snapshot: PersistedState, title: string): PersistedState => ({ ...snapshot, reminders: [{ id: title, title, createdAt: timestamp, dueAt: null, location: null, completedAt: null }] });
const blankRemote = (): RemoteSnapshot => ({ protocol: 1, serverId, revision: 0, contentHash: null, updatedAt: null, snapshot: null });
const remoteFor = async (snapshot: PersistedState, revision = 1): Promise<RemoteSnapshot> => ({ protocol: 1, serverId, revision, contentHash: await hash(snapshot), updatedAt: timestamp, snapshot });
const bindingFor = (remote: RemoteSnapshot): SyncBinding => ({ serverId: remote.serverId, revision: remote.revision, contentHash: remote.contentHash!, syncedAt: timestamp });
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness(initial = empty()) {
  let local: SyncLocalState = { snapshot: initial, binding: null, epoch: 0, persistence: "saved", ready: true };
  let remote = blankRemote();
  let configured = true;
  let authenticated = true;
  let localAccess = false;
  let online = true;
  let saveSucceeds = true;
  let hook: ((url: string, init?: RequestInit) => Promise<Response> | undefined) | null = null;
  const adapter: SyncLocalAdapter = {
    getLocal: () => local,
    commitBinding: vi.fn((binding, expected) => {
      if (!saveSucceeds || local.epoch !== expected.epoch || local.binding !== expected.binding) return false;
      local = { ...local, binding, snapshot: { ...local.snapshot, syncBinding: binding }, autoConnect: true };
      client.notifyLocalChange();
      return true;
    }),
    applyRemote: vi.fn((snapshot, binding, expected) => {
      if (!saveSucceeds || local.snapshot !== expected.snapshot || local.epoch !== expected.epoch || local.binding !== expected.binding) return false;
      local = { ...local, snapshot: { ...snapshot, syncBinding: binding }, binding, autoConnect: true };
      client.notifyLocalChange();
      return true;
    }),
  };
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const intercepted = hook?.(url, init);
    if (intercepted) return intercepted;
    if (url === "/api/sync/status") return response({ configured, authenticated: authenticated || localAccess, localAccess });
    if (url === "/api/sync/session") {
      authenticated = init?.method === "POST";
      return response({ ok: true });
    }
    if (!authenticated && !localAccess) return response({ error: "unauthorized" }, 401);
    if (init?.method === "PUT") {
      const write = JSON.parse(init.body as string) as SyncWriteRequest;
      if (write.serverId !== remote.serverId || write.expectedRevision !== remote.revision) return response({ error: "conflict", remote }, 409);
      remote = await remoteFor(write.snapshot, remote.revision + 1);
      return response(remote);
    }
    return response(remote);
  });
  const client = new SyncClient(adapter, { fetch: fetcher, hash, now: () => timestamp, isOnline: () => online, mutationId: () => "12345678-1234-4234-8234-123456789def" });
  const edit = (title: string) => { local = { ...local, snapshot: changed(local.snapshot, title) }; client.notifyLocalChange(); };
  return {
    client, adapter, fetcher, edit,
    local: () => local, remote: () => remote,
    setRemote: (value: RemoteSnapshot) => { remote = value; },
    bind: (value: RemoteSnapshot) => { local = { ...local, binding: bindingFor(value) }; },
    setPersistence: (value: string) => { local = { ...local, persistence: value }; client.notifyLocalChange(); },
    reset: () => { local = { ...local, epoch: local.epoch + 1, snapshot: empty(), binding: null, autoConnect: false }; client.notifyLocalChange(); },
    suspendAutoConnect: () => { local = { ...local, autoConnect: false }; },
    setOnline: (value: boolean) => { online = value; },
    setConfigured: (value: boolean) => { configured = value; },
    setAuthenticated: (value: boolean) => { authenticated = value; },
    setLocalAccess: (value: boolean) => { localAccess = value; },
    failSaving: () => { saveSucceeds = false; },
    intercept: (value: typeof hook) => { hook = value; },
    writes: () => fetcher.mock.calls.filter(([, init]) => init?.method === "PUT"),
  };
}

afterEach(() => { vi.useRealTimers(); });

describe("same-origin sync client", () => {
  it.each(["identical", "browser-empty", "server-empty", "server-empty-snapshot", "both-empty"] as const)("automatically connects local access safely when %s", async (scenario) => {
    const content = changed(empty(), "合成本机记录");
    const h = harness(scenario === "browser-empty" || scenario === "both-empty" ? empty() : content);
    h.setLocalAccess(true);
    if (scenario === "identical" || scenario === "browser-empty") h.setRemote(await remoteFor(content));
    if (scenario === "server-empty-snapshot") h.setRemote(await remoteFor(empty(), 3));
    expect(await h.client.refresh()).toBe(true);
    expect(h.client.getState()).toMatchObject({ phase: "current", authenticated: true, localAccess: true });
    expect(h.local().binding?.serverId).toBe(serverId);
    expect(h.writes()).toHaveLength(scenario === "identical" || scenario === "browser-empty" ? 0 : 1);
    expect(h.local().snapshot.reminders).toEqual(scenario === "both-empty" ? [] : content.reminders);
    expect(h.remote().snapshot?.reminders).toEqual(h.local().snapshot.reminders);
    expect(h.fetcher.mock.calls.some(([url]) => url === "/api/sync/session")).toBe(false);
  });

  it("keeps different nonempty local-access snapshots until an explicit version choice", async () => {
    const h = harness(changed(empty(), "当前页面合成记录"));
    h.setLocalAccess(true);
    h.setRemote(await remoteFor(changed(empty(), "已保存合成记录")));
    expect(await h.client.refresh()).toBe(false);
    expect(h.client.getState().phase).toBe("conflict");
    expect(h.local().snapshot.reminders[0]?.title).toBe("当前页面合成记录");
    expect(h.remote().snapshot?.reminders[0]?.title).toBe("已保存合成记录");
    expect(h.adapter.applyRemote).not.toHaveBeenCalled();
    expect(h.writes()).toHaveLength(0);
    expect(await h.client.resolveConflict("remote")).toBe(true);
    expect(h.local().snapshot.reminders[0]?.title).toBe("已保存合成记录");
  });

  it("keeps local access authenticated despite an earlier sign-out and ignores sign-out locally", async () => {
    const h = harness();
    await h.client.signOut();
    h.setLocalAccess(true);
    expect(await h.client.refresh()).toBe(true);
    const requests = h.fetcher.mock.calls.filter(([url]) => url === "/api/sync/session").length;
    expect(await h.client.signOut()).toBe(true);
    expect(h.client.getState()).toMatchObject({ localAccess: true, authenticated: true, phase: "current" });
    expect(h.fetcher.mock.calls.filter(([url]) => url === "/api/sync/session")).toHaveLength(requests);
  });

  it("does not revive a reset after the first local automatic upload, even on a later refresh", async () => {
    const h = harness(changed(empty(), "首次合成记录"));
    h.setLocalAccess(true);
    const original = h.local().snapshot;
    const sent = deferred<void>(); const reply = deferred<Response>();
    h.intercept((url, init) => url.endsWith("snapshot") && init?.method === "PUT" ? (sent.resolve(), reply.promise) : undefined);
    const pending = h.client.refresh();
    await sent.promise;
    h.reset();
    const accepted = await remoteFor(original);
    h.setRemote(accepted); reply.resolve(response(accepted));
    expect(await pending).toBe(false);
    expect(h.local().binding).toBeNull();
    h.intercept(null);
    expect(await h.client.refresh()).toBe(false);
    expect(h.client.getState().phase).toBe("conflict");
    expect(h.local().snapshot.reminders).toHaveLength(0);
    expect(h.adapter.applyRemote).not.toHaveBeenCalled();
    expect(h.writes()).toHaveLength(1);
    expect(await h.client.resolveConflict("remote")).toBe(true);
    expect(h.local().autoConnect).toBe(true);
    expect(h.local().snapshot.reminders[0]?.title).toBe("首次合成记录");
  });

  it("honors a persisted manual detach even when snapshots match, and preserves edits during first pull", async () => {
    const paused = harness();
    paused.setLocalAccess(true); paused.suspendAutoConnect(); paused.setRemote(await remoteFor(empty()));
    expect(await paused.client.refresh()).toBe(false);
    expect(paused.client.getState().phase).toBe("conflict");
    expect(paused.adapter.commitBinding).not.toHaveBeenCalled();

    const h = harness();
    h.setLocalAccess(true);
    const got = deferred<void>(); const reply = deferred<Response>();
    h.intercept((url) => url.endsWith("snapshot") ? (got.resolve(), reply.promise) : undefined);
    const pending = h.client.refresh();
    await got.promise;
    h.edit("初次读取期间的合成编辑");
    reply.resolve(response(await remoteFor(changed(empty(), "原有合成记录"))));
    expect(await pending).toBe(false);
    expect(h.client.getState().phase).toBe("conflict");
    expect(h.local().snapshot.reminders[0]?.title).toBe("初次读取期间的合成编辑");
    expect(h.adapter.applyRemote).not.toHaveBeenCalled();
    expect(h.writes()).toHaveLength(0);
  });

  it("only requests status when unconfigured and never uploads an unlinked seed", async () => {
    const h = harness();
    h.setConfigured(false);
    await h.client.refresh();
    expect(h.fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/sync/status"]);
    expect(h.client.getState().phase).toBe("unconfigured");
    h.setConfigured(true);
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("unlinked");
    expect(h.writes()).toHaveLength(0);
    expect(await h.client.connect("local")).toBe(true);
    expect(h.writes()).toHaveLength(1);
    expect(h.local().binding?.revision).toBe(1);
    expect(h.client.getState().phase).toBe("current");
  });

  it("uses same-origin fixed paths and password sessions", async () => {
    const h = harness();
    h.setAuthenticated(false);
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("signed-out");
    await h.client.signIn("test-sync-password");
    expect(h.fetcher).toHaveBeenCalledWith("/api/sync/session", expect.objectContaining({ method: "POST", body: JSON.stringify({ password: "test-sync-password" }), credentials: "same-origin", redirect: "error" }));
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("unlinked");
  });

  it("preserves offline edits and uploads after reconnect", async () => {
    const h = harness();
    const remote = await remoteFor(h.local().snapshot);
    h.setRemote(remote); h.bind(remote); h.edit("离线合成编辑"); h.setOnline(false);
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("offline");
    expect(h.writes()).toHaveLength(0);
    h.setOnline(true);
    expect(await h.client.refresh()).toBe(true);
    expect(h.remote().snapshot?.reminders[0]?.title).toBe("离线合成编辑");
  });

  it("acknowledges only the uploaded baseline while preserving newer in-flight edits", async () => {
    const h = harness();
    const base = await remoteFor(h.local().snapshot);
    h.setRemote(base); h.bind(base); h.edit("第一份合成编辑");
    const uploaded = h.local().snapshot;
    const sent = deferred<void>(); const reply = deferred<Response>();
    h.intercept((url, init) => url.endsWith("snapshot") && init?.method === "PUT" ? (sent.resolve(), reply.promise) : undefined);
    const pending = h.client.refresh();
    await sent.promise;
    h.edit("上传期间的合成编辑");
    const accepted = await remoteFor(uploaded, 2);
    h.setRemote(accepted); reply.resolve(response(accepted));
    await pending;
    expect(h.local().snapshot.reminders[0]?.title).toBe("上传期间的合成编辑");
    expect(h.local().binding?.contentHash).toBe(await hash(uploaded));
    expect(h.client.getState().phase).toBe("pending");
    h.intercept(null);
    await h.client.refresh();
    expect(h.remote().snapshot?.reminders[0]?.title).toBe("上传期间的合成编辑");
  });

  it("does not replace edits made while a remote pull is being hashed", async () => {
    const h = harness();
    const base = await remoteFor(h.local().snapshot);
    h.setRemote(base); h.bind(base);
    const remote = await remoteFor(changed(empty(), "远端合成编辑"), 2);
    const got = deferred<void>(); const reply = deferred<Response>();
    h.intercept((url) => url.endsWith("snapshot") ? (got.resolve(), reply.promise) : undefined);
    const pending = h.client.refresh();
    await got.promise;
    h.edit("在途本机合成编辑");
    reply.resolve(response(remote));
    await pending;
    expect(h.local().snapshot.reminders[0]?.title).toBe("在途本机合成编辑");
    expect(h.client.getState().phase).toBe("conflict");
    expect(h.adapter.applyRemote).not.toHaveBeenCalled();
  });

  it("pulls a newer remote revision when the local baseline is unchanged", async () => {
    const h = harness();
    const base = await remoteFor(h.local().snapshot);
    h.bind(base);
    h.setRemote(await remoteFor(changed(empty(), "远端合成条目"), 2));
    await h.client.refresh();
    expect(h.local().snapshot.reminders[0]?.title).toBe("远端合成条目");
    expect(h.local().binding?.revision).toBe(2);
    expect(h.writes()).toHaveLength(0);
  });

  it("uses the displayed revision for explicit conflict resolution and honors a second CAS conflict", async () => {
    const h = harness();
    const base = await remoteFor(empty());
    h.bind(base); h.edit("本机合成编辑");
    h.setRemote(await remoteFor(changed(empty(), "远端版本二"), 2));
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("conflict");
    h.setRemote(await remoteFor(changed(empty(), "远端版本三"), 3));
    expect(await h.client.resolveConflict("local")).toBe(false);
    expect(JSON.parse(h.writes()[0]![1]!.body as string).expectedRevision).toBe(2);
    expect(h.remote().revision).toBe(3);
    expect(h.client.getState().remote?.revision).toBe(3);
    expect(h.client.getState().phase).toBe("conflict");
    expect(await h.client.resolveConflict("local")).toBe(true);
    expect(h.remote().revision).toBe(4);
  });

  it("recovers a lost PUT acknowledgement by matching content without uploading twice", async () => {
    const h = harness();
    const base = await remoteFor(empty());
    h.setRemote(base); h.bind(base); h.edit("已上传但回执丢失");
    const accepted = await remoteFor(h.local().snapshot, 2);
    h.intercept((url, init) => {
      if (url.endsWith("snapshot") && init?.method === "PUT") {
        h.setRemote(accepted);
        return Promise.reject(new TypeError("synthetic network interruption"));
      }
      return undefined;
    });
    await h.client.refresh();
    expect(h.local().binding?.revision).toBe(1);
    h.intercept(null);
    await h.client.refresh();
    expect(h.local().binding?.revision).toBe(2);
    expect(h.client.getState().phase).toBe("current");
    expect(h.writes()).toHaveLength(1);
  });

  it("keeps data and binding on session expiry and explicit sign out", async () => {
    const h = harness();
    const base = await remoteFor(empty());
    h.setRemote(base); h.bind(base); h.edit("会话过期时本机编辑");
    h.intercept((url) => url.endsWith("snapshot") ? Promise.resolve(response({ error: "unauthorized" }, 401)) : undefined);
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("signed-out");
    expect(h.local().binding?.revision).toBe(1);
    expect(h.local().snapshot.reminders[0]?.title).toBe("会话过期时本机编辑");
    h.intercept(null);
    await h.client.signOut();
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("signed-out");
    expect(h.writes()).toHaveLength(0);
    expect(h.local().binding?.revision).toBe(1);
  });

  it("requires a new explicit link when the server identity changes", async () => {
    const h = harness();
    const base = await remoteFor(empty());
    h.bind(base); h.edit("本机合成编辑");
    h.setRemote({ ...base, serverId: "22345678-1234-4234-8234-123456789abc" });
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("unlinked");
    expect(h.local().binding?.serverId).toBe(serverId);
    expect(h.writes()).toHaveLength(0);
  });

  it.each(["pending", "error", "conflict"])("blocks transfers while local persistence is %s", async (persistence) => {
    const h = harness();
    const base = await remoteFor(empty());
    h.bind(base); h.setRemote(base); h.edit("未安全保存"); h.setPersistence(persistence);
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("error");
    expect(h.writes()).toHaveLength(0);
    expect(h.adapter.applyRemote).not.toHaveBeenCalled();
  });

  it("keeps local contents and baseline if persisting a remote snapshot fails", async () => {
    const h = harness();
    const base = await remoteFor(empty());
    h.bind(base); h.setRemote(await remoteFor(changed(empty(), "远端合成编辑"), 2)); h.failSaving();
    expect(await h.client.refresh()).toBe(false);
    expect(h.local().snapshot.reminders).toHaveLength(0);
    expect(h.local().binding?.revision).toBe(1);
    expect(h.client.getState().phase).toBe("error");
  });

  it("does not restore a binding after reset during the very first upload", async () => {
    const h = harness(changed(empty(), "首次连接合成数据"));
    await h.client.refresh();
    const original = h.local().snapshot;
    const sent = deferred<void>(); const reply = deferred<Response>();
    h.intercept((url, init) => url.endsWith("snapshot") && init?.method === "PUT" ? (sent.resolve(), reply.promise) : undefined);
    const pending = h.client.connect("local");
    await sent.promise;
    h.reset();
    reply.resolve(response(await remoteFor(original)));
    expect(await pending).toBe(false);
    expect(h.local().binding).toBeNull();
    expect(h.local().snapshot.reminders).toHaveLength(0);
    h.intercept(null);
    await h.client.refresh();
    expect(h.writes()).toHaveLength(1);
    expect(h.client.getState().phase).toBe("unlinked");
  });

  it("coalesces concurrent polls and debounces local edits without feedback from its own commits", async () => {
    vi.useFakeTimers();
    const h = harness();
    const base = await remoteFor(empty()); h.bind(base); h.setRemote(base);
    const gate = deferred<Response>();
    h.intercept((url) => url.endsWith("status") ? gate.promise : undefined);
    h.client.start();
    const a = h.client.refresh(); const b = h.client.refresh();
    expect(h.fetcher).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    gate.resolve(response({ configured: true, authenticated: true }));
    await a;
    h.intercept(null);
    h.edit("合成草稿一"); h.edit("合成草稿二");
    await vi.advanceTimersByTimeAsync(699);
    expect(h.writes()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.writes()).toHaveLength(1);
    expect(h.client.getState().phase).toBe("current");
    const calls = h.fetcher.mock.calls.length;
    await vi.advanceTimersByTimeAsync(700);
    expect(h.fetcher).toHaveBeenCalledTimes(calls);
    h.client.stop();
  });

  it("aborts a stalled request so a later reconnect can make progress", async () => {
    vi.useFakeTimers();
    const h = harness();
    h.intercept((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Timed out", "AbortError")), { once: true });
    }));
    const pending = h.client.refresh();
    await vi.advanceTimersByTimeAsync(15000);
    expect(await pending).toBe(false);
    expect(h.client.getState().phase).toBe("offline");
    h.intercept(null);
    expect(await h.client.refresh()).toBe(true);
    expect(h.client.getState().phase).toBe("unlinked");
  });

  it("does not acknowledge into unsafe local storage after an in-flight upload succeeds", async () => {
    const h = harness();
    const base = await remoteFor(empty()); h.bind(base); h.setRemote(base); h.edit("合成待上传内容");
    const uploaded = h.local().snapshot;
    const sent = deferred<void>(); const reply = deferred<Response>();
    h.intercept((url, init) => url.endsWith("snapshot") && init?.method === "PUT" ? (sent.resolve(), reply.promise) : undefined);
    const pending = h.client.refresh();
    await sent.promise;
    h.setPersistence("error");
    reply.resolve(response(await remoteFor(uploaded, 2)));
    expect(await pending).toBe(false);
    expect(h.local().binding?.revision).toBe(1);
    expect(h.local().snapshot.reminders[0]?.title).toBe("合成待上传内容");
    expect(h.client.getState().phase).toBe("error");
  });

  it("rejects altered server payloads without replacing local data", async () => {
    const h = harness();
    const base = await remoteFor(empty()); h.bind(base);
    h.setRemote({ ...await remoteFor(changed(empty(), "远端合成编辑"), 2), contentHash: "f".repeat(64) });
    await h.client.refresh();
    expect(h.client.getState().phase).toBe("error");
    expect(h.adapter.applyRemote).not.toHaveBeenCalled();
    expect(h.local().snapshot.reminders).toHaveLength(0);
  });
});

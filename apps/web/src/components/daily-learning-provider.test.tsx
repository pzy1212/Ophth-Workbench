import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { useSync } from "@/components/sync-provider";

import { DailyLearningProvider, useDailyLearning } from "./daily-learning-provider";

const mocks = vi.hoisted(() => ({ useSync: vi.fn() }));
vi.mock("@/components/sync-provider", () => ({ useSync: mocks.useSync }));

let sync: ReturnType<typeof useSync>;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;

function wrapper({ children }: { children: ReactNode }) {
  return <DailyLearningProvider>{children}</DailyLearningProvider>;
}

function catalog(title = "合成学习条目") {
  return {
    configured: true,
    run: null,
    entries: [{
      id: "daily-case-2026-09-16-abcdef123456", kind: "case", date: "2026-09-16", title,
      englishTitle: "Synthetic learning entry", specialty: "anterior-segment", summary: "合成测试摘要。",
      vocabulary: Array.from({ length: 5 }, (_, index) => ({ term: `Synthetic term ${index + 1}`, meaningZh: `合成词汇 ${index + 1}` })),
    }],
  };
}

function response(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

async function settle() {
  await act(async () => {});
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-16T23:59:59+08:00"));
  sync = {
    phase: "current", configured: true, authenticated: true, remote: null,
    lastError: null, lastSyncedAt: null, backup: null,
    refresh: vi.fn().mockResolvedValue(true), signIn: vi.fn().mockResolvedValue(true),
    signOut: vi.fn().mockResolvedValue(true), connect: vi.fn().mockResolvedValue(true),
    resolveConflict: vi.fn().mockResolvedValue(true),
  };
  mocks.useSync.mockImplementation(() => sync);
  fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(catalog()));
  vi.stubGlobal("fetch", fetcher);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("DailyLearningProvider", () => {
  it("falls back to disabled without a provider", async () => {
    const { result } = renderHook(useDailyLearning);
    expect(result.current).toMatchObject({ entries: [], run: null, configured: false, phase: "disabled", error: null });
    expect(await result.current.refresh()).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ["disabled", false, false],
    ["unconfigured", false, false],
    ["signed-out", true, false],
  ] as const)("does not request a directory while %s", async (phase, configured, authenticated) => {
    sync = { ...sync, phase, configured, authenticated };
    const { result } = renderHook(useDailyLearning, { wrapper });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
      await result.current.refresh();
    });
    expect(result.current.phase).toBe(phase);
    expect(result.current.entries).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("loads the full directory after login through a fixed same-origin noncached endpoint", async () => {
    sync = { ...sync, phase: "signed-out", authenticated: false };
    const view = renderHook(useDailyLearning, { wrapper });
    expect(fetcher).not.toHaveBeenCalled();
    sync = { ...sync, phase: "unlinked", authenticated: true };
    view.rerender();
    await settle();
    expect(view.result.current).toMatchObject({ entries: catalog().entries, phase: "ready", configured: true, error: null });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith("/api/sync/learning", expect.objectContaining({
      method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: expect.any(AbortSignal),
    }));
  });

  it("keeps the last successful directory on network failure and allows retry", async () => {
    const { result } = renderHook(useDailyLearning, { wrapper });
    await settle();
    fetcher.mockRejectedValueOnce(new Error("SYNTHETIC-PRIVATE-RESPONSE"));
    await act(async () => { expect(await result.current.refresh()).toBe(false); });
    expect(result.current).toMatchObject({ phase: "error", entries: catalog().entries, configured: true });
    expect(result.current.error).toBe("学习目录暂时无法刷新，请稍后重试。");
    fetcher.mockResolvedValueOnce(response(catalog("合成新目录")));
    await act(async () => { expect(await result.current.refresh()).toBe(true); });
    expect(result.current.phase).toBe("ready");
    expect(result.current.entries[0]?.title).toBe("合成新目录");
    expect(result.current.error).toBeNull();
  });

  it("rejects malformed or duplicate entries without replacing the validated directory", async () => {
    const { result } = renderHook(useDailyLearning, { wrapper });
    await settle();
    for (const body of [
      { configured: true, run: null, entries: [{ id: "invalid" }] },
      { ...catalog(), entries: [...catalog().entries, ...catalog().entries] },
      { ...catalog(), run: { status: "invalid" } },
      { ...catalog(), configured: false },
    ]) {
      fetcher.mockResolvedValueOnce(response(body));
      await act(async () => { expect(await result.current.refresh()).toBe(false); });
      expect(result.current.phase).toBe("error");
      expect(result.current.entries).toEqual(catalog().entries);
    }
  });

  it("reports an authenticated but unconfigured learning workflow", async () => {
    fetcher.mockResolvedValueOnce(response({ configured: false, run: null, entries: [] }));
    const { result } = renderHook(useDailyLearning, { wrapper });
    await settle();
    expect(result.current).toMatchObject({ configured: false, phase: "unconfigured", entries: [], run: null, error: null });
  });

  it("retains the validated run metadata and complete historical catalog", async () => {
    const run = {
      date: "2026-09-16", status: "completed", startedAt: "2026-09-15T22:00:00.000Z",
      finishedAt: "2026-09-15T22:05:00.000Z", caseCount: 2, lessonCount: 1, message: null,
    };
    const entries = [...catalog().entries, {
      ...catalog().entries[0], id: "daily-lesson-2026-09-15-abcdef123456", kind: "lesson", date: "2026-09-15", vocabulary: [],
    }];
    fetcher.mockResolvedValueOnce(response({ configured: true, run, entries }));
    const { result } = renderHook(useDailyLearning, { wrapper });
    await settle();
    expect(result.current.phase).toBe("ready");
    expect(result.current.entries).toEqual(entries);
    expect(result.current.run).toEqual(run);
  });

  it("ends a timed out loading state, preserves the last success, and rejects its late response", async () => {
    const { result } = renderHook(useDailyLearning, { wrapper });
    await settle();
    const late = deferred<Response>();
    fetcher.mockReturnValueOnce(late.promise);
    let pending!: Promise<boolean>;
    act(() => { pending = result.current.refresh(); });
    const signal = fetcher.mock.calls.at(-1)![1]!.signal!;
    // Avoid crossing Shanghai midnight, which independently starts a new request.
    vi.setSystemTime(new Date("2026-09-16T12:00:00+08:00"));
    await act(async () => vi.advanceTimersByTime(15_000));
    expect(signal.aborted).toBe(true);
    expect(result.current).toMatchObject({ phase: "error", entries: catalog().entries });
    await act(async () => {
      late.resolve(response(catalog("超时后的旧目录")));
      expect(await pending).toBe(false);
    });
    expect(result.current).toMatchObject({ phase: "error", entries: catalog().entries });
  });

  it("refreshes at Shanghai midnight and when the page regains focus or connectivity", async () => {
    const { result } = renderHook(useDailyLearning, { wrapper });
    await settle();
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(fetcher).toHaveBeenCalledTimes(3);
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(fetcher).toHaveBeenCalledTimes(4);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(fetcher).toHaveBeenCalledTimes(4);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(result.current.phase).toBe("ready");
  });

  it("clears immediately at logout and ignores a previous session response after relogin", async () => {
    const view = renderHook(useDailyLearning, { wrapper });
    await settle();
    const stale = deferred<Response>();
    fetcher.mockReturnValueOnce(stale.promise);
    let pending!: Promise<boolean>;
    act(() => { pending = view.result.current.refresh(); });
    const oldSignal = fetcher.mock.calls.at(-1)![1]!.signal!;
    sync = { ...sync, phase: "signed-out", authenticated: false };
    view.rerender();
    expect(oldSignal.aborted).toBe(true);
    expect(view.result.current).toMatchObject({ phase: "signed-out", entries: [], run: null });
    const requestCount = fetcher.mock.calls.length;
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(fetcher).toHaveBeenCalledTimes(requestCount);
    fetcher.mockResolvedValueOnce(response(catalog("新会话目录")));
    sync = { ...sync, phase: "current", authenticated: true };
    view.rerender();
    await settle();
    await act(async () => {
      stale.resolve(response(catalog("旧会话目录")));
      expect(await pending).toBe(false);
    });
    expect(view.result.current.entries[0]?.title).toBe("新会话目录");
  });

  it("discards the directory on 401 and rechecks sync authentication", async () => {
    const { result, rerender } = renderHook(useDailyLearning, { wrapper });
    await settle();
    fetcher.mockResolvedValueOnce(response({ message: "SYNTHETIC-PRIVATE-RESPONSE" }, 401));
    await act(async () => { expect(await result.current.refresh()).toBe(false); });
    expect(result.current).toMatchObject({ phase: "signed-out", entries: [], run: null });
    expect(result.current.error).toBe("登录已失效，请重新登录私人服务。");
    expect(sync.refresh).toHaveBeenCalledOnce();
    sync = { ...sync, authenticated: false, phase: "signed-out" };
    rerender();
    const requestCount = fetcher.mock.calls.length;
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(fetcher).toHaveBeenCalledTimes(requestCount);
  });

  it("recovers after a 401 when the session recheck fails without changing authentication", async () => {
    const { result, rerender } = renderHook(useDailyLearning, { wrapper });
    await settle();
    vi.mocked(sync.refresh).mockResolvedValueOnce(false);
    fetcher.mockResolvedValueOnce(response({}, 401));
    await act(async () => { expect(await result.current.refresh()).toBe(false); });
    expect(result.current).toMatchObject({ phase: "signed-out", entries: [], run: null });
    expect(sync.refresh).toHaveBeenCalledOnce();
    sync = { ...sync, phase: "offline" };
    rerender();
    fetcher.mockResolvedValueOnce(response(catalog("重新连接后的目录")));
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(result.current).toMatchObject({ phase: "ready", error: null });
    expect(result.current.entries[0]?.title).toBe("重新连接后的目录");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("ignores responses that arrive after a newer request", async () => {
    const stale = deferred<Response>();
    fetcher.mockReturnValueOnce(stale.promise);
    const { result } = renderHook(useDailyLearning, { wrapper });
    const oldSignal = fetcher.mock.calls[0]![1]!.signal!;
    fetcher.mockResolvedValueOnce(response(catalog("当前目录")));
    await act(async () => { expect(await result.current.refresh()).toBe(true); });
    expect(oldSignal.aborted).toBe(true);
    await act(async () => stale.resolve(response(catalog("过期目录"))));
    expect(result.current.entries[0]?.title).toBe("当前目录");
  });

  it("removes listeners and aborts pending requests when unmounted", async () => {
    const pending = deferred<Response>();
    fetcher.mockReturnValueOnce(pending.promise);
    const view = renderHook(useDailyLearning, { wrapper });
    const signal = fetcher.mock.calls[0]![1]!.signal!;
    view.unmount();
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
      document.dispatchEvent(new Event("visibilitychange"));
      pending.resolve(response(catalog()));
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("polls the visible page every minute and stops polling while hidden or signed out", async () => {
    vi.setSystemTime(new Date("2026-09-16T12:00:00+08:00"));
    const view = renderHook(useDailyLearning, { wrapper });
    await settle();
    expect(fetcher).toHaveBeenCalledOnce();
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(fetcher).toHaveBeenCalledTimes(2);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(fetcher).toHaveBeenCalledTimes(2);
    sync = { ...sync, phase: "signed-out", authenticated: false };
    view.rerender();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await act(async () => vi.advanceTimersByTime(120_000));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(view.result.current.entries).toEqual([]);
  });
});

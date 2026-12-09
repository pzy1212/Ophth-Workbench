import { act, cleanup, renderHook } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useWorkbenchDate } from "./use-workbench-date";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T23:59:59+08:00"));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useWorkbenchDate", () => {
  it("updates at Shanghai midnight and schedules the following day", () => {
    const { result } = renderHook(useWorkbenchDate);
    expect(result.current).toBe("2026-12-31");

    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current).toBe("2027-01-01");

    act(() => vi.advanceTimersByTime(86_400_000));
    expect(result.current).toBe("2027-01-02");
  });

  it.each(["focus", "visibilitychange"])("refreshes after a suspended browser resumes through %s", (eventName) => {
    const { result } = renderHook(useWorkbenchDate);
    vi.setSystemTime(new Date("2027-01-03T08:00:00+08:00"));
    expect(result.current).toBe("2026-12-31");

    act(() => {
      if (eventName === "visibilitychange") {
        vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
        document.dispatchEvent(new Event(eventName));
      } else {
        window.dispatchEvent(new Event(eventName));
      }
    });
    expect(result.current).toBe("2027-01-03");

    act(() => vi.advanceTimersByTime(16 * 60 * 60 * 1_000));
    expect(result.current).toBe("2027-01-04");
  });

  it("shares the midnight timer and removes it when the last consumer leaves", () => {
    const first = renderHook(useWorkbenchDate);
    const second = renderHook(useWorkbenchDate);
    expect(vi.getTimerCount()).toBe(1);

    first.unmount();
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(1_000));
    expect(second.result.current).toBe("2027-01-01");

    second.unmount();
    expect(vi.getTimerCount()).toBe(0);
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hydrates across midnight using a stable server placeholder", async () => {
    function DateValue() {
      const date = useWorkbenchDate();
      return <span>{date ?? "正在读取日期"}</span>;
    }
    const container = document.createElement("div");
    container.innerHTML = renderToString(<DateValue />);
    expect(container.textContent).toBe("正在读取日期");
    document.body.append(container);
    vi.setSystemTime(new Date("2027-01-01T00:00:01+08:00"));
    const onRecoverableError = vi.fn();
    let root: Root | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(container, <DateValue />, { onRecoverableError });
      });
      expect(container.textContent).toBe("2027-01-01");
      expect(onRecoverableError).not.toHaveBeenCalled();
    } finally {
      act(() => root?.unmount());
      container.remove();
    }
  });
});

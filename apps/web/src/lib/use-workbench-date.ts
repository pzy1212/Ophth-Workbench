"use client";

import { useSyncExternalStore } from "react";

import { getLocalIsoDate } from "@/lib/format";

const subscribers = new Set<() => void>();
let midnightTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleMidnight() {
  if (midnightTimer !== undefined) clearTimeout(midnightTimer);
  const now = new Date();
  const midnight = Date.parse(`${getLocalIsoDate(now)}T00:00:00+08:00`);
  midnightTimer = setTimeout(refreshDate, midnight + 86_400_000 - now.getTime());
}

function refreshDate() {
  subscribers.forEach((callback) => callback());
  scheduleMidnight();
}

function handleVisibilityChange() {
  if (document.visibilityState === "visible") refreshDate();
}

function subscribe(callback: () => void) {
  subscribers.add(callback);
  if (subscribers.size === 1) {
    scheduleMidnight();
    window.addEventListener("focus", refreshDate);
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0) {
      if (midnightTimer !== undefined) clearTimeout(midnightTimer);
      midnightTimer = undefined;
      window.removeEventListener("focus", refreshDate);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
  };
}

// A stable server value keeps hydration independent of the build time and of
// whether Shanghai midnight passes before the browser hydrates the page.
const getServerSnapshot = () => null;

export function useWorkbenchDate() {
  return useSyncExternalStore(subscribe, getLocalIsoDate, getServerSnapshot);
}

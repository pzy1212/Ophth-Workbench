"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  isDailyLearningResponse,
  type DailyLearningSummary,
  type DailyRunStatus,
  type DailyLearningSchedule,
} from "@ophth-workbench/shared";

import { useSync } from "@/components/sync-provider";
import { useWorkbenchDate } from "@/lib/use-workbench-date";

export type DailyLearningPhase = "disabled" | "loading" | "ready" | "error" | "signed-out" | "unconfigured";
type DailyLearningState = {
  entries: DailyLearningSummary[];
  run: DailyRunStatus | null;
  configured: boolean;
  phase: DailyLearningPhase;
  error: string | null;
  schedule?: DailyLearningSchedule;
};

const emptyState: DailyLearningState = { entries: [], run: null, configured: false, phase: "disabled", error: null };
const unconfiguredState: DailyLearningState = { ...emptyState, phase: "unconfigured" };
const signedOutState: DailyLearningState = { ...emptyState, phase: "signed-out" };
const refreshError = "学习目录暂时无法刷新，请稍后重试。";
const disabledRefresh = async () => false;
const disabledContext = { ...emptyState, refresh: disabledRefresh };
const DailyLearningContext = createContext(disabledContext);

function parseCatalog(value: unknown): Pick<DailyLearningState, "configured" | "run" | "entries" | "schedule"> | null {
  if (!isDailyLearningResponse(value) || (!value.configured && (value.entries.length > 0 || value.run !== null))) return null;
  return { configured: value.configured, run: value.run, entries: value.entries, ...(value.schedule ? { schedule: value.schedule } : {}) };
}

/** In-memory directory only: signing out discards every previously loaded entry. */
class DailyLearningClient {
  private state = emptyState;
  private listeners = new Set<() => void>();
  private enabled = false;
  private request = 0;
  private controller: AbortController | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private onSessionExpired: (() => Promise<boolean>) | null = null;

  getState = () => this.state;
  getServerState = () => emptyState;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(state: DailyLearningState) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  start = (onSessionExpired: () => Promise<boolean>) => {
    this.enabled = true;
    this.onSessionExpired = onSessionExpired;
    this.update({ ...emptyState, phase: "loading" });
  };

  stop = () => {
    this.enabled = false;
    this.request += 1;
    this.controller?.abort();
    this.controller = null;
    if (this.timeout !== null) clearTimeout(this.timeout);
    this.timeout = null;
    this.onSessionExpired = null;
    this.update(emptyState);
  };

  refresh = async (): Promise<boolean> => {
    if (!this.enabled) return false;
    const request = ++this.request;
    this.controller?.abort();
    if (this.timeout !== null) clearTimeout(this.timeout);
    const controller = new AbortController();
    this.controller = controller;
    const isCurrent = () => this.enabled && request === this.request;
    const timeout = setTimeout(() => {
      if (!isCurrent()) return;
      this.request += 1;
      controller.abort();
      this.update({ ...this.state, phase: "error", error: refreshError });
    }, 15_000);
    this.timeout = timeout;
    this.update({ ...this.state, phase: "loading", error: null });
    try {
      const response = await fetch("/api/sync/learning", {
        method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { Accept: "application/json" }, signal: controller.signal,
      });
      if (!isCurrent() || controller.signal.aborted) return false;
      if (response.status === 401) {
        // Discard the directory immediately, but let the provider's sync gate
        // stop requests. A failed session recheck must not disable recovery on
        // focus, reconnect, or the next poll while sync still reports a login.
        this.update({ ...signedOutState, error: "登录已失效，请重新登录私人服务。" });
        void this.onSessionExpired?.().catch(() => {});
        return false;
      }
      if (!response.ok) throw new Error("request-failed");
      const data = parseCatalog(await response.json());
      if (!isCurrent() || controller.signal.aborted) return false;
      if (!data) throw new Error("invalid-directory");
      this.update({ ...data, phase: data.configured ? "ready" : "unconfigured", error: null });
      return true;
    } catch {
      if (isCurrent()) {
        this.update({ ...this.state, phase: "error", error: refreshError });
      }
      return false;
    } finally {
      clearTimeout(timeout);
      if (this.controller === controller) {
        this.controller = null;
        this.timeout = null;
      }
    }
  };
}

export function DailyLearningProvider({ children }: { children: ReactNode }) {
  const sync = useSync();
  const today = useWorkbenchDate();
  const [client] = useState(() => new DailyLearningClient());
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getServerState);
  const authorized = sync.configured && sync.authenticated;

  useEffect(() => {
    if (!authorized) return;
    client.start(sync.refresh);
    const refresh = () => { void client.refresh(); };
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    const poll = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 60_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(poll);
      client.stop();
    };
  }, [authorized, client, sync.refresh]);

  useEffect(() => {
    if (authorized && today !== null) void client.refresh();
  }, [authorized, client, today, sync.refresh]);

  // Gate the rendered value before effect cleanup so a logout cannot render a
  // private directory for even one additional frame.
  const visibleState = !sync.configured
    ? sync.phase === "disabled" ? emptyState : unconfiguredState
    : !sync.authenticated ? signedOutState : state;
  return (
    <DailyLearningContext.Provider value={{ ...visibleState, refresh: authorized ? client.refresh : disabledRefresh }}>
      {children}
    </DailyLearningContext.Provider>
  );
}

export function useDailyLearning() {
  return useContext(DailyLearningContext);
}

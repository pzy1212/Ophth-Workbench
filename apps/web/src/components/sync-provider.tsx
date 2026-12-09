"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { SyncClient, type SyncClientState } from "@/lib/sync-client";
import {
  applyRemoteSyncSnapshot,
  commitSyncBinding,
  getSyncLocalState,
  subscribeSyncLocalState,
} from "@/lib/workbench-store";

const SyncContext = createContext<SyncClient | null>(null);
const disabledState: SyncClientState = {
  phase: "disabled", configured: false, authenticated: false, remote: null,
  lastError: null, lastSyncedAt: null, backup: null,
};
const getDisabledState = () => disabledState;
const subscribeDisabled = () => () => {};
const disabledAction = async () => false;

export function SyncProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new SyncClient({
    getLocal: getSyncLocalState,
    commitBinding: commitSyncBinding,
    applyRemote: applyRemoteSyncSnapshot,
  }));

  useEffect(() => {
    const unsubscribe = subscribeSyncLocalState(() => client.notifyLocalChange());
    const refresh = () => { void client.refresh(); };
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    client.start();
    return () => {
      unsubscribe();
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
      client.stop();
    };
  }, [client]);

  return <SyncContext.Provider value={client}>{children}</SyncContext.Provider>;
}

export function useSync() {
  const client = useContext(SyncContext);
  const state = useSyncExternalStore(client?.subscribe ?? subscribeDisabled, client?.getState ?? getDisabledState, client?.getState ?? getDisabledState);
  return {
    ...state,
    refresh: client?.refresh ?? disabledAction,
    signIn: client?.signIn ?? disabledAction,
    signOut: client?.signOut ?? disabledAction,
    connect: client?.connect ?? disabledAction,
    resolveConflict: client?.resolveConflict ?? disabledAction,
  };
}

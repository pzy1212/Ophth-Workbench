import type { PersistedState } from "./snapshot-schema";

export type SyncBinding = {
  serverId: string;
  revision: number;
  contentHash: string;
  syncedAt: string;
};

export type SyncPayload = Omit<PersistedState, "syncBinding">;

export type RemoteSnapshot = {
  protocol: 1;
  serverId: string;
  revision: number;
  contentHash: string | null;
  updatedAt: string | null;
  snapshot: SyncPayload | null;
};

export type SyncStatusResponse = {
  configured: boolean;
  authenticated: boolean;
  localAccess?: boolean;
  backup?: {
    lastSuccessAt: string | null;
    lastRestoreCheckAt: string | null;
    lastErrorAt: string | null;
  };
};

export type SyncWriteRequest = {
  serverId: string;
  expectedRevision: number;
  mutationId: string;
  snapshot: SyncPayload;
};

// Device bindings never leave the browser or become part of portable exports.
export function toSyncPayload(snapshot: PersistedState): SyncPayload {
  return {
    version: 1,
    inboxItems: snapshot.inboxItems,
    projects: snapshot.projects,
    reminders: snapshot.reminders,
    wardEncounters: snapshot.wardEncounters,
    calendarEvents: snapshot.calendarEvents,
    readingRecords: snapshot.readingRecords,
    personalEntries: snapshot.personalEntries,
    auditEvents: snapshot.auditEvents,
  };
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, item]) => [key, canonicalValue(item)]));
  }
  return value;
}

export function canonicalSnapshot(snapshot: PersistedState): string {
  return JSON.stringify(canonicalValue(toSyncPayload(snapshot)));
}

export async function hashSnapshot(snapshot: PersistedState): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalSnapshot(snapshot)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

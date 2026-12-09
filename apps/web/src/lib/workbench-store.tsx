"use client";

import {
  calendarEventStatuses,
  calendarEventTypes,
  inboxItemKinds,
  inboxItemStatuses,
  getWardRoles,
  projectSectionStatuses,
  projectStatuses,
  type CalendarEvent,
  type CalendarEventStatus,
  type CalendarEventType,
  type InboxItem,
  type InboxItemKind,
  type InboxItemStatus,
  type IsoDate,
  type IsoDateTime,
  type PersonalKnowledgeEntry,
  type Project,
  type ProjectSectionStatus,
  type ProjectStatus,
  type ReadingKind,
  type ReadingRecord,
  type Reminder,
  type WardDiagnosisCategory,
  type WardEncounter,
  type WardRole,
} from "@ophth-workbench/shared";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from "react";

import { formatClock, getLocalIsoDate } from "@/lib/format";
import { normalizeKnowledgePackage, planKnowledgeImport } from "@/lib/knowledge-package";
import {
  deriveProjectProgress,
  isCalendarEvent,
  isInboxItem,
  isIsoDate,
  isIsoDateTime,
  isSyncBinding,
  isPersonalKnowledgeEntry,
  isProject,
  isReadingContent,
  isReadingRecord,
  isReminder,
  isWardEncounter,
  normalizeStoredState,
  parseSnapshot,
  type LocalAuditEvent,
  type PersistedState,
} from "@/lib/snapshot-schema";
import { toSyncPayload, type SyncBinding, type SyncPayload } from "@/lib/sync-contract";

export {
  normalizeReminder,
  normalizeStoredState,
  normalizeWardEncounter,
  parseSnapshot,
  type LegacyReminder,
  type LegacyWardEncounter,
  type LocalAuditEvent,
  type PersistedState,
} from "@/lib/snapshot-schema";

const storageKey = "ophth-workbench:v1";
const autoConnectPausedKey = "ophth-workbench:auto-connect-paused:v1";

export type AddWardEncounterInput = {
  date: string;
  patientName: string;
  primaryDiagnosis: string;
  diagnosisCategory: WardDiagnosisCategory;
  laterality: "OD" | "OS" | "OU" | null;
  role: WardRole;
  roles?: WardRole[];
  supervisingProfessor?: string;
  procedure: string;
  note: string;
};

export type AddCalendarEventInput = {
  title: string;
  type: CalendarEventType;
  date: string;
  time: string;
  location: string;
};

export type AddReminderInput = {
  title: string;
  dueAt: string;
  location: string;
};

export type PersistenceStatus = "saved" | "memory-only" | "recovery-needed" | "conflict";

export type ReadingRecordPatch = Partial<Pick<ReadingRecord, "status" | "bookmarked" | "note" | "quizAnswers" | "contentTitle">>;
export type PersonalEntryInput = Omit<PersonalKnowledgeEntry, "id" | "createdAt" | "updatedAt">;
export type RemovedPersonalEntry = { entry: PersonalKnowledgeEntry; reading: ReadingRecord | null };
export type PersonalLibraryImportResult =
  | { ok: true; added: number; skipped: number; addedIds: string[] }
  | { ok: false; reason: "invalid" | "storage" | "recovery-needed" | "conflict" };

export type ProjectInput = {
  name: string;
  shortCode: string;
  researchQuestion: string;
  status: ProjectStatus;
  nextAction: string;
  targetJournal: string;
  deadline: string;
  blocker: string;
  note: string;
};

type WorkbenchContextValue = {
  hydrated: boolean;
  persistenceStatus: PersistenceStatus;
  retryPersistence: () => void;
  loadStoredSnapshot: () => boolean;
  importSnapshot: (snapshot: unknown) => boolean;
  getUnreadSnapshot: () => string | null;
  inboxItems: readonly InboxItem[];
  projects: readonly Project[];
  reminders: readonly Reminder[];
  wardEncounters: readonly WardEncounter[];
  calendarEvents: readonly CalendarEvent[];
  readingRecords: readonly ReadingRecord[];
  personalEntries: readonly PersonalKnowledgeEntry[];
  auditEvents: readonly LocalAuditEvent[];
  addInboxItem: (kind: InboxItemKind, content: string) => InboxItem;
  updateInboxStatus: (id: string, status: InboxItemStatus) => void;
  updateInboxItem: (id: string, kind: InboxItemKind, content: string) => boolean;
  removeInboxItem: (id: string) => InboxItem | null;
  restoreInboxItem: (item: InboxItem) => boolean;
  addReminder: (input: AddReminderInput) => Reminder | null;
  updateReminder: (id: string, input: AddReminderInput) => boolean;
  toggleReminder: (id: string) => void;
  removeReminder: (id: string) => Reminder | null;
  restoreReminder: (reminder: Reminder) => boolean;
  updateProjectNextAction: (id: string, nextAction: string) => void;
  addProject: (input: ProjectInput) => Project | null;
  updateProject: (id: string, input: ProjectInput) => boolean;
  removeProject: (id: string) => Project | null;
  restoreProject: (project: Project) => boolean;
  updateProjectSection: (id: string, sectionId: string, status: ProjectSectionStatus) => boolean;
  addWardEncounter: (input: AddWardEncounterInput) => WardEncounter;
  importWardEncounters: (inputs: readonly AddWardEncounterInput[]) => { added: number; updated: number; skipped: number };
  updateWardEncounter: (id: string, input: AddWardEncounterInput) => boolean;
  removeWardEncounter: (id: string) => WardEncounter | null;
  restoreWardEncounter: (record: WardEncounter) => boolean;
  addCalendarEvent: (input: AddCalendarEventInput) => CalendarEvent;
  updateCalendarEvent: (id: string, input: AddCalendarEventInput) => boolean;
  updateCalendarStatus: (id: string, status: CalendarEventStatus) => boolean;
  removeCalendarEvent: (id: string) => CalendarEvent | null;
  restoreCalendarEvent: (event: CalendarEvent) => boolean;
  updateReadingRecord: (kind: ReadingKind, contentId: string, patch: ReadingRecordPatch) => boolean;
  savePersonalEntry: (input: PersonalEntryInput, id?: string) => PersonalKnowledgeEntry | null;
  removePersonalEntry: (id: string) => RemovedPersonalEntry | null;
  restorePersonalEntry: (removed: RemovedPersonalEntry) => boolean;
  importPersonalLibrary: (input: unknown) => PersonalLibraryImportResult;
  resetLocalData: () => boolean;
};

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

function createId(prefix: string) {
  const suffix = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${suffix}`;
}

function toIsoDateTime(value: Date) {
  return value.toISOString() as IsoDateTime;
}

function reminderDetails(input: AddReminderInput) {
  const title = input.title.trim();
  const rawDueAt = input.dueAt.trim();
  // datetime-local fields belong to the workbench's Shanghai calendar.
  const explicitDueAt = rawDueAt && (/(?:Z|[+-]\d{2}:\d{2})$/.test(rawDueAt) ? rawDueAt : `${rawDueAt}+08:00`);
  if (!title || (explicitDueAt && !isIsoDateTime(explicitDueAt))) return null;
  const dueAt = explicitDueAt ? toIsoDateTime(new Date(explicitDueAt)) : null;
  return { title, dueAt, location: input.location.trim() || null };
}

function projectDetails(input: ProjectInput) {
  const name = input.name.trim();
  const shortCode = input.shortCode.trim();
  const researchQuestion = input.researchQuestion.trim();
  const nextAction = input.nextAction.trim();
  const deadline = input.deadline.trim();
  if (!name || !shortCode || !researchQuestion || !nextAction ||
    !projectStatuses.includes(input.status) || (deadline && !isIsoDate(deadline))) return null;
  return {
    name,
    shortCode,
    researchQuestion,
    nextAction,
    status: input.status,
    targetJournal: input.targetJournal.trim() || null,
    deadline: (deadline || null) as IsoDate | null,
    blocker: input.blocker.trim() || null,
    note: input.note.trim() || null,
  };
}

function wardDetails(input: AddWardEncounterInput) {
  return {
    date: input.date as IsoDate,
    patientName: input.patientName.trim(),
    primaryDiagnosis: input.primaryDiagnosis.trim(),
    diagnosisCategory: input.diagnosisCategory,
    laterality: input.laterality,
    role: input.role,
    ...(input.roles ? { roles: [...input.roles] } : {}),
    ...(input.supervisingProfessor !== undefined ? { supervisingProfessor: input.supervisingProfessor.trim() || null } : {}),
    procedure: input.procedure.trim() || null,
    note: input.note.trim() || null,
  };
}

function calendarDetails(input: AddCalendarEventInput) {
  if (!input.title.trim() || !calendarEventTypes.includes(input.type) ||
    !isIsoDate(input.date) || (input.time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time))) return null;
  return {
    title: input.title.trim(),
    type: input.type,
    startsAt: `${input.date}T${input.time || "09:00"}:00+08:00` as IsoDateTime,
    allDay: !input.time,
    location: input.location.trim() || null,
    isDeadline: input.type === "deadline" || input.type === "revision-countdown",
  };
}

function wardAudit(action: LocalAuditEvent["action"], recordId: string): LocalAuditEvent {
  return { id: createId("audit"), action, recordId, occurredAt: toIsoDateTime(new Date()) };
}

function getInitialState(): PersistedState {
  return {
    version: 1,
    inboxItems: [],
    projects: [],
    reminders: [],
    wardEncounters: [],
    calendarEvents: [],
    readingRecords: [],
    personalEntries: [],
    auditEvents: [],
  };
}

const serverSnapshot = getInitialState();
let browserSnapshot: PersistedState | undefined;
let persistenceStatus: PersistenceStatus = "saved";
let hasUnsavedChanges = false;
let preserveUnreadSnapshot = false;
let storedSnapshotVersion: string | null | undefined;
// Invalidates in-flight acknowledgements after an explicit whole-store replacement.
let syncEpoch = 0;
const subscribers = new Set<() => void>();
const subscribeToHydration = () => () => undefined;

function getSnapshot() {
  if (browserSnapshot) return browserSnapshot;
  if (typeof window === "undefined") return serverSnapshot;

  preserveUnreadSnapshot = false;
  persistenceStatus = "saved";
  storedSnapshotVersion = undefined;
  try {
    const rawState = window.localStorage.getItem(storageKey);
    storedSnapshotVersion = rawState;
    if (rawState !== null) {
      const normalized = parseSnapshot(rawState);
      if (normalized) {
        browserSnapshot = normalized;
        return browserSnapshot;
      }
      preserveUnreadSnapshot = true;
    }
  } catch {
    preserveUnreadSnapshot = true;
  }

  if (preserveUnreadSnapshot) persistenceStatus = "recovery-needed";
  browserSnapshot = getInitialState();
  return browserSnapshot;
}

function getPersistenceStatus() {
  getSnapshot();
  return persistenceStatus;
}

function notifySubscribers() {
  subscribers.forEach((callback) => callback());
}

function matchesStoredVersion(raw: string | null) {
  // A detected conflict requires an explicit choice, even if storage changes again.
  if (persistenceStatus === "conflict") return false;
  if (raw === storedSnapshotVersion) return true;
  if (raw !== null && !parseSnapshot(raw)) {
    preserveUnreadSnapshot = true;
    persistenceStatus = "recovery-needed";
  } else {
    persistenceStatus = "conflict";
  }
  return false;
}

function handleStorage(event: StorageEvent) {
  if (event.key !== storageKey && event.key !== autoConnectPausedKey && event.key !== null) return;
  if (event.storageArea && event.storageArea !== window.localStorage) return;
  if (event.key === autoConnectPausedKey) {
    syncEpoch += 1;
    notifySubscribers();
    return;
  }
  // Another tab must not discard edits that this tab has been unable to save.
  if (hasUnsavedChanges) {
    if (!preserveUnreadSnapshot && persistenceStatus !== "conflict") {
      try {
        matchesStoredVersion(window.localStorage.getItem(storageKey));
      } catch {
        persistenceStatus = "memory-only";
      }
      notifySubscribers();
    }
    return;
  }
  browserSnapshot = undefined;
  syncEpoch += 1;
  getSnapshot();
  notifySubscribers();
}

function subscribe(callback: () => void) {
  if (subscribers.size === 0) window.addEventListener("storage", handleStorage);
  subscribers.add(callback);
  return () => {
    subscribers.delete(callback);
    if (subscribers.size === 0) window.removeEventListener("storage", handleStorage);
  };
}

function writeSnapshot(snapshot: PersistedState) {
  browserSnapshot = snapshot;
  hasUnsavedChanges = true;
  if (preserveUnreadSnapshot) {
    // Keep the original bytes available for recovery until an explicit reset.
    persistenceStatus = "recovery-needed";
    notifySubscribers();
    return;
  }
  if (persistenceStatus === "conflict") {
    notifySubscribers();
    return;
  }
  try {
    if (!matchesStoredVersion(window.localStorage.getItem(storageKey))) {
      notifySubscribers();
      return;
    }
    const serialized = JSON.stringify(snapshot);
    window.localStorage.setItem(storageKey, serialized);
    storedSnapshotVersion = serialized;
    persistenceStatus = "saved";
    hasUnsavedChanges = false;
  } catch {
    persistenceStatus = "memory-only";
  }
  notifySubscribers();
}

export function getStoredSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function getUnreadSnapshot(): string | null {
  getSnapshot();
  if (!preserveUnreadSnapshot || typeof window === "undefined") return null;
  return getStoredSnapshot();
}

function canAutoConnect(): boolean {
  if (typeof window === "undefined") return false;
  try {
    // A manual reset/import stays detached across reloads. An unreadable or
    // unexpected marker must never permit an automatic replacement or upload.
    return window.localStorage.getItem(autoConnectPausedKey) === null;
  } catch {
    return false;
  }
}

export function getSyncLocalState() {
  const snapshot = getSnapshot();
  return {
    snapshot,
    binding: snapshot.syncBinding ?? null,
    autoConnect: canAutoConnect(),
    epoch: syncEpoch,
    persistence: persistenceStatus === "saved" ? (hasUnsavedChanges ? "pending" as const : "saved" as const)
      : persistenceStatus === "conflict" ? "conflict" as const : "error" as const,
    ready: typeof window !== "undefined",
  };
}

export const subscribeSyncLocalState = subscribe;

function sameBinding(left: SyncBinding | null, right: SyncBinding | null) {
  return left === right || (left !== null && right !== null && left.serverId === right.serverId &&
    left.revision === right.revision && left.contentHash === right.contentHash && left.syncedAt === right.syncedAt);
}

function persistSyncSnapshot(snapshot: PersistedState): boolean {
  if (hasUnsavedChanges || preserveUnreadSnapshot || persistenceStatus !== "saved") return false;
  try {
    if (!matchesStoredVersion(window.localStorage.getItem(storageKey))) {
      notifySubscribers();
      return false;
    }
    const serialized = JSON.stringify(snapshot);
    const detached = parseSnapshot(serialized);
    if (!detached) return false;
    window.localStorage.setItem(storageKey, serialized);
    storedSnapshotVersion = serialized;
    browserSnapshot = detached;
    try {
      window.localStorage.removeItem(autoConnectPausedKey);
    } catch {
      // The binding is durable; retain the conservative pause if clearing fails.
    }
  } catch {
    return false;
  }
  notifySubscribers();
  return true;
}

export function commitSyncBinding(binding: SyncBinding, expected: { binding: SyncBinding | null; epoch: number }): boolean {
  const current = getSnapshot();
  if (!isSyncBinding(binding) || syncEpoch !== expected.epoch || !sameBinding(current.syncBinding ?? null, expected.binding)) return false;
  // An acknowledgement advances the base while preserving edits made during the request.
  return persistSyncSnapshot({ ...current, syncBinding: binding });
}

export function applyRemoteSyncSnapshot(snapshot: SyncPayload, binding: SyncBinding,
  expected: { snapshot: PersistedState; binding: SyncBinding | null; epoch: number }): boolean {
  const current = getSnapshot();
  if (!isSyncBinding(binding) || syncEpoch !== expected.epoch || current !== expected.snapshot ||
    !sameBinding(current.syncBinding ?? null, expected.binding)) return false;
  const candidate = normalizeStoredState({ ...toSyncPayload(snapshot), syncBinding: binding });
  return candidate !== null && persistSyncSnapshot(candidate);
}

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => serverSnapshot);
  const currentPersistenceStatus = useSyncExternalStore(
    subscribe,
    getPersistenceStatus,
    (): PersistenceStatus => "saved",
  );
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);

  const retryPersistence = useCallback(() => {
    if (preserveUnreadSnapshot) {
      // Re-read a repaired snapshot only while there are no new edits to lose.
      if (!hasUnsavedChanges) {
        browserSnapshot = undefined;
        getSnapshot();
        notifySubscribers();
      }
      return;
    }
    if (persistenceStatus === "memory-only") writeSnapshot(getSnapshot());
  }, []);

  const loadStoredSnapshot = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const restored = raw === null ? getInitialState() : parseSnapshot(raw);
      if (!restored) {
        preserveUnreadSnapshot = true;
        persistenceStatus = "recovery-needed";
        notifySubscribers();
        return false;
      }
      browserSnapshot = restored;
      syncEpoch += 1;
      storedSnapshotVersion = raw;
      preserveUnreadSnapshot = false;
      hasUnsavedChanges = false;
      persistenceStatus = "saved";
      notifySubscribers();
      return true;
    } catch {
      persistenceStatus = hasUnsavedChanges ? "memory-only" : "recovery-needed";
      notifySubscribers();
      return false;
    }
  }, []);

  const importSnapshot = useCallback((input: unknown) => {
    let restored: PersistedState;
    try {
      const candidate = normalizeStoredState(input);
      if (!candidate) return false;
      // Use a detached JSON value so later mutations of the caller's preview
      // cannot change this store without persistence or notification.
      const serialized = JSON.stringify({ ...candidate, syncBinding: undefined });
      const detached = parseSnapshot(serialized);
      if (!detached) return false;
      // Persist the pause first: a failed snapshot write may leave a pause, but
      // a successful import must never reconnect itself after a page reload.
      window.localStorage.setItem(autoConnectPausedKey, "true");
      window.localStorage.setItem(storageKey, serialized);
      storedSnapshotVersion = serialized;
      restored = detached;
    } catch {
      return false;
    }
    browserSnapshot = restored;
    syncEpoch += 1;
    preserveUnreadSnapshot = false;
    hasUnsavedChanges = false;
    persistenceStatus = "saved";
    notifySubscribers();
    return true;
  }, []);

  const importPersonalLibrary = useCallback((input: unknown): PersonalLibraryImportResult => {
    const knowledgePackage = normalizeKnowledgePackage(input);
    if (!knowledgePackage) return { ok: false, reason: "invalid" };
    const current = getSnapshot();
    if (preserveUnreadSnapshot) return { ok: false, reason: "recovery-needed" };
    if (persistenceStatus === "conflict") return { ok: false, reason: "conflict" };
    let stored: PersistedState | null;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (hasUnsavedChanges && !matchesStoredVersion(raw)) {
        notifySubscribers();
        return { ok: false, reason: preserveUnreadSnapshot ? "recovery-needed" : "conflict" };
      }
      stored = raw === null ? getInitialState() : parseSnapshot(raw);
    } catch {
      return { ok: false, reason: "storage" };
    }
    if (!stored) {
      preserveUnreadSnapshot = true;
      persistenceStatus = "recovery-needed";
      notifySubscribers();
      return { ok: false, reason: "recovery-needed" };
    }
    // Recalculate from storage only when there are no pending local edits.
    const latest = hasUnsavedChanges ? current : stored;
    const plan = planKnowledgeImport(latest.personalEntries, knowledgePackage);
    if (plan.added === 0) return { ok: true, added: 0, skipped: plan.skipped, addedIds: [] };
    const addedEntries = plan.rows.filter((row) => row.status === "new").map((row) => row.entry);
    const addedIds = new Set(addedEntries.map((entry) => entry.id));
    const addedReadings = knowledgePackage.readingRecords.filter((record) => addedIds.has(record.contentId));
    const existingReadingIds = new Set(latest.readingRecords.map((record) => record.id));
    const reservedReadingIds = new Set([...existingReadingIds, ...addedReadings.map((record) => record.id)]);
    const readings = addedReadings.map((record) => {
      if (!existingReadingIds.has(record.id)) return record;
      const base = `${record.kind}:${record.contentId}`;
      let id = base;
      let suffix = 1;
      while (reservedReadingIds.has(id)) id = `${base}:import-${suffix++}`;
      reservedReadingIds.add(id);
      return { ...record, id };
    });
    const merged: PersistedState = {
      ...latest,
      personalEntries: [...latest.personalEntries, ...addedEntries],
      readingRecords: [...latest.readingRecords, ...readings],
    };
    try {
      const serialized = JSON.stringify(merged);
      window.localStorage.setItem(storageKey, serialized);
      storedSnapshotVersion = serialized;
    } catch {
      return { ok: false, reason: "storage" };
    }
    browserSnapshot = merged;
    hasUnsavedChanges = false;
    persistenceStatus = "saved";
    notifySubscribers();
    return { ok: true, added: plan.added, skipped: plan.skipped, addedIds: [...addedIds] };
  }, []);

  const addInboxItem = useCallback((kind: InboxItemKind, content: string) => {
    if (!inboxItemKinds.includes(kind) || !content.trim()) throw new Error("请填写有效的收集内容。");
    const item: InboxItem = {
      id: createId("inbox"),
      kind,
      status: "unprocessed",
      content: content.trim(),
      capturedAt: toIsoDateTime(new Date()),
      sourceContext: "global-quick-capture",
      externalIdentifier: kind === "literature-id" ? content.trim() : null,
      filedToEntityId: null,
    };
    const current = getSnapshot();
    writeSnapshot({ ...current, inboxItems: [item, ...current.inboxItems] });
    return item;
  }, []);

  const updateInboxStatus = useCallback((id: string, status: InboxItemStatus) => {
    const current = getSnapshot();
    if (!inboxItemStatuses.includes(status) || !current.inboxItems.some((item) => item.id === id)) return;
    writeSnapshot({
      ...current,
      inboxItems: current.inboxItems.map((item) => (item.id === id ? { ...item, status } : item)),
    });
  }, []);

  const updateInboxItem = useCallback((id: string, kind: InboxItemKind, content: string) => {
    const current = getSnapshot();
    const item = current.inboxItems.find((record) => record.id === id);
    if (!item || !inboxItemKinds.includes(kind) || !content.trim()) return false;
    const updated: InboxItem = {
      ...item,
      kind,
      content: content.trim(),
      externalIdentifier: kind === "literature-id" ? content.trim() : null,
    };
    writeSnapshot({ ...current, inboxItems: current.inboxItems.map((record) => record.id === id ? updated : record) });
    return true;
  }, []);

  const removeInboxItem = useCallback((id: string) => {
    const current = getSnapshot();
    const removed = current.inboxItems.find((item) => item.id === id);
    if (!removed) return null;
    writeSnapshot({ ...current, inboxItems: current.inboxItems.filter((item) => item.id !== id) });
    return removed;
  }, []);

  const restoreInboxItem = useCallback((item: InboxItem) => {
    const current = getSnapshot();
    if (!isInboxItem(item) || current.inboxItems.some((record) => record.id === item.id)) return false;
    writeSnapshot({ ...current, inboxItems: [item, ...current.inboxItems] });
    return true;
  }, []);

  const addReminder = useCallback((input: AddReminderInput) => {
    const details = reminderDetails(input);
    if (!details) return null;

    const reminder: Reminder = {
      id: createId("reminder"),
      ...details,
      createdAt: toIsoDateTime(new Date()),
      completedAt: null,
    };
    const current = getSnapshot();
    writeSnapshot({ ...current, reminders: [reminder, ...current.reminders] });
    return reminder;
  }, []);

  const updateReminder = useCallback((id: string, input: AddReminderInput) => {
    const current = getSnapshot();
    const details = reminderDetails(input);
    if (!details || !current.reminders.some((item) => item.id === id)) return false;
    writeSnapshot({
      ...current,
      reminders: current.reminders.map((item) => item.id === id ? { ...item, ...details } : item),
    });
    return true;
  }, []);

  const toggleReminder = useCallback((id: string) => {
    const current = getSnapshot();
    const timestamp = toIsoDateTime(new Date());
    writeSnapshot({
      ...current,
      reminders: current.reminders.map((reminder) =>
        reminder.id === id
          ? { ...reminder, completedAt: reminder.completedAt === null ? timestamp : null }
          : reminder,
      ),
    });
  }, []);

  const removeReminder = useCallback((id: string) => {
    const current = getSnapshot();
    const removed = current.reminders.find((reminder) => reminder.id === id);
    if (!removed) return null;

    writeSnapshot({
      ...current,
      reminders: current.reminders.filter((reminder) => reminder.id !== id),
    });
    return removed;
  }, []);

  const restoreReminder = useCallback((reminder: Reminder) => {
    const current = getSnapshot();
    if (!isReminder(reminder) || current.reminders.some((item) => item.id === reminder.id)) return false;

    writeSnapshot({ ...current, reminders: [reminder, ...current.reminders] });
    return true;
  }, []);

  const updateProjectNextAction = useCallback((id: string, nextAction: string) => {
    const trimmedAction = nextAction.trim();
    if (!trimmedAction) return;
    const current = getSnapshot();
    writeSnapshot({
      ...current,
      projects: current.projects.map((project) =>
        project.id === id
          ? { ...project, nextAction: trimmedAction, lastActivityAt: toIsoDateTime(new Date()) }
          : project,
      ),
    });
  }, []);

  const addProject = useCallback((input: ProjectInput) => {
    const details = projectDetails(input);
    if (!details) return null;
    const id = createId("project");
    const sections: Project["sections"] = ["研究方案", "数据整理", "统计分析", "论文撰写", "投稿准备"].map((label, index) => ({
      id: `${id}-section-${index + 1}`, label, status: "not-started", note: null,
    }));
    const project: Project = {
      id,
      ...details,
      manuscriptId: null,
      reviewRound: null,
      repositoryAlias: null,
      folderAlias: null,
      lastActivityAt: toIsoDateTime(new Date()),
      risk: null,
      sections,
      progress: deriveProjectProgress(sections),
    };
    const current = getSnapshot();
    writeSnapshot({ ...current, projects: [project, ...current.projects] });
    return project;
  }, []);

  const updateProject = useCallback((id: string, input: ProjectInput) => {
    const details = projectDetails(input);
    const current = getSnapshot();
    if (!details || !current.projects.some((project) => project.id === id)) return false;
    writeSnapshot({
      ...current,
      projects: current.projects.map((project) => project.id === id ? {
        ...project, ...details, lastActivityAt: toIsoDateTime(new Date()),
      } : project),
    });
    return true;
  }, []);

  const removeProject = useCallback((id: string) => {
    const current = getSnapshot();
    const removed = current.projects.find((project) => project.id === id);
    if (!removed) return null;
    writeSnapshot({ ...current, projects: current.projects.filter((project) => project.id !== id) });
    return removed;
  }, []);

  const restoreProject = useCallback((project: Project) => {
    const current = getSnapshot();
    if (!isProject(project) || current.projects.some((item) => item.id === project.id)) return false;
    writeSnapshot({ ...current, projects: [{ ...project, progress: deriveProjectProgress(project.sections) }, ...current.projects] });
    return true;
  }, []);

  const updateProjectSection = useCallback((id: string, sectionId: string, status: ProjectSectionStatus) => {
    const current = getSnapshot();
    const project = current.projects.find((item) => item.id === id);
    if (!project || !projectSectionStatuses.includes(status) || !project.sections.some((section) => section.id === sectionId)) return false;
    const sections = project.sections.map((section) => section.id === sectionId ? { ...section, status } : section);
    const updated: Project = { ...project, sections, progress: deriveProjectProgress(sections), lastActivityAt: toIsoDateTime(new Date()) };
    writeSnapshot({ ...current, projects: current.projects.map((item) => item.id === id ? updated : item) });
    return true;
  }, []);

  const addWardEncounter = useCallback((input: AddWardEncounterInput) => {
    const timestamp = toIsoDateTime(new Date());
    const encounter: WardEncounter = {
      id: createId("ward"),
      ...wardDetails(input),
      synthetic: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    if (!isWardEncounter(encounter)) throw new Error("请检查病房记录的必填内容和日期。");
    const current = getSnapshot();
    writeSnapshot({
      ...current,
      wardEncounters: [encounter, ...current.wardEncounters],
      auditEvents: [wardAudit("ward.create", encounter.id), ...current.auditEvents],
    });
    return encounter;
  }, []);

  const importWardEncounters = useCallback((inputs: readonly AddWardEncounterInput[]) => {
    if (!inputs.length || inputs.length > 200 || persistenceStatus !== "saved") throw new Error("请先保存当前更改，或检查选中的记录。");
    const current = getSnapshot();
    const timestamp = toIsoDateTime(new Date());
    const candidates = inputs.map((input) => ({ id: createId("ward"), ...wardDetails(input), synthetic: false, createdAt: timestamp, updatedAt: timestamp }));
    if (!candidates.every(isWardEncounter)) throw new Error("请补全选中的患者资料。");
    const records = [...current.wardEncounters];
    const events: LocalAuditEvent[] = [];
    const key = (record: WardEncounter) => JSON.stringify([record.date, record.patientName.trim(), record.primaryDiagnosis.trim(), record.supervisingProfessor?.trim() || "", record.laterality]);
    let added = 0; let updated = 0; let skipped = 0;
    for (const candidate of candidates) {
      const index = records.findIndex((record) => key(record) === key(candidate));
      if (index < 0) {
        records.unshift(candidate); events.push(wardAudit("ward.create", candidate.id)); added += 1;
      } else {
        const previous = records[index]!;
        const combined = [...new Set([...getWardRoles(previous), ...getWardRoles(candidate)])];
        const roles = combined.every((role) => role === "primary-care" || role === "first-assistant")
          ? (["primary-care", "first-assistant"] as const).filter((role) => combined.includes(role)) : combined;
        if (roles.length === getWardRoles(previous).length) { skipped += 1; continue; }
        records[index] = { ...previous, role: roles[0]!, roles, updatedAt: timestamp };
        events.push(wardAudit("ward.update", previous.id)); updated += 1;
      }
    }
    if (events.length) writeSnapshot({ ...current, wardEncounters: records, auditEvents: [...events, ...current.auditEvents] });
    return { added, updated, skipped };
  }, []);

  const updateWardEncounter = useCallback((id: string, input: AddWardEncounterInput) => {
    const current = getSnapshot();
    const record = current.wardEncounters.find((item) => item.id === id);
    if (!record) return false;
    const updated: WardEncounter = { ...record, ...wardDetails(input), synthetic: false, updatedAt: toIsoDateTime(new Date()) };
    if (!isWardEncounter(updated)) return false;
    writeSnapshot({
      ...current,
      wardEncounters: current.wardEncounters.map((item) => item.id === id ? updated : item),
      auditEvents: [wardAudit("ward.update", id), ...current.auditEvents],
    });
    return true;
  }, []);

  const removeWardEncounter = useCallback((id: string) => {
    const current = getSnapshot();
    const removed = current.wardEncounters.find((item) => item.id === id);
    if (!removed) return null;
    writeSnapshot({
      ...current,
      wardEncounters: current.wardEncounters.filter((item) => item.id !== id),
      auditEvents: [wardAudit("ward.delete", id), ...current.auditEvents],
    });
    return removed;
  }, []);

  const restoreWardEncounter = useCallback((record: WardEncounter) => {
    const current = getSnapshot();
    if (!isWardEncounter(record) || current.wardEncounters.some((item) => item.id === record.id)) return false;
    writeSnapshot({
      ...current,
      wardEncounters: [record, ...current.wardEncounters],
      auditEvents: [wardAudit("ward.restore", record.id), ...current.auditEvents],
    });
    return true;
  }, []);

  const addCalendarEvent = useCallback((input: AddCalendarEventInput) => {
    const details = calendarDetails(input);
    if (!details) throw new Error("请检查日程标题、日期和时间。");
    const event: CalendarEvent = {
      id: createId("calendar"),
      ...details,
      status: "scheduled",
      endsAt: null,
      note: null,
      linkedEntityId: null,
      recurrence: null,
    };
    const current = getSnapshot();
    writeSnapshot({ ...current, calendarEvents: [...current.calendarEvents, event] });
    return event;
  }, []);

  const updateCalendarEvent = useCallback((id: string, input: AddCalendarEventInput) => {
    const current = getSnapshot();
    const event = current.calendarEvents.find((item) => item.id === id);
    const details = calendarDetails(input);
    if (!event || !details) return false;
    const unchangedTime = input.date === getLocalIsoDate(new Date(event.startsAt)) &&
      details.allDay === event.allDay && (event.allDay || input.time === formatClock(event.startsAt));
    // Title/location edits retain exact imported timestamps. Moving an event
    // preserves its duration, including an imported end time.
    const startsAt = unchangedTime ? event.startsAt : details.startsAt;
    const endsAt = unchangedTime || event.endsAt === null ? event.endsAt : toIsoDateTime(new Date(
      Date.parse(startsAt) + Date.parse(event.endsAt) - Date.parse(event.startsAt),
    ));
    const updated: CalendarEvent = { ...event, ...details, startsAt, endsAt };
    if (!isCalendarEvent(updated)) return false;
    writeSnapshot({ ...current, calendarEvents: current.calendarEvents.map((item) => item.id === id ? updated : item) });
    return true;
  }, []);

  const updateCalendarStatus = useCallback((id: string, status: CalendarEventStatus) => {
    const current = getSnapshot();
    if (!calendarEventStatuses.includes(status) || !current.calendarEvents.some((event) => event.id === id)) return false;
    writeSnapshot({ ...current, calendarEvents: current.calendarEvents.map((event) => event.id === id ? { ...event, status } : event) });
    return true;
  }, []);

  const removeCalendarEvent = useCallback((id: string) => {
    const current = getSnapshot();
    const removed = current.calendarEvents.find((event) => event.id === id);
    if (!removed) return null;
    writeSnapshot({ ...current, calendarEvents: current.calendarEvents.filter((event) => event.id !== id) });
    return removed;
  }, []);

  const restoreCalendarEvent = useCallback((event: CalendarEvent) => {
    const current = getSnapshot();
    if (!isCalendarEvent(event) || current.calendarEvents.some((item) => item.id === event.id)) return false;
    writeSnapshot({ ...current, calendarEvents: [...current.calendarEvents, event] });
    return true;
  }, []);

  const updateReadingRecord = useCallback((kind: ReadingKind, contentId: string, patch: ReadingRecordPatch) => {
    const current = getSnapshot();
    if (!isReadingContent(kind, contentId, current.personalEntries) || patch === null || typeof patch !== "object" || Array.isArray(patch)) return false;
    const keys = Object.keys(patch);
    if (keys.length === 0 || keys.some((key) => !["status", "bookmarked", "note", "quizAnswers", "contentTitle"].includes(key))) return false;
    const previous = current.readingRecords.find((record) => record.kind === kind && record.contentId === contentId);
    const baseId = `${kind}:${contentId}`;
    let recordId = previous?.id ?? baseId;
    if (!previous) {
      // Imported records may already use another content item's default ID.
      const reservedIds = new Set(current.readingRecords.map((record) => record.id));
      let suffix = 1;
      while (reservedIds.has(recordId)) recordId = `${baseId}:local-${suffix++}`;
    }
    const timestamp = toIsoDateTime(new Date());
    const status = "status" in patch ? patch.status : previous?.status ?? "queued";
    const record = {
      id: recordId,
      kind,
      contentId,
      ...("contentTitle" in patch
        ? { contentTitle: typeof patch.contentTitle === "string" ? patch.contentTitle.trim() : patch.contentTitle }
        : previous?.contentTitle !== undefined ? { contentTitle: previous.contentTitle } : {}),
      status,
      bookmarked: "bookmarked" in patch ? patch.bookmarked : previous?.bookmarked ?? false,
      note: "note" in patch ? (typeof patch.note === "string" ? patch.note.trim() || null : patch.note) : previous?.note ?? null,
      startedAt: previous?.startedAt ?? (status === "queued" ? null : timestamp),
      completedAt: status === "completed" ? previous?.completedAt ?? timestamp : null,
      updatedAt: timestamp,
      quizAnswers: "quizAnswers" in patch ? patch.quizAnswers : previous?.quizAnswers ?? {},
    };
    if (!isReadingRecord(record, current.personalEntries)) return false;
    // Detach submitted answers so UI draft edits cannot mutate persisted state.
    const updated: ReadingRecord = { ...record, quizAnswers: { ...record.quizAnswers } };
    writeSnapshot({
      ...current,
      readingRecords: previous
        ? current.readingRecords.map((item) => item.id === previous.id ? updated : item)
        : [...current.readingRecords, updated],
    });
    return true;
  }, []);

  const savePersonalEntry = useCallback((input: PersonalEntryInput, id?: string) => {
    if (input === null || typeof input !== "object" || Array.isArray(input)) return null;
    const current = getSnapshot();
    const previous = id === undefined ? undefined : current.personalEntries.find((entry) => entry.id === id);
    if (id !== undefined && (!previous || previous.kind !== input.kind)) return null;
    const timestamp = toIsoDateTime(new Date());
    const trimOptional = (value: string | null) => typeof value === "string" ? value.trim() || null : value;
    const entry = {
      id: previous?.id ?? createId("personal"),
      kind: input.kind,
      title: typeof input.title === "string" ? input.title.trim() : input.title,
      englishTitle: trimOptional(input.englishTitle),
      specialty: input.specialty,
      body: typeof input.body === "string" ? input.body.trim() : input.body,
      sourceTitle: typeof input.sourceTitle === "string" ? input.sourceTitle.trim() : input.sourceTitle,
      sourceUrl: trimOptional(input.sourceUrl),
      sourceDate: input.sourceDate,
      accessedAt: input.accessedAt,
      doi: trimOptional(input.doi),
      pmid: trimOptional(input.pmid),
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    if (!isPersonalKnowledgeEntry(entry) || (!previous && current.personalEntries.some((item) => item.id === entry.id))) return null;
    writeSnapshot({
      ...current,
      personalEntries: previous ? current.personalEntries.map((item) => item.id === previous.id ? entry : item) : [...current.personalEntries, entry],
    });
    return { ...entry };
  }, []);

  const removePersonalEntry = useCallback((id: string): RemovedPersonalEntry | null => {
    const current = getSnapshot();
    const entry = current.personalEntries.find((item) => item.id === id);
    if (!entry) return null;
    const reading = current.readingRecords.find((record) => record.kind === entry.kind && record.contentId === id) ?? null;
    writeSnapshot({
      ...current,
      personalEntries: current.personalEntries.filter((item) => item.id !== id),
      readingRecords: current.readingRecords.filter((record) => record !== reading),
    });
    return { entry: { ...entry }, reading: reading ? { ...reading, quizAnswers: { ...reading.quizAnswers } } : null };
  }, []);

  const restorePersonalEntry = useCallback((removed: RemovedPersonalEntry) => {
    if (removed === null || typeof removed !== "object" || !isPersonalKnowledgeEntry(removed.entry)) return false;
    const current = getSnapshot();
    const { entry, reading } = removed;
    if (current.personalEntries.some((item) => item.id === entry.id) ||
      (reading !== null && (!isReadingRecord(reading, [entry]) || reading.contentId !== entry.id || reading.kind !== entry.kind ||
        current.readingRecords.some((item) => item.id === reading.id || (item.kind === reading.kind && item.contentId === reading.contentId))))) return false;
    writeSnapshot({
      ...current,
      personalEntries: [...current.personalEntries, { ...entry }],
      readingRecords: reading ? [...current.readingRecords, { ...reading, quizAnswers: { ...reading.quizAnswers } }] : current.readingRecords,
    });
    return true;
  }, []);

  const resetLocalData = useCallback(() => {
    try {
      window.localStorage.setItem(autoConnectPausedKey, "true");
      window.localStorage.removeItem(storageKey);
    } catch {
      // A failed destructive action must retain both the current page and its
      // recovery/conflict state, including edits that exist only in memory.
      return false;
    }
    browserSnapshot = getInitialState();
    syncEpoch += 1;
    preserveUnreadSnapshot = false;
    storedSnapshotVersion = null;
    persistenceStatus = "saved";
    hasUnsavedChanges = false;
    notifySubscribers();
    return true;
  }, []);

  const value = useMemo<WorkbenchContextValue>(
    () => ({
      hydrated,
      persistenceStatus: currentPersistenceStatus,
      retryPersistence,
      loadStoredSnapshot,
      importSnapshot,
      importPersonalLibrary,
      getUnreadSnapshot,
      inboxItems: snapshot.inboxItems,
      projects: snapshot.projects,
      reminders: snapshot.reminders,
      wardEncounters: snapshot.wardEncounters,
      calendarEvents: snapshot.calendarEvents,
      readingRecords: snapshot.readingRecords,
      personalEntries: snapshot.personalEntries,
      auditEvents: snapshot.auditEvents,
      addInboxItem,
      updateInboxItem,
      restoreInboxItem,
      addReminder,
      updateReminder,
      removeReminder,
      restoreReminder,
      toggleReminder,
      updateInboxStatus,
      removeInboxItem,
      updateProjectNextAction,
      addProject,
      updateProject,
      removeProject,
      restoreProject,
      updateProjectSection,
      addWardEncounter,
      importWardEncounters,
      updateWardEncounter,
      removeWardEncounter,
      restoreWardEncounter,
      addCalendarEvent,
      updateCalendarEvent,
      updateCalendarStatus,
      removeCalendarEvent,
      restoreCalendarEvent,
      updateReadingRecord,
      savePersonalEntry,
      removePersonalEntry,
      restorePersonalEntry,
      resetLocalData,
    }),
    [
      addCalendarEvent,
      addInboxItem,
      addProject,
      addReminder,
      addWardEncounter,
      importWardEncounters,
      currentPersistenceStatus,
      hydrated,
      loadStoredSnapshot,
      importSnapshot,
      importPersonalLibrary,
      removeCalendarEvent,
      removeInboxItem,
      removePersonalEntry,
      removeProject,
      removeReminder,
      removeWardEncounter,
      resetLocalData,
      restoreCalendarEvent,
      restoreInboxItem,
      restorePersonalEntry,
      restoreProject,
      restoreReminder,
      restoreWardEncounter,
      retryPersistence,
      savePersonalEntry,
      snapshot,
      toggleReminder,
      updateCalendarEvent,
      updateCalendarStatus,
      updateInboxItem,
      updateProject,
      updateProjectNextAction,
      updateProjectSection,
      updateReadingRecord,
      updateReminder,
      updateWardEncounter,
      updateInboxStatus,
    ],
  );

  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
}

export function useWorkbench() {
  const context = useContext(WorkbenchContext);
  if (!context) throw new Error("useWorkbench must be used inside WorkbenchProvider");
  return context;
}

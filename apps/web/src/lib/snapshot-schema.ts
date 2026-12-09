import {
  calendarEventStatuses,
  calendarEventTypes,
  caseReports,
  diseaseLessons,
  inboxItemKinds,
  inboxItemStatuses,
  isDailyLearningId,
  ophthalmologySpecialties,
  projectSectionStatuses,
  projectStatuses,
  wardDiagnosisCategories,
  wardRoles,
  type CalendarEvent,
  type InboxItem,
  type IsoDate,
  type IsoDateTime,
  type PersonalKnowledgeEntry,
  type Project,
  type ReadingKind,
  type ReadingRecord,
  type Reminder,
  type WardEncounter,
} from "@ophth-workbench/shared";
import type { SyncBinding } from "./sync-contract";

export type LocalAuditEvent = {
  id: string;
  action: "ward.create" | "ward.update" | "ward.delete" | "ward.restore";
  recordId: string;
  occurredAt: IsoDateTime;
};

export type PersistedState = {
  version: 1;
  syncBinding?: SyncBinding;
  inboxItems: InboxItem[];
  projects: Project[];
  reminders: Reminder[];
  wardEncounters: WardEncounter[];
  calendarEvents: CalendarEvent[];
  readingRecords: ReadingRecord[];
  personalEntries: PersonalKnowledgeEntry[];
  auditEvents: LocalAuditEvent[];
};

export type LegacyWardEncounter = Omit<WardEncounter, "patientName"> & {
  patientAlias: string;
};

export type LegacyReminder = Omit<Reminder, "dueAt" | "location"> & {
  dueAt?: IsoDateTime | null;
  location?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonemptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isEnum<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.includes(value as T);
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isIsoDateTime(value: unknown): value is IsoDateTime {
  if (typeof value !== "string" || !isIsoDate(value.slice(0, 10))) return false;
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function isNullableDateTime(value: unknown) {
  return value === null || isIsoDateTime(value);
}

function isNaturalNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isUniqueCollection<T extends { readonly id: string }>(
  value: unknown,
  validator: (record: unknown) => record is T,
): value is T[] {
  if (!Array.isArray(value) || !value.every(validator)) return false;
  return new Set(value.map((item: T) => item.id)).size === value.length;
}

export function isInboxItem(value: unknown): value is InboxItem {
  return isRecord(value) && isNonemptyString(value.id) &&
    isEnum(value.kind, inboxItemKinds) && isEnum(value.status, inboxItemStatuses) &&
    isNonemptyString(value.content) && isIsoDateTime(value.capturedAt) &&
    isNullableString(value.sourceContext) && isNullableString(value.externalIdentifier) &&
    isNullableString(value.filedToEntityId);
}

export function isReminder(value: unknown): value is Reminder {
  return isRecord(value) && isNonemptyString(value.id) && isNonemptyString(value.title) &&
    isIsoDateTime(value.createdAt) && isNullableDateTime(value.dueAt) &&
    isNullableString(value.location) && isNullableDateTime(value.completedAt);
}

function isLegacyReminder(value: unknown): value is LegacyReminder {
  return isRecord(value) && isReminder({ ...value, dueAt: value.dueAt ?? null, location: value.location ?? null });
}

export function isWardEncounter(value: unknown): value is WardEncounter {
  return isRecord(value) && isNonemptyString(value.id) && isIsoDate(value.date) &&
    isNonemptyString(value.patientName) && typeof value.synthetic === "boolean" &&
    isNonemptyString(value.primaryDiagnosis) && isEnum(value.diagnosisCategory, wardDiagnosisCategories) &&
    (value.laterality === null || isEnum(value.laterality, ["OD", "OS", "OU"])) &&
    isEnum(value.role, wardRoles) &&
    (value.supervisingProfessor === undefined || (isNullableString(value.supervisingProfessor) && (value.supervisingProfessor === null || value.supervisingProfessor.length <= 100))) &&
    (value.roles === undefined || (Array.isArray(value.roles) && value.roles.length > 0 && value.roles.length <= wardRoles.length && value.roles[0] === value.role && new Set(value.roles).size === value.roles.length && value.roles.every((role) => isEnum(role, wardRoles)))) &&
    isNullableString(value.procedure) && isNullableString(value.note) &&
    isIsoDateTime(value.createdAt) && isIsoDateTime(value.updatedAt);
}

function isLegacyWardEncounter(value: unknown): value is WardEncounter | LegacyWardEncounter {
  if (!isRecord(value)) return false;
  return isWardEncounter("patientName" in value ? value : { ...value, patientName: value.patientAlias });
}

export function isCalendarEvent(value: unknown): value is CalendarEvent {
  return isRecord(value) && isNonemptyString(value.id) && isNonemptyString(value.title) &&
    isEnum(value.type, calendarEventTypes) && isEnum(value.status, calendarEventStatuses) &&
    isIsoDateTime(value.startsAt) && isNullableDateTime(value.endsAt) &&
    (value.endsAt === null || Date.parse(value.endsAt as string) >= Date.parse(value.startsAt)) &&
    typeof value.allDay === "boolean" && isNullableString(value.location) &&
    isNullableString(value.note) && isNullableString(value.linkedEntityId) &&
    isNullableString(value.recurrence) && typeof value.isDeadline === "boolean";
}

function isProjectSection(value: unknown): value is Project["sections"][number] {
  return isRecord(value) && isNonemptyString(value.id) && isNonemptyString(value.label) &&
    isEnum(value.status, projectSectionStatuses) && isNullableString(value.note);
}

export function isProject(value: unknown): value is Project {
  if (!isRecord(value) || !isRecord(value.progress)) return false;
  const progress = value.progress;
  return isNonemptyString(value.id) && isNonemptyString(value.name) &&
    isNonemptyString(value.shortCode) && isNonemptyString(value.researchQuestion) &&
    isEnum(value.status, projectStatuses) && isNonemptyString(value.nextAction) &&
    isNullableString(value.targetJournal) && isNullableString(value.manuscriptId) &&
    (value.reviewRound === null || isNaturalNumber(value.reviewRound)) &&
    (value.deadline === null || isIsoDate(value.deadline)) &&
    isNullableString(value.repositoryAlias) && isNullableString(value.folderAlias) &&
    isIsoDateTime(value.lastActivityAt) && isNullableString(value.risk) &&
    isNullableString(value.blocker) && isNullableString(value.note) &&
    isUniqueCollection(value.sections, isProjectSection) &&
    isNaturalNumber(progress.completedItems) && isNaturalNumber(progress.totalItems) &&
    isNaturalNumber(progress.blockedItems) && progress.completedItems + progress.blockedItems <= progress.totalItems;
}

export function isSourceUrl(value: unknown): value is string {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value) ||
    Array.from(value).some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function isPersonalKnowledgeEntry(value: unknown): value is PersonalKnowledgeEntry {
  return isRecord(value) && isNonemptyString(value.id) &&
    !/^(?:daily-case|daily-lesson)-/.test(value.id) &&
    !caseReports.some((report) => report.id === value.id) &&
    !diseaseLessons.some((lesson) => lesson.id === value.id) &&
    isEnum(value.kind, ["case", "lesson"]) && isNonemptyString(value.title) &&
    isNullableString(value.englishTitle) && isEnum(value.specialty, ophthalmologySpecialties) &&
    isNonemptyString(value.body) && isNonemptyString(value.sourceTitle) &&
    (value.sourceUrl === null || isSourceUrl(value.sourceUrl)) &&
    (value.sourceDate === null || isIsoDate(value.sourceDate)) && isIsoDate(value.accessedAt) &&
    isNullableString(value.doi) && isNullableString(value.pmid) &&
    isIsoDateTime(value.createdAt) && isIsoDateTime(value.updatedAt) &&
    Date.parse(value.createdAt) <= Date.parse(value.updatedAt);
}

export function isReadingContent(kind: unknown, contentId: unknown, personalEntries: readonly PersonalKnowledgeEntry[] = []): kind is ReadingKind {
  return isNonemptyString(contentId) && (
    ((kind === "case" || kind === "lesson") && isDailyLearningId(contentId, kind)) ||
    (kind === "case" && caseReports.some((report) => report.id === contentId)) ||
    (kind === "lesson" && diseaseLessons.some((lesson) => lesson.id === contentId)) ||
    personalEntries.some((entry) => entry.kind === kind && entry.id === contentId)
  );
}

export function isReadingQuizAnswers(kind: ReadingKind, contentId: string, value: unknown, personalEntries: readonly PersonalKnowledgeEntry[] = []): value is Record<string, number> {
  if (!isReadingContent(kind, contentId, personalEntries) || !isRecord(value)) return false;
  if (kind === "case" || personalEntries.some((entry) => entry.kind === kind && entry.id === contentId)) return Object.keys(value).length === 0;
  if (isDailyLearningId(contentId, "lesson")) {
    const questionIds = new Set(Array.from({ length: 5 }, (_, index) => `${contentId}:q${index + 1}`));
    return Object.entries(value).every(([questionId, choice]) => questionIds.has(questionId) && isNaturalNumber(choice) && choice < 4);
  }
  const lesson = diseaseLessons.find((item) => item.id === contentId);
  return !!lesson && Object.entries(value).every(([questionId, choice]) => {
    const question = lesson.quiz.find((item) => item.id === questionId);
    return !!question && isNaturalNumber(choice) && choice < question.choices.length;
  });
}

export function isReadingRecord(value: unknown, personalEntries: readonly PersonalKnowledgeEntry[] = []): value is ReadingRecord {
  if (!isRecord(value) || !isNonemptyString(value.id) || !isNonemptyString(value.contentId) ||
    ("contentTitle" in value && (!isNonemptyString(value.contentTitle) || value.contentTitle.length > 300)) ||
    !isReadingContent(value.kind, value.contentId, personalEntries) ||
    !isEnum(value.status, ["queued", "in-progress", "completed"]) ||
    typeof value.bookmarked !== "boolean" || !isNullableString(value.note) ||
    !isNullableDateTime(value.startedAt) || !isNullableDateTime(value.completedAt) ||
    !isIsoDateTime(value.updatedAt) || !isReadingQuizAnswers(value.kind, value.contentId, value.quizAnswers, personalEntries)) return false;

  if (value.status !== "queued" && value.startedAt === null) return false;
  if ((value.status === "completed") !== (value.completedAt !== null)) return false;
  const startedAt = value.startedAt === null ? null : Date.parse(value.startedAt as string);
  const completedAt = value.completedAt === null ? null : Date.parse(value.completedAt as string);
  const updatedAt = Date.parse(value.updatedAt);
  return (startedAt === null || startedAt <= updatedAt) &&
    (completedAt === null || (startedAt !== null && startedAt <= completedAt && completedAt <= updatedAt));
}

function isAuditEvent(value: unknown): value is LocalAuditEvent {
  return isRecord(value) && Object.keys(value).length === 4 &&
    isNonemptyString(value.id) && isNonemptyString(value.recordId) &&
    isEnum(value.action, ["ward.create", "ward.update", "ward.delete", "ward.restore"]) &&
    isIsoDateTime(value.occurredAt);
}

export function normalizeWardEncounter(encounter: WardEncounter | LegacyWardEncounter): WardEncounter {
  if ("patientName" in encounter) return encounter;
  const { patientAlias, ...rest } = encounter;
  return { ...rest, patientName: patientAlias };
}

export function normalizeReminder(reminder: LegacyReminder): Reminder {
  return {
    ...reminder,
    dueAt: isIsoDateTime(reminder.dueAt) ? reminder.dueAt : null,
    location: typeof reminder.location === "string" ? reminder.location.trim() || null : null,
  };
}

export function deriveProjectProgress(sections: Project["sections"]): Project["progress"] {
  return {
    completedItems: sections.filter((section) => section.status === "final").length,
    totalItems: sections.length,
    blockedItems: sections.filter((section) => section.status === "blocked").length,
  };
}

export function normalizeStoredState(value: unknown): PersistedState | null {
  if (!isRecord(value) || value.version !== 1) return null;
  if (value.syncBinding !== undefined && !isSyncBinding(value.syncBinding)) return null;
  const projects = value.projects === undefined ? [] : value.projects;
  const reminders = value.reminders === undefined ? [] : value.reminders;
  const personalEntries = value.personalEntries === undefined ? [] : value.personalEntries;
  const readingRecords = value.readingRecords === undefined ? [] : value.readingRecords;
  const auditEvents = value.auditEvents === undefined ? [] : value.auditEvents;
  if (!isUniqueCollection(personalEntries, isPersonalKnowledgeEntry)) return null;
  if (!isUniqueCollection(value.inboxItems, isInboxItem) ||
    !isUniqueCollection(projects, isProject) || !isUniqueCollection(reminders, isLegacyReminder) ||
    !isUniqueCollection(value.wardEncounters, isLegacyWardEncounter) ||
    !isUniqueCollection(value.calendarEvents, isCalendarEvent) ||
    !isUniqueCollection(readingRecords, (record): record is ReadingRecord => isReadingRecord(record, personalEntries)) ||
    new Set(readingRecords.map((record) => `${record.kind}:${record.contentId}`)).size !== readingRecords.length ||
    !isUniqueCollection(auditEvents, isAuditEvent)) return null;

  // Preserve record metadata while normalizing only known legacy fields.
  return {
    ...value,
    version: 1,
    inboxItems: value.inboxItems,
    projects: projects.map((project) => ({
      ...project,
      progress: { ...project.progress, ...deriveProjectProgress(project.sections) },
    })),
    reminders: reminders.map(normalizeReminder),
    wardEncounters: value.wardEncounters.map(normalizeWardEncounter),
    calendarEvents: value.calendarEvents,
    readingRecords,
    personalEntries,
    auditEvents,
  };
}

export function isSyncBinding(value: unknown): value is SyncBinding {
  return isRecord(value) && typeof value.serverId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.serverId) &&
    isNaturalNumber(value.revision) && value.revision > 0 &&
    typeof value.contentHash === "string" && /^[0-9a-f]{64}$/.test(value.contentHash) &&
    isIsoDateTime(value.syncedAt);
}

export function parseSnapshot(text: string): PersistedState | null {
  try {
    return normalizeStoredState(JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

import type { IsoDateTime, PersonalKnowledgeEntry, ReadingRecord } from "@ophth-workbench/shared";

import { isIsoDateTime, isPersonalKnowledgeEntry, isReadingRecord } from "@/lib/snapshot-schema";

export const KNOWLEDGE_PACKAGE_MAX_BYTES = 10 * 1024 * 1024;

export type KnowledgePackage = {
  format: "ophth-personal-library";
  version: 1;
  exportedAt: IsoDateTime;
  personalEntries: PersonalKnowledgeEntry[];
  readingRecords: ReadingRecord[];
};

export type KnowledgeImportPlan = {
  rows: Array<{ entry: PersonalKnowledgeEntry; status: "new" | "existing" | "conflict" }>;
  added: number;
  existing: number;
  conflicts: number;
  skipped: number;
};

// This separate format deliberately copies only personal-library fields.
// Full workbench snapshots may carry other domains or extension metadata.
function copyEntry(entry: PersonalKnowledgeEntry): PersonalKnowledgeEntry {
  return {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    englishTitle: entry.englishTitle,
    specialty: entry.specialty,
    body: entry.body,
    sourceTitle: entry.sourceTitle,
    sourceUrl: entry.sourceUrl,
    sourceDate: entry.sourceDate,
    accessedAt: entry.accessedAt,
    doi: entry.doi,
    pmid: entry.pmid,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

function copyReading(record: ReadingRecord): ReadingRecord {
  return {
    id: record.id,
    kind: record.kind,
    contentId: record.contentId,
    status: record.status,
    bookmarked: record.bookmarked,
    note: record.note,
    startedAt: record.startedAt,
    completedAt: record.completedAt,
    updatedAt: record.updatedAt,
    quizAnswers: {},
  };
}

function serializedBytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

export function createKnowledgePackage(
  entries: readonly PersonalKnowledgeEntry[],
  readingRecords: readonly ReadingRecord[],
  includeReading = true,
): KnowledgePackage {
  return {
    format: "ophth-personal-library",
    version: 1,
    exportedAt: new Date().toISOString() as IsoDateTime,
    personalEntries: entries.map(copyEntry),
    readingRecords: includeReading ? readingRecords.filter((record) =>
      entries.some((entry) => entry.id === record.contentId && entry.kind === record.kind),
    ).map(copyReading) : [],
  };
}

export function normalizeKnowledgePackage(input: unknown): KnowledgePackage | null {
  try {
    if (input === null || typeof input !== "object" || Array.isArray(input)) return null;
    const value = input as Record<string, unknown>;
    if (serializedBytes(value) > KNOWLEDGE_PACKAGE_MAX_BYTES) return null;
    if (value.format !== "ophth-personal-library" || value.version !== 1 || !isIsoDateTime(value.exportedAt) ||
      !Array.isArray(value.personalEntries) || !value.personalEntries.every(isPersonalKnowledgeEntry) ||
      !Array.isArray(value.readingRecords)) return null;
    const entries: PersonalKnowledgeEntry[] = value.personalEntries;
    if (new Set(entries.map((entry) => entry.id)).size !== entries.length) return null;
    const readings: ReadingRecord[] = [];
    for (const record of value.readingRecords) {
      if (!isReadingRecord(record, entries) || !entries.some((entry) => entry.id === record.contentId && entry.kind === record.kind)) return null;
      readings.push(copyReading(record));
    }
    if (new Set(readings.map((record) => record.id)).size !== readings.length ||
      new Set(readings.map((record) => `${record.kind}:${record.contentId}`)).size !== readings.length) return null;
    const normalized: KnowledgePackage = {
      format: "ophth-personal-library",
      version: 1,
      exportedAt: value.exportedAt,
      personalEntries: entries.map(copyEntry),
      readingRecords: readings,
    };
    return serializedBytes(normalized) <= KNOWLEDGE_PACKAGE_MAX_BYTES ? normalized : null;
  } catch {
    return null;
  }
}

export function parseKnowledgePackage(raw: string): KnowledgePackage | null {
  try {
    if (new TextEncoder().encode(raw).byteLength > KNOWLEDGE_PACKAGE_MAX_BYTES) return null;
    return normalizeKnowledgePackage(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function planKnowledgeImport(existingEntries: readonly PersonalKnowledgeEntry[], knowledgePackage: KnowledgePackage): KnowledgeImportPlan {
  const current = new Map(existingEntries.map((entry) => [entry.id, entry]));
  const rows: KnowledgeImportPlan["rows"] = knowledgePackage.personalEntries.map((entry) => {
    const existing = current.get(entry.id);
    const status = !existing ? "new"
      : JSON.stringify(copyEntry(existing)) === JSON.stringify(copyEntry(entry)) ? "existing" : "conflict";
    return { entry, status };
  });
  const existing = rows.filter((row) => row.status === "existing").length;
  const conflicts = rows.filter((row) => row.status === "conflict").length;
  return { rows, added: rows.length - existing - conflicts, existing, conflicts, skipped: existing + conflicts };
}

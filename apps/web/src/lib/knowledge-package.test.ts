import { caseReports, type PersonalKnowledgeEntry, type ReadingRecord } from "@ophth-workbench/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createKnowledgePackage,
  KNOWLEDGE_PACKAGE_MAX_BYTES,
  normalizeKnowledgePackage,
  parseKnowledgePackage,
  planKnowledgeImport,
} from "@/lib/knowledge-package";

const timestamp = "2026-09-12T08:00:00.000Z";
const entry: PersonalKnowledgeEntry = {
  id: "personal-synthetic-package-1", kind: "lesson", title: "合成材料包学习内容", englishTitle: null,
  specialty: "retina", body: "合成学习正文", sourceTitle: "合成来源", sourceUrl: "https://example.org/synthetic-source",
  sourceDate: null, accessedAt: "2026-09-12", doi: null, pmid: null, createdAt: timestamp, updatedAt: timestamp,
};
const reading: ReadingRecord = {
  id: "reading-synthetic-package-1", kind: entry.kind, contentId: entry.id, status: "completed", bookmarked: true,
  note: "合成个人笔记", startedAt: timestamp, completedAt: timestamp, updatedAt: timestamp, quizAnswers: {},
};

afterEach(() => vi.useRealTimers());

describe("personal knowledge package format", () => {
  it("exports only whitelisted personal fields and related reading records", () => {
    vi.useFakeTimers();
    vi.setSystemTime(timestamp);
    const unsafeEntry = { ...entry, wardEncounters: [{ patientName: "模拟患者 PACKAGE-EXCLUDE" }], secret: "SYNTHETIC-EXCLUDE-ENTRY" };
    const unsafeReading = { ...reading, rawClinicalNote: "SYNTHETIC-EXCLUDE-READING" };
    const builtinReading = { ...reading, id: "builtin-reading", kind: "case" as const, contentId: caseReports[0]!.id, note: "SYNTHETIC-EXCLUDE-BUILTIN" };
    const result = createKnowledgePackage([unsafeEntry], [unsafeReading, builtinReading]);
    expect(result).toEqual({ format: "ophth-personal-library", version: 1, exportedAt: timestamp, personalEntries: [entry], readingRecords: [reading] });
    expect(JSON.stringify(result)).not.toContain("EXCLUDE");
    expect(Object.keys(result)).toEqual(["format", "version", "exportedAt", "personalEntries", "readingRecords"]);
    expect(createKnowledgePackage([entry], [reading], false).readingRecords).toEqual([]);
    expect(createKnowledgePackage([], [reading]).readingRecords).toEqual([]);
    expect(result.personalEntries[0]).not.toBe(unsafeEntry);
    expect(result.readingRecords[0]?.quizAnswers).not.toBe(unsafeReading.quizAnswers);
  });

  it("normalizes and detaches known fields without importing unknown domain payloads", () => {
    const original = createKnowledgePackage([entry], [reading]);
    const normalized = normalizeKnowledgePackage({
      ...original,
      wardEncounters: [{ patientName: "模拟患者 PACKAGE-EXCLUDE" }],
      personalEntries: [{ ...entry, arbitraryMetadata: "SYNTHETIC-EXCLUDE" }],
      readingRecords: [{ ...reading, arbitraryMetadata: "SYNTHETIC-EXCLUDE" }],
    });
    expect(normalized).toEqual(original);
    expect(parseKnowledgePackage(JSON.stringify(original))).toEqual(original);
    expect(normalized?.personalEntries[0]).not.toBe(entry);
    expect(normalized?.readingRecords[0]).not.toBe(reading);
    expect(JSON.stringify(normalized)).not.toContain("EXCLUDE");
  });

  it("rejects malformed formats, required fields, duplicate IDs and invalid entry metadata", () => {
    const original = createKnowledgePackage([entry], [reading]);
    const cases = [
      null, [], {}, { ...original, format: "workbench-snapshot" }, { ...original, version: 2 },
      { ...original, exportedAt: "2026-02-30T08:00:00Z" }, { ...original, personalEntries: null },
      { ...original, readingRecords: undefined }, { ...original, personalEntries: [entry, entry] },
      { ...original, personalEntries: [{ ...entry, sourceUrl: "https://user:password@example.org" }] },
      { ...original, personalEntries: [{ ...entry, body: " " }] },
      { ...original, personalEntries: [{ ...entry, id: caseReports[0]!.id }] },
      { ...original, readingRecords: [reading, reading] },
      { ...original, readingRecords: [reading, { ...reading, id: "other-reading-id" }] },
      { ...original, readingRecords: [{ ...reading, status: "completed", completedAt: null }] },
    ];
    for (const value of cases) expect(normalizeKnowledgePackage(value)).toBeNull();
    for (const raw of ["{broken", "null", "[]"]) expect(parseKnowledgePackage(raw)).toBeNull();
  });

  it("only accepts reading references to personal entries included in the same package", () => {
    const original = createKnowledgePackage([entry], []);
    for (const changed of [
      { ...reading, contentId: "missing-personal-entry" },
      { ...reading, kind: "case" },
      { ...reading, kind: "case", contentId: caseReports[0]!.id },
      { ...reading, quizAnswers: { unknown: 0 } },
    ]) expect(normalizeKnowledgePackage({ ...original, readingRecords: [changed] })).toBeNull();
    expect(normalizeKnowledgePackage({ ...original, personalEntries: [], readingRecords: [reading] })).toBeNull();
  });

  it("enforces the 10 MB UTF-8 import limit before parsing and for direct object imports", () => {
    expect(KNOWLEDGE_PACKAGE_MAX_BYTES).toBe(10 * 1024 * 1024);
    const huge = createKnowledgePackage([{ ...entry, body: "合".repeat(Math.ceil(KNOWLEDGE_PACKAGE_MAX_BYTES / 3)) }], []);
    expect(parseKnowledgePackage(JSON.stringify(huge)) === null).toBe(true);
    expect(normalizeKnowledgePackage(huge) === null).toBe(true);
    expect(normalizeKnowledgePackage({ ...createKnowledgePackage([entry], []), unknownPayload: " ".repeat(KNOWLEDGE_PACKAGE_MAX_BYTES) }) === null).toBe(true);
    expect(parseKnowledgePackage(" ".repeat(KNOWLEDGE_PACKAGE_MAX_BYTES + 1)) === null).toBe(true);
  });

  it("plans new, identical and conflicting entries by complete personal field values", () => {
    const second = { ...entry, id: "personal-synthetic-package-2" };
    const third = { ...entry, id: "personal-synthetic-package-3" };
    const local = [{ ...entry, localExtension: "unrelated" }, { ...second, body: "本机合成修订" }];
    const plan = planKnowledgeImport(local, createKnowledgePackage([entry, second, third], [reading]));
    expect(plan).toMatchObject({ added: 1, existing: 1, conflicts: 1, skipped: 2 });
    expect(plan.rows.map((row) => [row.entry.id, row.status])).toEqual([[entry.id, "existing"], [second.id, "conflict"], [third.id, "new"]]);
    expect(planKnowledgeImport([{ ...entry, updatedAt: "2026-09-12T09:00:00Z" }], createKnowledgePackage([entry], [])).rows[0]?.status).toBe("conflict");
    expect(local[1]?.body).toBe("本机合成修订");
  });
});

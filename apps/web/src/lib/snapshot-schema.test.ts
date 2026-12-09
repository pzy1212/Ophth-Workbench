import { calendarEvents, inboxItems, projects, reminders, wardEncounters } from "@ophth-workbench/shared";
import { describe, expect, it } from "vitest";

import { isIsoDate, isIsoDateTime, normalizeStoredState, parseSnapshot, type PersistedState } from "./snapshot-schema";

function snapshot(): PersistedState {
  return structuredClone({
    version: 1,
    calendarEvents: [...calendarEvents],
    inboxItems: [...inboxItems],
    projects: [...projects],
    reminders: [...reminders],
    wardEncounters: [...wardEncounters],
    readingRecords: [],
    personalEntries: [],
    auditEvents: [{ id: "audit-synthetic-backup", action: "ward.update", recordId: wardEncounters[0].id, occurredAt: "2026-09-12T08:00:00+08:00" }],
  });
}

describe("snapshot validation and compatibility", () => {
  it("round trips full synthetic records and audit metadata", () => {
    const original = snapshot();
    expect(parseSnapshot(JSON.stringify(original))).toEqual(original);
    expect(normalizeStoredState(original)).toEqual(original);
  });

  it("migrates legacy optional fields without replacing existing collections", () => {
    const original = snapshot();
    const { patientName, ...ward } = original.wardEncounters[0]!;
    const legacy = {
      version: 1,
      inboxItems: original.inboxItems,
      calendarEvents: original.calendarEvents,
      wardEncounters: [{ ...ward, patientAlias: patientName }],
    };
    const migrated = normalizeStoredState(legacy);
    expect(migrated?.wardEncounters).toEqual([original.wardEncounters[0]]);
    expect(migrated?.inboxItems).toEqual(original.inboxItems);
    expect(migrated?.calendarEvents).toEqual(original.calendarEvents);
    expect(migrated?.projects).toEqual([]);
    expect(migrated?.reminders).toEqual([]);
    expect(migrated?.readingRecords).toEqual([]);
    expect(migrated?.auditEvents).toEqual([]);

    const reminder = original.reminders[0]!;
    expect(normalizeStoredState({ ...original, reminders: [{ id: reminder.id, title: reminder.title, createdAt: reminder.createdAt, completedAt: reminder.completedAt }] })?.reminders)
      .toEqual([{ ...reminder, dueAt: null, location: null }]);
  });

  it.each(["inboxItems", "projects", "reminders", "wardEncounters", "calendarEvents", "auditEvents"] as const)(
    "rejects incomplete members and duplicate IDs in %s", (collection) => {
      const original = snapshot();
      expect(normalizeStoredState({ ...original, [collection]: [{}] })).toBeNull();
      expect(normalizeStoredState({ ...original, [collection]: [null] })).toBeNull();
      expect(normalizeStoredState({ ...original, [collection]: [original[collection][0], original[collection][0]] })).toBeNull();
    },
  );

  it("rejects invalid enums, dates, nested sections and audit payloads", () => {
    const original = snapshot();
    const cases = [
      { wardEncounters: [{ ...original.wardEncounters[0], laterality: "left" }] },
      { wardEncounters: [{ ...original.wardEncounters[0], date: "2026-02-30" }] },
      { calendarEvents: [{ ...original.calendarEvents[0], status: "finished" }] },
      { calendarEvents: [{ ...original.calendarEvents[0], startsAt: "bad" }] },
      { calendarEvents: [{ ...original.calendarEvents[0], endsAt: "2000-01-01T00:00:00Z" }] },
      { inboxItems: [{ ...original.inboxItems[0], kind: "unknown" }] },
      { reminders: [{ ...original.reminders[0], completedAt: "2026-09-12T25:00:00Z" }] },
      { projects: [{ ...original.projects[0], sections: [original.projects[0]!.sections[0], original.projects[0]!.sections[0]] }] },
      { projects: [{ ...original.projects[0], sections: [{}] }] },
      { auditEvents: [{ ...original.auditEvents[0], patientName: "模拟患者 SYN-BACKUP" }] },
    ];
    for (const changed of cases) expect(normalizeStoredState({ ...original, ...changed })).toBeNull();
  });

  it("derives progress from validated section statuses", () => {
    const original = snapshot();
    const normalized = normalizeStoredState({ ...original, projects: [{ ...original.projects[0], progress: { completedItems: 2, totalItems: 100, blockedItems: 0 } }] });
    expect(normalized?.projects[0]?.progress).toEqual(original.projects[0]?.progress);
  });

  it("keeps older Ward records compatible and validates optional professor and combined roles", () => {
    const original = snapshot();
    const ward = { ...original.wardEncounters[0]!, role: "primary-care", roles: ["primary-care", "first-assistant"], supervisingProfessor: "模拟教授甲" };
    const upgraded = { ...original, wardEncounters: [ward] };
    expect(parseSnapshot(JSON.stringify(upgraded))?.wardEncounters).toEqual([ward]);
    for (const patch of [{ roles: [] }, { roles: ["primary-care", "primary-care"] }, { roles: ["first-assistant"] }, { supervisingProfessor: 123 }]) expect(normalizeStoredState({ ...original, wardEncounters: [{ ...ward, ...patch }] })).toBeNull();
    expect(parseSnapshot(JSON.stringify(original))).toEqual(original);
  });

  it.each(["{", "null", "[]", "1", '{"version":2}', '{"version":1}'])(
    "rejects unreadable or unsupported snapshots without throwing: %s", (raw) => {
      expect(parseSnapshot(raw)).toBeNull();
    },
  );

  it("accepts leap dates and timezone offsets while rejecting normalized invalid dates", () => {
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDateTime("2026-09-12T00:30:00+08:00")).toBe(true);
    expect(isIsoDateTime("2026-02-30T00:30:00Z")).toBe(false);
    expect(isIsoDateTime("2026-09-12T24:30:00Z")).toBe(false);
    expect(isIsoDateTime("2026-09-12T00:30:00")).toBe(false);
  });
});

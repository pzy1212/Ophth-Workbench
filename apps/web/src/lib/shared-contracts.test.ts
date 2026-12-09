import { describe, expect, it } from "vitest";

import {
  calendarEvents,
  caseReports,
  diseaseLessons,
  inboxItems,
  projects,
  reminders,
  sources,
  systemStatuses,
  todayOverview,
  wardEncounters,
  wardSummaries,
  workbenchSeed,
  type CalendarEventType,
} from "@ophth-workbench/shared";

function expectIsoDate(value: string) {
  expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(Number.isNaN(Date.parse(`${value}T00:00:00Z`))).toBe(false);
}

function expectIsoDateTime(value: string) {
  expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(Number.isNaN(Date.parse(value))).toBe(false);
}

describe("shared workbench data contract", () => {
  it("publishes a deterministic, synthetic seed with valid cross-module references", () => {
    expect(workbenchSeed.meta).toEqual({
      schemaVersion: "1.2.0",
      fixtureDate: "2026-09-02",
      synthetic: true,
      locale: "zh-CN",
    });
    expectIsoDate(workbenchSeed.meta.fixtureDate);

    const taskIds = new Set(todayOverview.tasks.map(({ id }) => id));
    expect(taskIds.has(todayOverview.primaryTaskId)).toBe(true);
    expect(diseaseLessons.some(({ id }) => id === todayOverview.diseaseLessonId)).toBe(true);
    expect(todayOverview.caseReportIds.every((id) => caseReports.some((item) => item.id === id))).toBe(true);
    expect(todayOverview.projectIds.every((id) => projects.some((item) => item.id === id))).toBe(true);
    expect(todayOverview.calendarEventIds.every((id) => calendarEvents.some((item) => item.id === id))).toBe(true);
    expect(wardSummaries.some(({ id }) => id === todayOverview.wardSummaryId)).toBe(true);
    expect(systemStatuses.some(({ id }) => id === todayOverview.systemStatusId)).toBe(true);
  });

  it("keeps required work fields trimmed and derives project progress from reviewable sections", () => {
    for (const project of projects) {
      expect(project.name).toBe(project.name.trim());
      expect(project.shortCode).toBe(project.shortCode.trim());
      expect(project.nextAction).toBe(project.nextAction.trim());
      expect(project.name.length).toBeGreaterThan(0);
      expect(project.shortCode.length).toBeGreaterThan(0);
      expect(project.nextAction.length).toBeGreaterThan(0);
      expect(project.progress).toEqual({
        completedItems: project.sections.filter(({ status }) => status === "final").length,
        totalItems: project.sections.length,
        blockedItems: project.sections.filter(({ status }) => status === "blocked").length,
      });
      if (project.deadline) expectIsoDate(project.deadline);
    }

    for (const item of inboxItems) {
      expect(item.content).toBe(item.content.trim());
      expect(item.content.length).toBeGreaterThan(0);
    }

    for (const reminder of reminders) {
      expect(reminder.title).toBe(reminder.title.trim());
      expect(reminder.title.length).toBeGreaterThan(0);
      expectIsoDateTime(reminder.createdAt);
      if (reminder.dueAt) expectIsoDateTime(reminder.dueAt);
      if (reminder.completedAt) expectIsoDateTime(reminder.completedAt);
      if (reminder.location) {
        expect(reminder.location).toBe(reminder.location.trim());
        expect(reminder.location.length).toBeGreaterThan(0);
      }
    }

    const deadlineEventTypes: ReadonlySet<CalendarEventType> = new Set([
      "deadline",
      "revision-countdown",
    ]);
    for (const event of calendarEvents) {
      const mustBeDeadline = deadlineEventTypes.has(event.type);
      expect(event.isDeadline).toBe(mustBeDeadline);
      if (event.endsAt) {
        expect(Date.parse(event.endsAt)).toBeGreaterThanOrEqual(Date.parse(event.startsAt));
      }
    }
  });

  it("uses only explicit synthetic Ward fixtures and internally consistent summaries", () => {
    expect(wardEncounters.length).toBeGreaterThan(0);

    for (const encounter of wardEncounters) {
      expect(encounter.synthetic).toBe(true);
      expect(encounter.patientName).toMatch(/^(?:SYN-|模拟患者\s)/);
      expect(encounter.patientName).toBe(encounter.patientName.trim());
      expect(encounter.primaryDiagnosis).toBe(encounter.primaryDiagnosis.trim());
      expect(encounter.primaryDiagnosis.length).toBeGreaterThan(0);
      expectIsoDate(encounter.date);
    }

    for (const summary of wardSummaries) {
      const recordsInPeriod = wardEncounters.filter(
        ({ date }) => date >= summary.periodStart && date <= summary.periodEnd,
      );
      expect(summary.totalEncounters).toBe(recordsInPeriod.length);
      expect(summary.surgeryOrProcedureCount).toBe(
        recordsInPeriod.filter(({ procedure }) => procedure !== null).length,
      );
      expect(summary.countByRole.reduce((total, item) => total + item.count, 0)).toBe(
        summary.totalEncounters,
      );
    }
  });

  it("keeps Case fixtures source-traceable with exactly five display-only vocabulary entries", () => {
    const sourceIds = new Set(sources.map(({ id }) => id));

    expect(caseReports.length).toBeGreaterThan(0);

    for (const caseReport of caseReports) {
      expect(caseReport.contentOrigin).toBe("synthetic-demo");
      expect(caseReport.patient.synthetic).toBe(true);
      expect(caseReport.review.educationalOnly).toBe(true);
      expect(caseReport.sourceIds.length).toBeGreaterThan(0);
      expect(caseReport.sourceIds.every((id) => sourceIds.has(id))).toBe(true);
      expect(caseReport.evidenceReferences.length).toBeGreaterThan(0);
      expect(caseReport.evidenceReferences.every(({ sourceId }) => sourceIds.has(sourceId))).toBe(true);

      expect(caseReport.vocabulary).toHaveLength(5);
      const normalizedTerms = caseReport.vocabulary.map(({ term }) => term.toLocaleLowerCase("en"));
      expect(new Set(normalizedTerms).size).toBe(5);
      for (const entry of caseReport.vocabulary) {
        expect(Object.keys(entry).sort()).toEqual(["meaningZh", "term"]);
        expect(entry.term).toBe(entry.term.trim());
        expect(entry.meaningZh).toBe(entry.meaningZh.trim());
        expect(entry.term.length).toBeGreaterThan(0);
        expect(entry.meaningZh.length).toBeGreaterThan(0);
        expect(entry.term).toMatch(/[A-Za-z]/);
        expect(entry.meaningZh).toMatch(/[\u3400-\u9fff]/u);
      }
    }

    expect(caseReports.some(({ medicationHistory }) => medicationHistory === null)).toBe(true);
  });

  it("does not present undeployed infrastructure as healthy", () => {
    const infrastructureKinds = new Set([
      "database",
      "syncthing",
      "database-backup",
      "restic-snapshot",
      "restore-drill",
      "device",
    ]);

    expect(systemStatuses.length).toBeGreaterThan(0);
    for (const status of systemStatuses) {
      expect(status.state).toBe("not-configured");
      expect(status.devices).toEqual([]);
      for (const check of status.checks) {
        if (infrastructureKinds.has(check.kind)) {
          expect(check.state).toBe("not-configured");
        }
      }
    }
  });
});

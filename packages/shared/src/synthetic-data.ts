import { caseReports, diseaseLessons, sources } from "./data/knowledge";
import { systemStatuses } from "./data/system";
import { todayOverview } from "./data/today";
import {
  calendarEvents,
  inboxItems,
  projects,
  reminders,
  wardEncounters,
  wardSummaries,
} from "./data/work";
import type { WorkbenchSeed } from "./types";

export { caseReports, diseaseLessons, sources } from "./data/knowledge";
export { systemStatuses } from "./data/system";
export { todayOverview } from "./data/today";
export {
  calendarEvents,
  inboxItems,
  projects,
  reminders,
  wardEncounters,
  wardSummaries,
} from "./data/work";

/** Canonical, deterministic fixture date used by visual and integration tests. */
export const fixtureDate = "2026-09-02" as const;

export const wardData = {
  encounters: wardEncounters,
  summaries: wardSummaries,
} as const;

/**
 * Synthetic fixture bundle for tests and design references only.
 * Production browser state starts empty and never initializes from this bundle.
 */
export const workbenchSeed = {
  meta: {
    schemaVersion: "1.2.0",
    fixtureDate,
    synthetic: true,
    locale: "zh-CN",
  },
  today: todayOverview,
  projects,
  ward: wardData,
  calendar: calendarEvents,
  inbox: inboxItems,
  reminders,
  cases: caseReports,
  learn: diseaseLessons,
  system: systemStatuses,
  sources,
} as const satisfies WorkbenchSeed;

// Discoverable domain aliases for consumers that do not need the whole store.
export const todayData = todayOverview;
export const projectsData = projects;
export const calendarData = calendarEvents;
export const inboxData = inboxItems;
export const caseData = caseReports;
export const learnData = diseaseLessons;
export const systemData = systemStatuses;

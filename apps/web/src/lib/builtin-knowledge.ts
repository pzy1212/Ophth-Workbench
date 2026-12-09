import type { CaseReport, DiseaseLesson, SourceRecord } from "@ophth-workbench/shared";

// Production starts with the verified daily catalog and the user's own library.
// Synthetic teaching fixtures remain in packages/shared for tests and legacy
// snapshot validation; they are never published as built-in reading material.
export const caseReports: readonly CaseReport[] = [];
export const diseaseLessons: readonly DiseaseLesson[] = [];
export const sources: readonly SourceRecord[] = [];

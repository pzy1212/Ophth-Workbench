import type { OphthalmologySpecialty } from "./types";

export type DailyLearningKind = "case" | "lesson";
export type DailyLearningSource = {
  id: string; title: string; url: string; doi: string | null; pmid: string | null; pmcid: string | null;
  publicationDate: string | null; accessedAt: string; license: string;
};
export type DailyEvidence = { id: string; sourceId: string; locator: string; quote: string };
export type DailyLearningSection = { key: string; title: string; items: { text: string; evidenceIds: string[] }[] };
export type DailyLearningQuiz = { id: string; prompt: string; choices: string[]; correctChoiceIndex: number; explanation: string; evidenceIds: string[] };
export type DailyLearningFigure = {
  id: string; sourceId: string; figureNumber: string | null; caption: string; url: string | null;
  license: string | null; credit: string | null;
  assetKey?: string;
};
export type DailyLearningPreview = { figures: DailyLearningFigure[]; sources: DailyLearningSource[]; sections: { key: string; title: string; text: string; items?: string[] }[] };
export type DailyLearningSchedule = { intervalDays: number; anchorDate: string; issueDate: string; nextUpdateDate: string };
export type DailyLearningSummary = {
  id: string; kind: DailyLearningKind; date: string; title: string; englishTitle: string;
  specialty: OphthalmologySpecialty; summary: string; vocabulary: { term: string; meaningZh: string }[];
  preview?: DailyLearningPreview;
};
export type DailyLearningEntry = DailyLearningSummary & {
  topicKey: string; summaryEvidenceIds: string[]; sections: DailyLearningSection[];
  sources: DailyLearningSource[]; evidence: DailyEvidence[]; quiz: DailyLearningQuiz[];
  figures: DailyLearningFigure[]; createdAt: string;
  generation: { provider: "codex"; model: string; effort: string; generatedAt: string; version: 1 };
};
export type DailyRunStatus = {
  date: string; status: "running" | "completed" | "partial" | "failed";
  startedAt: string; finishedAt: string | null; caseCount: number; lessonCount: number; message: string | null;
  heartbeatAt?: string;
};
export type DailyLearningResponse = { configured: boolean; run: DailyRunStatus | null; entries: DailyLearningSummary[]; schedule?: DailyLearningSchedule };

const specialties = ["anterior-segment", "retina", "glaucoma", "neuro-ophthalmology", "uveitis", "pediatric", "orbit"];
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const string = (value: unknown, max = 2000): value is string => typeof value === "string" && value["trim"]().length > 0 && value["length"] <= max;
const nullableString = (value: unknown, max = 2000) => value === null || string(value, max);
const date = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const timestamp = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
const url = (value: unknown) => {
  if (!string(value, 3000)) return false;
  try { const parsed = new URL(value); return parsed.protocol === "https:" && !parsed.username && !parsed.password; } catch { return false; }
};
const id = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,159}$/.test(value);
const refs = (value: unknown, known: Set<string>, allowEmpty = false): value is string[] => Array.isArray(value) &&
  (allowEmpty || value["length"] > 0) && value["length"] <= 20 && value["every"]((item) => typeof item === "string" && known.has(item)) && new Set(value).size === value["length"];
const unique = (values: { id: string }[]) => new Set(values.map((item) => item["id"])).size === values.length;

export function learningScheduleForDate(day: string, intervalDays = 1, anchorDate = "1970-01-01"): DailyLearningSchedule {
  if (!date(day) || !date(anchorDate) || !Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 30) throw new Error("learning_schedule_invalid");
  const dayMs = 86_400_000;
  const delta = Math.floor((Date.parse(day) - Date.parse(anchorDate)) / dayMs);
  const cycle = Math.max(0, Math.floor(delta / intervalDays));
  const issue = Date.parse(anchorDate) + cycle * intervalDays * dayMs;
  return { intervalDays, anchorDate, issueDate: new Date(issue).toISOString().slice(0, 10), nextUpdateDate: new Date(issue + intervalDays * dayMs).toISOString().slice(0, 10) };
}

function validSource(source: unknown): source is DailyLearningSource {
  return record(source) && id(source["id"]) && string(source["title"], 1000) && url(source["url"]) && nullableString(source["doi"], 200) &&
    nullableString(source["pmid"], 30) && nullableString(source["pmcid"], 30) && (source["publicationDate"] === null || date(source["publicationDate"])) &&
    date(source["accessedAt"]) && string(source["license"], 1000);
}
export function isDailyLearningFigure(figure: unknown): figure is DailyLearningFigure {
  return record(figure) && id(figure["id"]) && id(figure["sourceId"]) && nullableString(figure["figureNumber"], 100) && string(figure["caption"], 5000) &&
    (figure["url"] === null || url(figure["url"])) && nullableString(figure["license"], 1000) && nullableString(figure["credit"], 1000) &&
    (figure["assetKey"] === undefined || typeof figure["assetKey"] === "string" && /^[a-f0-9]{64}$/.test(figure["assetKey"]));
}
function validPreview(value: unknown): value is DailyLearningPreview {
  if (!record(value)) return false;
  const sources = value["sources"];
  return Array.isArray(sources) && sources.length <= 8 && sources.every(validSource) && unique(sources) &&
    Array.isArray(value["figures"]) && value["figures"].length <= 8 && value["figures"].every((figure) => isDailyLearningFigure(figure) && sources.some((source: DailyLearningSource) => source.id === figure.sourceId)) &&
    Array.isArray(value["sections"]) && value["sections"].length <= 5 && value["sections"].every((section) => record(section) && id(section["key"]) && string(section["title"], 150) && string(section["text"], 2000) &&
      (section["items"] === undefined || Array.isArray(section["items"]) && section["items"].length > 0 && section["items"].length <= 30 && section["items"].every((item) => string(item, 2000))));
}

export function isDailyLearningId(value: unknown, kind?: DailyLearningKind): value is string {
  if (typeof value !== "string") return false;
  const match = /^daily-(case|lesson)-(\d{4}-\d{2}-\d{2})-([a-f0-9]{12})$/.exec(value);
  return !!match && (!kind || match[1] === kind) && date(match[2]);
}

export function isDailyLearningSummary(value: unknown): value is DailyLearningSummary {
  return record(value) && (value["kind"] === "case" || value["kind"] === "lesson") && isDailyLearningId(value["id"], value["kind"]) &&
    date(value["date"]) && value["id"].includes(`-${value["date"]}-`) && string(value["title"], 300) && string(value["englishTitle"], 600) &&
    specialties.includes(value["specialty"] as string) && string(value["summary"], 1800) && Array.isArray(value["vocabulary"]) &&
    value["vocabulary"].length === (value["kind"] === "case" ? 5 : 0) && value["vocabulary"].every((word) => record(word) && string(word["term"], 120) && string(word["meaningZh"], 160)) &&
    (value["preview"] === undefined || validPreview(value["preview"]));
}

export function isDailyRunStatus(value: unknown): value is DailyRunStatus {
  if (!record(value) || !date(value["date"]) || !["running", "completed", "partial", "failed"].includes(value["status"] as string) ||
    !timestamp(value["startedAt"]) || !(value["finishedAt"] === null || timestamp(value["finishedAt"])) ||
    !(value["heartbeatAt"] === undefined || timestamp(value["heartbeatAt"])) ||
    !Number.isInteger(value["caseCount"]) || Number(value["caseCount"]) < 0 || Number(value["caseCount"]) > 2 ||
    !Number.isInteger(value["lessonCount"]) || Number(value["lessonCount"]) < 0 || Number(value["lessonCount"]) > 1 ||
    !(value["message"] === null || typeof value["message"] === "string" && /^[a-z0-9_]{1,64}$/.test(value["message"]))) return false;
  if (value["status"] === "running" && value["finishedAt"] !== null || value["status"] !== "running" && value["finishedAt"] === null) return false;
  return value["status"] !== "completed" || value["caseCount"] === 2 && value["lessonCount"] === 1;
}

/** Ten missed 30-second heartbeats indicate an unresponsive worker, not a known finish time. */
export function isDailyRunStalled(run: DailyRunStatus | null, now = Date.now()): boolean {
  return run?.status === "running" && run.heartbeatAt !== undefined &&
    Number.isFinite(now) && now - Date.parse(run.heartbeatAt) >= 5 * 60_000;
}

export function isDailyLearningResponse(value: unknown): value is DailyLearningResponse {
  return record(value) && typeof value["configured"] === "boolean" && (value["run"] === null || isDailyRunStatus(value["run"])) &&
    (value["schedule"] === undefined || record(value["schedule"]) && Number.isInteger(value["schedule"]["intervalDays"]) && Number(value["schedule"]["intervalDays"]) >= 1 && Number(value["schedule"]["intervalDays"]) <= 30 && date(value["schedule"]["anchorDate"]) && date(value["schedule"]["issueDate"]) && date(value["schedule"]["nextUpdateDate"])) &&
    Array.isArray(value["entries"]) && value["entries"].length <= 300 && value["entries"].every(isDailyLearningSummary) && unique(value["entries"]);
}

export function isDailyLearningEntry(value: unknown): value is DailyLearningEntry {
  if (!isDailyLearningSummary(value)) return false;
  const candidate = value as unknown as Record<string, unknown>;
  if (!id(candidate["topicKey"]) || !timestamp(candidate["createdAt"]) || !record(candidate["generation"]) ||
    candidate["generation"]["provider"] !== "codex" || !string(candidate["generation"]["model"], 120) || !string(candidate["generation"]["effort"], 30) ||
    !timestamp(candidate["generation"]["generatedAt"]) || candidate["generation"]["version"] !== 1 || !Array.isArray(candidate["sources"]) ||
    candidate["sources"].length < (value["kind"] === "lesson" ? 2 : 1) || candidate["sources"].length > 8 ||
    !candidate["sources"].every((source) => record(source) && id(source["id"]) && string(source["title"], 1000) && url(source["url"]) &&
      nullableString(source["doi"], 200) && nullableString(source["pmid"], 30) && nullableString(source["pmcid"], 30) &&
      (source["publicationDate"] === null || date(source["publicationDate"])) && date(source["accessedAt"]) && string(source["license"], 1000))) return false;
  const sources = candidate["sources"] as DailyLearningSource[];
  if (!unique(sources)) return false;
  const sourceIds = new Set(sources.map((source) => source["id"]));
  if (!Array.isArray(candidate["evidence"]) || candidate["evidence"].length < 1 || candidate["evidence"].length > 160 ||
    !candidate["evidence"].every((evidence) => record(evidence) && id(evidence["id"]) && sourceIds.has(evidence["sourceId"] as string) &&
      string(evidence["locator"], 400) && string(evidence["quote"], 1600))) return false;
  const evidence = candidate["evidence"] as DailyEvidence[];
  if (!unique(evidence)) return false;
  const evidenceIds = new Set(evidence["map"]((item) => item["id"]));
  if (!refs(candidate["summaryEvidenceIds"], evidenceIds) || !Array.isArray(candidate["sections"]) || candidate["sections"].length < 8 || candidate["sections"].length > 20 ||
    !candidate["sections"].every((section) => record(section) && id(section["key"]) && string(section["title"], 150) && Array.isArray(section["items"]) &&
      section["items"].length > 0 && section["items"].length <= 30 && section["items"].every((item) => record(item) && string(item["text"], 2000) &&
        refs(item["evidenceIds"], evidenceIds, item["text"] === "原文未报告")))) return false;
  const sections = candidate["sections"] as DailyLearningSection[];
  if (new Set(sections.map((section) => section["key"])).size !== sections.length) return false;
  if (!Array.isArray(candidate["quiz"]) || candidate["quiz"].length !== (value["kind"] === "lesson" ? 5 : 0) || !candidate["quiz"].every((question, index) =>
    record(question) && question["id"] === `${value["id"]}:q${index + 1}` && string(question["prompt"], 1000) && Array.isArray(question["choices"]) && question["choices"].length === 4 &&
    question["choices"].every((choice) => string(choice, 600)) && new Set(question["choices"]).size === 4 &&
    Number.isInteger(question["correctChoiceIndex"]) && Number(question["correctChoiceIndex"]) >= 0 && Number(question["correctChoiceIndex"]) < 4 &&
    string(question["explanation"], 1500) && refs(question["evidenceIds"], evidenceIds))) return false;
  return Array.isArray(candidate["figures"]) && candidate["figures"].length <= 24 && candidate["figures"].every((figure) => isDailyLearningFigure(figure) && sourceIds.has(figure.sourceId));
}

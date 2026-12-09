import { getWardRoles, type WardEncounter, type WardRole } from "@ophth-workbench/shared";
import type { AddWardEncounterInput } from "@/lib/workbench-store";
import { isWardDate } from "./ward-data";

export type WardCandidate = { patientName: string; primaryDiagnosis: string; supervisingProfessor: string; confidence?: number };
export type WardRecognition = { date: string | null; rows: WardCandidate[] };
export type WardDraft = WardCandidate & { key: string; roles: WardRole[] };
export function isWardRecognition(value: unknown): value is WardRecognition {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<WardRecognition>;
  return (candidate.date === null || (typeof candidate.date === "string" && isWardDate(candidate.date))) &&
    Array.isArray(candidate.rows) && candidate.rows.length > 0 && candidate.rows.length <= 200 && candidate.rows.every((row) => row &&
      typeof row.patientName === "string" && row.patientName.length <= 100 && typeof row.primaryDiagnosis === "string" && row.primaryDiagnosis.length <= 2000 &&
      typeof row.supervisingProfessor === "string" && row.supervisingProfessor.length <= 100 &&
      (row.confidence === undefined || (typeof row.confidence === "number" && Number.isFinite(row.confidence) && row.confidence >= 0 && row.confidence <= 1)));
}
export function parseWardTable(text: string): WardRecognition {
  const lines = text.trim().split(/\r?\n/).filter((line) => line.trim());
  if (lines.length > 202) throw new Error("表格最多一次导入 200 行。");
  const dateMatch = text.match(/(20\d{2})[.年/\-](\d{1,2})[.月/\-](\d{1,2})/);
  const possibleDate = dateMatch ? `${dateMatch[1]}-${dateMatch[2]!.padStart(2, "0")}-${dateMatch[3]!.padStart(2, "0")}` : null;
  const split = (line: string) => line.split(/\t/).map((cell) => cell.trim());
  const headerIndex = lines.findIndex((line) => /姓名/.test(line) && /诊断/.test(line));
  const header = headerIndex >= 0 ? split(lines[headerIndex]!) : [];
  const nameIndex = header.findIndex((cell) => /姓名/.test(cell));
  const diagnosisIndex = header.findIndex((cell) => /诊断/.test(cell));
  const professorIndex = [/手术医生|主刀|术者/, /教授|上级/, /管床/].map((pattern) => header.findIndex((cell) => pattern.test(cell))).find((index) => index >= 0) ?? -1;
  const rows = lines.slice(headerIndex >= 0 ? headerIndex + 1 : 0).flatMap((line) => {
    const cells = split(line);
    if (cells.length < 3) return [];
    const compact = cells.length === 3;
    const patientName = cells[nameIndex >= 0 ? nameIndex : compact ? 0 : 1] ?? "";
    const primaryDiagnosis = cells[diagnosisIndex >= 0 ? diagnosisIndex : compact ? 1 : 4] ?? "";
    const supervisingProfessor = cells[professorIndex >= 0 ? professorIndex : compact ? 2 : (cells[5] ? 5 : 6)] ?? "";
    return patientName && primaryDiagnosis ? [{ patientName, primaryDiagnosis, supervisingProfessor }] : [];
  });
  const result = { date: possibleDate && isWardDate(possibleDate) ? possibleDate : null, rows };
  if (!isWardRecognition(result)) throw new Error("未识别到表格，请复制姓名、诊断、教授三列后重试。");
  return result;
}
export function selectedWardInputs(date: string, rows: readonly WardDraft[]): AddWardEncounterInput[] {
  if (!isWardDate(date)) throw new Error("请选择有效日期。");
  const selected = rows.filter((row) => row.roles.length);
  if (!selected.length) throw new Error("请勾选你的管床或一助。");
  if (selected.length > 200 || selected.some((row) => row.roles.some((role) => role !== "primary-care" && role !== "first-assistant"))) throw new Error("请选择管床或一助，一次最多 200 位。");
  if (selected.some((row) => !row.patientName.trim() || !row.primaryDiagnosis.trim() || !row.supervisingProfessor.trim())) throw new Error("请补全已选患者的姓名、诊断和教授。");
  return selected.map((row) => {
    const roles = (["primary-care", "first-assistant"] as WardRole[]).filter((role) => row.roles.includes(role));
    return { date, patientName: row.patientName.trim(), primaryDiagnosis: row.primaryDiagnosis.trim(), supervisingProfessor: row.supervisingProfessor.trim(),
      role: roles[0]!, roles, diagnosisCategory: "other", laterality: null, procedure: "", note: "" };
  });
}
export function wardWeekday(date: string) { return new Date(`${date}T12:00:00Z`).getUTCDay(); }
export function filterWardWork(records: readonly WardEncounter[], professor: string, weekday: string) {
  return records.filter((record) => (!professor || (record.supervisingProfessor || "未记录教授") === professor) && (weekday === "" || wardWeekday(record.date) === Number(weekday)));
}
export function wardWorkCounts(records: readonly WardEncounter[]) {
  return { total: records.length, primaryCare: records.filter((record) => getWardRoles(record).includes("primary-care")).length, firstAssistant: records.filter((record) => getWardRoles(record).includes("first-assistant")).length };
}

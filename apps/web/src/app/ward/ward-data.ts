import { getWardRoles,
  wardDiagnosisCategoryLabels,
  wardRoleLabels,
  type WardEncounter,
} from "@ophth-workbench/shared";

export type WardPeriod = "day" | "week" | "month" | "year";

export function isWardDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function shiftDate(date: string, amount: number) {
  const shifted = new Date(`${date}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + amount);
  return shifted.toISOString().slice(0, 10);
}

export function getWardPeriodBounds(date: string, period: WardPeriod) {
  if (period === "day") return { start: date, end: date };
  if (period === "year") return { start: `${date.slice(0, 4)}-01-01`, end: `${date.slice(0, 4)}-12-31` };
  if (period === "month") {
    const lastDay = new Date(`${date}T12:00:00Z`);
    lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
    return { start: `${date.slice(0, 8)}01`, end: lastDay.toISOString().slice(0, 10) };
  }

  const weekDay = new Date(`${date}T12:00:00Z`).getUTCDay();
  const start = shiftDate(date, -(weekDay === 0 ? 6 : weekDay - 1));
  return { start, end: shiftDate(start, 6) };
}

export function shiftWardPeriod(date: string, period: WardPeriod, amount: number) {
  if (period === "year") return `${String(Number(date.slice(0, 4)) + amount).padStart(4, "0")}-${date.slice(5, 7)}-01`;
  if (period !== "month") return shiftDate(date, amount * (period === "week" ? 7 : 1));
  const next = new Date(`${date.slice(0, 7)}-01T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + amount);
  return next.toISOString().slice(0, 10);
}

export function selectWardEncounters(
  encounters: readonly WardEncounter[],
  bounds: { start: string; end: string },
) {
  return encounters
    .filter((item) => item.date >= bounds.start && item.date <= bounds.end)
    .sort((left, right) =>
      right.date.localeCompare(left.date) || Date.parse(right.createdAt) - Date.parse(left.createdAt),
    );
}

function csvCell(value: string | null) {
  const text = value ?? "";
  // Spreadsheet apps can execute formulas even when the CSV field is quoted.
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function createWardCsv(encounters: readonly WardEncounter[]) {
  const rows: Array<Array<string | null>> = [
    ["日期", "患者姓名", "上级教授", "主要诊断", "疾病大类", "眼别", "工作角色", "手术 / 操作", "备注"],
    ...encounters.map((item) => [
      item.date,
      item.patientName,
      item.supervisingProfessor ?? "",
      item.primaryDiagnosis,
      wardDiagnosisCategoryLabels[item.diagnosisCategory],
      item.laterality,
      getWardRoles(item).map((role) => wardRoleLabels[role]).join(" / "),
      item.procedure,
      item.note,
    ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/* ---------- 「光谱」病房页：胶囊上的范围名称、柱状图分桶、教授归类 ---------- */

/** 0 = 周一 … 6 = 周日 */
export const wardWeekdayNames = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] as const;

export function mondayIndex(date: string) {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

export function monthDay(date: string) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

export function datesBetween(start: string, end: string) {
  const out: string[] = [];
  for (let day = start; day <= end; day = shiftDate(day, 1)) out.push(day);
  return out;
}

const periodNames: Record<WardPeriod, string> = { day: "今天", week: "本周", month: "本月", year: "全年" };
const nearNames: Record<WardPeriod, [string, string]> = { day: ["昨天", "明天"], week: ["上周", "下周"], month: ["上月", "下月"], year: ["去年", "明年"] };
const periodUnits: Record<WardPeriod, string> = { day: "天", week: "周", month: "个月", year: "年" };

export const wardPeriodOptions: readonly WardPeriod[] = ["day", "week", "month", "year"];

export function wardPeriodName(period: WardPeriod) {
  return periodNames[period];
}

/** 范围的文字：完整形式用在胶囊上，短形式用在展开后的选项下面。 */
export function wardRangeLabel(period: WardPeriod, date: string, short = false) {
  const bounds = getWardPeriodBounds(date, period);
  if (period === "day") return monthDay(date) + (short ? "" : ` ${wardWeekdayNames[mondayIndex(date)]}`);
  if (period === "week") return `${monthDay(bounds.start)} – ${monthDay(bounds.end)}`;
  if (period === "year") return short ? date.slice(0, 4) : `${date.slice(0, 4)} 年`;
  return short ? `${Number(date.slice(5, 7))} 月` : `${date.slice(0, 4)} 年 ${Number(date.slice(5, 7))} 月`;
}

function periodIndex(period: WardPeriod, date: string) {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Math.round(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
  if (period === "day") return day;
  if (period === "week") return Math.round((day - mondayIndex(date)) / 7);
  if (period === "month") return year * 12 + month - 1;
  return year;
}

/** 当前一段叫“今天 / 本周 / 本月 / 全年”，相邻一段叫“昨天 / 上周……”，更远的直接写日期并注明相隔多久。 */
export function wardPeriodFace(period: WardPeriod, date: string, today: string) {
  const k = periodIndex(period, date) - periodIndex(period, today);
  const label = wardRangeLabel(period, date);
  if (k === 0) return { title: periodNames[period], sub: label };
  if (k === -1 || k === 1) return { title: nearNames[period][k < 0 ? 0 : 1], sub: label };
  const ago = `${Math.abs(k)} ${periodUnits[period]}${k < 0 ? "前" : "后"}`;
  if (period === "month") return { title: `${Number(date.slice(5, 7))} 月`, sub: `${date.slice(0, 4)} 年 · ${ago}` };
  return { title: label, sub: ago };
}

export type WardBucket = { key: string; start: string; end: string; label: string; showLabel: boolean; isToday: boolean };

/** 柱状图的列：全年按 12 个月，其余按天。 */
export function wardBuckets(period: WardPeriod, bounds: { start: string; end: string }, today: string): WardBucket[] {
  if (period === "year") {
    const year = bounds.start.slice(0, 4);
    return Array.from({ length: 12 }, (_, m) => {
      const key = `${year}-${String(m + 1).padStart(2, "0")}`;
      const range = getWardPeriodBounds(`${key}-01`, "month");
      return { key, start: range.start, end: range.end, label: `${m + 1}月`, showLabel: true, isToday: today.slice(0, 7) === key };
    });
  }
  return datesBetween(bounds.start, bounds.end).map((day) => {
    const d = Number(day.slice(8, 10));
    return {
      key: day, start: day, end: day,
      label: period === "month" ? String(d) : `${wardWeekdayNames[mondayIndex(day)]} ${monthDay(day)}`,
      showLabel: period !== "month" || d === 1 || d % 5 === 0 || day === today,
      isToday: day === today,
    };
  });
}

export const wardNoProfessor = "未记录教授";

export function wardProfessorKey(value: string | null | undefined) {
  return value?.trim() || wardNoProfessor;
}

export function sortWardProfessors(names: readonly string[]) {
  const recorded = names.filter((name) => name !== wardNoProfessor).sort((a, b) => a.localeCompare(b, "zh-CN"));
  if (names.includes(wardNoProfessor)) recorded.push(wardNoProfessor);
  return recorded;
}

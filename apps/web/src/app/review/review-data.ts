import { getWardRoles,
  projectStatusLabels,
  wardDiagnosisCategories,
  wardDiagnosisCategoryLabels,
  wardRoleLabels,
  wardRoles,
  type CalendarEvent,
  type InboxItem,
  type PersonalKnowledgeEntry,
  type Project,
  type ReadingRecord,
  type Reminder,
  type WardEncounter,
} from "@ophth-workbench/shared";

import { getLocalIsoDate } from "@/lib/format";
import { resolveReadingContent } from "@/lib/reading-content";

export interface ReviewPeriod {
  readonly start: string;
  readonly end: string;
}

export interface ReviewTextInput {
  readonly period: ReviewPeriod;
  readonly readings: readonly ReadingRecord[];
  readonly personalEntries: readonly PersonalKnowledgeEntry[];
  readonly wardEncounters: readonly WardEncounter[];
  readonly projects: readonly Project[];
  readonly inboxItems: readonly InboxItem[];
  readonly reminders: readonly Reminder[];
  readonly calendarEvents: readonly CalendarEvent[];
  readonly today: string;
}

export function isReviewDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function shiftReviewDate(date: string, days: number): string {
  if (!isReviewDate(date) || !Number.isSafeInteger(days)) {
    throw new RangeError("回顾日期或天数无效");
  }
  const shifted = new Date(`${date}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  if (!Number.isFinite(shifted.getTime())) throw new RangeError("回顾日期超出范围");
  const result = shifted.toISOString().slice(0, 10);
  if (!isReviewDate(result)) throw new RangeError("回顾日期超出范围");
  return result;
}

export function getReviewPeriod(endDate: string): ReviewPeriod {
  return { start: shiftReviewDate(endDate, -6), end: endDate };
}

function validatePeriod(period: ReviewPeriod) {
  if (!isReviewDate(period.start) || !isReviewDate(period.end) || period.start > period.end) {
    throw new RangeError("回顾区间无效");
  }
}

function localDate(timestamp: string): string | null {
  const parsed = new Date(timestamp);
  return Number.isFinite(parsed.getTime()) ? getLocalIsoDate(parsed) : null;
}

export function selectReviewReadings(records: readonly ReadingRecord[], period: ReviewPeriod): ReadingRecord[] {
  validatePeriod(period);
  return records.filter((record) => {
    if (record.status !== "completed" || !record.completedAt) return false;
    const date = localDate(record.completedAt);
    return date !== null && date >= period.start && date <= period.end;
  }).sort((left, right) => Date.parse(right.completedAt!) - Date.parse(left.completedAt!));
}

export function selectReviewWard(records: readonly WardEncounter[], period: ReviewPeriod): WardEncounter[] {
  validatePeriod(period);
  return records.filter((record) => isReviewDate(record.date) && record.date >= period.start && record.date <= period.end)
    .sort((left, right) => right.date.localeCompare(left.date) || Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

function oneLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").trim();
}

export function createReviewText(input: ReviewTextInput): string {
  if (!isReviewDate(input.today)) throw new RangeError("导出日期无效");
  const { period, personalEntries, projects, inboxItems, reminders, calendarEvents } = input;
  const readings = selectReviewReadings(input.readings, period).flatMap((record) => {
    const resolvedTitle = resolveReadingContent(record, personalEntries)?.title;
    return resolvedTitle?.trim() ? [{ record, title: oneLine(resolvedTitle) }] : [];
  });
  const ward = selectReviewWard(input.wardEncounters, period);
  const pendingReminders = reminders.filter((item) => !item.completedAt).length;
  const scheduledEvents = calendarEvents.filter((item) => item.status === "scheduled");
  const upcomingEvents = scheduledEvents.filter((item) => {
    const date = localDate(item.startsAt);
    return date !== null && date >= input.today;
  });
  const lines = [
    "每周回顾",
    `回顾区间：${period.start} — ${period.end}（含起止日，上海时间）`,
    `导出日期：${input.today}（上海时间）`,
    "",
    "期间学习",
    `疾病学习：${readings.filter((item) => item.record.kind === "lesson").length} 项；病例精读：${readings.filter((item) => item.record.kind === "case").length} 项`,
    "阅读按当前保存的完成日期归入区间，每篇仅保留最近一次完成记录。",
    ...readings.map(({ record, title }) => `- ${localDate(record.completedAt!)} · ${record.kind === "lesson" ? "疾病学习" : "病例精读"} · ${title}`),
    ...(readings.length === 0 ? ["本区间暂无可列出的已完成阅读。"] : []),
    "",
    "期间 Ward 工作量",
    `记录总量：${ward.length} 条`,
    "按工作角色：",
    ...wardRoles.map((role) => `- ${wardRoleLabels[role]}：${ward.filter((item) => getWardRoles(item).includes(role)).length} 条`),
    "按诊断类别：",
    ...wardDiagnosisCategories.map((category) => `- ${wardDiagnosisCategoryLabels[category]}：${ward.filter((item) => item.diagnosisCategory === category).length} 条`),
    "",
    "科研项目（当前状态）",
    ...projects.map((project) => `- ${oneLine(project.name)} · ${projectStatusLabels[project.status]}\n  下一步：${oneLine(project.nextAction) || "尚未设置"}`),
    ...(projects.length === 0 ? ["当前暂无科研项目。"] : []),
    "",
    "Inbox（当前状态）",
    `待整理：${inboxItems.filter((item) => item.status === "unprocessed").length} 条；已归档：${inboxItems.filter((item) => item.status === "filed").length} 条；已忽略：${inboxItems.filter((item) => item.status === "dismissed").length} 条`,
    "",
    "待办（当前状态）",
    `待完成：${pendingReminders} 项；已完成：${reminders.length - pendingReminders} 项`,
    "",
    "计划日程（当前状态）",
    `已安排：${scheduledEvents.length} 项；已完成：${calendarEvents.filter((item) => item.status === "done").length} 项；已取消：${calendarEvents.filter((item) => item.status === "cancelled").length} 项`,
    `从 ${input.today} 起待进行：${upcomingEvents.length} 项（上海日期）`,
  ];
  return `${lines.join("\n")}\n`;
}

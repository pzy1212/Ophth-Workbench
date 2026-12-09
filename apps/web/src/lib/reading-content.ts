import { caseReports, diseaseLessons, isDailyLearningId, type PersonalKnowledgeEntry, type ReadingRecord } from "@ophth-workbench/shared";

/** Resolve portable reading records without requiring the server catalog to be loaded. */
export function resolveReadingContent(record: ReadingRecord, personalEntries: readonly PersonalKnowledgeEntry[] = []): { title: string; href: string } | null {
  const base = record.kind === "case" ? "/cases" : "/learn";
  const lesson = record.kind === "lesson" ? diseaseLessons.find((item) => item.id === record.contentId) : undefined;
  const report = record.kind === "case" ? caseReports.find((item) => item.id === record.contentId) : undefined;
  if (lesson) return { title: lesson.chineseName, href: `${base}/${lesson.slug}` };
  if (report) return { title: report.chineseTitle, href: `${base}/${report.slug}` };
  if (isDailyLearningId(record.contentId, record.kind)) {
    const date = record.contentId.slice(record.kind === "case" ? 11 : 13, record.kind === "case" ? 21 : 23);
    return {
      title: record.contentTitle ?? `${record.kind === "case" ? "每日病例" : "每日课程"} · ${date}`,
      href: `${base}/daily/${record.contentId}`,
    };
  }
  const personal = personalEntries.find((item) => item.id === record.contentId && item.kind === record.kind);
  return personal ? { title: personal.title, href: `${base}/notes/${encodeURIComponent(personal.id)}` } : null;
}

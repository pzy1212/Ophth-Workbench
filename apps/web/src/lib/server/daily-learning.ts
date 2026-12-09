import "server-only";
import {
  isDailyLearningEntry,
  isDailyLearningId,
  isDailyLearningSummary,
  isDailyRunStatus,
  isDailyLearningFigure,
  learningScheduleForDate,
  type DailyLearningEntry,
  type DailyLearningResponse,
  type DailyLearningSummary,
  type DailyRunStatus,
} from "@ophth-workbench/shared";
import type { Pool, QueryResultRow } from "pg";
import { SyncHttpError } from "./sync-config";
import { syncTransaction } from "./sync-database";
import { readLearningMedia } from "../../../../../scripts/learning/media-store.mjs";

function currentSchedule() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  try { return learningScheduleForDate(today, Number(process.env.WORKBENCH_LEARNING_INTERVAL_DAYS ?? 1), process.env.WORKBENCH_LEARNING_CYCLE_ANCHOR ?? "1970-01-01"); }
  catch { throw new SyncHttpError(503, "unavailable"); }
}

async function entryMedia(id: string, sources: DailyLearningEntry["sources"]) {
  const runtimeDir = process.env.WORKBENCH_RUNTIME_DIR;
  if (!runtimeDir) return [];
  return (await readLearningMedia(runtimeDir, id)).filter((figure) => isDailyLearningFigure(figure) && sources.some((source) => source.id === figure.sourceId));
}

export function dailyLearningEnabled(): boolean {
  return process.env.WORKBENCH_LEARNING_ENABLED === "1";
}

function summaryFromRow(row: QueryResultRow): DailyLearningSummary {
  const summary = {
    id: row.id,
    kind: row.kind,
    date: row.date,
    title: row.title,
    englishTitle: row.english_title,
    specialty: row.specialty,
    summary: row.summary,
    vocabulary: row.vocabulary,
  };
  if (!isDailyLearningSummary(summary)) throw new SyncHttpError(503, "unavailable");
  return summary;
}

function runFromRow(row: QueryResultRow | undefined): DailyRunStatus | null {
  if (!row) return null;
  const run = {
    date: row.run_date,
    status: row.status,
    startedAt: row.started_at ? new Date(row.started_at as string | Date).toISOString() : null,
    finishedAt: row.finished_at ? new Date(row.finished_at as string | Date).toISOString() : null,
    heartbeatAt: new Date(row.heartbeat_at as string | Date).toISOString(),
    caseCount: row.case_count,
    lessonCount: row.lesson_count,
    message: row.message,
  };
  if (!isDailyRunStatus(run) || (run.message !== null && !/^[a-z0-9_]{1,64}$/.test(run.message))) {
    throw new SyncHttpError(503, "unavailable");
  }
  return run;
}

export type DailyLearningCatalog = DailyLearningResponse;

export async function readDailyLearningCatalog(pool: Pool): Promise<DailyLearningCatalog> {
  return syncTransaction(pool, async (client) => {
    // Publish completion and content are observed from the same committed state.
    await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    const runs = await client.query("SELECT run_date::text, status, started_at, finished_at, heartbeat_at, case_count, lesson_count, message FROM workbench_daily_learning_runs WHERE run_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date ORDER BY run_date DESC LIMIT 1");
    const entries = await client.query("SELECT id, kind, date::text, title, english_title, specialty, summary, payload->'vocabulary' AS vocabulary, payload->'sources' AS sources, payload->'sections' AS sections FROM workbench_daily_learning_entries WHERE date BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date - 89 AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date ORDER BY date DESC, kind, id LIMIT 300");
    const summaries = await Promise.all(entries.rows.map(async (row) => {
      const summary = summaryFromRow(row);
      const sources = row.sources as DailyLearningEntry["sources"];
      const sections = row.sections as DailyLearningEntry["sections"];
      if (!Array.isArray(sources) || !Array.isArray(sections)) throw new SyncHttpError(503, "unavailable");
      const preview = { sources, figures: (await entryMedia(summary.id, sources)).slice(0, 8),
        sections: sections.filter((section) => ["recognition", "diagnosis", "imaging", "differential", "treatment"].includes(section.key))
          .slice(0, 5).map((section) => ({ key: section.key, title: section.title, text: section.items[0]?.text ?? "原文未报告", items: section.items.map((item) => item.text) })) };
      const enriched = { ...summary, preview };
      if (!isDailyLearningSummary(enriched)) throw new SyncHttpError(503, "unavailable");
      return enriched;
    }));
    return { configured: true, run: runFromRow(runs.rows[0]), entries: summaries, schedule: currentSchedule() };
  });
}

export async function readDailyLearningEntry(pool: Pool, id: string): Promise<DailyLearningEntry> {
  if (!isDailyLearningId(id)) throw new SyncHttpError(404, "not_found");
  const result = await pool.query("SELECT id, kind, date::text, title, english_title, specialty, summary, topic_key, created_at, payload->'vocabulary' AS vocabulary, payload FROM workbench_daily_learning_entries WHERE id = $1 AND date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date", [id]);
  const row = result.rows[0];
  if (!row) throw new SyncHttpError(404, "not_found");
  const summary = summaryFromRow(row);
  const entry: unknown = row.payload;
  if (!isDailyLearningEntry(entry) || entry.topicKey !== row.topic_key ||
    new Date(entry.createdAt).getTime() !== new Date(row.created_at as string | Date).getTime() ||
    Object.entries(summary).some(([key, value]) => JSON.stringify(entry[key as keyof DailyLearningEntry]) !== JSON.stringify(value))) {
    throw new SyncHttpError(503, "unavailable");
  }
  const figures = await entryMedia(entry.id, entry.sources);
  return figures.length ? { ...entry, figures } : entry;
}

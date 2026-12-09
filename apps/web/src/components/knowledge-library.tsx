"use client";

import type { ReadingKind, ReadingStatus } from "@ophth-workbench/shared";
import { FileText, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { Suspense, useId, useRef, useState, type ReactNode } from "react";

import { DailyLearningLibrary } from "@/components/daily-learning-library";
import { useDailyLearning } from "@/components/daily-learning-provider";
import { KnowledgeTransfer } from "@/components/knowledge-transfer";
import { CaseMark, LearnMark } from "@/components/navigation-icons";
import { PersonalLibrary } from "@/components/personal-library";
import { Capsule } from "@/components/spectrum/capsule";
import { Roll } from "@/components/spectrum/roll";
import { Donut, Heat, type HeatCell } from "@/components/spectrum/viz";
import { getLocalIsoDate } from "@/lib/format";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

export type LibraryFilter = "all" | ReadingStatus | "bookmarked";

function shiftIso(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 近 12 周的完成点阵：每格一天，按完成时间（上海日期）计数。 */
export function completionWeeks(dates: readonly string[], today: string, weeks = 12): HeatCell[][] {
  const monday = shiftIso(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const start = shiftIso(monday, -7 * (weeks - 1));
  const counts = new Map<string, number>();
  dates.forEach((d) => counts.set(d, (counts.get(d) ?? 0) + 1));
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d): HeatCell => {
    const date = shiftIso(start, w * 7 + d);
    const n = counts.get(date) ?? 0;
    return { date, level: n >= 3 ? 3 : n, future: date > today, today: date === today };
  }));
}

/**
 * 病例精读 / 疾病学习两个库共用的页面骨架：统计卡、库切换、每日内容、（内置内容）与我的材料。
 * 关键词检索作用于整个目录，阅读状态胶囊保留在我的材料。
 */
export function KnowledgeLibrary({ kind, renderBuiltin }: {
  kind: ReadingKind;
  renderBuiltin?: (query: string, filter: LibraryFilter, clear: () => void) => ReactNode;
}) {
  const { hydrated, readingRecords, personalEntries } = useWorkbench();
  const daily = useDailyLearning();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [creating, setCreating] = useState(false);
  const searchId = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const isCase = kind === "case";
  const Mark = isCase ? CaseMark : LearnMark;
  const filters: readonly { value: LibraryFilter; label: string }[] = [
    { value: "all", label: "全部" },
    { value: "queued", label: isCase ? "未读" : "待学习" },
    { value: "in-progress", label: "进行中" },
    { value: "completed", label: "已完成" },
    { value: "bookmarked", label: "收藏" },
  ];

  const entries = daily.entries.filter((entry) => entry.kind === kind && entry.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date));
  const latestDate = entries[0]?.date;
  const latest = entries.filter((entry) => entry.date === latestDate);
  const period = daily.schedule?.issueDate ?? today;
  const mine = personalEntries.filter((entry) => entry.kind === kind);
  const records = readingRecords.filter((record) => record.kind === kind);
  const statusOf = (id: string) => records.find((record) => record.contentId === id)?.status ?? "queued";
  const ids = [...entries.map((entry) => entry.id), ...mine.map((entry) => entry.id)];
  const counts = {
    queued: ids.filter((id) => statusOf(id) === "queued").length,
    progress: ids.filter((id) => statusOf(id) === "in-progress").length,
    done: ids.filter((id) => statusOf(id) === "completed").length,
  };
  const completedDates = records.filter((record) => record.completedAt).map((record) => getLocalIsoDate(new Date(record.completedAt!)));
  const weeks = completionWeeks(completedDates, today);
  const thisWeek = weeks[weeks.length - 1]!.reduce((sum, cell) => sum + (cell.date <= today ? cell.level : 0), 0);
  const total12Weeks = weeks.flat().reduce((sum, cell) => sum + (cell.date <= today ? cell.level : 0), 0);
  const bookmarked = records.filter((record) => record.bookmarked).length;
  const noted = records.filter((record) => record.note?.trim()).length;
  const filterCount = (value: LibraryFilter) => mine.filter((entry) => {
    const record = records.find((item) => item.contentId === entry.id);
    return value === "all" || (value === "bookmarked" ? record?.bookmarked : (record?.status ?? "queued") === value);
  }).length;
  const clear = () => { setQuery(""); setFilter("all"); };

  const toolbar = (
    <div className="toolbar">
      <span className="sp" />
      <Capsule
        label={isCase ? "阅读状态" : "学习状态"}
        value={filter}
        options={filters.map((f) => ({ value: f.value, label: f.label, sub: String(filterCount(f.value)) }))}
        face={{ title: filters.find((f) => f.value === filter)!.label, sub: `${filterCount(filter)} 份` }}
        onChange={setFilter}
      />
    </div>
  );

  return (
    <div className={`page ${isCase ? "m-case" : "m-learn"}`} data-learning-library-page>
      <header className="ph">
        <span className="mchip mchip-lg"><Mark className="g" /></span>
        <div className="ph-t"><h1>{isCase ? "病例精读" : "疾病学习"}</h1></div>
        <div className="ph-act">
          <KnowledgeTransfer kind={kind} />
          <button className="btn btn-primary" type="button" disabled={!hydrated} onClick={() => setCreating(true)}>
            <Plus className="i" aria-hidden="true" />新增{isCase ? "病例" : "学习"}材料
          </button>
        </div>
      </header>

      {!hydrated ? (
        <section className="w" role="status" aria-live="polite">
          <span className="sk" style={{ height: "1.25rem", width: "30%" }} />
          <span className="sk" style={{ height: "10rem" }} />
          <span className="vh">正在读取本地阅读记录…</span>
        </section>
      ) : <>
      <div className="toolbar" role="search" aria-label={isCase ? "病例目录" : "疾病学习目录"}>
        <div className="search library-search">
          <Search className="i" aria-hidden="true" />
          <label className="vh" htmlFor={searchId}>{isCase ? "检索病例" : "检索疾病"}</label>
          <input
            ref={searchInput}
            className="input"
            id={searchId}
            type="search"
            placeholder="输入中文或英文关键词"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <button className="ibtn" type="button" aria-label="清空关键词" title="清空关键词" onClick={() => { setQuery(""); searchInput.current?.focus(); }}>
              <X className="i" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      <div className="kpis">
        <div className={`kpi ${isCase ? "m-case" : "m-learn"}`}>
          <span className="k"><Mark className="g" />{latestDate && latestDate !== period ? "最近一期" : isCase ? "本期病例" : "本期主题"}</span>
          <span className="v"><Roll value={latest.length} /><small>{isCase ? "篇" : "个"}</small></span>
          {latestDate ? <time className="s" dateTime={latestDate}>{latestDate}</time> : null}
        </div>
        <div className="kpi white">
          <span className="k">{isCase ? "阅读状态" : "学习状态"}</span>
          <div className="state-donut">
            <Donut size={76} stroke={11} parts={[{ value: counts.queued, color: "slate-200" }, { value: counts.progress, color: "info-500" }, { value: counts.done, color: "leaf-500" }]}>
              <span className="ring-c"><b><Roll value={ids.length} /></b><small>{isCase ? "篇" : "份"}</small></span>
            </Donut>
            <div className="legend legend-col" aria-label={`${isCase ? "未读" : "待学习"} ${counts.queued}，进行中 ${counts.progress}，已完成 ${counts.done}`}>
              <span><i style={{ background: "var(--slate-200)" }} />{isCase ? "未读" : "待学习"} {counts.queued}</span>
              <span><i style={{ background: "var(--info-500)" }} />进行中 {counts.progress}</span>
              <span><i style={{ background: "var(--leaf-500)" }} />已完成 {counts.done}</span>
            </div>
          </div>
        </div>
        <div className="kpi white">
          <span className="k">近 12 周{isCase ? "精读" : "学习"}<small className="kpi-note">本周 {thisWeek}</small></span>
          <div className="kpi-heat">
            <div role="img" aria-label={`近 12 周${isCase ? "精读" : "学习"}完成情况，本周 ${thisWeek} ${isCase ? "篇" : "个"}`}>
              <Heat weeks={weeks} color={isCase ? "coral" : "violet"} cell="0.6875rem" />
            </div>
            <div className="kpi-heat-stat">
              <b>{total12Weeks}<small>{isCase ? "篇" : "个"}</small></b>
              <span>累计</span>
            </div>
          </div>
        </div>
        <div className="kpi m-set">
          <span className="k"><FileText className="i" aria-hidden="true" />我的材料</span>
          <span className="v"><Roll value={mine.length} /><small>份</small></span>
          <span className="s">收藏 {bookmarked} · 个人笔记 {noted}</span>
        </div>
      </div>

      <div className="sec-t">
        <nav className="ptabs mod" aria-label="学习库">
          <Link href="/cases" aria-current={isCase ? "page" : undefined}>病例精读 Case</Link>
          <Link href="/learn" aria-current={isCase ? undefined : "page"}>疾病学习 Learn</Link>
        </nav>
      </div>

      <Suspense fallback={<p className="sub" role="status">正在读取文献目录…</p>}>
        <DailyLearningLibrary kind={kind} query={query} />
      </Suspense>

      {renderBuiltin ? renderBuiltin(query, filter, clear) : null}

      <PersonalLibrary kind={kind} query={query} filter={filter} toolbar={toolbar} creating={creating} onCreatingChange={setCreating} />
      </>}
    </div>
  );
}

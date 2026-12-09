"use client";

import { lessonPriorityLabels, ophthalmologySpecialtyLabels } from "@ophth-workbench/shared";
import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { KnowledgeLibrary, type LibraryFilter } from "@/components/knowledge-library";
import { LearnMark } from "@/components/navigation-icons";
import { ReadingBadge } from "@/components/reading-badge";
import { diseaseLessons } from "@/lib/builtin-knowledge";
import { librarySearchTerms, matchesLibraryTerms } from "@/lib/library-search";
import { useWorkbench } from "@/lib/workbench-store";

const priorityPill = { emergency: "bad", foundation: "mod", advanced: "" } as const;

/** 内置课程（生产环境为空，只有测试夹具会填充）。 */
function BuiltinLessons({ query, filter, clear }: { query: string; filter: LibraryFilter; clear: () => void }) {
  const { readingRecords } = useWorkbench();
  if (diseaseLessons.length === 0) return null;
  const terms = librarySearchTerms(query);
  const filtered = terms.length > 0 || filter !== "all";
  const all = diseaseLessons.map((lesson) => {
    const record = readingRecords.find((item) => item.kind === "lesson" && item.contentId === lesson.id);
    return { lesson, status: record?.status ?? "queued", bookmarked: record?.bookmarked ?? false };
  });
  // 当前课程：先接着学进行中的，再找未学的，都学完了回看第一个。筛选时不单列。
  const lead = all.find((entry) => entry.status === "in-progress") ?? all.find((entry) => entry.status === "queued") ?? all[0];
  const entries = filtered ? all.filter(({ lesson, status, bookmarked }) => {
    return matchesLibraryTerms(terms, [
      lesson.chineseName, lesson.englishName, ophthalmologySpecialtyLabels[lesson.specialty], lesson.specialty,
    ]) && (filter === "all" || (filter === "bookmarked" ? bookmarked : status === filter));
  }) : all.filter((entry) => entry !== lead);
  const shown = !filtered && lead ? [lead, ...entries] : entries;
  return (
    <section className="w" aria-labelledby="lesson-library-name">
      <header className="w-h">
        <span className="mchip"><LearnMark className="g" /></span>
        <h2 id="lesson-library-heading"><span id="lesson-library-name">内置课程</span><small>{filtered ? `${entries.length} 个符合筛选` : `${diseaseLessons.length} 个主题`}</small></h2>
        <span className="sp" />
        {filtered ? <button className="btn btn-sm btn-line" type="button" onClick={clear}>清空筛选</button> : null}
      </header>
      {filtered ? <p className="vh" role="status">找到 {entries.length} 个内置课程</p> : null}
      {shown.length ? (
        <ol className="lib-grid mat-grid">
          {shown.map((entry) => {
            const { lesson, status, bookmarked } = entry;
            const isLead = !filtered && entry === lead;
            return (
            <li key={lesson.id} className={isLead ? "lib-lead" : undefined}>
              <article className="lib-card mat-card">
                <div className="body">
                  <div className="chips">
                    {isLead ? <span className="pill dot info">{status === "in-progress" ? "继续学习" : status === "completed" ? "回看课程" : "当前课程"}</span> : null}
                    <span className={`pill${priorityPill[lesson.priority] ? ` ${priorityPill[lesson.priority]}` : ""}`}>{lessonPriorityLabels[lesson.priority]}</span><span className="pill">{ophthalmologySpecialtyLabels[lesson.specialty]}</span><ReadingBadge kind="lesson" status={status} bookmarked={bookmarked} />
                  </div>
                  <h3 className="tt" id={isLead ? "current-lesson-title" : undefined}>{lesson.chineseName}</h3>
                  <p className="en" lang="en">{lesson.englishName}</p>
                  <p className="sum">{lesson.oneLineRecognition}</p>
                </div>
                <div className="row-foot">
                  <span className="lic">更新 {lesson.review.contentUpdatedAt}</span>
                  <Link className="go" href={`/learn/${lesson.slug}`} aria-label={`学习 ${lesson.chineseName}`}>学习<ArrowRight className="i" aria-hidden="true" /></Link>
                </div>
              </article>
            </li>
            );
          })}
        </ol>
      ) : (
        <div className="empty">
          <h3>没有符合筛选的内置课程</h3>
          <p>{filter === "bookmarked" && terms.length === 0 ? "在课程页收藏后，可在这里集中回看。" : "调整检索词或学习状态，再找一个主题。"}</p>
          <button className="btn btn-soft" type="button" onClick={clear}>查看全部课程</button>
        </div>
      )}
    </section>
  );
}

export default function LearnClient() {
  return <KnowledgeLibrary kind="lesson" renderBuiltin={(query, filter, clear) => <BuiltinLessons query={query} filter={filter} clear={clear} />} />;
}

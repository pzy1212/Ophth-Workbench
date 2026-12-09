"use client";

import { ophthalmologySpecialtyLabels } from "@ophth-workbench/shared";
import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { KnowledgeLibrary, type LibraryFilter } from "@/components/knowledge-library";
import { CaseMark } from "@/components/navigation-icons";
import { ReadingBadge } from "@/components/reading-badge";
import { caseReports, sources } from "@/lib/builtin-knowledge";
import { librarySearchTerms, matchesLibraryTerms } from "@/lib/library-search";
import { useWorkbench } from "@/lib/workbench-store";

/** 内置病例（生产环境为空，只有测试夹具会填充）：与每日内容同样的卡片，接受同一组检索与筛选。 */
function BuiltinCases({ query, filter, clear }: { query: string; filter: LibraryFilter; clear: () => void }) {
  const { readingRecords } = useWorkbench();
  if (caseReports.length === 0) return null;
  const terms = librarySearchTerms(query);
  const filtered = terms.length > 0 || filter !== "all";
  const all = caseReports.map((caseReport) => {
    const record = readingRecords.find((item) => item.kind === "case" && item.contentId === caseReport.id);
    return { caseReport, status: record?.status ?? "queued", bookmarked: record?.bookmarked ?? false };
  });
  // 推荐一篇：先接着读进行中的，再找未读的，都读完了回看第一篇。筛选时不单列。
  const lead = all.find((entry) => entry.status === "in-progress") ?? all.find((entry) => entry.status === "queued") ?? all[0];
  const entries = filtered ? all.filter(({ caseReport, status, bookmarked }) => {
    return matchesLibraryTerms(terms, [
      caseReport.chineseTitle, caseReport.originalTitle, ophthalmologySpecialtyLabels[caseReport.specialty], caseReport.specialty,
    ]) && (filter === "all" || (filter === "bookmarked" ? bookmarked : status === filter));
  }) : all.filter((entry) => entry !== lead);
  const shown = !filtered && lead ? [lead, ...entries] : entries;
  return (
    <section className="w" aria-labelledby="case-library-name">
      <header className="w-h">
        <span className="mchip"><CaseMark className="g" /></span>
        <h2 id="case-library-heading"><span id="case-library-name">内置病例</span><small>{filtered ? `${entries.length} 篇符合筛选` : `${caseReports.length} 篇精读`}</small></h2>
        <span className="sp" />
        {filtered ? <button className="btn btn-sm btn-line" type="button" onClick={clear}>清空筛选</button> : null}
      </header>
      {filtered ? <p className="vh" role="status">找到 {entries.length} 篇内置病例</p> : null}
      {shown.length ? (
        <ol className="lib-grid mat-grid">
          {shown.map((entry) => {
            const { caseReport, status, bookmarked } = entry;
            const isLead = !filtered && entry === lead;
            const primary = sources.find((source) => caseReport.sourceIds.includes(source.id) && source.kind !== "synthetic-case");
            return (
              <li key={caseReport.id} className={isLead ? "lib-lead" : undefined}>
                <article className="lib-card mat-card">
                  <div className="body">
                    <div className="chips">
                      {isLead ? <span className="pill dot info">{status === "in-progress" ? "继续精读" : status === "completed" ? "回看精读" : "本期精读"}</span> : null}
                      <span className="pill">{ophthalmologySpecialtyLabels[caseReport.specialty]}</span><span className="pill">合成病例</span><ReadingBadge kind="case" status={status} bookmarked={bookmarked} />
                    </div>
                    <h3 className="tt" id={isLead ? "featured-case-heading" : undefined}>{caseReport.chineseTitle}</h3>
                    <p className="en" lang="en">{caseReport.originalTitle}</p>
                    <p className="sum">{caseReport.selectionReason}</p>
                  </div>
                  <div className="row-foot">
                    <span className="lic">更新 {caseReport.review.contentUpdatedAt} · {primary?.organizationOrJournal ?? "合成教学来源"}</span>
                    <Link className="go" href={`/cases/${caseReport.slug}`} aria-label={`阅读 ${caseReport.chineseTitle}`}>阅读<ArrowRight className="i" aria-hidden="true" /></Link>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="empty">
          <h3>没有符合筛选的内置病例</h3>
          <p>{filter === "bookmarked" && terms.length === 0 ? "在病例阅读页收藏后，可在这里集中回看。" : "调整检索词或阅读状态，再找一篇。"}</p>
          <button className="btn btn-soft" type="button" onClick={clear}>查看全部病例</button>
        </div>
      )}
    </section>
  );
}

export default function CasesClient() {
  return <KnowledgeLibrary kind="case" renderBuiltin={(query, filter, clear) => <BuiltinCases query={query} filter={filter} clear={clear} />} />;
}

"use client";

import {
  isDailyLearningEntry,
  isDailyLearningId,
  ophthalmologySpecialtyLabels,
  type DailyLearningEntry,
  type DailyLearningKind,
} from "@ophth-workbench/shared";
import { ArrowLeft, ExternalLink, RefreshCcw } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";

import { LessonQuiz } from "@/components/lesson-quiz";
import { LearningFigureViewer } from "@/components/learning-figure-viewer";
import { DailyLearningContent } from "@/components/daily-learning-content";
import { ReadingControls } from "@/components/reading-controls";
import { useSync } from "@/components/sync-provider";
import { learningFigureAnchor, learningFigurePlacements, type LearningFigurePlacement } from "@/lib/learning-figure-placement";


type LoadResult = {
  id: string;
  attempt: number;
  entry: DailyLearningEntry | null;
  error: string | null;
  status: "ready" | "error" | "signed-out" | "not-found";
};

function EvidenceLinks({ entry, ids }: { entry: DailyLearningEntry; ids: readonly string[] }) {
  return ids.length > 0 ? <span className="cites" aria-label="证据引用">
    {ids.map((id) => {
      const index = entry.evidence.findIndex((evidence) => evidence.id === id);
      return index < 0 ? null : <a key={id} className="cite" href={`#daily-evidence-${index + 1}`} aria-label={`查看证据 ${index + 1}`}>[{index + 1}]</a>;
    })}
  </span> : null;
}

export function DailyLearningDetail({ kind, contentId }: { kind: DailyLearningKind; contentId: string }) {
  const sync = useSync();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(null);
  const validId = isDailyLearningId(contentId, kind);
  const canRead = sync.authenticated && sync.configured && validId;
  // Forget the previous session before rendering another authorized view.
  // Keeping only a display gate would revive its article during a new login.
  if (!canRead && result !== null) setResult(null);
  const entry = canRead && result?.id === contentId ? result.entry : null;
  const loading = canRead && (result?.id !== contentId || result.attempt !== attempt);
  const currentResult = result?.id === contentId ? result : null;
  const sections = entry?.sections.filter((section) => kind === "case"
    ? section.key !== "vocabulary"
    : section.items.some((item) => item.text !== "原文未报告") || (section.key === "imaging" && entry.figures.length > 0)) ?? [];
  const figurePlacements = entry ? learningFigurePlacements(entry) : [];
  if (entry?.figures.length && !sections.some((section) => section.key === "imaging")) {
    sections.push({ key: "imaging", title: kind === "case" ? "多模态影像" : "影像阅片", items: [] });
  }
  const originalFigures = figurePlacements.find((placement) => placement.itemIndex === null);
  const overviewItems = sections.find((section) => section.key === "recognition")?.items.filter((item) => item.text !== "原文未报告") ?? [];
  const libraryHref = kind === "case" ? "/cases" : "/learn";
  const libraryName = kind === "case" ? "病例精读" : "疾病学习";
  const refreshSession = sync.refresh;

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => {
      if (!active) return;
      active = false;
      controller.abort();
      setResult((previous) => ({ id: contentId, attempt, entry: previous?.id === contentId ? previous.entry : null,
        error: "读取超时，请稍后重试。", status: "error" }));
    }, 15_000);
    async function load() {
      try {
        const response = await fetch(`/api/sync/learning/${encodeURIComponent(contentId)}`, {
          credentials: "same-origin", cache: "no-store", redirect: "error", signal: controller.signal,
        });
        if (!active) return;
        if (response.status === 401 || response.status === 404) {
          setResult({ id: contentId, attempt, entry: null, error: null, status: response.status === 401 ? "signed-out" : "not-found" });
          if (response.status === 401) void refreshSession();
          return;
        }
        if (!response.ok) throw new Error("unavailable");
        const candidate: unknown = await response.json();
        if (!isDailyLearningEntry(candidate) || candidate.id !== contentId || candidate.kind !== kind) throw new Error("invalid");
        if (active) setResult({ id: contentId, attempt, entry: candidate, error: null, status: "ready" });
      } catch {
        if (active) setResult((previous) => ({
          id: contentId, attempt, entry: previous?.id === contentId ? previous.entry : null,
          error: "这份内容暂时无法读取，请稍后重试。", status: "error",
        }));
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => { active = false; controller.abort(); clearTimeout(timeout); };
  }, [attempt, canRead, contentId, kind, refreshSession]);

  function retry() {
    setAttempt((value) => value + 1);
  }

  function renderFigures(placement: LearningFigurePlacement | undefined) {
    if (!entry || !placement) return null;
    return <div className="inline-figs">{placement.figures.map((figure) => <div key={figure.id} id={learningFigureAnchor(kind, placement, figure.id)} data-inline-figure={figure.id}>
      <LearningFigureViewer figures={entry.figures} sources={entry.sources} inlineFigureId={figure.id} />
    </div>)}</div>;
  }

  function inlineFigures(sectionKey: string, itemIndex: number) {
    return renderFigures(figurePlacements.find((item) => item.sectionKey === sectionKey && item.itemIndex === itemIndex));
  }

  const loginNeeded = !sync.authenticated && sync.configured || currentResult?.status === "signed-out";

  const tocItems = entry ? [
    ...sections.map((section) => ({ id: `daily-section-${section.key}`, title: section.title })),
    { id: "daily-figures", title: "图像来源与许可" },
    ...(kind === "lesson" ? [{ id: "daily-quiz", title: "五题自测" }] : []),
    { id: "daily-evidence", title: "原文证据" },
  ] : [];
  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className={`page ${kind === "case" ? "m-case" : "m-learn"}`} data-learning-reader>
      <nav className="back-nav" aria-label="面包屑"><Link className="back" href={libraryHref}><ArrowLeft className="i" aria-hidden="true" />{libraryName}</Link><span aria-hidden="true">/</span><span aria-current="page">每日文献</span></nav>
      {!validId || currentResult?.status === "not-found" ? <section className="w reader-state"><h1>未找到这份每日内容</h1><Link className="btn btn-sm btn-line" href={libraryHref}>返回{libraryName}</Link></section>
        : loginNeeded ? <section className="w reader-state"><h1>登录后继续阅读</h1><p>这份内容保存在你的私人服务器。</p><Link className="btn btn-sm btn-primary" href="/settings#sync-settings-title">前往设置登录</Link></section>
          : !sync.configured ? <section className="w reader-state"><h1>每日文献</h1><p>{sync.phase === "disabled" ? "正在检查私人服务…" : "私人服务尚未配置。"}</p><Link className="btn btn-sm btn-line" href="/settings#sync-settings-title">查看服务设置</Link></section>
            : !entry ? <section className="w reader-state" aria-busy={loading}><h1>每日{kind === "case" ? "病例精读" : "疾病学习"}</h1>
              {loading ? <p role="status">正在读取正文与原文证据…</p> : <><p className="field-error" role="alert">{currentResult?.error ?? "这份内容暂时无法读取。"}</p><button className="btn btn-sm btn-line" type="button" onClick={retry}>重试读取</button></>}
            </section> : <>
              <header className="hero">
                <div>
                  <div className="chips"><span className="pill">{ophthalmologySpecialtyLabels[entry.specialty]}</span><span className="pill">整理于 <time dateTime={entry.date}>{entry.date}</time></span></div>
                  <h1>{entry.title}</h1>
                  <p className="en" lang="en">{entry.englishTitle}</p>
                  <p className="lead">{entry.summary}{kind === "case" ? <EvidenceLinks entry={entry} ids={entry.summaryEvidenceIds} /> : null}</p>
                  {loading ? <p className="sub" role="status">正在更新，当前正文仍保留。</p> : currentResult?.error ? <p className="field-error" role="alert">{currentResult.error}当前正文已保留。</p> : null}
                </div>
                <ReadingControls
                  key={entry.id}
                  kind={kind}
                  contentId={entry.id}
                  contentTitle={entry.title}
                  extra={<div className="row"><span>{entry.sources.length} 个原文来源 · {entry.evidence.length} 条证据定位</span>
                    <button className="ibtn" type="button" aria-label="重新读取" title="重新读取" disabled={loading} onClick={retry}><RefreshCcw className="i" aria-hidden="true" /></button></div>}
                />
              </header>
              <div className="art-grid">
                <article className="art-card" aria-label="每日文献正文">
                  {sections.map((section, index) => <section key={section.key} className="art-sec" id={`daily-section-${section.key}`}>
                    <span className="sec-num" aria-hidden="true">{pad(index + 1)}</span><h2>{section.title}</h2>
                    <div className="body">
                      {kind === "lesson" || ["imaging", "diagnostic-timeline", "differential", "treatment"].includes(section.key) ? (
                        <DailyLearningContent
                          lesson={kind === "lesson"}
                          sectionKey={section.key}
                          items={section.key === "imaging" && originalFigures && section.items.length === 1 && section.items[0]?.text === "原文未报告" ? [] : section.items}
                          citations={kind === "lesson" && section.key === "recognition" ? undefined : (ids) => <EvidenceLinks entry={entry} ids={ids} />}
                          afterItem={(itemIndex) => inlineFigures(section.key, itemIndex)}
                        />
                      ) : section.items.map((item, itemIndex) => <Fragment key={itemIndex}><p>{item.text}<EvidenceLinks entry={entry} ids={item.evidenceIds} /></p>{inlineFigures(section.key, itemIndex)}</Fragment>)}
                      {section.key === "imaging" && (originalFigures ? (
                        <div className="imaging-originals">
                          <h3>原文配图与图注</h3>
                          {renderFigures(originalFigures)}
                        </div>
                      ) : !entry.figures.length ? <p className="sub">本节暂无可展示的原文影像。</p> : null)}
                    </div>
                  </section>)}
                  <section className="art-sec" id="daily-figures">
                    <span className="sec-num" aria-hidden="true">{pad(sections.length + 1)}</span><h2>图像来源与许可</h2>
                    <div className="body">
                      {!entry.figures.length ? <p>本期未收录图像。可从来源原文查看相关图表。</p> : null}
                      {entry.figures.length ? (
                        <div className="table-wrap">
                          <table className="lic-table">
                            <caption className="vh">图像署名与许可</caption>
                            <thead><tr><th scope="col">图号</th><th scope="col">署名</th><th scope="col">许可</th><th scope="col">原文</th></tr></thead>
                            <tbody>
                              {entry.figures.map((figure) => {
                                const source = entry.sources.find((item) => item.id === figure.sourceId)!;
                                const placement = figurePlacements.find((item) => item.figures.some((image) => image.id === figure.id));
                                return <tr key={figure.id}>
                                  <td>
                                    {placement ? <a href={`#${learningFigureAnchor(kind, placement, figure.id)}`}>{figure.figureNumber ?? "原文图像"} · 回到正文配图</a> : <b>{figure.figureNumber ?? "原文图像"}</b>}
                                    {!placement ? <p className="lic-cap">{figure.caption}</p> : null}
                                    <p className="lic-cap">来源：<a href={`#daily-source-${source.id}`}>{source.title}</a></p>
                                  </td>
                                  <td>{figure.credit ?? "原文未报告"}</td>
                                  <td>{figure.license ?? "原文未报告"}</td>
                                  <td><a className="more" href={figure.url ?? source.url} target="_blank" rel="noopener noreferrer">在原文中查看图像<ExternalLink className="i" aria-hidden="true" /></a></td>
                                </tr>;
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                    </div>
                  </section>
                  {kind === "lesson" ? <section className="art-sec" id="daily-quiz">
                    <span className="sec-num" aria-hidden="true">{pad(sections.length + 2)}</span><h2>五题自测</h2>
                    <div className="body">
                      <LessonQuiz contentId={entry.id} contentTitle={entry.title} questions={entry.quiz} />
                      <div className="quiz-evidence" aria-label="自测题证据索引">{entry.quiz.map((question, index) => <span className="sub" key={question.id}>第 {index + 1} 题<EvidenceLinks entry={entry} ids={question.evidenceIds} /></span>)}</div>
                    </div>
                  </section> : null}
                  <section className="art-sec" id="daily-evidence">
                    <span className="sec-num" aria-hidden="true">{pad(tocItems.length)}</span><h2>原文证据</h2>
                    <div className="body">
                      {kind === "lesson" ? <details>
                        <summary>摘要与概述的出处</summary>
                        <div className="quiz-evidence">
                          <span className="sub">摘要<EvidenceLinks entry={entry} ids={entry.summaryEvidenceIds} /></span>
                          {overviewItems.map((item, index) => <span className="sub" key={index}>概述第 {index + 1} 段<EvidenceLinks entry={entry} ids={item.evidenceIds} /></span>)}
                        </div>
                      </details> : null}
                      <ol className="evidence-list">{entry.evidence.map((evidence, index) => {
                        const source = entry.sources.find((item) => item.id === evidence.sourceId)!;
                        return <li key={evidence.id} id={`daily-evidence-${index + 1}`} className="quote">
                          <h3>[{index + 1}] {evidence.locator}</h3><blockquote>{evidence.quote}</blockquote>
                          <a className="more" href={source.url} target="_blank" rel="noopener noreferrer">{source.title}<ExternalLink className="i" aria-hidden="true" /></a>
                        </li>;
                      })}</ol>
                    </div>
                  </section>
                </article>
                <aside className="rail" aria-label="阅读导航与来源">
                  <nav className="rail-card" aria-label="每日文献章节">
                    <h2>本页目录<small>{tocItems.length} 节</small></h2>
                    <Toc items={tocItems} />
                  </nav>
                  <section className="rail-card" aria-labelledby="daily-sources-h">
                    <h2 id="daily-sources-h">来源记录</h2>
                    {entry.sources.map((source) => <section key={source.id} id={`daily-source-${source.id}`} className="src-card" aria-label={`来源：${source.title}`}>
                      <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
                      <dl className="kv">
                        <dt>发表日期</dt><dd className={source.publicationDate ? "num" : "nr"}>{source.publicationDate ?? "原文未报告"}</dd>
                        <dt>查阅日期</dt><dd className="num">{source.accessedAt}</dd>
                        <dt>DOI</dt><dd className={source.doi ? undefined : "nr"}>{source.doi ?? "原文未报告"}</dd>
                        <dt>PMID</dt><dd className={source.pmid ? undefined : "nr"}>{source.pmid ?? "原文未报告"}</dd>
                        <dt>PMCID</dt><dd className={source.pmcid ? undefined : "nr"}>{source.pmcid ?? "原文未报告"}</dd>
                        <dt>原文许可</dt><dd>{source.license}</dd>
                      </dl>
                    </section>)}
                  </section>
                </aside>
              </div>
            </>}
    </div>
  );
}

/** 本页目录：滚动时高亮当前所在的一节，读过的节标成实心。 */
function Toc({ items }: { items: readonly { id: string; title: string }[] }) {
  const key = items.map((item) => item.id).join("|");
  // 还没滚到任何一节时（页面顶部）高亮第一节。
  const [current, setCurrent] = useState<string | null>(items[0]?.id ?? null);
  useEffect(() => {
    const targets = key.split("|").map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    if (!targets.length || typeof IntersectionObserver !== "function") return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver((records) => {
      records.forEach((record) => {
        if (record.isIntersecting) visible.set(record.target.id, record.boundingClientRect.top);
        else visible.delete(record.target.id);
      });
      const first = targets.find((el) => visible.has(el.id));
      if (first) setCurrent(first.id);
    }, { rootMargin: "-10% 0px -55% 0px" });
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [key]);
  const currentIndex = items.findIndex((item) => item.id === current);
  return (
    <div className="toc">
      {items.map((item, index) => (
        <a key={item.id} href={`#${item.id}`} className={currentIndex > index ? "done" : undefined} aria-current={current === item.id ? "true" : undefined}>{item.title}</a>
      ))}
    </div>
  );
}

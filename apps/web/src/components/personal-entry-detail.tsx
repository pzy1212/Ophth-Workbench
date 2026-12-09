"use client";

import { ophthalmologySpecialtyLabels, type PersonalKnowledgeEntry, type ReadingKind } from "@ophth-workbench/shared";
import { ArrowLeft, ExternalLink, Pencil, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useId, useRef, useState } from "react";

import { PersonalEntryDialog } from "@/components/personal-library";
import { KnowledgeTransfer } from "@/components/knowledge-transfer";
import { ReadingControls } from "@/components/reading-controls";
import { formatClock, getLocalIsoDate } from "@/lib/format";
import { useWorkbench, type RemovedPersonalEntry } from "@/lib/workbench-store";


export function PersonalEntryDetail({ kind, contentId }: { kind: ReadingKind; contentId: string }) {
  const { hydrated, persistenceStatus, personalEntries, removePersonalEntry, restorePersonalEntry } = useWorkbench();
  const entry = personalEntries.find((item) => item.kind === kind && item.id === contentId);
  const [editing, setEditing] = useState<PersonalKnowledgeEntry | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [removed, setRemoved] = useState<RemovedPersonalEntry | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState("");
  const deleteRef = useRef<HTMLButtonElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const sourceHeadingId = useId();
  const closeEditor = useCallback(() => setEditing(null), []);
  const libraryHref = kind === "case" ? "/cases" : "/learn";
  const libraryLabel = kind === "case" ? "病例精读" : "疾病学习";

  function cancelDelete() {
    setConfirmingDelete(false);
    window.requestAnimationFrame(() => deleteRef.current?.focus());
  }

  function confirmDelete() {
    const result = removePersonalEntry(contentId);
    if (!result) {
      setError("材料未能删除，请返回列表检查后重试。");
      return;
    }
    setRemoved(result);
    setConfirmingDelete(false);
    setError("");
    window.requestAnimationFrame(() => undoRef.current?.focus());
  }

  function undoDelete() {
    if (!removed) return;
    if (!restorePersonalEntry(removed)) {
      setError("材料未能恢复，记录可能已存在。请返回列表检查后重试。");
      return;
    }
    setRemoved(null);
    setAnnouncement("材料与学习记录已恢复。");
    setError("");
    window.requestAnimationFrame(() => editRef.current?.focus());
  }

  return (
    <div className={`page ${kind === "case" ? "m-case" : "m-learn"}`} data-learning-reader>
      <nav className="back-nav" aria-label="面包屑">
        <Link className="back" href={libraryHref}><ArrowLeft className="i" aria-hidden="true" />{libraryLabel}</Link>
        <span aria-hidden="true">/</span><span>我的材料</span>
      </nav>
      {!hydrated ? <section className="w reader-state" role="status"><h1>个人材料</h1><p>正在读取正文与来源…</p></section>
        : removed && !entry ? <section className="w reader-state">
          <h1>材料已删除</h1>
          <p role="status">“{removed.entry.title}”及关联学习记录已移除。{persistenceStatus !== "saved" ? "更改尚未保存到浏览器。" : ""}</p>
          <div className="reader-acts"><button ref={undoRef} className="btn btn-sm btn-primary" type="button" onClick={undoDelete}><RotateCcw className="i" aria-hidden="true" />撤销删除</button><Link className="btn btn-sm btn-line" href={libraryHref}>返回列表</Link></div>
        </section>
          : !entry ? <section className="w reader-state"><h1>未找到这份材料</h1><p>当前浏览器中没有对应记录。材料可能已删除，或保存在另一个浏览器中。</p><Link className="btn btn-sm btn-line" href={libraryHref}>返回{libraryLabel}</Link></section>
            : <>
              <header className="hero">
                <div>
                  <div className="chips"><span className="pill">{ophthalmologySpecialtyLabels[entry.specialty]}</span><span className="pill">编辑于 <time dateTime={entry.updatedAt}>{getLocalIsoDate(new Date(entry.updatedAt))} {formatClock(entry.updatedAt)}</time></span></div>
                  <h1>{entry.title}</h1>
                  {entry.englishTitle ? <p className="en" lang="en">{entry.englishTitle}</p> : null}
                  <div className="reader-acts hero-acts">
                    <KnowledgeTransfer kind={kind} entry={entry} className="btn btn-sm btn-line" />
                    <button ref={editRef} className="btn btn-sm btn-line" type="button" onClick={() => setEditing(entry)}><Pencil className="i" aria-hidden="true" />编辑材料</button>
                    <button ref={deleteRef} className="btn btn-sm btn-danger" type="button" onClick={() => setConfirmingDelete(true)}><Trash2 className="i" aria-hidden="true" />删除材料</button>
                  </div>
                  {confirmingDelete ? <div className="confirm" role="group" aria-label={`确认删除材料：${entry.title}`} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); cancelDelete(); } }}>
                    <span>确认删除“{entry.title}”及关联学习记录？可在删除后撤销。</span>
                    <div className="r"><button className="btn btn-sm btn-line" type="button" autoFocus onClick={cancelDelete}>取消</button><button className="btn btn-sm btn-danger-solid" type="button" onClick={confirmDelete}>确认删除</button></div>
                  </div> : null}
                  {announcement ? <p className="sub" role="status">{persistenceStatus === "saved" ? announcement : "修改仅保留在当前页面，尚未保存到浏览器。"}</p> : null}
                </div>
                <ReadingControls key={entry.id} kind={kind} contentId={entry.id} />
              </header>
              <div className="art-grid">
                <article className="art-card" aria-label="材料正文">
                  <section className="art-sec">
                    <span className="sec-num" aria-hidden="true">01</span><h2>正文</h2>
                    <div className="body"><div className="note-body">{entry.body}</div></div>
                  </section>
                </article>
                <aside className="rail" aria-labelledby={sourceHeadingId}>
                  <div className="rail-card">
                    <h2 id={sourceHeadingId}>来源记录</h2>
                    <div className="src-card">
                      {entry.sourceUrl ? <a href={entry.sourceUrl} target="_blank" rel="noopener noreferrer">{entry.sourceTitle}<ExternalLink className="i" aria-hidden="true" /></a> : <b>{entry.sourceTitle}</b>}
                      <dl className="kv">
                        <dt>发布日期</dt><dd className={entry.sourceDate ? "num" : "nr"}>{entry.sourceDate ? <time dateTime={entry.sourceDate}>{entry.sourceDate}</time> : "原文未报告"}</dd>
                        <dt>查阅日期</dt><dd className="num"><time dateTime={entry.accessedAt}>{entry.accessedAt}</time></dd>
                        <dt>DOI</dt><dd className={entry.doi ? undefined : "nr"}>{entry.doi ?? "原文未报告"}</dd>
                        <dt>PMID</dt><dd className={entry.pmid ? undefined : "nr"}>{entry.pmid ?? "原文未报告"}</dd>
                      </dl>
                    </div>
                  </div>
                </aside>
              </div>
            </>}
      {editing ? <PersonalEntryDialog key={editing.id} kind={kind} entry={editing} onClose={closeEditor} onSaved={() => { setAnnouncement("材料已更新。"); closeEditor(); }} /> : null}
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </div>
  );
}

"use client";

import {
  ophthalmologySpecialties,
  ophthalmologySpecialtyLabels,
  type PersonalKnowledgeEntry,
  type ReadingKind,
} from "@ophth-workbench/shared";
import { ArrowRight, FileText, Plus, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { CaseMark, LearnMark } from "@/components/navigation-icons";
import { ReadingBadge } from "@/components/reading-badge";
import { getLocalIsoDate } from "@/lib/format";
import { librarySearchTerms, matchesLibraryTerms } from "@/lib/library-search";
import { isIsoDate, isSourceUrl } from "@/lib/snapshot-schema";
import { useDialog } from "@/lib/use-dialog";
import { useWorkbench, type PersonalEntryInput } from "@/lib/workbench-store";


export function personalEntryHref(entry: Pick<PersonalKnowledgeEntry, "kind" | "id">) {
  return `/${entry.kind === "case" ? "cases" : "learn"}/notes/${encodeURIComponent(entry.id)}`;
}

export function PersonalLibrary({ kind, query = "", filter = "all", toolbar, creating: creatingProp, onCreatingChange }: {
  kind: ReadingKind;
  query?: string;
  filter?: string;
  /** 页面放在“我的材料”标题下面的筛选。 */
  toolbar?: ReactNode;
  /** 页面头部的“新增材料”按钮也能打开同一个表单。 */
  creating?: boolean;
  onCreatingChange?: (creating: boolean) => void;
}) {
  const { hydrated, personalEntries, readingRecords, persistenceStatus } = useWorkbench();
  const [ownCreating, setOwnCreating] = useState(false);
  const creating = creatingProp ?? ownCreating;
  const setCreating = useCallback((value: boolean) => (onCreatingChange ?? setOwnCreating)(value), [onCreatingChange]);
  const [addedEntry, setAddedEntry] = useState<PersonalKnowledgeEntry | null>(null);
  const close = useCallback(() => setCreating(false), [setCreating]);
  const headingId = useId();
  const kindLabel = kind === "case" ? "病例材料" : "学习材料";
  const entries = personalEntries.filter((entry) => entry.kind === kind);
  const recentlyAdded = addedEntry ? entries.find((entry) => entry.id === addedEntry.id) : null;
  const queryTerms = librarySearchTerms(query);
  const matches = entries.filter((entry) => {
    const reading = readingRecords.find((record) => record.kind === kind && record.contentId === entry.id);
    const matchesFilter = filter === "all" || (filter === "bookmarked"
      ? reading?.bookmarked
      : (reading?.status ?? "queued") === filter);
    return matchesFilter && matchesLibraryTerms(queryTerms, [
      entry.title, entry.englishTitle, entry.specialty, ophthalmologySpecialtyLabels[entry.specialty],
      entry.body, entry.sourceTitle, entry.doi, entry.pmid,
    ]);
  }).sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));

  return (
    <section className={`w ${kind === "case" ? "m-case" : "m-learn"}`} aria-labelledby={`${headingId}-name`}>
      <header className="w-h">
        <span className="mchip"><FileText className="i" aria-hidden="true" /></span>
        <h2 id={headingId}><span id={`${headingId}-name`}>我的材料</span>{entries.length ? <small>{entries.length} 份</small> : null}</h2>
      </header>
      {toolbar}
      {recentlyAdded ? (
        <p className="sync-note" role="status">
          {persistenceStatus === "saved" ? `已添加“${recentlyAdded.title}”。` : `“${recentlyAdded.title}”已添加到当前页面，尚未保存到浏览器。`}
          <Link className="more" href={personalEntryHref(recentlyAdded)}>阅读材料<ArrowRight className="i" aria-hidden="true" /></Link>
        </p>
      ) : null}
      {!hydrated ? (
        <p className="sub" role="status">正在读取个人材料…</p>
      ) : matches.length ? (
        <ol className="lib-grid mat-grid">
          {matches.map((entry) => {
            const reading = readingRecords.find((record) => record.kind === kind && record.contentId === entry.id);
            const status = reading?.status ?? "queued";
            return (
              <li className="lib-card mat-card" key={entry.id}>
                <div className="body">
                  <div className="chips">
                    <span className="pill">{ophthalmologySpecialtyLabels[entry.specialty]}</span>
                    <ReadingBadge kind={kind} status={status} bookmarked={reading?.bookmarked} />
                  </div>
                  <h3 className="tt"><Link href={personalEntryHref(entry)}>{entry.title}</Link></h3>
                  {entry.englishTitle ? <p className="en" lang="en">{entry.englishTitle}</p> : null}
                  <p className="sum">{entry.body}</p>
                </div>
                <div className="row-foot">
                  <span className="lic">{entry.sourceTitle} · 查阅于 <time dateTime={entry.accessedAt}>{entry.accessedAt}</time></span>
                  <Link className="go" href={personalEntryHref(entry)} aria-label={`阅读 ${entry.title}`}>阅读<ArrowRight className="i" aria-hidden="true" /></Link>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="empty">
          <span className="empty-art" aria-hidden="true"><i /><i /><i><Plus className="i" /></i></span>
          <h3>{entries.length ? "没有符合筛选的个人材料" : `还没有个人${kindLabel}`}</h3>
          {!entries.length ? (
            <button className="btn btn-soft" type="button" disabled={!hydrated} onClick={() => setCreating(true)}><Plus className="i" aria-hidden="true" />新增{kindLabel}</button>
          ) : null}
        </div>
      )}
      {creating ? <PersonalEntryDialog kind={kind} onClose={close} onSaved={(entry) => { setAddedEntry(entry); close(); }} /> : null}
    </section>
  );
}

type PersonalEntryDraft = Omit<PersonalEntryInput, "sourceDate" | "accessedAt"> & { sourceDate: string | null; accessedAt: string };

function entryDraft(kind: ReadingKind, entry?: PersonalKnowledgeEntry): PersonalEntryDraft {
  return {
    kind,
    title: entry?.title ?? "",
    englishTitle: entry?.englishTitle ?? "",
    specialty: entry?.specialty ?? "anterior-segment",
    body: entry?.body ?? "",
    sourceTitle: entry?.sourceTitle ?? "",
    sourceUrl: entry?.sourceUrl ?? "",
    sourceDate: entry?.sourceDate ?? null,
    accessedAt: entry?.accessedAt ?? getLocalIsoDate(),
    doi: entry?.doi ?? "",
    pmid: entry?.pmid ?? "",
  };
}

function entryVersion(entry: PersonalKnowledgeEntry) {
  return JSON.stringify([entry.id, entry.createdAt, entry.updatedAt, entryDraft(entry.kind, entry)]);
}

export function PersonalEntryDialog({ kind, entry, onClose, onSaved }: {
  kind: ReadingKind;
  entry?: PersonalKnowledgeEntry;
  onClose: () => void;
  onSaved: (entry: PersonalKnowledgeEntry) => void;
}) {
  const { hydrated, personalEntries, savePersonalEntry } = useWorkbench();
  const dialogRef = useRef<HTMLElement>(null);
  const fieldPrefix = useId();
  const [draft, setDraft] = useState<PersonalEntryDraft>(() => entryDraft(kind, entry));
  const [baseline, setBaseline] = useState(() => entry ? entryVersion(entry) : null);
  const [baselineDraft, setBaselineDraft] = useState(() => JSON.stringify(draft));
  const [errors, setErrors] = useState<Partial<Record<keyof PersonalEntryInput | "save", string>>>({});
  useDialog(true, dialogRef, onClose);
  const title = `${entry ? "编辑" : "新增"}${kind === "case" ? "病例材料" : "学习材料"}`;
  const latestEntry = entry ? personalEntries.find((item) => item.id === entry.id && item.kind === kind) : undefined;
  const latestVersion = latestEntry ? entryVersion(latestEntry) : null;
  const missing = Boolean(entry && !latestEntry);
  const dirty = JSON.stringify(draft) !== baselineDraft;
  if (latestEntry && latestVersion !== baseline && !dirty) {
    const latestDraft = entryDraft(kind, latestEntry);
    setDraft(latestDraft);
    setBaselineDraft(JSON.stringify(latestDraft));
    setBaseline(latestVersion);
    setErrors({});
  }
  const conflict = Boolean(latestEntry && latestVersion !== baseline && dirty);

  function resolveConflict(useLatest: boolean) {
    if (!latestEntry) return;
    const latestDraft = entryDraft(kind, latestEntry);
    setBaseline(latestVersion);
    setBaselineDraft(JSON.stringify(latestDraft));
    if (useLatest) setDraft(latestDraft);
    setErrors({});
    dialogRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }

  function update<K extends keyof PersonalEntryDraft>(field: K, value: PersonalEntryDraft[K]) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined, save: undefined }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || missing || conflict) return;
    const nextErrors: typeof errors = {};
    if (!draft.title.trim()) nextErrors.title = "请填写中文标题。";
    if (!draft.body.trim()) nextErrors.body = "请填写材料正文。";
    if (!draft.sourceTitle.trim()) nextErrors.sourceTitle = "请填写来源题名。";
    if (draft.sourceUrl?.trim() && !isSourceUrl(draft.sourceUrl.trim())) nextErrors.sourceUrl = "请填写完整的 http 或 https 来源链接。";
    const sourceDate = isIsoDate(draft.sourceDate) ? draft.sourceDate : null;
    const accessedAt = isIsoDate(draft.accessedAt) ? draft.accessedAt : null;
    if (draft.sourceDate && !sourceDate) nextErrors.sourceDate = "请选择有效的发布日期。";
    if (!accessedAt) nextErrors.accessedAt = "请选择有效的查阅日期。";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length || !accessedAt) {
      window.requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const saved = savePersonalEntry({
      ...draft,
      title: draft.title.trim(),
      body: draft.body.trim(),
      sourceTitle: draft.sourceTitle.trim(),
      englishTitle: draft.englishTitle?.trim() || null,
      sourceUrl: draft.sourceUrl?.trim() || null,
      sourceDate,
      accessedAt,
      doi: draft.doi?.trim() || null,
      pmid: draft.pmid?.trim() || null,
    }, entry?.id);
    if (!saved) {
      setErrors({ save: "材料未能更新，请检查字段后重试；原材料已删除时，可重新新增。" });
      return;
    }
    onSaved(saved);
  }

  const textFields = [
    { key: "title", label: "中文标题", required: true, limit: 240 },
    { key: "englishTitle", label: "英文标题", required: false, limit: 400 },
    { key: "sourceTitle", label: "来源题名", required: true, limit: 500 },
    { key: "sourceUrl", label: "来源链接", required: false, limit: 2000 },
    { key: "doi", label: "DOI", required: false, limit: 200 },
    { key: "pmid", label: "PMID", required: false, limit: 100 },
  ] as const;

  function renderTextField(field: typeof textFields[number]) {
    const id = `${fieldPrefix}-${field.key}`;
    return <div className="field" key={field.key}>
      <label htmlFor={id}>{field.label}{field.required ? <span className="req" aria-hidden="true">*</span> : null}</label>
      <input id={id} className="input" type={field.key === "sourceUrl" ? "url" : "text"}
        value={draft[field.key] ?? ""} required={field.required} maxLength={field.limit}
        data-autofocus={field.key === "title" ? true : undefined}
        placeholder={field.key === "sourceUrl" ? "https://…" : undefined}
        aria-invalid={Boolean(errors[field.key])} aria-describedby={errors[field.key] ? `${id}-error` : undefined}
        onChange={(event) => update(field.key, event.target.value)} />
      {errors[field.key] ? <p id={`${id}-error`} className="field-error" role="alert">{errors[field.key]}</p> : null}
    </div>;
  }

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={dialogRef} className={`dialog dialog-wide ${kind === "case" ? "m-case" : "m-learn"}`} role="dialog" aria-modal="true" aria-labelledby={`${fieldPrefix}-heading`} onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-header">
          <span className="mchip">{kind === "case" ? <CaseMark className="g" /> : <LearnMark className="g" />}</span>
          <div><h2 id={`${fieldPrefix}-heading`}>{title}</h2></div>
          <button className="ibtn" type="button" aria-label="关闭材料表单" onClick={onClose}><X className="i" aria-hidden="true" /></button>
        </div>
        <form className="dialog-body" onSubmit={submit} noValidate>
          {missing ? <div className="notice" role="alert"><span>这份材料已删除。草稿仍保留在表单中，可复制需要的内容后关闭。</span></div>
            : conflict ? <div className="notice notice-col" role="alert">
              <span>材料已有更新，你的草稿已保留。选择使用哪一份后再保存。</span>
              <div className="r">
                <button className="btn btn-sm btn-line" type="button" onClick={() => resolveConflict(true)}>载入最新材料</button>
                <button className="btn btn-sm btn-ghost" type="button" onClick={() => resolveConflict(false)}>使用我的草稿</button>
              </div>
              <span>使用草稿后保存会替换最新材料的正文与来源。</span>
            </div> : null}
          {textFields.slice(0, 2).map(renderTextField)}
          <div className="field">
            <label htmlFor={`${fieldPrefix}-specialty`}>专科</label>
            <select id={`${fieldPrefix}-specialty`} className="select" value={draft.specialty} onChange={(event) => update("specialty", event.target.value as PersonalKnowledgeEntry["specialty"])}>
              {ophthalmologySpecialties.map((specialty) => <option key={specialty} value={specialty}>{ophthalmologySpecialtyLabels[specialty]}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${fieldPrefix}-body`}>正文<span className="req" aria-hidden="true">*</span></label>
            <textarea id={`${fieldPrefix}-body`} className="textarea body-input" value={draft.body} required maxLength={100000}
              aria-invalid={Boolean(errors.body)} aria-describedby={errors.body ? `${fieldPrefix}-body-error` : undefined}
              onChange={(event) => update("body", event.target.value)} />
            {errors.body ? <p id={`${fieldPrefix}-body-error`} className="field-error" role="alert">{errors.body}</p> : null}
          </div>
          <fieldset className="source-fields">
            <legend className="lgd">来源记录</legend>
            {textFields.slice(2, 4).map(renderTextField)}
            <div className="form-grid">
              {([
                { key: "sourceDate", label: "发布日期", required: false },
                { key: "accessedAt", label: "查阅日期", required: true },
              ] as const).map((field) => <div className="field" key={field.key}>
                <label htmlFor={`${fieldPrefix}-${field.key}`}>{field.label}{field.required ? <span className="req" aria-hidden="true">*</span> : null}</label>
                <input id={`${fieldPrefix}-${field.key}`} className="input" type="date" required={field.required} value={draft[field.key] ?? ""}
                  aria-invalid={Boolean(errors[field.key])} aria-describedby={errors[field.key] ? `${fieldPrefix}-${field.key}-error` : undefined}
                  onChange={(event) => update(field.key, event.target.value)} />
                {errors[field.key] ? <p id={`${fieldPrefix}-${field.key}-error`} className="field-error" role="alert">{errors[field.key]}</p> : null}
              </div>)}
              {textFields.slice(4).map(renderTextField)}
            </div>
          </fieldset>
          {errors.save ? <p className="field-error" role="alert">{errors.save}</p> : null}
          <div className="form-actions"><button className="btn btn-sm btn-ghost" type="button" onClick={onClose}>取消</button><button className="btn btn-sm btn-primary" type="submit" disabled={!hydrated || missing || conflict}>{entry ? "保存修改" : "添加材料"}</button></div>
        </form>
      </section>
    </div>
    </DialogPortal>
  );
}

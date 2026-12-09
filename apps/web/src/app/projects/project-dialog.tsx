"use client";

import { projectStatusLabels, projectStatuses, type Project, type ProjectStatus } from "@ophth-workbench/shared";
import { X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { ProjectMark } from "@/components/navigation-icons";
import { useDialog } from "@/lib/use-dialog";
import type { ProjectInput } from "@/lib/workbench-store";

export function ProjectDialog({ project, onClose, onSave }: {
  project: Project | null;
  onClose: () => void;
  onSave: (input: ProjectInput) => boolean;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const [draft, setDraft] = useState<ProjectInput>(() => ({
    name: project?.name ?? "",
    shortCode: project?.shortCode ?? "",
    researchQuestion: project?.researchQuestion ?? "",
    status: project?.status ?? "idea",
    nextAction: project?.nextAction ?? "",
    targetJournal: project?.targetJournal ?? "",
    deadline: project?.deadline ?? "",
    blocker: project?.blocker ?? "",
    note: project?.note ?? "",
  }));
  const [errors, setErrors] = useState<Partial<Record<keyof ProjectInput | "save", string>>>({});
  useDialog(true, dialogRef, onClose);

  function update(field: keyof ProjectInput, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined, save: undefined }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    for (const [field, label] of [["name", "项目名称"], ["shortCode", "项目简称"], ["researchQuestion", "研究问题"], ["nextAction", "唯一下一步"]] as const) {
      if (!draft[field].trim()) nextErrors[field] = `请填写${label}。`;
    }
    if (draft.deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.deadline) || Number.isNaN(Date.parse(draft.deadline)) || new Date(draft.deadline).toISOString().slice(0, 10) !== draft.deadline)) {
      nextErrors.deadline = "请选择有效的截止日期。";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    if (!onSave(draft)) setErrors({ save: "保存未成功，请检查字段；该项目也可能已在其他页面删除。" });
  }

  const fields = [
    { key: "name", label: "项目名称", required: true, long: false, limit: 160 },
    { key: "shortCode", label: "项目简称", required: true, long: false, limit: 32 },
    { key: "researchQuestion", label: "研究问题", required: true, long: true, limit: 2000 },
    { key: "nextAction", label: "唯一下一步", required: true, long: true, limit: 2000 },
    { key: "targetJournal", label: "目标期刊", required: false, long: false, limit: 200 },
    { key: "blocker", label: "当前阻塞", required: false, long: true, limit: 2000 },
    { key: "note", label: "备注", required: false, long: true, limit: 4000 },
  ] as const;

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={dialogRef} className="dialog m-proj" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-header">
          <span className="mchip"><ProjectMark className="g" /></span>
          <div><h2 id="project-dialog-title">{project ? "编辑项目" : "新增项目"}</h2></div>
          <button className="ibtn" type="button" aria-label="关闭项目表单" onClick={onClose}><X className="i" aria-hidden="true" /></button>
        </div>
        <form className="dialog-body" onSubmit={submit} noValidate>
          <div className="form-grid">
            {fields.map(({ key, label, required, long, limit }) => (
              <div key={key} className={`field ${long || key === "name" ? "field--wide" : ""}`}>
                <label htmlFor={`project-${key}`}>{label}{required ? <span className="req" aria-hidden="true">*</span> : null}</label>
                {long ? (
                  <textarea className="textarea" id={`project-${key}`} required={required} maxLength={limit} value={draft[key]} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `project-${key}-error` : undefined} onChange={(event) => update(key, event.target.value)} />
                ) : (
                  <input className="input" id={`project-${key}`} type="text" data-autofocus={key === "name" ? true : undefined} required={required} maxLength={limit} value={draft[key]} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `project-${key}-error` : undefined} onChange={(event) => update(key, event.target.value)} />
                )}
                {errors[key] ? <p className="field-error" id={`project-${key}-error`} role="alert">{errors[key]}</p> : null}
              </div>
            ))}
            <div className="field">
              <label htmlFor="project-status">项目阶段</label>
              <select className="select" id="project-status" value={draft.status} onChange={(event) => update("status", event.target.value as ProjectStatus)}>
                {projectStatuses.map((status) => <option key={status} value={status}>{projectStatusLabels[status]}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="project-deadline">截止日期</label>
              <input className="input" id="project-deadline" type="date" value={draft.deadline} aria-invalid={Boolean(errors.deadline)} aria-describedby={errors.deadline ? "project-deadline-error" : undefined} onChange={(event) => update("deadline", event.target.value)} />
              {errors.deadline ? <p className="field-error" id="project-deadline-error" role="alert">{errors.deadline}</p> : null}
            </div>
          </div>
          {errors.save ? <p className="field-error" role="alert">{errors.save}</p> : null}
          <div className="form-actions">
            <button className="btn btn-sm btn-ghost" type="button" onClick={onClose}>取消</button>
            <button className="btn btn-sm btn-primary" type="submit">保存项目</button>
          </div>
        </form>
      </section>
    </div>
    </DialogPortal>
  );
}

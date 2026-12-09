"use client";

import {
  getWardRoles,
  wardDiagnosisCategories,
  wardDiagnosisCategoryLabels,
  wardRoleLabels,
  wardRoles,
  type WardDiagnosisCategory,
  type WardEncounter,
  type WardRole,
} from "@ophth-workbench/shared";
import { ClipboardPlus, X } from "lucide-react";
import { useCallback, useRef, useState, type FormEvent } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { WardMark } from "@/components/navigation-icons";
import { useDialog } from "@/lib/use-dialog";
import type { AddWardEncounterInput } from "@/lib/workbench-store";

import { isWardDate } from "./ward-data";

const lateralityOptions = [
  { value: "", label: "未记录" },
  { value: "OD", label: "OD · 右眼" },
  { value: "OS", label: "OS · 左眼" },
  { value: "OU", label: "OU · 双眼" },
] as const;

/** 角色色块：与柱状图、构成环的颜色一致。 */
export const wardRoleStyles: Record<WardRole, { className: string; color: string }> = {
  "primary-care": { className: "role-gq", color: "teal-500" },
  "first-assistant": { className: "role-1z", color: "teal-200" },
  "second-assistant": { className: "role-2z", color: "sky-400" },
  consultation: { className: "role-hz", color: "violet-400" },
  surgeon: { className: "role-zd", color: "coral-400" },
};

/** 色块的显示顺序：与原型一致，主刀放在最后。 */
export const wardRoleOrder: readonly WardRole[] = ["primary-care", "first-assistant", "second-assistant", "consultation", "surgeon"];

export function WardEntryDialog({
  onClose,
  onSave,
  encounter,
  initialDate,
}: {
  onClose: () => void;
  onSave: (input: AddWardEncounterInput) => void;
  encounter: WardEncounter | null;
  initialDate: string;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const [date, setDate] = useState<string>(encounter?.date ?? initialDate);
  const [patientName, setPatientName] = useState(encounter?.patientName ?? "");
  const [primaryDiagnosis, setPrimaryDiagnosis] = useState(encounter?.primaryDiagnosis ?? "");
  const [diagnosisCategory, setDiagnosisCategory] = useState<WardDiagnosisCategory>(encounter?.diagnosisCategory ?? "other");
  const [laterality, setLaterality] = useState<"OD" | "OS" | "OU" | "">(encounter?.laterality ?? "");
  const [role, setRole] = useState<WardRole | "">(encounter?.role ?? "");
  const [alsoFirstAssistant, setAlsoFirstAssistant] = useState(Boolean(encounter?.role === "primary-care" && getWardRoles(encounter).includes("first-assistant")));
  const [alsoPrimaryCare, setAlsoPrimaryCare] = useState(Boolean(encounter?.role === "first-assistant" && getWardRoles(encounter).includes("primary-care")));
  const [supervisingProfessor, setSupervisingProfessor] = useState(encounter?.supervisingProfessor ?? "");
  const [procedure, setProcedure] = useState(encounter?.procedure ?? "");
  const [note, setNote] = useState(encounter?.note ?? "");
  const [saveError, setSaveError] = useState("");
  const [errors, setErrors] = useState<{ date?: string; patientName?: string; primaryDiagnosis?: string; role?: string }>({});

  const close = useCallback(() => {
    setErrors({});
    onClose();
  }, [onClose]);

  useDialog(true, dialogRef, close);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = {
      date: isWardDate(date) ? undefined : "请选择有效日期。",
      patientName: patientName.trim() ? undefined : "请填写患者姓名。",
      primaryDiagnosis: primaryDiagnosis.trim() ? undefined : "请填写主要诊断。",
      role: role ? undefined : "请选择工作角色。",
    };
    setSaveError("");
    setErrors(nextErrors);
    if (!isWardDate(date) || !patientName.trim() || !primaryDiagnosis.trim() || !role) return;

    const hasDualRole =
      (role === "primary-care" && alsoFirstAssistant) ||
      (role === "first-assistant" && alsoPrimaryCare);
    const submittedRole: WardRole = hasDualRole ? "primary-care" : role;
    const submittedRoles: WardRole[] | undefined = hasDualRole
      ? ["primary-care", "first-assistant"]
      : encounter?.roles
        ? [role]
        : undefined;

    try {
      onSave({
        date,
        patientName: patientName.trim(),
        primaryDiagnosis: primaryDiagnosis.trim(),
        diagnosisCategory,
        laterality: laterality || null,
        role: submittedRole,
        ...(submittedRoles ? { roles: submittedRoles } : {}),
        ...(supervisingProfessor.trim() || encounter?.supervisingProfessor !== undefined ? { supervisingProfessor } : {}),
        procedure,
        note,
      });
    } catch {
      setSaveError("未能保存记录，输入内容仍保留。请检查后重试；记录已被删除时请关闭后重新录入。");
    }
  };

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={close}>
      <section
        ref={dialogRef}
        className="dialog m-ward"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ward-entry-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="dialog-header">
          <span className="mchip"><WardMark className="g" /></span>
          <div><h2 id="ward-entry-title">{encounter ? "编辑工作量记录" : "快速录入工作量"}</h2></div>
          <button className="ibtn" type="button" aria-label={encounter ? "关闭编辑记录" : "关闭快速录入"} onClick={close}>
            <X className="i" aria-hidden="true" />
          </button>
        </div>

        <form className="dialog-body" onSubmit={submit} noValidate>
          <div className="f2">
            <div className="field">
              <label htmlFor="ward-date">日期<span className="req" aria-hidden="true">*</span></label>
              <input
                className="input"
                id="ward-date"
                type="date"
                required
                value={date}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "ward-date-error" : undefined}
                onChange={(event) => {
                  setDate(event.target.value);
                  if (errors.date) setErrors((current) => ({ ...current, date: undefined }));
                }}
              />
              {errors.date ? <p className="field-error" id="ward-date-error" role="alert">{errors.date}</p> : null}
            </div>
            <div className="field">
              <label htmlFor="ward-patient-name">患者姓名<span className="req" aria-hidden="true">*</span></label>
              <input
                data-autofocus
                className="input"
                id="ward-patient-name"
                name="patientName"
                type="text"
                autoComplete="off"
                value={patientName}
                placeholder="请输入患者姓名"
                required
                aria-invalid={Boolean(errors.patientName)}
                aria-describedby={errors.patientName ? "ward-patient-name-error" : undefined}
                onChange={(event) => {
                  setPatientName(event.target.value);
                  if (errors.patientName) setErrors((current) => ({ ...current, patientName: undefined }));
                }}
              />
              {errors.patientName ? <p className="field-error" id="ward-patient-name-error" role="alert">{errors.patientName}</p> : null}
            </div>
          </div>

          <fieldset className="field" aria-describedby={errors.role ? "ward-role-error" : undefined}>
            <legend className="lgd">工作角色<span className="req" aria-hidden="true">*</span></legend>
            <div className="role-pick" role="radiogroup" aria-label="工作角色" aria-invalid={Boolean(errors.role)}>
              {wardRoleOrder.map((value) => (
                <label key={value} className={wardRoleStyles[value].className}>
                  <input
                    className="vh"
                    type="radio"
                    name="ward-role"
                    value={value}
                    checked={role === value}
                    onChange={() => {
                      setRole(value);
                      if (errors.role) setErrors((current) => ({ ...current, role: undefined }));
                    }}
                  />
                  <span className="pill role">{wardRoleLabels[value]}</span>
                </label>
              ))}
            </div>
            {role === "primary-care" ? (
              <label className="switch ward-also">
                <input type="checkbox" checked={alsoFirstAssistant} onChange={(event) => setAlsoFirstAssistant(event.target.checked)} />
                同时担任一助
              </label>
            ) : role === "first-assistant" ? (
              <label className="switch ward-also">
                <input type="checkbox" checked={alsoPrimaryCare} onChange={(event) => setAlsoPrimaryCare(event.target.checked)} />
                同时担任管床
              </label>
            ) : null}
            {errors.role ? <p className="field-error" id="ward-role-error" role="alert">{errors.role}</p> : null}
          </fieldset>

          <div className="field">
            <label htmlFor="ward-diagnosis">主要诊断<span className="req" aria-hidden="true">*</span></label>
            <input
              className="input"
              id="ward-diagnosis"
              type="text"
              value={primaryDiagnosis}
              placeholder="例如：年龄相关性白内障"
              required
              aria-invalid={Boolean(errors.primaryDiagnosis)}
              aria-describedby={errors.primaryDiagnosis ? "ward-diagnosis-error" : undefined}
              onChange={(event) => {
                setPrimaryDiagnosis(event.target.value);
                if (errors.primaryDiagnosis) setErrors((current) => ({ ...current, primaryDiagnosis: undefined }));
              }}
            />
            {errors.primaryDiagnosis ? <p className="field-error" id="ward-diagnosis-error" role="alert">{errors.primaryDiagnosis}</p> : null}
          </div>

          <div className="f3">
            <div className="field">
              <label htmlFor="ward-professor">上级教授</label>
              <input
                className="input"
                id="ward-professor"
                type="text"
                maxLength={100}
                value={supervisingProfessor}
                onChange={(event) => setSupervisingProfessor(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ward-category">疾病大类</label>
              <select className="select" id="ward-category" value={diagnosisCategory} onChange={(event) => setDiagnosisCategory(event.target.value as WardDiagnosisCategory)}>
                {wardDiagnosisCategories.map((value) => <option value={value} key={value}>{wardDiagnosisCategoryLabels[value]}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ward-laterality">眼别</label>
              <select className="select" id="ward-laterality" value={laterality} onChange={(event) => setLaterality(event.target.value as typeof laterality)}>
                {lateralityOptions.map((option) => <option value={option.value} key={option.value || "none"}>{option.label}</option>)}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="ward-procedure">手术 / 操作</label>
            <input className="input" id="ward-procedure" type="text" value={procedure} placeholder="没有可留空" onChange={(event) => setProcedure(event.target.value)} />
          </div>

          <div className="field">
            <label htmlFor="ward-note">简短备注</label>
            <textarea className="textarea" id="ward-note" value={note} placeholder="补充当天的工作记录（可选）" onChange={(event) => setNote(event.target.value)} />
          </div>

          {saveError ? <p className="field-error" role="alert">{saveError}</p> : null}
          <div className="form-actions">
            <button className="btn btn-sm btn-ghost" type="button" onClick={close}>取消</button>
            <button className="btn btn-sm btn-primary" type="submit"><ClipboardPlus className="i" aria-hidden="true" />保存记录</button>
          </div>
        </form>
      </section>
    </div>
    </DialogPortal>
  );
}

/** 供测试与旧调用使用：所有角色（含一助等次要角色）。 */
export const allWardRoles = wardRoles;

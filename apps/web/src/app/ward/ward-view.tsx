"use client";

import {
  getWardRoles,
  wardDiagnosisCategoryLabels,
  wardRoleLabels,
  type WardDiagnosisCategory,
  type WardEncounter,
  type WardRole,
} from "@ophth-workbench/shared";
import { Activity, CalendarDays, ClipboardPlus, Download, FileText, Stethoscope, Upload, UserRound } from "lucide-react";
import { useRef, useState } from "react";

import { WardMark } from "@/components/navigation-icons";
import { Capsule } from "@/components/spectrum/capsule";
import { Roll } from "@/components/spectrum/roll";
import { useActionToast } from "@/components/spectrum/toasts";
import { Donut, Heat, HBars, Legend, Spark, StackBars, type HeatCell } from "@/components/spectrum/viz";
import { getLocalIsoDate } from "@/lib/format";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench, type AddWardEncounterInput } from "@/lib/workbench-store";

import {
  createWardCsv, datesBetween, getWardPeriodBounds, mondayIndex, monthDay, selectWardEncounters, shiftDate, shiftWardPeriod,
  sortWardProfessors, wardBuckets, wardPeriodFace, wardPeriodName, wardPeriodOptions, wardProfessorKey,
  wardRangeLabel, wardWeekdayNames, type WardPeriod,
} from "./ward-data";
import { WardEntryDialog, wardRoleOrder, wardRoleStyles } from "./ward-entry-dialog";
import { WardImportDialog } from "./ward-import-dialog";

/** 疾病大类在“按疾病大类”横条里的颜色。 */
export const categoryColors: Record<WardDiagnosisCategory, string> = {
  retina: "coral-400",
  "anterior-segment": "amber-400",
  glaucoma: "indigo-400",
  uveitis: "berry-400",
  "neuro-ophthalmology": "sky-400",
  other: "slate-400",
};

/** 与原型一致：眼底在前。 */
export const categoryOrder: readonly WardDiagnosisCategory[] = ["retina", "anterior-segment", "glaucoma", "uveitis", "neuro-ophthalmology", "other"];

function roleCount(records: readonly WardEncounter[], role: WardRole) {
  return records.filter((item) => getWardRoles(item).includes(role)).length;
}

function uniqueWeekdays(records: readonly WardEncounter[]) {
  return [...new Set(records.map((item) => mondayIndex(item.date)))].sort((a, b) => a - b).map((i) => wardWeekdayNames[i]);
}

/** 近 8 周点阵：到所选范围的末尾（不超过今天）所在的那一周为止。 */
function heatWeeks(records: readonly WardEncounter[], anchor: string, today: string) {
  const lastMonday = shiftDate(anchor, -mondayIndex(anchor));
  const start = shiftDate(lastMonday, -7 * 7);
  const counts = new Map<string, number>();
  records.forEach((item) => counts.set(item.date, (counts.get(item.date) ?? 0) + 1));
  return Array.from({ length: 8 }, (_, w) => Array.from({ length: 7 }, (_, d): HeatCell => {
    const date = shiftDate(start, w * 7 + d);
    const n = counts.get(date) ?? 0;
    return { date, level: n >= 3 ? 3 : n, future: date > today, today: date === today };
  }));
}

function weeklyTotals(records: readonly WardEncounter[], anchor: string) {
  const lastMonday = shiftDate(anchor, -mondayIndex(anchor));
  return Array.from({ length: 8 }, (_, i) => {
    const start = shiftDate(lastMonday, -7 * (7 - i));
    const end = shiftDate(start, 6);
    return records.filter((item) => item.date >= start && item.date <= end).length;
  });
}

function namesLine(records: readonly WardEncounter[], detail?: boolean) {
  if (!records.length) return "—";
  if (detail && records.length === 1) {
    const only = records[0]!;
    return `${only.patientName} · ${only.procedure || only.primaryDiagnosis}`;
  }
  return records.map((item) => item.patientName).join(" · ");
}

export function WardView() {
  const {
    addWardEncounter, importWardEncounters, updateWardEncounter, removeWardEncounter, restoreWardEncounter,
    hydrated, wardEncounters, persistenceStatus,
  } = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const [period, setPeriod] = useState<WardPeriod>("week");
  const [selectedReferenceDate, setReferenceDate] = useState<string | null>(null);
  const reference = selectedReferenceDate ?? today;
  const [professor, setProfessor] = useState("");
  const [weekday, setWeekday] = useState<number | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [editing, setEditing] = useState<WardEncounter | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const notify = useActionToast(persistenceStatus);
  const deleteButtons = useRef(new Map<string, HTMLButtonElement | null>());

  const bounds = getWardPeriodBounds(reference, period);
  const periodRecords = selectWardEncounters(wardEncounters, bounds);
  const byProfessor = (item: WardEncounter) => !professor || wardProfessorKey(item.supervisingProfessor) === professor;
  const byWeekday = (item: WardEncounter) => weekday === null || mondayIndex(item.date) === weekday;
  const professorRecords = periodRecords.filter(byProfessor);
  const records = professorRecords.filter(byWeekday);

  const primaryCare = records.filter((item) => getWardRoles(item).includes("primary-care"));
  const firstAssistant = records.filter((item) => getWardRoles(item).includes("first-assistant"));
  const recordedDays = new Set(records.map((item) => item.date)).size;
  const dayCount = datesBetween(bounds.start, bounds.end).length;

  const daily = period !== "year";
  const buckets = wardBuckets(period, bounds, today);
  const chartSource = daily ? professorRecords : records;
  const perBucket = buckets.map((bucket) => chartSource.filter((item) => item.date >= bucket.start && item.date <= bucket.end));
  const picked: number[] = [];
  const dimmed: number[] = [];
  if (daily && weekday !== null) buckets.forEach((bucket, i) => (mondayIndex(bucket.start) === weekday ? picked : dimmed).push(i));
  const chartMax = Math.max(2, ...perBucket.map((items) => items.reduce((sum, item) => sum + getWardRoles(item).length, 0)));

  const roleTotals = wardRoleOrder.map((role) => ({ role, count: roleCount(records, role) }));
  const categoriesInUse = categoryOrder.filter((category) => wardEncounters.some((item) => item.diagnosisCategory === category));
  const categoryRows = categoriesInUse.map((category) => ({
    label: wardDiagnosisCategoryLabels[category],
    value: records.filter((item) => item.diagnosisCategory === category).length,
    color: categoryColors[category],
  }));

  const anchor = bounds.end < today ? bounds.end : today;
  const heat = heatWeeks(wardEncounters, anchor, today);
  const spark = weeklyTotals(wardEncounters, anchor);

  const professorNames = sortWardProfessors([...new Set(periodRecords.filter(byWeekday).map((item) => wardProfessorKey(item.supervisingProfessor)))]);
  const professorMax = Math.max(1, ...professorNames.map((name) => periodRecords.filter(byWeekday).filter((item) => wardProfessorKey(item.supervisingProfessor) === name).length));
  const recordedProfessors = sortWardProfessors([...new Set(wardEncounters.map((item) => wardProfessorKey(item.supervisingProfessor)))]);
  const professorOptions = [
    { value: "", label: "全部教授" },
    ...recordedProfessors.map((name) => ({ value: name, label: name })),
  ];

  const face = wardPeriodFace(period, reference, today);
  const faceSub = `${face.sub}${weekday !== null ? ` · ${wardWeekdayNames[weekday]}` : ""}${professor ? ` · ${professor}` : ""}`;

  function resetFilters() {
    setProfessor("");
    setWeekday(null);
    setConfirmingDeleteId(null);
  }

  function choosePeriod(next: WardPeriod) {
    // 再点一次当前选项也会回到“今天 / 本周 / 本月 / 全年”
    setPeriod(next);
    setReferenceDate(null);
    if (next === "year") setWeekday(null);
    setConfirmingDeleteId(null);
  }

  function step(direction: -1 | 1) {
    const next = shiftWardPeriod(reference, period, direction);
    // 回到今天所在的那一段时，重新跟随日期（过了午夜会自动换到新的一天）
    setReferenceDate(getWardPeriodBounds(next, period).start === getWardPeriodBounds(today, period).start ? null : next);
    setConfirmingDeleteId(null);
  }

  function pickWeekday(index: number) {
    const bucket = buckets[index];
    if (!bucket || !daily) return;
    const d = mondayIndex(bucket.start);
    setWeekday((current) => (current === d ? null : d));
  }

  function deleteEncounter(id: string) {
    try {
      const removed = removeWardEncounter(id);
      if (!removed) throw new Error("Missing record");
      setConfirmingDeleteId(null);
      setActionError("");
      notify({
        message: "已删除工作量记录",
        claimsSaved: true,
        focusUndo: true,
        undo: () => undoDelete(removed),
      });
    } catch {
      setActionError("未能删除记录，请刷新记录后重试。");
    }
  }

  function undoDelete(removed: WardEncounter) {
    try {
      if (!restoreWardEncounter(removed)) throw new Error("Restore unavailable");
      setReferenceDate(getWardPeriodBounds(removed.date, period).start === getWardPeriodBounds(today, period).start ? null : removed.date);
      resetFilters();
      setActionError("");
      notify({ message: "已恢复完整工作量记录", claimsSaved: true });
      window.requestAnimationFrame(() => document.getElementById(`ward-edit-${removed.id}`)?.focus());
    } catch {
      setActionError("未能恢复记录，记录可能已存在。请检查列表后重试。");
    }
  }

  function exportReport() {
    let objectUrl: string | undefined;
    let link: HTMLAnchorElement | undefined;
    try {
      objectUrl = URL.createObjectURL(new Blob([createWardCsv(records)], { type: "text/csv;charset=utf-8" }));
      link = document.createElement("a");
      link.href = objectUrl;
      link.download = `ward-${bounds.start}-${bounds.end}.csv`;
      document.body.append(link);
      link.click();
      setActionError("");
      notify("当前范围的 CSV 报表已交给浏览器下载");
    } catch {
      setActionError("未能导出报表，请保留当前页面并重试。");
    } finally {
      link?.remove();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }

  function saveEntry(input: AddWardEncounterInput) {
    if (editing) {
      if (!updateWardEncounter(editing.id, input)) throw new Error("Missing record");
    } else {
      addWardEncounter(input);
    }
    // 保存的是今天所在范围的记录，就继续跟随今天；否则停在那条记录所在的范围。
    setReferenceDate((current) => (current === null && getWardPeriodBounds(input.date, period).start === getWardPeriodBounds(today, period).start ? null : input.date));
    resetFilters();
    setActionError("");
    notify({ message: "已保存工作量记录", claimsSaved: true });
    setIsFormOpen(false);
  }

  return (
    <div className="page m-ward">
      <header className="ph">
        <span className="mchip mchip-lg"><WardMark className="g" /></span>
        <div className="ph-t"><h1>病房工作量</h1></div>
        {hydrated ? (
          <Capsule
            label="统计范围"
            value={period}
            always
            options={wardPeriodOptions.map((value) => ({ value, label: wardPeriodName(value), sub: wardRangeLabel(value, today, true) }))}
            face={{ title: face.title, sub: faceSub }}
            onChange={choosePeriod}
            step={{ prevLabel: "上一段", nextLabel: "下一段", canPrev: true, canNext: true, onStep: step }}
            extras={[{
              key: "professor",
              aria: "上级教授",
              text: professor || "全部教授",
              value: professor,
              options: professorOptions,
              onChange: (value) => setProfessor(value),
            }]}
          />
        ) : <div className="cap-host"><span className="cap-static">{wardPeriodName(period)}</span></div>}
        <span className="sp" />
        <div className="ph-act">
          <button className="btn btn-line" type="button" disabled={!hydrated} onClick={() => { setEditing(null); setIsFormOpen(true); }}>
            <ClipboardPlus className="i" aria-hidden="true" />快速录入
          </button>
          <button className="btn btn-primary" type="button" disabled={!hydrated} onClick={() => setIsImportOpen(true)}>
            <Upload className="i" aria-hidden="true" />导入排班表
          </button>
        </div>
      </header>

      {actionError ? <p className="field-error" role="alert">{actionError}</p> : null}

      {!hydrated ? (
        <section className="w" role="status" aria-live="polite">
          <span className="sk" style={{ height: "1.25rem", width: "30%" }} />
          <span className="sk" style={{ height: "8rem" }} />
          <span className="vh">正在读取本地工作量</span>
        </section>
      ) : (
        <>
          <div className="kpis">
            <div className="kpi m-ward">
              <span className="k"><WardMark className="g" />总例数</span>
              <span className="v"><Roll value={records.length} /><small>例</small></span>
              <span className="s">近 8 周每周例数</span>
              <Spark values={spark} color="teal" />
            </div>
            <div className="kpi white role-gq">
              <span className="k"><span className="pill role">管床</span></span>
              <span className="v"><Roll value={primaryCare.length} /></span>
              <span className="s">{namesLine(primaryCare)}</span>
            </div>
            <div className="kpi white role-1z">
              <span className="k"><span className="pill role">一助</span></span>
              <span className="v"><Roll value={firstAssistant.length} /></span>
              <span className="s">{namesLine(firstAssistant, true)}</span>
            </div>
            <div className="kpi white">
              <span className="k"><CalendarDays className="i" aria-hidden="true" />有记录天数</span>
              <span className="v"><Roll value={recordedDays} /><small>/ {dayCount} 天</small></span>
              <span className="s">{uniqueWeekdays(records).join(" · ") || "—"}</span>
            </div>
          </div>

          <div className="grid">
            <section className="w s8" aria-labelledby="ward-cal-h">
              <header className="w-h">
                <span className="mchip"><Activity className="i" aria-hidden="true" /></span>
                <h2 id="ward-cal-h">工作日历</h2>
                {weekday !== null ? <button className="btn btn-sm btn-line" type="button" onClick={() => setWeekday(null)}>所有星期</button> : null}
                <span className="sp" />
                <Legend items={wardRoleOrder.map((role) => ({ label: wardRoleLabels[role], color: wardRoleStyles[role].color }))} />
              </header>
              <StackBars
                height={190}
                keys={buckets.map((b) => b.key)}
                labels={buckets.map((b) => b.label)}
                showLabel={buckets.map((b) => b.showLabel)}
                highlight={buckets.findIndex((b) => b.isToday)}
                showTotals={period !== "month"}
                max={chartMax}
                series={wardRoleOrder.map((role) => ({
                  name: wardRoleLabels[role],
                  color: wardRoleStyles[role].color,
                  values: perBucket.map((items) => roleCount(items, role)),
                }))}
                totals={perBucket.map((items) => items.length)}
                pickable={daily}
                picked={picked}
                dim={dimmed}
                pickLabels={buckets.map((b, i) => `${weekday === mondayIndex(b.start) ? "取消只看" : "只看"}${wardWeekdayNames[mondayIndex(b.start)]}（${monthDay(b.start)}，${perBucket[i]!.length} 例）`)}
                onPick={pickWeekday}
                ariaLabel="所选范围内每天按角色堆叠的病例数"
              />
            </section>

            <section className="w s4" aria-labelledby="ward-dist-h">
              <header className="w-h"><span className="mchip"><Activity className="i" aria-hidden="true" /></span><h2 id="ward-dist-h">构成</h2></header>
              <div className="ward-dist">
                <Donut size={112} stroke={16} parts={roleTotals.map(({ role, count }) => ({ value: count, color: wardRoleStyles[role].color }))}>
                  <span className="ring-c"><b><Roll value={records.length} /></b><small>例</small></span>
                </Donut>
                <ul className="role-list" aria-label="所选范围内的角色构成">
                  {roleTotals.map(({ role, count }) => (
                    <li key={role} className={wardRoleStyles[role].className}><span className="pill role">{wardRoleLabels[role]}</span><b><Roll value={count} /></b></li>
                  ))}
                </ul>
              </div>
              {categoryRows.length ? (
                <>
                  <p className="grp-t">按疾病大类</p>
                  <HBars rows={categoryRows} />
                </>
              ) : null}
            </section>

            <section className="w s5" aria-labelledby="ward-heat-name">
              <header className="w-h"><span className="mchip"><CalendarDays className="i" aria-hidden="true" /></span><h2 id="ward-heat-h"><span id="ward-heat-name">近 8 周</span><small>每日例数</small></h2></header>
              <div className="ward-heat" role="img" aria-label="近 8 周每日病例数点阵，圈出当前统计范围">
                <div className="vz-daynames" aria-hidden="true">{["一", "二", "三", "四", "五", "六", "日"].map((d) => <span key={d}>{d}</span>)}</div>
                <Heat weeks={heat} color="teal" rangeFrom={bounds.start} rangeTo={bounds.end} cell="1.125rem" />
              </div>
              <span className="heat-scale">0<i style={{ background: "var(--bg2)" }} /><i style={{ background: "var(--teal-200)" }} /><i style={{ background: "var(--teal-400)" }} /><i style={{ background: "var(--teal-700)" }} />3+ 例</span>
            </section>

            <section className="w s7" aria-labelledby="ward-prof-h">
              <header className="w-h">
                <span className="mchip"><Stethoscope className="i" aria-hidden="true" /></span>
                <h2 id="ward-prof-h">按教授看工作</h2>
                <span className="sp" />
                {professor ? <button className="btn btn-sm btn-line" type="button" onClick={() => setProfessor("")}>全部教授</button> : null}
              </header>
              <div className="prof-list" role="group" aria-label="按上级教授筛选">
                {professorNames.length ? professorNames.map((name) => {
                  const rows = periodRecords.filter(byWeekday).filter((item) => wardProfessorKey(item.supervisingProfessor) === name);
                  const counts = wardRoleOrder.map((role) => roleCount(rows, role));
                  const days = uniqueWeekdays(rows);
                  return (
                    <button
                      key={name}
                      className={`prof-row${professor && professor !== name ? " is-dim" : ""}`}
                      type="button"
                      aria-pressed={professor === name}
                      onClick={() => setProfessor((current) => (current === name ? "" : name))}
                    >
                      <span className="prof-n"><b>{name}</b><small>{days.length ? ` · ${days.join(" / ")}` : ""}</small></span>
                      <span className="sub">{wardRoleOrder.map((role, i) => (counts[i] ? `${wardRoleLabels[role]} ${counts[i]}` : "")).filter(Boolean).join(" · ") || "—"}</span>
                      <span className="pipe" style={{ width: `${((rows.length / professorMax) * 100).toFixed(1)}%` }} aria-hidden="true">
                        {wardRoleOrder.map((role, i) => <i key={role} style={{ flexGrow: counts[i], background: `var(--${wardRoleStyles[role].color})` }} />)}
                      </span>
                    </button>
                  );
                }) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />当前范围没有记录</p>}
              </div>
            </section>

            <section className="w s12" aria-labelledby="ward-records-name">
              <header className="w-h">
                <span className="mchip"><WardMark className="g" /></span>
                <h2 id="ward-records-title"><span id="ward-records-name">记录</span>{records.length > 0 ? <small>当前范围共 {records.length} 条</small> : null}</h2>
                <span className="sp" />
                <button className="btn btn-sm btn-line" type="button" onClick={exportReport} disabled={records.length === 0}>
                  <Download className="i" aria-hidden="true" />导出当前范围
                </button>
              </header>
              {records.length === 0 ? (
                <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />这个范围还没有记录</p>
              ) : (
                <ol className="rec-list">
                  {records.map((encounter) => (
                    <EncounterRow
                      key={encounter.id}
                      encounter={encounter}
                      confirmingDelete={confirmingDeleteId === encounter.id}
                      deleteRef={(el) => { deleteButtons.current.set(encounter.id, el); }}
                      onEdit={() => { setConfirmingDeleteId(null); setEditing(encounter); setIsFormOpen(true); }}
                      onRequestDelete={() => setConfirmingDeleteId(encounter.id)}
                      onCancelDelete={() => {
                        setConfirmingDeleteId(null);
                        window.requestAnimationFrame(() => deleteButtons.current.get(encounter.id)?.focus());
                      }}
                      onConfirmDelete={() => deleteEncounter(encounter.id)}
                    />
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      )}

      {isImportOpen ? <WardImportDialog initialDate={reference} onClose={() => setIsImportOpen(false)} onSave={(date, inputs) => {
        const result = importWardEncounters(inputs);
        setReferenceDate(getWardPeriodBounds(date, period).start === getWardPeriodBounds(today, period).start ? null : date);
        resetFilters();
        setIsImportOpen(false);
        notify({ message: `已导入 ${result.added} 位，合并角色 ${result.updated} 位，跳过重复 ${result.skipped} 位`, claimsSaved: true });
      }} /> : null}
      {isFormOpen ? <WardEntryDialog encounter={editing} initialDate={reference} onClose={() => setIsFormOpen(false)} onSave={saveEntry} /> : null}
    </div>
  );
}

function EncounterRow({ encounter, confirmingDelete, deleteRef, onEdit, onRequestDelete, onCancelDelete, onConfirmDelete }: {
  encounter: WardEncounter;
  confirmingDelete: boolean;
  deleteRef: (el: HTMLButtonElement | null) => void;
  onEdit: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}) {
  const roles = getWardRoles(encounter);
  return (
    <li className="rec">
      <time dateTime={encounter.date}>{encounter.date}</time>
      <div>
        <p className="rec-n"><span>{encounter.patientName}</span>{encounter.synthetic ? <span className="pill">合成样例</span> : null}</p>
        <p className="rec-d">{encounter.laterality ? <span className="tag-eye">{encounter.laterality}</span> : null}{encounter.primaryDiagnosis}</p>
        {encounter.supervisingProfessor || encounter.procedure || encounter.note ? (
          <div className="rec-x">
            {encounter.supervisingProfessor ? <span><UserRound className="i" aria-hidden="true" />{encounter.supervisingProfessor}</span> : null}
            {encounter.procedure ? <span><Stethoscope className="i" aria-hidden="true" />{encounter.procedure}</span> : null}
            {encounter.note ? <span><FileText className="i" aria-hidden="true" />{encounter.note}</span> : null}
          </div>
        ) : null}
      </div>
      <div className="rec-r">
        <div className="chips">
          {roles.map((role) => <span key={role} className={`pill role ${wardRoleStyles[role].className}`}>{wardRoleLabels[role]}</span>)}
          <span className="pill">{wardDiagnosisCategoryLabels[encounter.diagnosisCategory]}</span>
        </div>
        <div className="acts">
          <button id={`ward-edit-${encounter.id}`} className="btn btn-sm btn-ghost" type="button" onClick={onEdit} aria-label="编辑记录">编辑</button>
          {!confirmingDelete ? <button ref={deleteRef} className="btn btn-sm btn-danger" type="button" onClick={onRequestDelete} aria-label="删除记录">删除</button> : null}
        </div>
      </div>
      {confirmingDelete ? (
        <div
          className="confirm"
          role="group"
          aria-label="确认删除工作量记录"
          onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancelDelete(); } }}
        >
          <span>确认删除这条工作量记录？删除后可以撤销。</span>
          <div className="r">
            <button className="btn btn-sm btn-line" type="button" autoFocus onClick={onCancelDelete}>取消</button>
            <button className="btn btn-sm btn-danger-solid" type="button" onClick={onConfirmDelete}>确认删除</button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

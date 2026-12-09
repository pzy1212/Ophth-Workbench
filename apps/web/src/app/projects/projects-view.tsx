"use client";

import {
  projectSectionStatusLabels,
  projectSectionStatuses,
  projectStatusLabels,
  type Project,
  type ProjectSectionStatus,
} from "@ophth-workbench/shared";
import { ArrowUpRight, ChevronDown, ChevronRight, CircleX, FileText, Flag, PencilLine, Plus, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";

import { ProjectMark } from "@/components/navigation-icons";
import { Capsule } from "@/components/spectrum/capsule";
import { Roll } from "@/components/spectrum/roll";
import { useActionToast } from "@/components/spectrum/toasts";
import {
  SubmissionTracking, deadlineState, projectPhase, projectPhases, sectionBlockClass, sectionSummary, submissionSummary, useSubmissionTracking,
} from "@/components/submission-tracking";
import { formatShortDate, getLocalIsoDate } from "@/lib/format";
import { projectStatusTone } from "@/lib/project-status";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

import { ProjectDialog } from "./project-dialog";

type ProjectFilter = "active" | "completed" | "all";

export function isCompletedProject(project: Project) {
  return ["accepted", "proof", "published"].includes(project.status);
}

const toneToPill: Record<string, string> = { warning: "warn", success: "ok", info: "info", neutral: "" };

const sectionColors: Record<ProjectSectionStatus, string> = {
  final: "var(--leaf-500)",
  "internal-review": "var(--info-500)",
  draft: "var(--indigo-200)",
  "not-started": "var(--bg2)",
  blocked: "var(--bad-500)",
};

export function ProjectsView() {
  const { hydrated, projects, updateProjectNextAction, addProject, updateProject, updateProjectSection, removeProject, restoreProject, persistenceStatus } = useWorkbench();
  const tracking = useSubmissionTracking();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftAction, setDraftAction] = useState("");
  const [editError, setEditError] = useState("");
  const [filter, setFilter] = useState<ProjectFilter>("active");
  const [dialogProject, setDialogProject] = useState<Project | "new" | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  // 第一张卡片默认展开；之后按用户的点击记住每张卡片的展开状态。
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const notify = useActionToast(persistenceStatus);
  const closeDialog = useCallback(() => setDialogProject(null), []);
  const today = useWorkbenchDate() ?? getLocalIsoDate();

  const activeProjects = projects.filter((project) => !isCompletedProject(project));
  const completedProjects = projects.filter(isCompletedProject);
  const visibleProjects = filter === "active" ? activeProjects : filter === "completed" ? completedProjects : projects;
  const dueSoon = activeProjects.filter((project) => {
    const dl = deadlineState(project.deadline, today);
    return dl !== null && dl.days >= 0 && dl.days <= 14;
  }).sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? ""));
  const blocked = activeProjects.filter((project) => project.blocker);
  const summary = submissionSummary(tracking);
  const counts = { active: activeProjects.length, completed: completedProjects.length, all: projects.length };
  const filterLabels: Record<ProjectFilter, string> = { active: "进行中", completed: "已完成", all: "全部" };

  function isOpen(project: Project, index: number) {
    return expanded[project.id] ?? index === 0;
  }

  function deleteProject(project: Project) {
    const removed = removeProject(project.id);
    setConfirmingId(null);
    if (!removed) {
      notify({ message: "该项目已不存在，请刷新列表", tone: "warn" });
      return;
    }
    notify({
      message: `已删除“${removed.name}”`,
      claimsSaved: true,
      focusUndo: true,
      undo: () => {
        const restored = restoreProject(removed);
        if (restored) {
          setFilter(isCompletedProject(removed) ? "completed" : "active");
          setExpanded((current) => ({ ...current, [removed.id]: true }));
          window.requestAnimationFrame(() => document.getElementById(`toggle-${removed.id}`)?.focus());
        }
        notify(restored ? { message: `已恢复“${removed.name}”`, claimsSaved: true } : { message: "该项目已存在，无需重复恢复", tone: "warn" });
      },
    });
  }

  return (
    <div className="page m-proj">
      <header className="ph">
        <span className="mchip mchip-lg"><ProjectMark className="g" /></span>
        <div className="ph-t"><h1>项目</h1></div>
        <div className="ph-act">
          <button className="btn btn-primary" type="button" disabled={!hydrated} onClick={() => setDialogProject("new")}><Plus className="i" aria-hidden="true" />新增项目</button>
        </div>
      </header>

      {!hydrated ? (
        <section className="w" role="status" aria-live="polite">
          <span className="sk" style={{ height: "1.25rem", width: "30%" }} />
          <span className="sk" style={{ height: "8rem" }} />
          <span className="vh">正在读取本地项目</span>
        </section>
      ) : (
        <>
          <div className="kpis" aria-label="项目概览">
            <div className="kpi m-proj">
              <span className="k"><ProjectMark className="g" />进行中</span>
              <span className="v"><Roll value={activeProjects.length} /><small>个项目</small></span>
              {activeProjects.length > 0 ? <span className="s">{[...new Set(activeProjects.map((project) => projectStatusLabels[project.status]))].join(" · ")}</span> : null}
            </div>
            <div className="kpi m-cal">
              <span className="k"><Flag className="i" aria-hidden="true" />14 天内截止</span>
              <span className="v"><Roll value={dueSoon.length} /></span>
              {dueSoon.length > 0 ? <span className="s">{dueSoon.map((project) => `${project.shortCode} ${formatShortDate(project.deadline!)}`).join(" · ")}</span> : null}
            </div>
            <div className="kpi m-case">
              <span className="k"><CircleX className="i" aria-hidden="true" />存在阻塞</span>
              <span className="v"><Roll value={blocked.length} /></span>
              {blocked[0] ? <span className="s">{blocked[0].shortCode} · {blocked[0].blocker}</span> : null}
            </div>
            <div className="kpi m-inbox">
              <span className="k"><FileText className="i" aria-hidden="true" />投稿跟踪</span>
              <span className="v">{summary.count === null ? "—" : <><Roll value={summary.count} /><small>篇</small></>}</span>
              <span className="s">{summary.line}</span>
            </div>
          </div>

          <SubmissionTracking tracking={tracking} />

          <div className="sec-t">
            <h2>当前工作</h2>
            <span className="sp" />
            <Capsule
              label="筛选项目"
              value={filter}
              options={(["active", "completed", "all"] as const).map((value) => ({ value, label: filterLabels[value], sub: String(counts[value]) }))}
              face={{ title: filterLabels[filter], sub: `${counts[filter]} 个` }}
              onChange={(value) => { setFilter(value); setConfirmingId(null); }}
            />
            <div className="blk-legend">
              {(["final", "internal-review", "draft", "not-started", "blocked"] as const).map((status) => (
                <span key={status}><i style={{ background: sectionColors[status] }} />{projectSectionStatusLabels[status]}</span>
              ))}
            </div>
          </div>

          {visibleProjects.length === 0 ? (
            <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />{filter === "completed" ? "暂无已完成的项目" : filter === "all" ? "暂无项目" : "暂无进行中的项目"}</p>
          ) : null}

          {visibleProjects.map((project, index) => {
            const open = isOpen(project, index);
            const finalized = project.sections.filter((section) => section.status === "final").length;
            const phase = projectPhase(project.status);
            const dl = deadlineState(project.deadline, today);
            const tone = toneToPill[projectStatusTone(project.status, false)] ?? "";
            return (
              <article className="pj-card" id={project.id} key={project.id} aria-labelledby={`project-title-${project.id}`}>
                <div className="pj-id">
                  <div className="chips">
                    <span className="jr">{project.shortCode}</span>
                    <span className={`pill${tone ? ` ${tone}` : ""}`}>{projectStatusLabels[project.status]}</span>
                    {project.blocker ? <span className="pill bad">受阻</span> : null}
                  </div>
                  <h3 id={`project-title-${project.id}`}>{project.name}</h3>
                  <div className="next-box"><ArrowUpRight className="i" aria-hidden="true" /><div><small>唯一下一步</small>{project.nextAction}</div></div>
                  {project.blocker ? <p className="sub pj-blocker">阻塞：{project.blocker}</p> : null}
                </div>
                <div className="pj-prog">
                  <div className="lbl"><span>研究阶段</span><b>{phase.label} · {projectStatusLabels[project.status]}</b></div>
                  <div className="phases" aria-hidden="true">
                    {projectPhases.map((p, i) => (
                      <span key={p.label} className={i === phase.index ? "on" : undefined}>
                        <i><b style={{ width: `${i < phase.index ? 100 : i === phase.index ? Math.round(phase.fill * 100) : 0}%` }} /></i>{p.label}
                      </span>
                    ))}
                  </div>
                  <div className="lbl pj-lbl2"><span>论文完成项</span><b>已定稿 {finalized} / {project.sections.length}</b></div>
                  {project.sections.length ? (
                    <span className="blocks lg" role="img" aria-label={sectionSummary(project)}>
                      {project.sections.map((section) => <i key={section.id} className={sectionBlockClass(section.status)} />)}
                    </span>
                  ) : <span className="sub">还没有完成项</span>}
                </div>
                <div className="pj-dead">
                  {dl ? (
                    <span className={`count lg ${dl.tone}`}><b>{dl.days < 0 ? Math.abs(dl.days) : dl.days}</b><small>{dl.days < 0 ? "天前已截止" : dl.days === 0 ? "今天截止" : "天后截止"}</small></span>
                  ) : <span className="count lg quiet"><b>—</b><small>未设截止</small></span>}
                  {project.deadline || project.targetJournal ? <span className="sub">{[project.deadline, project.targetJournal].filter(Boolean).join(" · ")}</span> : null}
                  <button
                    id={`toggle-${project.id}`}
                    className="ibtn boxed"
                    type="button"
                    aria-expanded={open}
                    aria-controls={`project-more-${project.id}`}
                    aria-label={`${open ? "收起" : "展开"} ${project.shortCode} 详情`}
                    onClick={() => setExpanded((current) => ({ ...current, [project.id]: !open }))}
                  >
                    {open ? <ChevronDown className="i" aria-hidden="true" /> : <ChevronRight className="i" aria-hidden="true" />}
                  </button>
                </div>
                {open ? (
                  <div className="pj-more" id={`project-more-${project.id}`}>
                    <div>
                      <h4>研究问题</h4>
                      <p className="pj-question">{project.researchQuestion}</p>
                      {editingId === project.id ? (
                        <form
                          className="pj-action-editor"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (!draftAction.trim()) {
                              setEditError("下一步不能为空。");
                              return;
                            }
                            updateProjectNextAction(project.id, draftAction);
                            notify({ message: "已更新项目下一步", claimsSaved: true });
                            setEditingId(null);
                            setDraftAction("");
                            setEditError("");
                            window.requestAnimationFrame(() => document.getElementById(`edit-next-action-${project.id}`)?.focus());
                          }}
                        >
                          <label htmlFor={`next-action-${project.id}`}>新的唯一下一步</label>
                          <textarea
                            id={`next-action-${project.id}`}
                            className="textarea"
                            value={draftAction}
                            onChange={(event) => { setDraftAction(event.target.value); if (editError) setEditError(""); }}
                            aria-invalid={Boolean(editError)}
                            aria-describedby={editError ? `next-action-error-${project.id}` : undefined}
                            autoFocus
                          />
                          {editError ? <p id={`next-action-error-${project.id}`} className="field-error" role="alert">{editError}</p> : null}
                          <div className="form-actions">
                            <button className="btn btn-sm btn-ghost" type="button" onClick={() => {
                              setEditingId(null);
                              setEditError("");
                              window.requestAnimationFrame(() => document.getElementById(`edit-next-action-${project.id}`)?.focus());
                            }}>取消</button>
                            <button className="btn btn-sm btn-primary" type="submit">保存下一步</button>
                          </div>
                        </form>
                      ) : (
                        <button
                          id={`edit-next-action-${project.id}`}
                          className="btn btn-sm btn-soft pj-edit-next"
                          type="button"
                          onClick={() => { setEditingId(project.id); setDraftAction(project.nextAction); setEditError(""); }}
                        >
                          <PencilLine className="i" aria-hidden="true" />更新下一步
                        </button>
                      )}
                      <h4>论文完成项</h4>
                      {project.sections.length ? (
                        <ul className="secs">
                          {project.sections.map((section) => (
                            <li className="sec-row" key={section.id}>
                              <label className="lab" htmlFor={`section-status-${section.id}`}><i style={{ background: sectionColors[section.status] }} />{section.label}</label>
                              <select
                                id={`section-status-${section.id}`}
                                className="select select-sm"
                                data-status={section.status}
                                aria-label={`${project.shortCode} ${section.label} 状态`}
                                value={section.status}
                                onChange={(event) => {
                                  const saved = updateProjectSection(project.id, section.id, event.target.value as ProjectSectionStatus);
                                  notify(saved ? { message: `已更新 ${section.label} 状态`, claimsSaved: true } : { message: "更新未成功，该项目或章节已不存在", tone: "warn" });
                                }}
                              >
                                {projectSectionStatuses.map((status) => <option value={status} key={status}>{projectSectionStatusLabels[status]}</option>)}
                              </select>
                            </li>
                          ))}
                        </ul>
                      ) : <p className="sub">还没有完成项。</p>}
                    </div>
                    <div className="w-tint pj-info">
                      <dl className="kv">
                        <dt>目标期刊</dt><dd>{project.targetJournal ?? <span className="nr">尚未确定</span>}</dd>
                        <dt>代码仓库</dt><dd className={project.repositoryAlias ? "mono" : undefined}>{project.repositoryAlias ?? <span className="nr">尚未关联</span>}</dd>
                        {project.folderAlias ? <><dt>资料</dt><dd className="mono">{project.folderAlias}</dd></> : null}
                        <dt>当前风险</dt><dd>{project.risk ?? <span className="nr">暂无已记录风险</span>}</dd>
                        {project.note ? <><dt>备注</dt><dd>{project.note}</dd></> : null}
                      </dl>
                      <div className="pj-acts">
                        <button className="btn btn-sm btn-line" type="button" onClick={() => setDialogProject(project)}><PencilLine className="i" aria-hidden="true" />编辑项目</button>
                        <button id={`delete-${project.id}`} className="btn btn-sm btn-danger" type="button" onClick={() => setConfirmingId(project.id)}><Trash2 className="i" aria-hidden="true" />删除项目</button>
                      </div>
                      {confirmingId === project.id ? (
                        <div className="confirm" role="group" aria-label={`确认删除项目：${project.name}`} onKeyDown={(event) => {
                          if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            setConfirmingId(null);
                            window.requestAnimationFrame(() => document.getElementById(`delete-${project.id}`)?.focus());
                          }
                        }}>
                          <span>删除“{project.name}”及其论文进度？删除后可以撤销。</span>
                          <div className="r">
                            <button className="btn btn-sm btn-line" type="button" autoFocus onClick={() => { setConfirmingId(null); window.requestAnimationFrame(() => document.getElementById(`delete-${project.id}`)?.focus()); }}>取消</button>
                            <button className="btn btn-sm btn-danger-solid" type="button" onClick={() => deleteProject(project)}>确认删除</button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </>
      )}
      {hydrated && dialogProject ? (
        <ProjectDialog
          key={dialogProject === "new" ? "new" : dialogProject.id}
          project={dialogProject === "new" ? null : dialogProject}
          onClose={closeDialog}
          onSave={(input) => {
            const saved = dialogProject === "new" ? Boolean(addProject(input)) : updateProject(dialogProject.id, input);
            if (saved) {
              setFilter(["accepted", "proof", "published"].includes(input.status) ? "completed" : "active");
              notify({ message: dialogProject === "new" ? "已新增项目" : "已更新项目", claimsSaved: true });
              closeDialog();
            }
            return saved;
          }}
        />
      ) : null}
    </div>
  );
}

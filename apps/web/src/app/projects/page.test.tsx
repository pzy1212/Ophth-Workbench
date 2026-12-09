import { projects, type Project } from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/spectrum/toasts";

import ProjectsPage from "./page";

const state = vi.hoisted(() => ({
  hydrated: false,
  persistenceStatus: "saved",
  projects: [] as readonly Project[],
  addProject: vi.fn(),
  updateProject: vi.fn(),
  updateProjectSection: vi.fn(),
  removeProject: vi.fn(),
  restoreProject: vi.fn(),
  updateProjectNextAction: vi.fn(),
}));

vi.mock("@/lib/workbench-store", () => ({
  useWorkbench: () => state,
}));

beforeEach(() => {
  state.projects = projects;
  state.addProject.mockReturnValue(projects[0]);
  state.updateProject.mockReturnValue(true);
  state.updateProjectSection.mockReturnValue(true);
  state.removeProject.mockReturnValue(projects[0]);
  state.restoreProject.mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  state.hydrated = false;
  vi.clearAllMocks();
});

/** 页面在外壳的提示条提供者里运行：操作结果与撤销出现在提示条上。 */
const page = <ToastProvider><ProjectsPage /></ToastProvider>;

function filter() {
  return within(screen.getByRole("group", { name: "筛选项目" }));
}

async function pickFilter(label: "进行中" | "已完成" | "全部") {
  fireEvent.click(filter().getByRole("button", { name: /^筛选项目：/ }));
  fireEvent.click(filter().getByRole("option", { name: new RegExp(`^${label} `) }));
  await act(async () => {});
}

it("waits for the local snapshot before displaying project data", () => {
  const { rerender } = render(<ProjectsPage />);
  expect(screen.getByRole("status")).toHaveTextContent("正在读取本地项目");
  expect(screen.queryByRole("heading", { name: projects[0].name })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增项目" })).toBeDisabled();

  state.hydrated = true;
  rerender(<ProjectsPage />);
  expect(screen.getByRole("heading", { name: projects[0].name })).toBeVisible();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("validates a new project before saving and keeps failed submissions open", () => {
  state.hydrated = true;
  state.addProject.mockReturnValue(null);
  render(page);
  fireEvent.click(screen.getByRole("button", { name: "新增项目" }));
  const dialog = screen.getByRole("dialog", { name: "新增项目" });
  fireEvent.click(within(dialog).getByRole("button", { name: "保存项目" }));
  expect(within(dialog).getByText("请填写项目名称。")).toBeVisible();
  expect(state.addProject).not.toHaveBeenCalled();

  for (const [name, value] of [["项目名称", "合成项目"], ["项目简称", "SYN-P"], ["研究问题", "合成研究问题"], ["唯一下一步", "合成方案整理"]] as const) {
    fireEvent.change(within(dialog).getByLabelText(name, { exact: false }), { target: { value } });
  }
  fireEvent.click(within(dialog).getByRole("button", { name: "保存项目" }));
  expect(state.addProject).toHaveBeenCalledWith(expect.objectContaining({ name: "合成项目", shortCode: "SYN-P" }));
  expect(within(dialog).getByRole("alert")).toHaveTextContent("保存未成功");
  expect(within(dialog).getByLabelText("研究问题", { exact: false })).toHaveValue("合成研究问题");
});

it("edits metadata and moves an accepted project into the completed view", () => {
  state.hydrated = true;
  render(page);
  fireEvent.click(screen.getAllByRole("button", { name: "编辑项目" })[0]!);
  const dialog = screen.getByRole("dialog", { name: "编辑项目" });
  expect(within(dialog).getByLabelText("项目名称", { exact: false })).toHaveValue(projects[0].name);
  fireEvent.change(within(dialog).getByLabelText("项目阶段"), { target: { value: "accepted" } });
  fireEvent.change(within(dialog).getByLabelText("当前阻塞"), { target: { value: "" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "保存项目" }));
  expect(state.updateProject).toHaveBeenCalledWith(projects[0].id, expect.objectContaining({ status: "accepted", blocker: "" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(filter().getByRole("button", { name: /^筛选项目：已完成 / })).toBeInTheDocument();
  expect(filter().getByRole("option", { name: /^已完成 /, hidden: true })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("status")).toHaveTextContent("已更新项目");
});

it("keeps completed projects available through the completed filter", async () => {
  state.hydrated = true;
  state.projects = [{ ...projects[0], status: "published" }];
  render(page);
  expect(screen.queryByRole("heading", { name: projects[0].name })).not.toBeInTheDocument();
  await pickFilter("已完成");
  expect(screen.getByRole("heading", { name: projects[0].name })).toBeVisible();
  expect(screen.getByText("已发表")).toBeVisible();
});

it("updates a section through the store and surfaces an unavailable section", () => {
  state.hydrated = true;
  state.updateProjectSection.mockReturnValue(false);
  render(page);
  const section = projects[0].sections[0];
  fireEvent.change(screen.getByRole("combobox", { name: `${projects[0].shortCode} ${section.label} 状态` }), { target: { value: "final" } });
  expect(state.updateProjectSection).toHaveBeenCalledWith(projects[0].id, section.id, "final");
  expect(screen.getByRole("status")).toHaveTextContent("更新未成功");
  // 未成功的结果用琥珀色感叹号，不显示完成对勾。
  expect(screen.getByRole("status").querySelector(".ok-dot")).toHaveClass("warn");
});

it("requires deletion confirmation and restores the complete removed record", () => {
  state.hydrated = true;
  render(page);
  fireEvent.click(screen.getAllByRole("button", { name: "删除项目" })[0]!);
  const confirmation = screen.getByRole("group", { name: `确认删除项目：${projects[0].name}` });
  expect(state.removeProject).not.toHaveBeenCalled();
  fireEvent.click(within(confirmation).getByRole("button", { name: "确认删除" }));
  expect(state.removeProject).toHaveBeenCalledWith(projects[0].id);
  const undo = screen.getByRole("button", { name: "撤销" });
  expect(undo).toHaveFocus();
  fireEvent.click(undo);
  expect(state.restoreProject).toHaveBeenCalledWith(projects[0]);
  expect(screen.queryByRole("button", { name: "撤销" })).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(`已恢复“${projects[0].name}”`);
});

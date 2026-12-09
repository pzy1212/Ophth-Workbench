import { wardEncounters as seedEncounters, type WardEncounter } from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/spectrum/toasts";
import type { AddWardEncounterInput } from "@/lib/workbench-store";

import WardPage from "./page";

const actions = vi.hoisted(() => ({
  addWardEncounter: vi.fn(),
  importWardEncounters: vi.fn(),
  updateWardEncounter: vi.fn(),
  removeWardEncounter: vi.fn(),
  restoreWardEncounter: vi.fn(),
}));
let encounters: WardEncounter[] = [];
let persistenceStatus = "saved";

vi.mock("@/lib/workbench-store", () => ({
  useWorkbench: () => ({ hydrated: true, wardEncounters: encounters, persistenceStatus, ...actions }),
}));

const original: WardEncounter = {
  ...seedEncounters[0]!,
  id: "ward-synthetic-management",
  date: "2026-09-02",
  patientName: "模拟患者 MANAGEMENT-001",
  procedure: null,
  note: "合成管理测试备注",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-12T10:00:00+08:00"));
  encounters = [{ ...original }];
  persistenceStatus = "saved";
  actions.updateWardEncounter.mockImplementation((id: string, input: AddWardEncounterInput) => {
    encounters = encounters.map((record) => record.id === id ? { ...record, ...input, date: input.date as WardEncounter["date"], procedure: input.procedure || null, note: input.note || null } : record);
    return true;
  });
  actions.removeWardEncounter.mockImplementation((id: string) => {
    const removed = encounters.find((item) => item.id === id) ?? null;
    encounters = encounters.filter((item) => item.id !== id);
    return removed;
  });
  actions.restoreWardEncounter.mockImplementation((record: WardEncounter) => {
    encounters = [...encounters, record];
    return true;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** 页面在外壳的提示条提供者里运行：保存与撤销的反馈出现在提示条上。 */
const page = <ToastProvider><WardPage /></ToastProvider>;

function range() {
  return within(screen.getByRole("group", { name: "统计范围" }));
}

/** 胶囊上显示的范围（读屏读到的完整名称）。 */
function face() {
  return range().getByRole("button", { name: /^统计范围：/ }).getAttribute("aria-label");
}

/** 展开统计范围胶囊并选一项；再选当前项也会回到今天所在的一段。 */
async function choosePeriod(label: "今天" | "本周" | "本月" | "全年") {
  fireEvent.click(range().getByRole("button", { name: /^统计范围：/ }));
  fireEvent.click(range().getByRole("option", { name: new RegExp(`^${label} `) }));
  await act(async () => {});
}

function previousPeriod() {
  fireEvent.click(range().getByRole("button", { name: "上一段" }));
}

function records() {
  return within(screen.getByRole("region", { name: /^记录/ }));
}

describe("Ward record management", () => {
  it("follows Shanghai midnight unless a historical period was selected", async () => {
    vi.setSystemTime(new Date("2026-09-12T23:59:59+08:00"));
    render(page);
    expect(face()).toBe("统计范围：本周 9/7 – 9/13");
    await choosePeriod("今天");
    expect(face()).toBe("统计范围：今天 9/12 周六");

    act(() => vi.advanceTimersByTime(1_000));
    expect(face()).toBe("统计范围：今天 9/13 周日");

    await choosePeriod("本周");
    previousPeriod();
    expect(face()).toBe("统计范围：上周 8/31 – 9/6");
    expect(records().getByText(original.patientName)).toBeVisible();
    act(() => vi.advanceTimersByTime(86_400_000));
    expect(face()).toBe("统计范围：8/31 – 9/6 2 周前");
    expect(records().getByText(original.patientName)).toBeVisible();

    await choosePeriod("本周");
    expect(face()).toBe("统计范围：本周 9/14 – 9/20");
    act(() => vi.advanceTimersByTime(7 * 86_400_000));
    expect(face()).toBe("统计范围：本周 9/21 – 9/27");
  });

  it.each(["add", "edit"] as const)("keeps following today after saving today's record through %s", (mode) => {
    // 周日深夜：过了午夜就是新的一周，能看出范围是否继续跟随今天。
    vi.setSystemTime(new Date("2026-09-13T23:59:59+08:00"));
    encounters = [{ ...original, date: "2026-09-13" }];
    render(page);
    fireEvent.click(screen.getByRole("button", { name: mode === "add" ? "快速录入" : "编辑记录" }));
    const dialog = screen.getByRole("dialog");
    if (mode === "add") {
      expect(within(dialog).getByLabelText(/^日期/)).toHaveValue("2026-09-13");
      fireEvent.change(within(dialog).getByLabelText(/^患者姓名/), { target: { value: original.patientName } });
      fireEvent.change(within(dialog).getByLabelText(/^主要诊断/), { target: { value: "合成诊断" } });
      fireEvent.click(within(dialog).getByRole("radio", { name: "管床" }));
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "保存记录" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(face()).toBe("统计范围：本周 9/7 – 9/13");

    act(() => vi.advanceTimersByTime(1_000));
    expect(face()).toBe("统计范围：本周 9/14 – 9/20");
  });

  it("shows a backdated record saved from today's view and keeps its date fixed", () => {
    vi.setSystemTime(new Date("2026-09-12T23:59:59+08:00"));
    encounters = [{ ...original, date: "2026-09-12" }];
    render(page);
    fireEvent.click(screen.getByRole("button", { name: "编辑记录" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^日期/), { target: { value: "2026-08-12" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存记录" }));
    expect(face()).toBe("统计范围：8/10 – 8/16 4 周前");
    expect(records().getByText(original.patientName)).toBeVisible();

    act(() => vi.advanceTimersByTime(2 * 86_400_000));
    expect(face()).toBe("统计范围：8/10 – 8/16 5 周前");
  });

  it("opens historical weeks and recalculates visible statistics after an edit", () => {
    render(page);
    expect(screen.getByText("这个范围还没有记录")).toBeVisible();
    previousPeriod();
    expect(face()).toBe("统计范围：上周 8/31 – 9/6");
    expect(records().getByText(original.patientName)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "编辑记录" }));
    const dialog = screen.getByRole("dialog", { name: "编辑工作量记录" });
    expect(within(dialog).getByLabelText("简短备注")).toHaveValue(original.note);
    fireEvent.change(within(dialog).getByLabelText(/^日期/), { target: { value: "2026-08-12" } });
    fireEvent.change(within(dialog).getByLabelText("手术 / 操作"), { target: { value: "合成术式修订" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存记录" }));
    expect(face()).toBe("统计范围：8/10 – 8/16 4 周前");
    expect(records().getByText("合成术式修订")).toBeVisible();
    expect(screen.getByText("当前范围共 1 条")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("已保存工作量记录");
    expect(screen.getByRole("status")).not.toHaveTextContent(original.patientName);
    act(() => vi.advanceTimersByTime(2 * 86_400_000));
    expect(face()).toBe("统计范围：8/10 – 8/16 5 周前");
  });

  it("requires explicit deletion and restores the exact complete record", () => {
    render(page);
    previousPeriod();
    fireEvent.click(screen.getByRole("button", { name: "删除记录" }));
    expect(actions.removeWardEncounter).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("group", { name: "确认删除工作量记录" })).getByRole("button", { name: "取消" }));
    expect(actions.removeWardEncounter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "删除记录" }));
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
    expect(screen.queryByText(original.patientName)).not.toBeInTheDocument();
    expect(screen.getByText("这个范围还没有记录")).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("已删除工作量记录");
    const undo = screen.getByRole("button", { name: "撤销" });
    expect(undo).toHaveFocus();
    fireEvent.click(undo);
    expect(actions.restoreWardEncounter).toHaveBeenCalledWith(original);
    expect(face()).toBe("统计范围：上周 8/31 – 9/6");
    expect(records().getByText(original.patientName)).toBeVisible();
    expect(screen.getByText("当前范围共 1 条")).toBeVisible();
  });

  it("preserves a failed submission and allows retry without revealing patient details in feedback", () => {
    actions.addWardEncounter.mockImplementationOnce(() => { throw new Error("Validation failed"); });
    actions.addWardEncounter.mockReturnValueOnce(original);
    render(page);
    fireEvent.click(screen.getByRole("button", { name: "快速录入" }));
    const dialog = screen.getByRole("dialog", { name: "快速录入工作量" });
    fireEvent.change(within(dialog).getByLabelText(/^患者姓名/), { target: { value: original.patientName } });
    fireEvent.change(within(dialog).getByLabelText(/^主要诊断/), { target: { value: "合成诊断" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "管床" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "保存记录" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("未能保存记录");
    expect(within(dialog).getByRole("alert")).not.toHaveTextContent(original.patientName);
    expect(within(dialog).getByLabelText(/^患者姓名/)).toHaveValue(original.patientName);
    expect(within(dialog).getByRole("radio", { name: "管床" })).toBeChecked();
    fireEvent.click(within(dialog).getByRole("button", { name: "保存记录" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actions.addWardEncounter).toHaveBeenCalledTimes(2);
  });

  it("does not claim browser persistence when a write is only in memory", () => {
    persistenceStatus = "memory-only";
    render(page);
    previousPeriod();
    fireEvent.click(screen.getByRole("button", { name: "编辑记录" }));
    fireEvent.click(screen.getByRole("button", { name: "保存记录" }));
    expect(screen.getByRole("status")).toHaveTextContent("尚未保存到浏览器");
    expect(screen.getByRole("status")).not.toHaveTextContent("已保存工作量记录");
  });
});

describe("Ward filters", () => {
  const week = (overrides: Partial<WardEncounter>[]) => overrides.map((item, index): WardEncounter => ({
    ...original, id: `ward-synthetic-filter-${index}`, patientName: `模拟患者 FILTER-${index + 1}`, ...item,
  }));

  it("narrows the week to one weekday from the chart and restores every day", () => {
    encounters = week([{ date: "2026-09-01" }, { date: "2026-09-02" }, { date: "2026-09-02" }]);
    render(page);
    previousPeriod();
    expect(screen.getByText("当前范围共 3 条")).toBeVisible();
    const wednesday = screen.getByRole("button", { name: "只看周三（9/2，2 例）" });
    fireEvent.click(wednesday);
    expect(screen.getByRole("button", { name: "取消只看周三（9/2，2 例）" })).toHaveAttribute("aria-pressed", "true");
    expect(face()).toBe("统计范围：上周 8/31 – 9/6 · 周三");
    expect(screen.getByText("当前范围共 2 条")).toBeVisible();
    expect(records().queryByText("模拟患者 FILTER-1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "所有星期" }));
    expect(screen.getByText("当前范围共 3 条")).toBeVisible();
    expect(face()).toBe("统计范围：上周 8/31 – 9/6");
  });

  it("derives professor filters from saved records", () => {
    encounters = week([
      { date: "2026-09-01", supervisingProfessor: "模拟教授甲" },
      { date: "2026-09-02", supervisingProfessor: "模拟教授甲" },
      { date: "2026-09-03", supervisingProfessor: "模拟教授乙" },
      { date: "2026-09-04", supervisingProfessor: null },
    ]);
    render(page);
    previousPeriod();
    const professors = within(screen.getByRole("group", { name: "按上级教授筛选" }));
    expect(professors.getAllByRole("button").map((button) => button.querySelector("b")?.textContent)).toEqual(["模拟教授甲", "模拟教授乙", "未记录教授"]);
    fireEvent.click(professors.getByRole("button", { name: /^模拟教授甲/ }));
    expect(professors.getByRole("button", { name: /^模拟教授甲/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("当前范围共 2 条")).toBeVisible();
    expect(records().getAllByText("模拟教授甲")).toHaveLength(2);
    expect(face()).toBe("统计范围：上周 8/31 – 9/6 · 模拟教授甲");
    const select = screen.getByLabelText("上级教授", { selector: "select" });
    expect([...select.querySelectorAll("option")].map((option) => option.textContent)).toEqual(["全部教授", "模拟教授甲", "模拟教授乙", "未记录教授"]);
    fireEvent.click(screen.getByRole("button", { name: "全部教授" }));
    expect(screen.getByText("当前范围共 4 条")).toBeVisible();
  });
});

describe("Ward entry dual role and table import", () => {
  it("reveals 同时担任管床 when selecting 一助 and saves both roles", () => {
    render(page);
    fireEvent.click(screen.getByRole("button", { name: "快速录入" }));
    const dialog = screen.getByRole("dialog", { name: "快速录入工作量" });
    fireEvent.change(within(dialog).getByLabelText(/^患者姓名/), { target: { value: "模拟患者 DUAL-001" } });
    fireEvent.change(within(dialog).getByLabelText(/^主要诊断/), { target: { value: "合成双角色诊断" } });
    fireEvent.change(within(dialog).getByLabelText("上级教授"), { target: { value: "模拟教授甲" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "一助" }));
    const alsoPrimaryCare = within(dialog).getByRole("checkbox", { name: "同时担任管床" });
    expect(alsoPrimaryCare).toBeVisible();
    expect(alsoPrimaryCare).not.toBeChecked();
    fireEvent.click(alsoPrimaryCare);
    expect(alsoPrimaryCare).toBeChecked();
    fireEvent.click(within(dialog).getByRole("button", { name: "保存记录" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(actions.addWardEncounter).toHaveBeenCalledWith(expect.objectContaining({
      patientName: "模拟患者 DUAL-001",
      primaryDiagnosis: "合成双角色诊断",
      supervisingProfessor: "模拟教授甲",
      role: "primary-care",
      roles: ["primary-care", "first-assistant"],
    }));
  });

  it("renders Spectrum import dialog and supports pasting table text and dragging an image", async () => {
    vi.useRealTimers();
    actions.importWardEncounters.mockReturnValue({ added: 1, updated: 0, skipped: 0 });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        date: "2026-09-02",
        rows: [{ patientName: "模拟患者 DROP-001", primaryDiagnosis: "合成拖入诊断", supervisingProfessor: "模拟教授乙" }],
      }),
    });
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:synthetic-ward-schedule");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeObjectURL });

    try {
      render(page);
      fireEvent.click(screen.getByRole("button", { name: "导入排班表" }));
      let dialog = screen.getByRole("dialog", { name: "导入排班表" });
      expect(dialog).toHaveClass("dialog", "m-ward");

      fireEvent.click(within(dialog).getByRole("button", { name: "粘贴表格文字" }));
      fireEvent.change(within(dialog).getByLabelText("从表格复制姓名、诊断、教授三列，也可连同表头一起粘贴"), {
        target: { value: "2026.09.02\n姓名\t诊断\t教授\n模拟患者 PASTE-001\t合成粘贴诊断\t模拟教授甲" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "读取表格文字" }));
      expect(within(dialog).getByLabelText("第1行姓名")).toHaveValue("模拟患者 PASTE-001");
      fireEvent.click(within(dialog).getByLabelText("第1行管床"));
      fireEvent.click(within(dialog).getByRole("button", { name: "保存选中的 1 位" }));
      expect(actions.importWardEncounters).toHaveBeenCalledWith([expect.objectContaining({
        date: "2026-09-02",
        patientName: "模拟患者 PASTE-001",
        primaryDiagnosis: "合成粘贴诊断",
        supervisingProfessor: "模拟教授甲",
        role: "primary-care",
        roles: ["primary-care"],
      })]);
      expect(screen.queryByRole("dialog", { name: "导入排班表" })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "导入排班表" }));
      dialog = screen.getByRole("dialog", { name: "导入排班表" });
      const dropZone = dialog.querySelector("[data-dropzone]");
      expect(dropZone).not.toBeNull();
      const image = new File(["synthetic-png"], "synthetic-schedule.png", { type: "image/png" });
      fireEvent.dragOver(dropZone!, { dataTransfer: { dropEffect: "none", files: [] } });
      expect(dropZone).toHaveAttribute("data-dragging", "true");
      fireEvent.drop(dropZone!, { dataTransfer: { files: [image] } });
      expect(dropZone).not.toHaveAttribute("data-dragging");

      expect(await within(dialog).findByLabelText("第1行姓名")).toHaveValue("模拟患者 DROP-001");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith("/api/sync/ward/recognize", expect.objectContaining({ method: "POST" }));
      expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toMatchObject({ provider: "local" });
      expect(createObjectURL).toHaveBeenCalledWith(image);
      const preview = within(dialog).getByAltText("待导入排班表");
      expect(preview).toHaveAttribute("src", "blob:synthetic-ward-schedule");
      expect(preview.closest("details")).toHaveAttribute("open");
      expect(within(dialog).getByRole("button", { name: "用 Codex 识别" })).toBeVisible();

      fireEvent.click(within(dialog).getByRole("button", { name: "关闭导入" }));
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:synthetic-ward-schedule");
    } finally {
      vi.unstubAllGlobals();
      Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: originalCreateObjectURL });
      Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: originalRevokeObjectURL });
    }
  });
});

import type { CalendarEvent } from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/spectrum/toasts";

import CalendarPage from "./page";

const baseCalendarEvents: CalendarEvent[] = [
  {
    id: "calendar-synthetic-today",
    title: "合成研究讨论",
    type: "schedule",
    startsAt: "2026-09-12T09:00:00+08:00",
    endsAt: null,
    allDay: false,
    isDeadline: false,
    status: "scheduled",
    location: null,
    recurrence: null,
    note: null,
    linkedEntityId: null,
  },
  {
    id: "calendar-synthetic-deadline",
    title: "合成论文截止",
    type: "deadline",
    startsAt: "2026-09-13T23:59:00+08:00",
    endsAt: null,
    allDay: true,
    isDeadline: true,
    status: "scheduled",
    location: null,
    recurrence: null,
    note: null,
    linkedEntityId: null,
  },
];

let calendarEvents = [...baseCalendarEvents];
let hydrated = true;
const addCalendarEvent = vi.fn();
const updateCalendarEvent = vi.fn();
const updateCalendarStatus = vi.fn();
const removeCalendarEvent = vi.fn();
const restoreCalendarEvent = vi.fn();

vi.mock("@/lib/workbench-store", () => ({
  useWorkbench: () => ({ hydrated, persistenceStatus: "saved", calendarEvents, addCalendarEvent, updateCalendarEvent, updateCalendarStatus, removeCalendarEvent, restoreCalendarEvent }),
}));

/** 页面在外壳的提示条提供者里运行：撤销按钮出现在提示条上。 */
function renderPage() {
  return render(<ToastProvider><CalendarPage /></ToastProvider>);
}

/** 日程范围胶囊：先展开，再选一项；等收起动画的回调跑完。 */
async function pick(label: string) {
  const capsule = within(screen.getByRole("group", { name: "日程范围" }));
  fireEvent.click(capsule.getByRole("button", { name: /^日程范围：/ }));
  fireEvent.click(capsule.getByRole("option", { name: new RegExp(`^${label} `) }));
  await act(async () => {});
}

function openRange() {
  fireEvent.click(within(screen.getByRole("group", { name: "日程范围" })).getByRole("button", { name: /^日程范围：/ }));
}

/** 统计卡上的数值（读屏读到的完整数字）。 */
function kpi(label: string) {
  const key = screen.getAllByText(label).find((element) => element.classList.contains("k"));
  return key?.closest(".kpi")?.querySelector(".v .vh")?.textContent;
}

beforeEach(() => {
  calendarEvents = [...baseCalendarEvents];
  hydrated = true;
  vi.resetAllMocks();
  updateCalendarEvent.mockReturnValue(true);
  updateCalendarStatus.mockReturnValue(true);
  restoreCalendarEvent.mockReturnValue(true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-12T10:00:00+08:00"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Calendar date navigation", () => {
  it("narrows the agenda to a date and restores every upcoming day", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "合成研究讨论" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();

    const tomorrow = screen.getByRole("button", { name: "9/13，1 项日程" });
    fireEvent.click(tomorrow);
    expect(tomorrow).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("heading", { name: "合成研究讨论" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "显示所有日期" }));
    expect(screen.getByRole("heading", { name: "合成研究讨论" })).toBeVisible();
    expect(tomorrow).toHaveAttribute("aria-pressed", "false");
  });

  it("recovers from an empty date when changing the agenda filter", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "9/14，0 项日程" }));
    expect(screen.getByText("这一天没有安排")).toBeVisible();

    await pick("截止事项");
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "合成研究讨论" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "显示所有日期" })).not.toBeInTheDocument();
  });

  it("groups UTC timestamps under their Shanghai calendar date", () => {
    calendarEvents = [{
      ...baseCalendarEvents[0]!,
      id: "calendar-synthetic-utc",
      title: "合成跨日安排",
      startsAt: "2026-09-12T18:30:00Z",
    }];
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "9/12，0 项日程" }));
    expect(screen.getByText("这一天没有安排")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "9/13，1 项日程" }));
    expect(screen.getByRole("heading", { name: "合成跨日安排" })).toBeVisible();
    expect(within(screen.getByRole("region", { name: /^日程清单/ })).getByText("02:30")).toBeVisible();
  });

  it("orders mixed timezone timestamps by their actual start time", () => {
    calendarEvents = [
      { ...baseCalendarEvents[0]!, id: "calendar-offset-later", title: "合成稍后安排", startsAt: "2026-09-12T18:30:00Z" },
      { ...baseCalendarEvents[0]!, id: "calendar-offset-earlier", title: "合成较早安排", startsAt: "2026-09-13T01:00:00+08:00" },
    ];
    renderPage();
    expect(screen.getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual(["合成较早安排", "合成稍后安排"]);
  });

  it("excludes cancelled and completed deadlines from pending deadline views", async () => {
    calendarEvents.push(
      { ...baseCalendarEvents[1]!, id: "calendar-synthetic-cancelled", title: "合成已取消截止", status: "cancelled" },
      { ...baseCalendarEvents[1]!, id: "calendar-synthetic-done", title: "合成已完成截止", status: "done" },
    );
    renderPage();
    expect(kpi("待处理截止")).toBe("1");
    await pick("截止事项");

    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "合成已取消截止" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "合成已完成截止" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "9/13，1 项日程" })).toBeVisible();

    await pick("全部");
    expect(screen.getByRole("heading", { name: "合成已取消截止" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "合成已完成截止" })).toBeVisible();
  });

  it("counts only scheduled events in today and seven-day summaries", () => {
    calendarEvents.push(
      { ...baseCalendarEvents[0]!, id: "calendar-done-today", title: "合成今日已完成", status: "done" },
      { ...baseCalendarEvents[0]!, id: "calendar-cancelled-today", title: "合成今日已取消", status: "cancelled" },
    );
    renderPage();
    expect(kpi("今天")).toBe("1");
    expect(kpi("未来 7 天")).toBe("2");
    expect(screen.getByRole("region", { name: /^9\/12 起的安排/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "合成今日已完成" })).not.toBeInTheDocument();
  });

  it("opens historical dates without the upcoming filter hiding them", () => {
    calendarEvents.push({ ...baseCalendarEvents[0]!, id: "calendar-history", title: "合成历史安排", startsAt: "2025-01-03T09:00:00+08:00", status: "done" });
    renderPage();
    openRange();
    fireEvent.change(screen.getByLabelText("查看日期"), { target: { value: "2025-01-03" } });
    expect(screen.getByRole("button", { name: /^日程范围：全部 / })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^全部 / })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "合成历史安排" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "合成研究讨论" })).not.toBeInTheDocument();
  });

  it("ignores unsupported years and still allows selecting and clearing a date", () => {
    renderPage();
    openRange();
    const datePicker = screen.getByLabelText("查看日期");
    fireEvent.change(datePicker, { target: { value: "2026-09-13" } });
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();

    fireEvent.change(datePicker, { target: { value: "10000-01-01" } });
    expect(datePicker).toHaveValue("2026-09-13");
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();

    fireEvent.change(datePicker, { target: { value: "2026-09-12" } });
    expect(screen.getByRole("heading", { name: "合成研究讨论" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "合成论文截止" })).not.toBeInTheDocument();
    fireEvent.change(datePicker, { target: { value: "" } });
    expect(screen.getByRole("heading", { name: "合成研究讨论" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();
  });

  it("disables writes until the local calendar is hydrated", () => {
    hydrated = false;
    renderPage();
    const addButton = screen.getByRole("button", { name: "新增事件" });
    expect(addButton).toBeDisabled();
    fireEvent.click(addButton);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(addCalendarEvent).not.toHaveBeenCalled();
  });

  it("prefills edit fields in Shanghai time and preserves input when saving fails", () => {
    calendarEvents = [{ ...baseCalendarEvents[0]!, startsAt: "2026-09-12T18:30:00Z", location: "合成研究室" }];
    updateCalendarEvent.mockReturnValueOnce(false);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "编辑：合成研究讨论" }));
    const dialog = screen.getByRole("dialog", { name: "编辑日程事件" });
    expect(within(dialog).getByLabelText(/^日期/)).toHaveValue("2026-09-13");
    expect(within(dialog).getByLabelText("时间")).toHaveValue("02:30");
    fireEvent.change(within(dialog).getByLabelText(/^事件名称/), { target: { value: "合成更新安排" } });
    fireEvent.change(within(dialog).getByLabelText("时间"), { target: { value: "" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("未能保存");
    expect(within(dialog).getByLabelText(/^事件名称/)).toHaveValue("合成更新安排");
    fireEvent.click(within(dialog).getByRole("button", { name: "保存更改" }));
    expect(updateCalendarEvent).toHaveBeenLastCalledWith("calendar-synthetic-today", {
      title: "合成更新安排", type: "schedule", date: "2026-09-13", time: "", location: "合成研究室",
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("allows retry after invalid new-event input is rejected by the store", () => {
    addCalendarEvent.mockImplementationOnce(() => { throw new Error("Invalid input"); });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "新增事件" }));
    const dialog = screen.getByRole("dialog", { name: "新增日程事件" });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存事件" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("请填写事件名称");
    expect(addCalendarEvent).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText(/^事件名称/), { target: { value: "合成新日程" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "保存事件" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("未能保存");
    expect(within(dialog).getByLabelText(/^事件名称/)).toHaveValue("合成新日程");
    fireEvent.click(within(dialog).getByRole("button", { name: "保存事件" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("requires deletion confirmation and restores the complete removed record", () => {
    const removed = { ...baseCalendarEvents[0]!, note: "合成保留备注", recurrence: "每月", linkedEntityId: "project-synthetic-calendar" };
    removeCalendarEvent.mockReturnValue(removed);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "删除：合成研究讨论" }));
    expect(removeCalendarEvent).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: "删除日程事件" });
    expect(dialog).toHaveTextContent("合成研究讨论");
    fireEvent.click(within(dialog).getByRole("button", { name: "保留事件" }));
    expect(removeCalendarEvent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "删除：合成研究讨论" }));
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
    expect(removeCalendarEvent).toHaveBeenCalledWith(removed.id);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("已删除：合成研究讨论")).toBeVisible();
    const undo = screen.getByRole("button", { name: "撤销" });
    expect(undo).toHaveFocus();
    fireEvent.click(undo);
    expect(restoreCalendarEvent).toHaveBeenCalledWith(removed);
    expect(screen.getByText("已恢复日程：合成研究讨论")).toBeVisible();
  });

  it("opens the edit dialog prefilled when clicking a week-view event block", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "周视图编辑：合成研究讨论（09:00）" }));
    const dialog = screen.getByRole("dialog", { name: "编辑日程事件" });
    expect(within(dialog).getByLabelText(/^事件名称/)).toHaveValue("合成研究讨论");
    expect(within(dialog).getByLabelText(/^日期/)).toHaveValue("2026-09-12");
    expect(within(dialog).getByLabelText("时间")).toHaveValue("09:00");
  });

  it("steps the week view forward and backward while keeping the 7-day KPI anchored to today", () => {
    calendarEvents.push({
      ...baseCalendarEvents[0]!,
      id: "calendar-next-week",
      title: "合成下周随访",
      startsAt: "2026-09-20T14:00:00+08:00",
    });
    renderPage();
    expect(kpi("未来 7 天")).toBe("2");
    expect(screen.getByRole("region", { name: /^9\/12 起的安排/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "回到本周" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "下一周" }));
    expect(screen.getByRole("region", { name: /^9\/19 起的安排/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "周视图编辑：合成下周随访（14:00）" })).toBeVisible();
    expect(screen.getByRole("button", { name: "回到本周" })).toBeVisible();
    expect(kpi("未来 7 天")).toBe("2");

    fireEvent.click(screen.getByRole("button", { name: "回到本周" }));
    expect(screen.getByRole("region", { name: /^9\/12 起的安排/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "回到本周" })).not.toBeInTheDocument();
    expect(kpi("未来 7 天")).toBe("2");

    fireEvent.click(screen.getByRole("button", { name: "上一周" }));
    expect(screen.getByRole("region", { name: /^9\/5 起的安排/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "回到本周" })).toBeVisible();
    expect(kpi("未来 7 天")).toBe("2");
  });

  it("filters and clears the agenda when toggling a week-view day header", () => {
    renderPage();
    const sundayHeader = screen.getByRole("button", { name: "周视图筛选 9/13（周日）" });
    expect(sundayHeader).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(sundayHeader);
    expect(sundayHeader).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("heading", { name: "合成研究讨论" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();

    fireEvent.click(sundayHeader);
    expect(sundayHeader).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("heading", { name: "合成研究讨论" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "合成论文截止" })).toBeVisible();
  });

});

import type { IsoDateTime, Reminder } from "@ophth-workbench/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { layoutDueLinePoints, TodoView } from "@/app/todo-list/todo-view";
import { ToastProvider } from "@/components/spectrum/toasts";
import { DayTimeline, layoutDayTimeline, type DayEvent } from "@/components/spectrum/viz";

const mocks = vi.hoisted(() => ({
  reminders: [] as Reminder[],
  today: "2026-09-12",
  nowMinute: Math.floor(Date.parse("2026-09-12T12:00:00+08:00") / 60_000) as number | null,
}));

vi.mock("@/lib/workbench-store", () => ({
  useWorkbench: () => ({
    hydrated: true,
    persistenceStatus: "saved",
    reminders: mocks.reminders,
    addReminder: vi.fn(),
    removeReminder: vi.fn(),
    restoreReminder: vi.fn(),
    toggleReminder: vi.fn(),
  }),
}));

vi.mock("@/lib/use-workbench-date", () => ({
  useWorkbenchDate: () => mocks.today,
}));

vi.mock("@/lib/use-now-minute", async () => {
  const actual = await vi.importActual<typeof import("@/lib/use-now-minute")>("@/lib/use-now-minute");
  return {
    ...actual,
    useNowMinute: () => mocks.nowMinute,
  };
});

function makeReminder(id: string, title: string, dueAt: IsoDateTime, completedAt: IsoDateTime | null = null): Reminder {
  return {
    id,
    title,
    dueAt,
    location: null,
    completedAt,
    createdAt: "2026-09-12T06:00:00+08:00",
  };
}

beforeEach(() => {
  mocks.reminders = [];
  mocks.today = "2026-09-12";
  mocks.nowMinute = Math.floor(Date.parse("2026-09-12T12:00:00+08:00") / 60_000);
});

afterEach(cleanup);

describe("DayTimeline", () => {
  it("keeps well-spaced non-overlapping events full-width", () => {
    const events: DayEvent[] = [
      { id: "e1", start: "08:00", end: "09:00", title: "合成晨间查房", color: "sky" },
      { id: "e2", start: "12:00", end: "13:00", title: "合成文献讨论", color: "teal" },
    ];
    const layout = layoutDayTimeline(events, 26);
    expect(layout.blocks.map((block) => ({ id: block.event.id, lane: block.lane, lanes: block.lanes }))).toEqual([
      { id: "e1", lane: 0, lanes: 1 },
      { id: "e2", lane: 0, lanes: 1 },
    ]);

    render(<DayTimeline from={8} to={16} hourPx={26} events={events} />);
    const items = within(screen.getByRole("list", { name: "今天的日程" })).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.style.left).toBe("0px");
      expect(item.style.right).toBe("0px");
    }
  });

  it("splits overlapping events and colliding consecutive short events into non-overlapping lanes", () => {
    const events: DayEvent[] = [
      { id: "ov1", start: "09:00", end: "11:00", title: "合成课题组会", color: "sky" },
      { id: "ov2", start: "09:30", end: "10:30", title: "合成门诊交班", color: "teal" },
      { id: "mark1", start: "12:00", title: "合成节点截止", color: "amber", mark: true },
      // Two adjacent 30m events at 26px/h occupy 13px vertically, so their 38px cards would collide without lane splitting.
      { id: "short1", start: "14:00", end: "14:30", title: "合成影像复核", color: "violet" },
      { id: "short2", start: "14:30", end: "15:00", title: "合成病例整理", color: "coral" },
      // Starts after short1's visualEnd (14 + 38/26 ≈ 15.46), still overlaps short2 visually (14.5 + 38/26 ≈ 15.96) -> reuses lane 0.
      { id: "short3", start: "15:40", end: "16:10", title: "合成数据核对", color: "leaf" },
      { id: "alone", start: "18:00", end: "19:00", title: "合成晚间复习", color: "sky" },
    ];

    const layout = layoutDayTimeline(events, 26);
    expect(layout.marks).toHaveLength(1);
    expect(layout.marks[0]?.event.id).toBe("mark1");

    const byId = new Map(layout.blocks.map((block) => [block.event.id, block]));
    expect(byId.get("ov1")).toMatchObject({ lane: 0, lanes: 2 });
    expect(byId.get("ov2")).toMatchObject({ lane: 1, lanes: 2 });
    expect(byId.get("short1")).toMatchObject({ lane: 0, lanes: 2 });
    expect(byId.get("short2")).toMatchObject({ lane: 1, lanes: 2 });
    expect(byId.get("short3")).toMatchObject({ lane: 0, lanes: 2 });
    expect(byId.get("alone")).toMatchObject({ lane: 0, lanes: 1 });

    const { container } = render(<DayTimeline from={8} to={20} hourPx={26} now="23:30" events={events} />);
    const list = screen.getByRole("list", { name: "今天的日程" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((el) => el.querySelector("b")?.textContent)).toEqual([
      "合成课题组会",
      "合成门诊交班",
      "12:00  合成节点截止",
      "合成影像复核",
      "合成病例整理",
      "合成数据核对",
      "合成晚间复习",
    ]);

    const itemByTitle = (title: string) => items.find((el) => el.querySelector("b")?.textContent === title)!;
    expect(itemByTitle("合成课题组会").style.left).toBe("calc(0% + 0px)");
    expect(itemByTitle("合成课题组会").style.right).toBe("calc(50% + 2px)");
    expect(itemByTitle("合成门诊交班").style.left).toBe("calc(50% + 4px)");
    expect(itemByTitle("合成门诊交班").style.right).toBe("calc(0% + 0px)");

    expect(itemByTitle("合成影像复核").style.left).toBe("calc(0% + 0px)");
    expect(itemByTitle("合成影像复核").style.right).toBe("calc(50% + 2px)");
    expect(itemByTitle("合成影像复核").style.height).toBe("38px");
    expect(itemByTitle("合成病例整理").style.left).toBe("calc(50% + 4px)");
    expect(itemByTitle("合成病例整理").style.right).toBe("calc(0% + 0px)");
    expect(itemByTitle("合成病例整理").style.height).toBe("38px");
    expect(itemByTitle("合成数据核对").style.left).toBe("calc(0% + 0px)");
    expect(itemByTitle("合成数据核对").style.right).toBe("calc(50% + 2px)");

    expect(itemByTitle("合成晚间复习").style.left).toBe("0px");
    expect(itemByTitle("合成晚间复习").style.right).toBe("0px");

    // Out-of-range now is clamped cleanly to container height (12 * 26 = 312px).
    const nowEl = container.querySelector<HTMLElement>(".vz-now");
    expect(nowEl?.style.top).toBe("312px");
  });
});

describe("TodoView due-line layout", () => {
  it("clamps edge points near 07:00 and 22:00 and staggers close points into low tier", () => {
    const reminders: Reminder[] = [
      makeReminder("r-start", "合成早间核对任务标题较长测试", "2026-09-12T07:30:00+08:00"),
      makeReminder("r-mid1", "合成上午随访", "2026-09-12T12:00:00+08:00"),
      makeReminder("r-mid2", "合成午后复核", "2026-09-12T13:00:00+08:00"),
      makeReminder("r-end", "合成晚间归档", "2026-09-12T21:30:00+08:00"),
    ];

    const layout = layoutDueLinePoints(reminders);
    expect(layout.hasStagger).toBe(true);
    expect(layout.items.map((item) => ({
      id: item.reminder.id,
      edge: item.edge,
      tier: item.tier,
    }))).toEqual([
      { id: "r-start", edge: "start", tier: "normal" },
      { id: "r-mid1", edge: undefined, tier: "normal" },
      { id: "r-mid2", edge: undefined, tier: "low" },
      { id: "r-end", edge: "end", tier: "normal" },
    ]);

    mocks.reminders = reminders;
    const { container } = render(<ToastProvider><TodoView /></ToastProvider>);
    const dueLine = container.querySelector<HTMLElement>(".due-line");
    expect(dueLine).not.toBeNull();
    expect(dueLine).toHaveClass("has-stagger");

    const points = Array.from(container.querySelectorAll<HTMLElement>(".due-pt"));
    expect(points).toHaveLength(4);
    expect(points[0]).toHaveAttribute("data-edge", "start");
    expect(points[0]).not.toHaveAttribute("data-tier");
    expect(points[0]).toHaveAttribute("title", "07:30 合成早间核对任务标题较长测试");

    expect(points[1]).not.toHaveAttribute("data-edge");
    expect(points[1]).not.toHaveAttribute("data-tier");

    expect(points[2]).not.toHaveAttribute("data-edge");
    expect(points[2]).toHaveAttribute("data-tier", "low");

    expect(points[3]).toHaveAttribute("data-edge", "end");
    expect(points[3]).not.toHaveAttribute("data-tier");
  });

  it("omits has-stagger when points are sufficiently spaced", () => {
    const reminders: Reminder[] = [
      makeReminder("r1", "合成上午事项", "2026-09-12T09:00:00+08:00"),
      makeReminder("r2", "合成下午事项", "2026-09-12T16:00:00+08:00"),
    ];

    const layout = layoutDueLinePoints(reminders);
    expect(layout.hasStagger).toBe(false);
    expect(layout.items.every((item) => item.tier === "normal")).toBe(true);

    mocks.reminders = reminders;
    const { container } = render(<ToastProvider><TodoView /></ToastProvider>);
    const dueLine = container.querySelector<HTMLElement>(".due-line");
    expect(dueLine).not.toBeNull();
    expect(dueLine).not.toHaveClass("has-stagger");
    for (const point of Array.from(container.querySelectorAll<HTMLElement>(".due-pt"))) {
      expect(point).not.toHaveAttribute("data-tier");
      expect(point).not.toHaveAttribute("data-edge");
    }
  });

  it("alternates to the tier with larger clearance when three points are tightly clustered", () => {
    const reminders: Reminder[] = [
      makeReminder("c1", "合成聚类甲", "2026-09-12T10:00:00+08:00"),
      makeReminder("c2", "合成聚类乙", "2026-09-12T10:30:00+08:00"),
      makeReminder("c3", "合成聚类丙", "2026-09-12T11:00:00+08:00"),
    ];
    const layout = layoutDueLinePoints(reminders);
    expect(layout.hasStagger).toBe(true);
    expect(layout.items.map((item) => item.tier)).toEqual(["normal", "low", "normal"]);
  });
});

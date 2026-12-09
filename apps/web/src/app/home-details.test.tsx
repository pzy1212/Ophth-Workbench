import type { DailyLearningSummary } from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import Link from "next/link";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HomeDetails } from "@/app/home-details";

const mocks = vi.hoisted(() => ({
  setDockAway: vi.fn(),
  daily: vi.fn(),
  date: vi.fn(),
}));

vi.mock("@/components/app-shell", () => ({
  useShell: () => ({ setDockAway: mocks.setDockAway }),
}));

vi.mock("@/components/case-reader", () => ({
  CaseReader: ({ contentId }: { contentId: string }) => (
    <section>
      <h2>{contentId}</h2>
      <input aria-label="合成病例阅读笔记" />
      <Link href="/cases/notes/second-case">第二篇合成病例</Link>
    </section>
  ),
}));

vi.mock("@/components/daily-learning-provider", () => ({
  useDailyLearning: mocks.daily,
}));

vi.mock("@/lib/use-workbench-date", () => ({
  useWorkbenchDate: mocks.date,
}));

vi.mock("@/components/daily-learning-detail", () => ({
  DailyLearningDetail: ({ kind, contentId }: { kind: "case" | "lesson"; contentId: string }) => (
    <div className={`page ${kind === "case" ? "m-case" : "m-learn"}`} data-testid="daily-learning-detail" data-content-id={contentId}>
      <nav className="back-nav" aria-label="面包屑">
        <Link className="back" href={kind === "case" ? "/cases" : "/learn"}>
          {kind === "case" ? "病例精读" : "疾病学习"}
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">每日文献</span>
      </nav>
      <h1>合成每日文献 {contentId}</h1>
    </div>
  ),
}));

vi.mock("@/components/knowledge-library", () => ({
  KnowledgeLibrary: ({ kind }: { kind: "case" | "lesson" }) => (
    <div className={`page ${kind === "case" ? "m-case" : "m-learn"}`} data-testid="knowledge-library" data-kind={kind}>
      <h1>{kind === "case" ? "病例精读" : "疾病学习"}</h1>
      <nav className="ptabs mod" aria-label="学习库">
        <Link href="/cases" aria-current={kind === "case" ? "page" : undefined}>病例精读 Case</Link>
        <Link href="/learn" aria-current={kind === "lesson" ? "page" : undefined}>疾病学习 Learn</Link>
      </nav>
      <Link href={kind === "case" ? "/cases/daily/daily-case-2026-09-16-abcdef123456" : "/learn/daily/daily-lesson-2026-09-16-abcdef123456"}>
        打开合成{kind === "case" ? "病例" : "疾病"}
      </Link>
    </div>
  ),
}));

vi.mock("@/components/personal-entry-detail", () => ({
  PersonalEntryDetail: ({ contentId }: { contentId: string }) => <div data-testid="personal-entry-detail">{contentId}</div>,
}));

vi.mock("@/app/calendar/calendar-view", () => ({
  CalendarView: () => <div data-testid="calendar-view">日程视图</div>,
}));

vi.mock("@/app/projects/projects-view", () => ({
  ProjectsView: () => <div data-testid="projects-view">项目视图</div>,
}));

vi.mock("@/app/todo-list/todo-view", () => ({
  TodoView: () => <div data-testid="todo-view">待办视图</div>,
}));

vi.mock("@/app/ward/ward-view", () => ({
  WardView: () => <div data-testid="ward-view">病房视图</div>,
}));

const syntheticLesson: DailyLearningSummary = {
  id: "daily-lesson-2026-09-16-abcdef123456",
  kind: "lesson",
  date: "2026-09-16",
  title: "合成每日疾病学习",
  englishTitle: "Synthetic daily lesson",
  specialty: "retina",
  summary: "合成疾病学习摘要。",
  vocabulary: [],
};

function renderHomeShell() {
  return render(
    <div className="app">
      <header className="mbar" aria-label="页面栏">
        <span className="mbar-t">Pan&apos;s</span>
      </header>
      <main id="main-content" className="main home" tabIndex={-1}>
        <HomeDetails>
          <div className="grid home-grid">
            <section className="w s5 m-case" data-detail="case" data-label="Case">
              <button className="w-exp" type="button" aria-label="展开Case" data-expand>
                展开
              </button>
              <p>合成病例卡</p>
            </section>
            <section className="w s7 m-learn" data-detail="learn" data-label="Learn">
              <button className="w-exp" type="button" aria-label="展开Learn" data-expand>
                展开
              </button>
              <p>合成疾病学习卡</p>
            </section>
          </div>
        </HomeDetails>
      </main>
    </div>,
  );
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  mocks.setDockAway.mockReset();
  mocks.date.mockReturnValue("2026-09-16");
  mocks.daily.mockReturnValue({
    entries: [syntheticLesson],
    run: null,
    configured: true,
    phase: "ready",
    error: null,
    refresh: vi.fn().mockResolvedValue(true),
  });

  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));

  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1280 });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(120);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(92);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(40, 40, 400, 240));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove("is-detail");
  document.documentElement.style.paddingRight = "";
});

describe("HomeDetails overlay interactions", () => {
  it("retargets an opening panel after a fold and preserves the case draft, focus and selected article", async () => {
    vi.useFakeTimers();
    const matchMedia = window.matchMedia;
    vi.stubGlobal("matchMedia", (query: string) => ({ ...matchMedia(query), matches: false }));

    renderHomeShell();
    fireEvent.click(screen.getByRole("button", { name: "展开Case" }));
    const panel = screen.getByRole("region", { name: "Case详情" });
    fireEvent.click(within(panel).getByRole("link", { name: "打开合成病例" }));
    const note = within(panel).getByRole("textbox", { name: "合成病例阅读笔记" });
    note.focus();
    fireEvent.change(note, { target: { value: "阅读中" } });

    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 720 });
    fireEvent(window, new Event("resize"));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });

    expect(panel.style.width).toBe("704px");
    expect(within(panel).getByRole("textbox")).toBe(note);
    expect(note).toHaveFocus();
    expect(note).toHaveValue("阅读中");
    expect(within(panel).getByRole("link", { name: "打开页面" })).toHaveAttribute("href", "/cases/daily/daily-case-2026-09-16-abcdef123456");

    fireEvent.click(within(panel).getByRole("link", { name: "第二篇合成病例" }));
    expect(within(panel).getByRole("heading", { name: "second-case" })).toBeVisible();
    expect(within(panel).getByRole("link", { name: "打开页面" })).toHaveAttribute("href", "/cases/notes/second-case");
  });

  it("closes the detail panel when clicking the scrim and toggles background inert around open/close", async () => {
    renderHomeShell();
    const main = document.getElementById("main-content") as HTMLElement;
    const mbar = document.querySelector("header.mbar") as HTMLElement;
    const expandCase = screen.getByRole("button", { name: "展开Case" });

    expect(Boolean(main.inert)).toBe(false);
    expect(main).not.toHaveAttribute("inert");
    expect(Boolean(mbar.inert)).toBe(false);
    expect(mbar).not.toHaveAttribute("inert");

    fireEvent.click(expandCase);
    await flushMicrotasks();

    const panel = screen.getByRole("region", { name: "Case详情" });
    const scrim = document.querySelector<HTMLElement>(".dscrim");
    expect(panel).toBeInTheDocument();
    expect(scrim).not.toBeNull();
    expect(main.inert).toBe(true);
    expect(main).toHaveAttribute("inert");
    expect(mbar.inert).toBe(true);
    expect(mbar).toHaveAttribute("inert");
    expect(panel.closest("[inert]")).toBeNull();
    expect(document.querySelector(".strip")?.closest("[inert]")).toBeNull();

    // Verify inert is removed BEFORE focus recovery on close.
    let inertDuringFocus: boolean | null = null;
    const originalFocus = expandCase.focus.bind(expandCase);
    vi.spyOn(expandCase, "focus").mockImplementation((options) => {
      inertDuringFocus = main.inert || main.hasAttribute("inert");
      originalFocus(options);
    });

    fireEvent.click(scrim!);
    await flushMicrotasks();

    expect(screen.queryByRole("region", { name: "Case详情" })).not.toBeInTheDocument();
    expect(document.querySelector(".dscrim")).toBeNull();
    expect(Boolean(main.inert)).toBe(false);
    expect(main).not.toHaveAttribute("inert");
    expect(Boolean(mbar.inert)).toBe(false);
    expect(mbar).not.toHaveAttribute("inert");
    expect(inertDuringFocus).toBe(false);
    expect(expandCase).toHaveFocus();
  });

  it("clears background inert if HomeDetails unmounts while open", async () => {
    const { unmount } = renderHomeShell();
    const main = document.getElementById("main-content") as HTMLElement;
    const mbar = document.querySelector("header.mbar") as HTMLElement;

    fireEvent.click(screen.getByRole("button", { name: "展开Case" }));
    await flushMicrotasks();
    expect(main.inert).toBe(true);
    expect(mbar.inert).toBe(true);

    unmount();
    expect(Boolean(main.inert)).toBe(false);
    expect(main).not.toHaveAttribute("inert");
    expect(Boolean(mbar.inert)).toBe(false);
    expect(mbar).not.toHaveAttribute("inert");
  });

  it("switches the expanded Learn detail to the Learn library when clicking /learn breadcrumb", async () => {
    renderHomeShell();

    fireEvent.click(screen.getByRole("button", { name: "展开Learn" }));
    await flushMicrotasks();

    const panel = screen.getByRole("region", { name: "Learn详情" });
    expect(within(panel).getByTestId("daily-learning-detail")).toHaveAttribute("data-content-id", syntheticLesson.id);
    expect(within(panel).queryByTestId("knowledge-library")).not.toBeInTheDocument();

    // Clicking /learn breadcrumb in DailyLearningDetail switches to KnowledgeLibrary inside the panel.
    fireEvent.click(within(panel).getByRole("link", { name: "疾病学习" }));
    expect(within(panel).getByTestId("knowledge-library")).toHaveAttribute("data-kind", "lesson");
    expect(within(panel).queryByTestId("daily-learning-detail")).not.toBeInTheDocument();

    // Clicking /learn again inside KnowledgeLibrary does nothing harmlessly.
    fireEvent.click(within(panel).getByRole("link", { name: "疾病学习 Learn" }));
    expect(within(panel).getByTestId("knowledge-library")).toHaveAttribute("data-kind", "lesson");

    // Clicking a lesson inside KnowledgeLibrary opens it in SubPanel, and 返回 returns to KnowledgeLibrary.
    fireEvent.click(within(panel).getByRole("link", { name: "打开合成疾病" }));
    expect(within(panel).getByTestId("daily-learning-detail")).toHaveAttribute("data-content-id", syntheticLesson.id);
    fireEvent.click(within(panel).getByRole("button", { name: "返回" }));
    expect(within(panel).queryByTestId("daily-learning-detail")).not.toBeInTheDocument();
    expect(within(panel).getByTestId("knowledge-library")).toHaveAttribute("data-kind", "lesson");

    // Closing and reopening Learn resets back to the latest DailyLearningDetail.
    fireEvent.click(document.querySelector(".dscrim")!);
    await flushMicrotasks();
    fireEvent.click(screen.getByRole("button", { name: "展开Learn" }));
    await flushMicrotasks();
    const reopened = screen.getByRole("region", { name: "Learn详情" });
    expect(within(reopened).getByTestId("daily-learning-detail")).toHaveAttribute("data-content-id", syntheticLesson.id);
  });

  it("accounts for the strip computed bottom offset (safe-area-inset-bottom) when sizing the detail panel", async () => {
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });

    const originalGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
      const style = originalGetComputedStyle(el, pseudo);
      if (el instanceof HTMLElement && el.classList.contains("strip")) {
        return { ...style, bottom: "44px" } as CSSStyleDeclaration;
      }
      return style;
    });

    renderHomeShell();
    fireEvent.click(screen.getByRole("button", { name: "展开Case" }));
    await flushMicrotasks();

    // mobile: top=8, stripH=120, stripBottom=44, gap=8 -> bottom = 844 - (120 + 44) - 8 = 672 -> h = 664
    const panel = screen.getByRole("region", { name: "Case详情" });
    expect(panel.style.top).toBe("8px");
    expect(panel.style.height).toBe("664px");
  });
});

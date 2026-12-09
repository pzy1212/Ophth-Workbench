import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "@/components/app-shell";
import { useWorkbench, WorkbenchProvider } from "@/lib/workbench-store";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push }),
}));

function renderShell() {
  return render(<WorkbenchProvider><AppShell><h1>合成工作台</h1></AppShell></WorkbenchProvider>);
}

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return (this.hidden ? [] : [new DOMRect(0, 0, 400, 300)]) as unknown as DOMRectList;
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("AppShell keyboard commands", () => {
  it("shows every module in the dock with English names and ignores the retired sidebar preference", () => {
    window.localStorage.setItem("ophth-workbench:sidebar-collapsed", "true");
    renderShell();
    const dock = screen.getByRole("navigation", { name: "主导航" });
    const expected = [["Today", "/"], ["Case", "/cases"], ["Learn", "/learn"], ["Projects", "/projects"], ["Ward", "/ward"],
      ["Calendar", "/calendar"], ["Review", "/review"], ["Todo List", "/todo-list"], ["Inbox", "/inbox"], ["Settings", "/settings"]] as const;
    expect(within(dock).getAllByRole("link")).toHaveLength(expected.length);
    for (const [label, href] of expected) expect(within(dock).getByRole("link", { name: label })).toHaveAttribute("href", href);
    expect(within(dock).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
    expect(within(dock).getByRole("link", { name: "Case" })).not.toHaveAttribute("aria-current");
    expect(within(dock).queryByText("病例", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /侧栏/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("lists the same destinations in the phone navigation sheet and closes it after choosing one", () => {
    renderShell();
    const more = screen.getByRole("button", { name: "更多" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    const sheet = screen.getByRole("dialog", { name: "全部导航" });
    expect(more).toHaveAttribute("aria-expanded", "true");
    const modules = within(sheet).getByRole("navigation", { name: "主模块" });
    expect(within(modules).getAllByRole("link").map((link) => link.textContent)).toEqual(["Today", "Case", "Learn", "Projects", "Ward", "Calendar", "Review", "Todo List"]);
    expect(within(within(sheet).getByRole("navigation", { name: "工具" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/inbox", "/settings"]);
    // jsdom 不做文档跳转：在 React 处理完点击后取消默认跳转，只检查面板是否关闭。
    const stopNavigation = (event: MouseEvent) => event.preventDefault();
    window.addEventListener("click", stopNavigation);
    fireEvent.click(within(modules).getByRole("link", { name: "Ward" }));
    window.removeEventListener("click", stopNavigation);
    expect(screen.queryByRole("dialog", { name: "全部导航" })).not.toBeInTheDocument();
  });

  it("transfers focus from an open compact menu to the same link when the full dock appears", () => {
    renderShell();
    const dock = screen.getByRole("navigation", { name: "主导航" });
    const more = within(dock).getByRole("button", { name: "更多" });
    more.focus();
    fireEvent.click(more);
    const sheet = screen.getByRole("dialog", { name: "全部导航" });
    const learn = within(sheet).getByRole("link", { name: "Learn" });
    learn.focus();
    fireEvent.resize(window);
    expect(learn).toHaveFocus();
    expect(sheet).toBeInTheDocument();

    // jsdom 不计算媒体查询，模拟展开时 CSS 隐藏“更多”入口。
    more.style.display = "none";
    fireEvent.resize(window);
    expect(screen.queryByRole("dialog", { name: "全部导航" })).not.toBeInTheDocument();
    expect(within(dock).getByRole("link", { name: "Learn" })).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("directs conflicting local edits to Settings without offering an overwrite retry", () => {
    const store = renderHook(useWorkbench, { wrapper: WorkbenchProvider }).result;
    const empty = { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [] };
    act(() => expect(store.current.importSnapshot(empty)).toBe(true));
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new DOMException("Storage full", "QuotaExceededError"); });
    act(() => store.current.addReminder({ title: "合成 A 页未保存事项", dueAt: "", location: "" }));
    write.mockRestore();
    renderShell();
    expect(screen.getByRole("button", { name: "重试保存" })).toBeInTheDocument();
    window.localStorage.setItem("ophth-workbench:v1", JSON.stringify({ ...empty, reminders: [{
      id: "reminder-synthetic-tab-b", title: "合成 B 页已保存事项", createdAt: "2026-09-12T08:00:00Z", dueAt: null, location: null, completedAt: null,
    }] }));
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: "ophth-workbench:v1", storageArea: window.localStorage })));
    expect(screen.getByRole("alert", { name: "本机保存状态" })).toHaveTextContent("另一标签页已保存不同版本");
    expect(screen.getByRole("link", { name: "前往设置处理" })).toHaveAttribute("href", "/settings");
    expect(screen.queryByRole("button", { name: "重试保存" })).not.toBeInTheDocument();
    act(() => store.current.resetLocalData());
  });

  it("keeps the current draft and focus when command shortcuts are pressed inside a dialog", () => {
    renderShell();
    const trigger = screen.getByRole("button", { name: "更多" });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "c" });
    const capture = screen.getByRole("dialog", { name: "快速记录" });
    const content = within(capture).getByRole("textbox", { name: "内容" });
    fireEvent.change(content, { target: { value: "合成的未保存草稿" } });

    fireEvent.keyDown(content, { key: "k", ctrlKey: true });
    fireEvent.keyDown(content, { key: "k", metaKey: true });

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(content).toHaveFocus();
    expect(content).toHaveValue("合成的未保存草稿");
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(content, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("does not open another dialog from the mobile menu or during text composition", () => {
    renderShell();
    const trigger = screen.getByRole("button", { name: "更多" });
    fireEvent.keyDown(trigger, { key: "c", isComposing: true });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    const close = screen.getByRole("button", { name: "关闭导航" });
    fireEvent.keyDown(close, { key: "c" });
    fireEvent.keyDown(close, { key: "k", ctrlKey: true });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "全部导航" })).toBeInTheDocument();
  });

  it("finds Inbox in Chinese and English and navigates with a single result", () => {
    renderShell();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const command = screen.getByRole("dialog", { name: "全局搜索与命令" });
    const search = within(command).getByRole("searchbox", { name: "搜索页面" });
    expect(within(command).getByRole("list")).toBeInTheDocument();
    for (const query of ["Inbox", "收件箱"]) {
      fireEvent.change(search, { target: { value: query } });
      expect(within(command).getAllByRole("button")).toHaveLength(1);
      expect(within(command).getByRole("button", { name: /^Inbox\s*收件箱$/ })).toBeInTheDocument();
    }
    fireEvent.click(within(command).getByRole("button", { name: /^Inbox\s*收件箱$/ }));
    expect(push).toHaveBeenCalledWith("/inbox");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("navigates command palette items from the search input with ArrowDown, ArrowUp, and Enter", () => {
    renderShell();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const command = screen.getByRole("dialog", { name: "全局搜索与命令" });
    const search = within(command).getByRole("searchbox", { name: "搜索页面" });
    const buttons = within(command).getAllByRole("button");

    expect(buttons[0]).toHaveAttribute("aria-selected", "true");
    expect(buttons[1]).toHaveAttribute("aria-selected", "false");

    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(buttons[0]).toHaveAttribute("aria-selected", "false");
    expect(buttons[1]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(buttons[2]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(search, { key: "ArrowUp" });
    expect(buttons[1]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(search, { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/cases");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Reopening resets active selection to the first item and typing resets it again.
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const reopened = screen.getByRole("dialog", { name: "全局搜索与命令" });
    const reopenedSearch = within(reopened).getByRole("searchbox", { name: "搜索页面" });
    const reopenedButtons = within(reopened).getAllByRole("button");
    expect(reopenedButtons[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(reopenedSearch, { key: "ArrowUp" });
    expect(reopenedButtons.at(-1)).toHaveAttribute("aria-selected", "true");

    fireEvent.change(reopenedSearch, { target: { value: "Ward" } });
    const wardButton = within(reopened).getByRole("button", { name: /^Ward\s*病房$/ });
    expect(wardButton).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(reopenedSearch, { key: "Enter" });
    expect(push).toHaveBeenLastCalledWith("/ward");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("AppShell fullscreen", () => {
  let fullscreenElement: Element | null;
  function changeFullscreen(element: Element | null) {
    fullscreenElement = element;
    document.dispatchEvent(new Event("fullscreenchange"));
  }

  const requestFullscreen = vi.fn(async () => changeFullscreen(document.documentElement));
  const exitFullscreen = vi.fn(async () => changeFullscreen(null));

  beforeEach(() => {
    fullscreenElement = null;
    requestFullscreen.mockClear();
    exitFullscreen.mockClear();
    Object.defineProperties(document, {
      fullscreenEnabled: { configurable: true, value: true },
      fullscreenElement: { configurable: true, get: () => fullscreenElement },
      exitFullscreen: { configurable: true, value: exitFullscreen },
    });
    Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: requestFullscreen });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, "fullscreenEnabled");
    Reflect.deleteProperty(document, "fullscreenElement");
    Reflect.deleteProperty(document, "exitFullscreen");
    Reflect.deleteProperty(document.documentElement, "requestFullscreen");
  });

  it("toggles fullscreen on the whole document and follows browser-initiated exit", async () => {
    renderShell();
    const enter = screen.getByRole("button", { name: "进入全屏" });
    await act(async () => { fireEvent.click(enter); });
    expect(requestFullscreen.mock.contexts[0]).toBe(document.documentElement);
    const exit = screen.getByRole("button", { name: "退出全屏" });
    expect(exit).toBe(enter);
    await act(async () => { fireEvent.click(exit); });
    expect(exitFullscreen).toHaveBeenCalledOnce();
    expect(enter).toHaveAccessibleName("进入全屏");

    await act(async () => { fireEvent.click(enter); });
    act(() => changeFullscreen(null));
    expect(enter).toHaveAccessibleName("进入全屏");
  });

  it("leaves fullscreen available for retry after the browser rejects the request", async () => {
    requestFullscreen.mockRejectedValueOnce(new TypeError("Fullscreen denied"));
    renderShell();
    const enter = screen.getByRole("button", { name: "进入全屏" });
    await act(async () => { fireEvent.click(enter); });
    expect(screen.getByText("浏览器未能进入全屏，请重试。")).toBeInTheDocument();
    expect(enter).toHaveAccessibleName("进入全屏");
    await act(async () => { fireEvent.click(enter); });
    expect(enter).toHaveAccessibleName("退出全屏");
  });

  it("omits the fullscreen action when the browser disallows it", () => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "更多" }));
    expect(screen.queryByRole("button", { name: "进入全屏" })).not.toBeInTheDocument();
  });
});

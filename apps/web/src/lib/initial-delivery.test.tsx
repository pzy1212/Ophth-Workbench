import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { calendarEvents, caseReports, diseaseLessons, inboxItems, projects, reminders, wardEncounters } from "@ophth-workbench/shared";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import CasesClient from "@/app/cases/cases-client";
import LearnClient from "@/app/learn/learn-client";
import { getSyncLocalState, useWorkbench, WorkbenchProvider } from "@/lib/workbench-store";

const wrapper = ({ children }: { children: ReactNode }) => <WorkbenchProvider>{children}</WorkbenchProvider>;
const empty = {
  version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [],
  calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [],
};

afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("clean delivery", () => {
  it("opens a new browser with no synthetic work and does not create a snapshot until an edit", () => {
    renderHook(useWorkbench, { wrapper });
    expect(getSyncLocalState().snapshot).toEqual(empty);
    expect(window.localStorage.getItem("ophth-workbench:v1")).toBeNull();
  });

  it("preserves an explicitly imported legacy snapshot and returns to an empty workspace after reset and reload", () => {
    const store = renderHook(useWorkbench, { wrapper });
    const imported = { ...empty, inboxItems, projects, reminders, wardEncounters, calendarEvents };
    act(() => { expect(store.result.current.importSnapshot(imported)).toBe(true); });
    expect(store.result.current.projects.map((project) => project.id)).toEqual(projects.map((project) => project.id));
    expect(store.result.current.wardEncounters).toEqual(wardEncounters);
    act(() => { expect(store.result.current.resetLocalData()).toBe(true); });
    expect(getSyncLocalState().snapshot).toEqual(empty);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "ophth-workbench:v1" })); });
    expect(getSyncLocalState().snapshot).toEqual(empty);
    expect(window.localStorage.getItem("ophth-workbench:v1")).toBeNull();
  });

  it.each([CasesClient, LearnClient])("keeps daily and personal libraries available without publishing test teaching content", (Component) => {
    render(<WorkbenchProvider><Component /></WorkbenchProvider>);
    for (const report of caseReports) expect(screen.queryByText(report.chineseTitle)).not.toBeInTheDocument();
    for (const lesson of diseaseLessons) expect(screen.queryByText(lesson.chineseName)).not.toBeInTheDocument();
    expect(screen.queryByText(/篇内置病例|个内置主题/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^(每日病例|每日疾病学习)$/ })).toBeInTheDocument();
    // 页头的主操作与“我的材料”空状态里的入口打开同一个表单。
    const add = screen.getAllByRole("button", { name: /^新增(病例|学习)材料$/ });
    expect(add).toHaveLength(2);
    expect(add[0]).toHaveClass("btn-primary");
    expect(screen.getByRole("heading", { name: /^还没有个人(病例|学习)材料$/ })).toBeInTheDocument();
  });
});

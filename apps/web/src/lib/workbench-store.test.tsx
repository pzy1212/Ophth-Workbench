import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  projects as seedProjects,
  wardEncounters as seedWardEncounters,
  type Reminder,
} from "@ophth-workbench/shared";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  normalizeReminder,
  normalizeStoredState,
  normalizeWardEncounter,
  useWorkbench,
  WorkbenchProvider,
} from "@/lib/workbench-store";

const wardInput = {
  date: "2026-09-02",
  patientName: "模拟患者 AUDIT-001",
  primaryDiagnosis: "合成诊断-不得进入审计",
  diagnosisCategory: "other",
  laterality: null,
  role: "primary-care",
  procedure: "合成操作-不得进入审计",
  note: "SYNTHETIC-NOTE-DO-NOT-COPY",
} as const;

function StoreProbe() {
  const [removedReminder, setRemovedReminder] = useState<Reminder | null>(null);
  const [restoreResult, setRestoreResult] = useState("");
  const {
    addReminder,
    addWardEncounter,
    auditEvents,
    persistenceStatus,
    projects,
    removeReminder,
    reminders,
    resetLocalData,
    restoreReminder,
    restoreProject,
    retryPersistence,
    toggleReminder,
    updateProjectNextAction,
    wardEncounters,
  } = useWorkbench();

  return (
    <>
      <button type="button" onClick={resetLocalData}>
        重置测试状态
      </button>
      <button type="button" onClick={retryPersistence}>
        重试持久化
      </button>
      <button type="button" onClick={() => addWardEncounter(wardInput)}>
        添加合成 Ward 记录
      </button>
      <button
        type="button"
        onClick={() =>
          addReminder({
            title: "  完成合成 Todo List 测试  ",
            dueAt: "2026-09-05T09:30",
            location: "  合成研究室  ",
          })
        }
      >
        添加合成提醒
      </button>
      <button
        type="button"
        onClick={() => addReminder({ title: "   ", dueAt: "", location: "" })}
      >
        添加空提醒
      </button>
      <button
        type="button"
        onClick={() =>
          addReminder({ title: "无效日期提醒", dueAt: "不是日期", location: "合成研究室" })
        }
      >
        添加无效日期提醒
      </button>
      <button
        type="button"
        onClick={() => {
          const reminder = reminders[0];
          if (reminder) toggleReminder(reminder.id);
        }}
      >
        切换第一条提醒
      </button>
      <button
        type="button"
        onClick={() => {
          const reminder = reminders[0];
          setRemovedReminder(reminder ? removeReminder(reminder.id) : null);
          setRestoreResult("");
        }}
      >
        删除第一条提醒
      </button>
      <button
        type="button"
        onClick={() =>
          setRestoreResult(String(removedReminder ? restoreReminder(removedReminder) : false))
        }
      >
        恢复刚删除的提醒
      </button>
      <button type="button" onClick={() => restoreProject(seedProjects[0]!)}>添加合成项目</button>
      <button
        type="button"
        onClick={() => {
          const project = projects[0];
          if (project) updateProjectNextAction(project.id, "  完成合成项目复核  ");
        }}
      >
        更新合成项目下一步
      </button>
      <output data-testid="audit-events">{JSON.stringify(auditEvents)}</output>
      <output data-testid="persistence-status">{persistenceStatus}</output>
      <output data-testid="projects">{JSON.stringify(projects)}</output>
      <output data-testid="reminders">{JSON.stringify(reminders)}</output>
      <output data-testid="removed-reminder">{JSON.stringify(removedReminder)}</output>
      <output data-testid="restore-result">{restoreResult}</output>
      <output data-testid="ward-encounters">{JSON.stringify(wardEncounters)}</output>
    </>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function renderFreshStore() {
  render(
    <WorkbenchProvider>
      <StoreProbe />
    </WorkbenchProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
}

function dispatchStorageChange() {
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "ophth-workbench:v1" }));
  });
}

describe("WorkbenchProvider local actions", () => {
  it("records only action metadata when a Ward encounter is created", () => {
    render(
      <WorkbenchProvider>
        <StoreProbe />
      </WorkbenchProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
    fireEvent.click(screen.getByRole("button", { name: "添加合成 Ward 记录" }));

    const auditEvents = JSON.parse(screen.getByTestId("audit-events").textContent ?? "[]") as Array<
      Record<string, unknown>
    >;
    const wardEncounters = JSON.parse(
      screen.getByTestId("ward-encounters").textContent ?? "[]",
    ) as Array<Record<string, unknown>>;
    const auditEvent = auditEvents[0];
    const encounter = wardEncounters[0];

    expect(auditEvents).toHaveLength(1);
    expect(auditEvent).toMatchObject({
      action: "ward.create",
      recordId: encounter?.id,
    });
    expect(Object.keys(auditEvent ?? {}).sort()).toEqual([
      "action",
      "id",
      "occurredAt",
      "recordId",
    ]);

    const serializedAudit = JSON.stringify(auditEvent);
    expect(serializedAudit).not.toContain(wardInput.patientName);
    expect(serializedAudit).not.toContain(wardInput.primaryDiagnosis);
    expect(serializedAudit).not.toContain(wardInput.procedure);
    expect(serializedAudit).not.toContain(wardInput.note);
  });

  it("persists a trimmed project next action through the shared store", () => {
    render(
      <WorkbenchProvider>
        <StoreProbe />
      </WorkbenchProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
    fireEvent.click(screen.getByRole("button", { name: "添加合成项目" }));
    fireEvent.click(screen.getByRole("button", { name: "更新合成项目下一步" }));

    const projects = JSON.parse(screen.getByTestId("projects").textContent ?? "[]") as Array<{
      nextAction: string;
    }>;
    expect(projects[0]?.nextAction).toBe("完成合成项目复核");
    expect(window.localStorage.getItem("ophth-workbench:v1")).toContain("完成合成项目复核");
  });

  it("adds and reversibly completes a trimmed reminder", () => {
    render(
      <WorkbenchProvider>
        <StoreProbe />
      </WorkbenchProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
    const initialReminders = JSON.parse(
      screen.getByTestId("reminders").textContent ?? "[]",
    ) as Array<{ title: string; completedAt: string | null }>;

    fireEvent.click(screen.getByRole("button", { name: "添加空提醒" }));
    expect(JSON.parse(screen.getByTestId("reminders").textContent ?? "[]")).toHaveLength(
      initialReminders.length,
    );

    fireEvent.click(screen.getByRole("button", { name: "添加无效日期提醒" }));
    expect(JSON.parse(screen.getByTestId("reminders").textContent ?? "[]")).toHaveLength(
      initialReminders.length,
    );

    fireEvent.click(screen.getByRole("button", { name: "添加合成提醒" }));
    let reminders = JSON.parse(screen.getByTestId("reminders").textContent ?? "[]") as Array<{
      title: string;
      dueAt: string | null;
      location: string | null;
      completedAt: string | null;
    }>;
    expect(reminders[0]).toMatchObject({
      title: "完成合成 Todo List 测试",
      dueAt: new Date("2026-09-05T09:30:00+08:00").toISOString(),
      location: "合成研究室",
      completedAt: null,
    });
    expect(window.localStorage.getItem("ophth-workbench:v1")).toContain(
      "完成合成 Todo List 测试",
    );

    fireEvent.click(screen.getByRole("button", { name: "切换第一条提醒" }));
    reminders = JSON.parse(screen.getByTestId("reminders").textContent ?? "[]") as Array<{
      title: string;
      dueAt: string | null;
      location: string | null;
      completedAt: string | null;
    }>;
    expect(reminders[0]?.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    fireEvent.click(screen.getByRole("button", { name: "切换第一条提醒" }));
    reminders = JSON.parse(screen.getByTestId("reminders").textContent ?? "[]") as Array<{
      title: string;
      dueAt: string | null;
      location: string | null;
      completedAt: string | null;
    }>;
    expect(reminders[0]?.completedAt).toBeNull();
  });

  it("keeps an existing v1 snapshot and initializes its missing reminders collection empty", () => {
    const normalized = normalizeStoredState({
      version: 1,
      inboxItems: [],
      projects: [],
      wardEncounters: [],
      calendarEvents: [],
      auditEvents: [],
    });

    expect(normalized).not.toBeNull();
    expect(normalized?.version).toBe(1);
    expect(normalized?.projects).toEqual([]);
    expect(normalized?.reminders).toEqual([]);
  });

  it("normalizes additive Reminder details in an existing v1 snapshot", () => {
    const legacyReminder = {
      id: "reminder-legacy-synthetic",
      title: "旧版合成提醒",
      createdAt: "2026-09-01T08:00:00+08:00",
      completedAt: null,
    } as const;
    const normalized = normalizeStoredState({
      version: 1,
      inboxItems: [],
      projects: [],
      reminders: [legacyReminder],
      wardEncounters: [],
      calendarEvents: [],
      auditEvents: [],
    });

    expect(normalized?.version).toBe(1);
    expect(normalized?.reminders).toEqual([
      { ...legacyReminder, dueAt: null, location: null },
    ]);
    expect(normalizeReminder({ ...legacyReminder, location: "  合成资料室  " })).toEqual({
      ...legacyReminder,
      dueAt: null,
      location: "合成资料室",
    });
  });

  it("removes and restores the exact Reminder while rejecting duplicate restores", () => {
    render(
      <WorkbenchProvider>
        <StoreProbe />
      </WorkbenchProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
    fireEvent.click(screen.getByRole("button", { name: "添加合成提醒" }));
    fireEvent.click(screen.getByRole("button", { name: "切换第一条提醒" }));

    const beforeRemoval = JSON.parse(
      screen.getByTestId("reminders").textContent ?? "[]",
    )[0] as Reminder;
    fireEvent.click(screen.getByRole("button", { name: "删除第一条提醒" }));

    expect(JSON.parse(screen.getByTestId("removed-reminder").textContent ?? "null")).toEqual(
      beforeRemoval,
    );
    expect(screen.getByTestId("reminders")).not.toHaveTextContent(beforeRemoval.id);
    expect(window.localStorage.getItem("ophth-workbench:v1")).not.toContain(beforeRemoval.id);

    fireEvent.click(screen.getByRole("button", { name: "恢复刚删除的提醒" }));
    expect(screen.getByTestId("restore-result")).toHaveTextContent("true");
    const afterRestore = JSON.parse(
      screen.getByTestId("reminders").textContent ?? "[]",
    )[0] as Reminder;
    expect(afterRestore).toEqual(beforeRemoval);
    expect(window.localStorage.getItem("ophth-workbench:v1")).toContain(beforeRemoval.id);

    fireEvent.click(screen.getByRole("button", { name: "恢复刚删除的提醒" }));
    expect(screen.getByTestId("restore-result")).toHaveTextContent("false");
    const remindersAfterDuplicate = JSON.parse(
      screen.getByTestId("reminders").textContent ?? "[]",
    ) as Reminder[];
    expect(remindersAfterDuplicate.filter(({ id }) => id === beforeRemoval.id)).toHaveLength(1);
  });

  it("migrates the previous patientAlias snapshot field without masking the value", () => {
    const seedEncounter = seedWardEncounters[0];
    if (!seedEncounter) throw new Error("Expected a synthetic Ward fixture");
    const { patientName, ...encounterWithoutName } = seedEncounter;

    const migrated = normalizeWardEncounter({
      ...encounterWithoutName,
      patientAlias: patientName,
    });

    expect(migrated.patientName).toBe(patientName);
    expect("patientAlias" in migrated).toBe(false);
  });

  it("keeps failed writes in memory and retries the exact current snapshot", () => {
    renderFreshStore();
    fireEvent.click(screen.getByRole("button", { name: "添加合成项目" }));
    fireEvent.click(screen.getByRole("button", { name: "更新合成项目下一步" }));
    const previousSnapshot = window.localStorage.getItem("ophth-workbench:v1");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage quota exceeded", "QuotaExceededError");
    });

    fireEvent.click(screen.getByRole("button", { name: "添加合成提醒" }));
    const unsavedReminders = JSON.parse(screen.getByTestId("reminders").textContent ?? "[]");
    expect(unsavedReminders[0].title).toBe("完成合成 Todo List 测试");
    expect(screen.getByTestId("persistence-status")).toHaveTextContent("memory-only");
    expect(window.localStorage.getItem("ophth-workbench:v1")).toBe(previousSnapshot);

    fireEvent.click(screen.getByRole("button", { name: "重试持久化" }));
    expect(screen.getByTestId("persistence-status")).toHaveTextContent("memory-only");

    // A storage event cannot replace pending local edits with the older snapshot.
    dispatchStorageChange();
    expect(JSON.parse(screen.getByTestId("reminders").textContent ?? "[]")).toEqual(unsavedReminders);

    write.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "重试持久化" }));
    expect(screen.getByTestId("persistence-status")).toHaveTextContent("saved");
    const saved = JSON.parse(window.localStorage.getItem("ophth-workbench:v1") ?? "{}");
    expect(saved.reminders).toEqual(unsavedReminders);
    expect(saved.projects[0].nextAction).toBe("完成合成项目复核");
  });

  it.each(["{broken-synthetic-json", JSON.stringify({ version: 99 })])(
    "preserves an unreadable snapshot through edits and retries until an explicit reset (%s)",
    (rawSnapshot) => {
      renderFreshStore();
      window.localStorage.setItem("ophth-workbench:v1", rawSnapshot);
      dispatchStorageChange();
      expect(screen.getByTestId("persistence-status")).toHaveTextContent("recovery-needed");

      fireEvent.click(screen.getByRole("button", { name: "添加合成提醒" }));
      const currentReminders = screen.getByTestId("reminders").textContent;
      expect(currentReminders).toContain("完成合成 Todo List 测试");
      fireEvent.click(screen.getByRole("button", { name: "重试持久化" }));
      expect(screen.getByTestId("reminders").textContent).toBe(currentReminders);
      expect(window.localStorage.getItem("ophth-workbench:v1")).toBe(rawSnapshot);
      expect(screen.getByTestId("persistence-status")).toHaveTextContent("recovery-needed");

      fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
      expect(screen.getByTestId("persistence-status")).toHaveTextContent("saved");
      fireEvent.click(screen.getByRole("button", { name: "添加合成提醒" }));
      expect(window.localStorage.getItem("ophth-workbench:v1")).toContain("完成合成 Todo List 测试");
    },
  );

  it("retries a temporarily unreadable snapshot without replacing it with fixtures", () => {
    renderFreshStore();
    fireEvent.click(screen.getByRole("button", { name: "添加合成提醒" }));
    const previousSnapshot = window.localStorage.getItem("ophth-workbench:v1");
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Storage access denied", "SecurityError");
    });
    dispatchStorageChange();
    expect(screen.getByTestId("persistence-status")).toHaveTextContent("recovery-needed");
    expect(screen.getByTestId("reminders")).not.toHaveTextContent("完成合成 Todo List 测试");

    read.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "重试持久化" }));
    expect(screen.getByTestId("persistence-status")).toHaveTextContent("saved");
    expect(screen.getByTestId("reminders")).toHaveTextContent("完成合成 Todo List 测试");
    expect(window.localStorage.getItem("ophth-workbench:v1")).toBe(previousSnapshot);
  });

  it("preserves saved data after a failed reset and requires an explicit reset retry", () => {
    renderFreshStore();
    fireEvent.click(screen.getByRole("button", { name: "添加合成 Ward 记录" }));
    const previousSnapshot = window.localStorage.getItem("ophth-workbench:v1");
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("Storage access denied", "SecurityError");
    });
    fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
    expect(screen.getByTestId("persistence-status")).toHaveTextContent("saved");
    expect(screen.getByTestId("ward-encounters")).toHaveTextContent(wardInput.patientName);
    expect(window.localStorage.getItem("ophth-workbench:v1")).toBe(previousSnapshot);

    remove.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "重试持久化" }));
    expect(window.localStorage.getItem("ophth-workbench:v1")).toBe(previousSnapshot);
    expect(screen.getByTestId("ward-encounters")).toHaveTextContent(wardInput.patientName);
    fireEvent.click(screen.getByRole("button", { name: "重置测试状态" }));
    expect(screen.getByTestId("persistence-status")).toHaveTextContent("saved");
    expect(window.localStorage.getItem("ophth-workbench:v1")).toBeNull();
    expect(screen.getByTestId("ward-encounters")).not.toHaveTextContent(wardInput.patientName);
    expect(screen.getByTestId("audit-events")).toHaveTextContent("[]");
  });
});

import { expect, test } from "@playwright/test";

test("首页日程只列今天：已完成的保留并标注，已取消的不显示", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  await page.clock.setFixedTime(new Date("2030-01-01T10:00:00+08:00"));
  await page.addInitScript(() => {
    const key = "ophth-workbench:v1";
    if (localStorage.getItem(key)) return;
    const event = (status: string, hour: string, day = "01") => ({
      id: `synthetic-calendar-${status}-${day}`, title: `合成日程 ${status}${day === "01" ? "" : ` ${day}`}`, type: "schedule", status,
      startsAt: `2030-01-${day}T${hour}:00+08:00`, endsAt: null, allDay: false,
      location: null, note: null, linkedEntityId: null, recurrence: null, isDeadline: false,
    });
    localStorage.setItem(key, JSON.stringify({
      version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], auditEvents: [], readingRecords: [], personalEntries: [],
      calendarEvents: [event("scheduled", "14"), event("done", "08"), event("cancelled", "11"), event("scheduled", "09", "02")],
    }));
  });
  await page.goto("/");
  const agenda = page.getByRole("region", { name: "日程安排", exact: true });
  await expect(agenda.getByRole("heading", { level: 2 })).toContainText("今天 1 项");
  const today = agenda.getByRole("list", { name: "今天的日程", exact: true });
  await expect(today.getByRole("listitem")).toHaveCount(2);
  await expect(today.getByRole("listitem").nth(0)).toContainText("合成日程 done");
  await expect(today.getByRole("listitem").nth(0)).toContainText("已完成");
  await expect(today.getByRole("listitem").nth(1)).toContainText("合成日程 scheduled");
  await expect(today.getByRole("listitem").nth(1)).toContainText("14:00");
  await expect(agenda).not.toContainText("合成日程 cancelled");
  await expect(agenda.getByText("接下来", { exact: true })).toBeVisible();
  await expect(agenda).toContainText("合成日程 scheduled 02");

  // 在日程页完成今天的安排后，首页计数随之变化，已完成的仍按时间留在当天。
  await page.goto("/calendar");
  await page.getByRole("button", { name: "完成：合成日程 scheduled", exact: true }).click();
  await page.goto("/");
  await expect(agenda.getByRole("heading", { level: 2 })).toContainText("今天 0 项");
  await expect(today.getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await expect(today.getByRole("listitem").nth(1)).toContainText("已完成");
});

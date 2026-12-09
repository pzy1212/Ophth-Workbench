import { expect, test, type Page } from "@playwright/test";
import {
  projectStatusLabels,
  projects,
  type Reminder,
} from "@ophth-workbench/shared";

import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

const storageKey = "ophth-workbench:v1";
const externalTaskLinkSelector = [
  'a[href^="http://"]',
  'a[href^="https://"]',
  'a[href^="reminders:"]',
  'a[href^="x-apple-reminderkit:"]',
].join(", ");

async function seedReminderSnapshot(page: Page, reminders: readonly Reminder[]) {
  await page.addInitScript(
    ({ key, reminderItems }) => {
      if (window.localStorage.getItem(key)) return;
      window.localStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          inboxItems: [],
          projects: [],
          reminders: reminderItems,
          wardEncounters: [],
          calendarEvents: [],
          auditEvents: [],
        }),
      );
    },
    { key: storageKey, reminderItems: reminders },
  );
}

async function seedProjects(page: Page) {
  await page.addInitScript((projectItems) => {
    if (window.localStorage.getItem("ophth-workbench:v1")) return;
    window.localStorage.setItem("ophth-workbench:v1", JSON.stringify({
      version: 1, inboxItems: [], projects: projectItems, reminders: [], wardEncounters: [],
      calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [],
    }));
  }, projects);
}

function trackExternalTaskActivity(page: Page) {
  const externalUrls: string[] = [];
  const recordIfExternal = (rawUrl: string) => {
    const url = new URL(rawUrl);
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return;
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return;
    externalUrls.push(rawUrl);
  };

  page.on("request", (request) => recordIfExternal(request.url()));
  page.on("websocket", (socket) => recordIfExternal(socket.url()));
  return externalUrls;
}

async function expectNoPageOverflow(page: Page, route: string) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    bodyScrollWidth: document.body.scrollWidth,
    documentClientWidth: document.documentElement.clientWidth,
    documentScrollWidth: document.documentElement.scrollWidth,
  }));
  const scrollWidth = Math.max(dimensions.bodyScrollWidth, dimensions.documentScrollWidth);

  expect(
    scrollWidth,
    `${route} 发生整页横向溢出：scrollWidth=${scrollWidth}, clientWidth=${dimensions.documentClientWidth}`,
  ).toBeLessThanOrEqual(dimensions.documentClientWidth + 1);
}

test("停靠栏可到达核心页面与 Todo List", { tag: "@desktop" }, async ({ page }) => {
  await page.goto("/");

  const routes = [
    { label: "Today", path: "/", heading: "今日概览" },
    { label: "Case", path: "/cases", heading: "病例精读" },
    { label: "Learn", path: "/learn", heading: "疾病学习" },
    { label: "Projects", path: "/projects", heading: "项目" },
    { label: "Ward", path: "/ward", heading: "病房工作量" },
    { label: "Calendar", path: "/calendar", heading: "日程" },
    { label: "Review", path: "/review", heading: "回顾" },
    { label: "Todo List", path: "/todo-list", heading: "Todo List" },
    { label: "Settings", path: "/settings", heading: "设置" },
  ] as const;

  const dock = page.getByRole("navigation", { name: "主导航" });
  for (const route of routes) {
    await dock.getByRole("link", { name: route.label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${route.path === "/" ? "/" : route.path}$`));
    await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
    await expect(dock.getByRole("link", { name: route.label, exact: true })).toHaveAttribute("aria-current", "page");
  }
});

test("首页不展示演示主操作，日常阅读页不展示重复边界声明", { tag: "@desktop" }, async ({ page }) => {
  await page.goto("/");

  await expect(page.locator('[data-primary-action="true"]')).toHaveCount(0);

  const routes = [
    "/",
    "/cases",
    "/learn",
    "/review",
  ];
  const repeatedNotices = ["本轮阅读边界", "学习边界", "教育用途", "不作为诊断或处方建议"];

  for (const route of routes) {
    await page.goto(route);
    for (const notice of repeatedNotices) {
      await expect(page.getByText(notice, { exact: true })).toHaveCount(0);
    }
  }
});

test("首次使用为空白工作台，刷新不会恢复测试教材或工作记录", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  await page.route("**/api/sync/status", (route) => route.fulfill({ json: { configured: false, authenticated: false } }));
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Case", exact: true })).toContainText("每日内容服务尚未启用");
  await expect(page.getByRole("region", { name: "Learn", exact: true })).toContainText("每日内容服务尚未启用");
  const projects = page.getByRole("region", { name: "项目与论文", exact: true });
  await expect(projects).toContainText("暂无进行中的项目");
  await expect(projects).toContainText("投稿跟踪需要本机私人服务");
  await expect(page.getByRole("region", { name: "Todo List", exact: true }).getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "近期收病人", exact: true })).toContainText("暂无近期患者记录");
  expect(await page.evaluate(() => localStorage.getItem("ophth-workbench:v1"))).toBeNull();
  await page.reload();
  await expect(projects).toContainText("暂无进行中的项目");
  for (const route of ["/cases", "/learn"]) {
    await page.goto(route);
    await expect(page.getByText(/篇内置病例|个内置主题|合成教学病例/)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "我的材料", exact: true })).toBeVisible();
  }
  for (const route of ["/cases/synthetic-acute-angle-closure-attack", "/learn/acute-angle-closure-attack"]) {
    await page.goto(route);
    await expect(page.getByRole("heading", { name: "没有找到这个页面", exact: true })).toBeVisible();
  }
});

test("首页显示每日病例、词汇与合并后的六个工作模块", { tag: "@desktop" }, async ({ page, context }) => {
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await mockDailyLearning(context);
  await seedProjects(page);
  const featuredCase = dailyEntries[0];
  expect(featuredCase, "Case fixtures 应至少包含一篇首页精选病例").toBeDefined();
  if (!featuredCase) return;

  await page.goto("/");

  const casePanel = page.getByRole("region", { name: "Case", exact: true });
  await expect(casePanel.getByRole("heading", { level: 2, name: /^Case/ })).toBeVisible();
  await expect(casePanel.getByText("每日精选", { exact: true })).toHaveCount(0);
  await expect(casePanel.getByText("样例", { exact: true })).toHaveCount(0);

  const vocabulary = page.getByRole("region", { name: "病例词汇", exact: true });
  await expect(vocabulary.getByText("来自 2026-09-12 Case 1", { exact: true })).toBeVisible();
  await expect(vocabulary.getByRole("listitem")).toHaveCount(5);
  expect(featuredCase.vocabulary).toHaveLength(5);

  for (const entry of featuredCase.vocabulary) {
    await expect(vocabulary.getByText(entry.term, { exact: true })).toBeVisible();
    await expect(vocabulary.getByText(entry.meaningZh, { exact: true })).toBeVisible();
  }

  await expect(casePanel.getByText("今日要点", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "快捷入口" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "快捷入口", exact: true })).toHaveCount(0);

  // 首页的工作模块：日程、项目与论文、Todo List、近期收病人，以及底部的保存与备份。
  const workspace = page.getByRole("main");
  for (const name of ["项目与论文", "保存与备份", "日程安排", "近期收病人", "Todo List"] as const) {
    await expect(workspace.getByRole("region", { name, exact: true })).toHaveCount(1);
  }
  await expect(workspace.getByRole("region", { name: "今日工作记录", exact: true })).toHaveCount(0);

  const syncModule = workspace.getByRole("region", { name: "保存与备份", exact: true });
  await expect(syncModule.getByText("待选择数据", { exact: true })).toHaveCount(1);
  await expect(syncModule.getByRole("link", { name: "同步设置" })).toHaveAttribute("href", "/settings#sync-settings-title");
  await expect(syncModule.locator(".sync-ok.sync-success")).toHaveCount(0);

  // 没有跟踪稿件时，“项目与论文”列出进行中的项目：简称、名称、章节块和截止倒计时。
  const manuscriptModule = workspace.getByRole("region", { name: "项目与论文", exact: true });
  const activeProjects = projects.filter((project) => !["accepted", "proof", "published"].includes(project.status));
  await expect(manuscriptModule.getByRole("list", { name: "进行中的项目" }).getByRole("listitem")).toHaveCount(activeProjects.length);
  for (const project of activeProjects) {
    const row = manuscriptModule.getByRole("listitem").filter({ has: page.getByRole("link", { name: `${project.shortCode} ${project.name}`, exact: true }) });
    await expect(row.getByRole("img", { name: new RegExp(`^${project.sections.length} 项中 \\d+ 项定稿`) })).toBeVisible();
  }
  await expect(manuscriptModule.getByRole("progressbar")).toHaveCount(0);

  const todoListModule = workspace.getByRole("region", { name: "Todo List", exact: true });

  await expect(todoListModule.locator(externalTaskLinkSelector)).toHaveCount(0);
  await expect(todoListModule.getByText("Todoist", { exact: true })).toHaveCount(0);
  await expect(todoListModule.locator('[data-primary-action="true"]')).toHaveCount(0);
  await expect(todoListModule.locator('li[data-completed="true"]')).toHaveCount(0);
  await expect(todoListModule.getByRole("checkbox", { name: /^重新打开：/ })).toHaveCount(0);
});

test("首页快速新增带时间事项，只保留未完成摘要", { tag: "@desktop" }, async ({ page }) => {
  const completedTitle = "合成 E2E：已完成事项只在详情中显示";
  const completedReminder = {
    id: "reminder-e2e-home-completed",
    title: completedTitle,
    createdAt: "2026-09-02T08:00:00+08:00",
    dueAt: "2026-09-02T10:00:00+08:00",
    location: "合成研究室 C",
    completedAt: "2026-09-02T10:20:00+08:00",
  } as const satisfies Reminder;
  const reminderTitle = "合成 E2E：首页复核有时间提醒";
  const reminderDueAtInput = "2026-09-04T18:45";
  const externalUrls = trackExternalTaskActivity(page);

  await seedReminderSnapshot(page, [completedReminder]);
  await page.goto("/");

  let todoListModule = page.getByRole("region", { name: "Todo List", exact: true });
  await expect(todoListModule.getByText(completedTitle, { exact: true })).toHaveCount(0);
  await expect(todoListModule.getByText("0 项未完成", { exact: true })).toBeVisible();
  await expect(todoListModule.locator(externalTaskLinkSelector)).toHaveCount(0);

  await todoListModule.getByLabel("新建提醒事项", { exact: true }).fill(`  ${reminderTitle}  `);
  await todoListModule.getByLabel("提醒时间", { exact: true }).fill(reminderDueAtInput);
  await todoListModule.getByRole("button", { name: "添加提醒事项", exact: true }).click();

  const persistedReminder = await page.evaluate(
    ({ key, title }) => {
      const snapshot = JSON.parse(window.localStorage.getItem(key) ?? "null") as {
        reminders?: Reminder[];
      } | null;
      return snapshot?.reminders?.find((reminder) => reminder.title === title) ?? null;
    },
    { key: storageKey, title: reminderTitle },
  );
  expect(persistedReminder).not.toBeNull();
  expect(persistedReminder?.location).toBeNull();
  expect(Date.parse(persistedReminder?.dueAt ?? "")).toBe(
    Date.parse("2026-09-04T18:45:00+08:00"),
  );

  let reminderRow = todoListModule.getByRole("listitem").filter({ hasText: reminderTitle });
  await expect(reminderRow).toHaveCount(1);
  await expect(reminderRow).toHaveAttribute("data-completed", "false");
  await expect(reminderRow.locator("time").first()).toHaveAttribute(
    "datetime",
    persistedReminder?.dueAt ?? "",
  );
  await expect(todoListModule.getByText("1 项未完成", { exact: true })).toBeVisible();

  await page.reload();
  todoListModule = page.getByRole("region", { name: "Todo List", exact: true });
  reminderRow = todoListModule.getByRole("listitem").filter({ hasText: reminderTitle });
  await expect(reminderRow).toBeVisible();
  await expect(todoListModule.getByText(completedTitle, { exact: true })).toHaveCount(0);

  await reminderRow.getByRole("checkbox", { name: `完成：${reminderTitle}`, exact: true }).click();
  await expect(todoListModule.getByText(reminderTitle, { exact: true })).toHaveCount(0);
  await expect(todoListModule.getByText("0 项未完成", { exact: true })).toBeVisible();
  await expect(todoListModule.getByText("暂无未完成事项", { exact: true })).toBeVisible();

  await todoListModule.getByRole("link", { name: "查看全部待办", exact: true }).click();
  await expect(page).toHaveURL(/\/todo-list$/);
  const completedGroup = page.getByRole("region", { name: "已完成", exact: true });
  await expect(completedGroup.getByText(completedTitle, { exact: true })).toBeVisible();
  await expect(completedGroup.getByText(reminderTitle, { exact: true })).toBeVisible();
  await expect(page.locator(externalTaskLinkSelector)).toHaveCount(0);
  expect(externalUrls).toEqual([]);
});

test("Todo List 保存详情并支持完成、重新打开、删除与原样撤销", { tag: "@desktop" }, async ({ page }) => {
  const reminderTitle = "合成 E2E：完成 Todo List 详情闭环";
  const reminderDueAtInput = "2026-09-05T09:30";
  const reminderLocation = "合成眼科研究室 B-12";
  const externalUrls = trackExternalTaskActivity(page);

  await seedReminderSnapshot(page, []);
  await page.goto("/todo-list");

  await expect(page.getByRole("heading", { level: 1, name: "Todo List" })).toBeVisible();
  await expect(page.locator(externalTaskLinkSelector)).toHaveCount(0);
  await page.getByRole("textbox", { name: "事项", exact: true }).fill(`  ${reminderTitle}  `);
  await page.getByRole("textbox", { name: "日期与时间", exact: true }).fill(reminderDueAtInput);
  await page.getByRole("textbox", { name: "地点", exact: true }).fill(`  ${reminderLocation}  `);
  await page.getByRole("button", { name: "添加事项", exact: true }).click();

  const incompleteGroup = page.getByRole("region", { name: "未完成", exact: true });
  const completedGroup = page.getByRole("region", { name: "已完成", exact: true });
  let reminderRow = incompleteGroup.getByRole("listitem").filter({ hasText: reminderTitle });
  await expect(reminderRow).toBeVisible();
  await expect(reminderRow.getByText(reminderLocation, { exact: true })).toBeVisible();
  await expect(reminderRow.getByText("时间", { exact: true })).toBeVisible();
  await expect(reminderRow.getByText("创建", { exact: true })).toBeVisible();

  const createdReminder = await page.evaluate(
    ({ key, title }) => {
      const snapshot = JSON.parse(window.localStorage.getItem(key) ?? "null") as {
        reminders?: Reminder[];
      } | null;
      return snapshot?.reminders?.find((reminder) => reminder.title === title) ?? null;
    },
    { key: storageKey, title: reminderTitle },
  );
  expect(createdReminder).not.toBeNull();
  expect(createdReminder?.title).toBe(reminderTitle);
  expect(createdReminder?.location).toBe(reminderLocation);
  expect(Date.parse(createdReminder?.dueAt ?? "")).toBe(
    Date.parse("2026-09-05T09:30:00+08:00"),
  );
  await expect(reminderRow.locator("time").first()).toHaveAttribute(
    "datetime",
    createdReminder?.dueAt ?? "",
  );

  await page.reload();
  reminderRow = page
    .getByRole("region", { name: "未完成", exact: true })
    .getByRole("listitem")
    .filter({ hasText: reminderTitle });
  await expect(reminderRow.getByText(reminderLocation, { exact: true })).toBeVisible();

  await reminderRow.getByRole("checkbox", { name: `完成：${reminderTitle}`, exact: true }).click();
  await expect(incompleteGroup.getByText(reminderTitle, { exact: true })).toHaveCount(0);
  reminderRow = completedGroup.getByRole("listitem").filter({ hasText: reminderTitle });
  await expect(reminderRow.getByText("完成", { exact: true })).toBeVisible();
  await reminderRow
    .getByRole("checkbox", { name: `重新打开：${reminderTitle}`, exact: true })
    .click();
  await expect(completedGroup.getByText(reminderTitle, { exact: true })).toHaveCount(0);

  reminderRow = incompleteGroup.getByRole("listitem").filter({ hasText: reminderTitle });
  await reminderRow.getByRole("checkbox", { name: `完成：${reminderTitle}`, exact: true }).click();
  reminderRow = completedGroup.getByRole("listitem").filter({ hasText: reminderTitle });

  const beforeDelete = await page.evaluate(
    ({ key, title }) => {
      const snapshot = JSON.parse(window.localStorage.getItem(key) ?? "null") as {
        reminders?: Reminder[];
      } | null;
      return snapshot?.reminders?.find((reminder) => reminder.title === title) ?? null;
    },
    { key: storageKey, title: reminderTitle },
  );
  expect(beforeDelete?.completedAt).not.toBeNull();

  await reminderRow
    .getByRole("button", { name: `删除事项：${reminderTitle}`, exact: true })
    .click();
  let confirmation = reminderRow.getByRole("group", { name: "确认删除事项", exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation.getByRole("button", { name: "取消", exact: true })).toBeFocused();
  await confirmation.getByRole("button", { name: "取消", exact: true }).click();
  await expect(reminderRow).toBeVisible();
  await expect(
    reminderRow.getByRole("button", { name: `删除事项：${reminderTitle}`, exact: true }),
  ).toBeFocused();

  await reminderRow
    .getByRole("button", { name: `删除事项：${reminderTitle}`, exact: true })
    .click();
  confirmation = reminderRow.getByRole("group", { name: "确认删除事项", exact: true });
  await confirmation.getByRole("button", { name: "删除", exact: true }).click();
  await expect(completedGroup.getByText(reminderTitle, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "撤销", exact: true }).click();

  reminderRow = completedGroup.getByRole("listitem").filter({ hasText: reminderTitle });
  await expect(reminderRow).toBeVisible();
  await expect(reminderRow.getByText(reminderLocation, { exact: true })).toBeVisible();
  const afterUndo = await page.evaluate(
    ({ key, title }) => {
      const snapshot = JSON.parse(window.localStorage.getItem(key) ?? "null") as {
        reminders?: Reminder[];
      } | null;
      return snapshot?.reminders?.find((reminder) => reminder.title === title) ?? null;
    },
    { key: storageKey, title: reminderTitle },
  );
  expect(afterUndo).toEqual(beforeDelete);

  await page.reload();
  reminderRow = page
    .getByRole("region", { name: "已完成", exact: true })
    .getByRole("listitem")
    .filter({ hasText: reminderTitle });
  await expect(reminderRow).toBeVisible();
  await expect(reminderRow.getByText(reminderLocation, { exact: true })).toBeVisible();
  await expect(reminderRow.locator("time").first()).toHaveAttribute(
    "datetime",
    beforeDelete?.dueAt ?? "",
  );
  await expect(page).toHaveURL(/\/todo-list$/);
  await expect(page).not.toHaveTitle(new RegExp(reminderLocation));
  await expect(page.locator(externalTaskLinkSelector)).toHaveCount(0);
  expect(externalUrls).toEqual([]);
});

test("首页和项目页投稿状态使用一致且可辨的四种色调", { tag: "@desktop" }, async ({ page }) => {
  const projectTemplate = projects[0];
  expect(projectTemplate, "Project fixtures 应至少包含一个可复用的合成项目").toBeDefined();
  if (!projectTemplate) return;

  const toneCases = [
    { shortCode: "E2E-REVIEW", status: "under-review", tone: "info" },
    { shortCode: "E2E-REVISION", status: "revision", tone: "warning" },
    { shortCode: "E2E-ACCEPTED", status: "accepted", tone: "success" },
    { shortCode: "E2E-SUBMITTED", status: "submitted", tone: "neutral" },
  ] as const;
  const toneProjects = toneCases.map(({ shortCode, status }, index) => ({
    ...projectTemplate,
    id: `project-tone-${index}`,
    shortCode,
    status,
    blocker: null,
  }));

  await page.addInitScript((customProjects) => {
    window.localStorage.setItem(
      "ophth-workbench:v1",
      JSON.stringify({
        version: 1,
        inboxItems: [],
        projects: customProjects,
        wardEncounters: [],
        calendarEvents: [],
        auditEvents: [],
      }),
    );
  }, toneProjects);
  // 项目页：四种阶段各用一致且可辨的状态色（审稿中蓝、返修琥珀、接收绿、已投稿中性）。
  await page.goto("/projects");
  const pillClass: Record<(typeof toneCases)[number]["tone"], string> = { info: "info", warning: "warn", success: "ok", neutral: "" };
  const colors: string[] = [];
  for (const { shortCode, status, tone } of toneCases) {
    if (status === "accepted") {
      const capsule = page.getByRole("group", { name: "筛选项目", exact: true });
      await capsule.getByRole("button", { name: /^筛选项目：/ }).click();
      await capsule.getByRole("option", { name: /^全部 / }).click();
    }
    const card = page.getByRole("article").filter({ hasText: shortCode });
    const pill = card.locator(".chips .pill").filter({ hasText: projectStatusLabels[status] });
    await expect(pill).toHaveCount(1);
    const className = await pill.getAttribute("class");
    if (pillClass[tone]) expect(className).toContain(pillClass[tone]);
    else expect(className?.trim()).toBe("pill");
    colors.push(await pill.evaluate((element) => getComputedStyle(element).color));
  }
  expect(new Set(colors).size).toBe(4);

  // 首页只列进行中的项目；已接收的不再出现在“章节定稿与截止”里。
  await page.goto("/");
  const projectModule = page.getByRole("region", { name: "项目与论文", exact: true });
  await expect(projectModule.getByRole("list", { name: "进行中的项目" }).getByRole("listitem")).toHaveCount(3);
  await expect(projectModule.getByText("E2E-ACCEPTED", { exact: true })).toHaveCount(0);
});

test("Inbox 新增、刷新、归档、删除与撤销形成完整闭环", { tag: "@desktop" }, async ({ page }) => {
  const content = "合成 E2E：整理 OCTA 阅读问题";

  await page.goto("/inbox");
  await expect(page.getByRole("heading", { level: 1, name: "收件箱" })).toBeVisible();
  await page.getByRole("button", { name: "新增记录" }).click();

  const dialog = page.getByRole("dialog", { name: "新增记录" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radiogroup", { name: "类型" }).getByText("论文想法", { exact: true }).click();
  await dialog.getByLabel("内容").fill(`  ${content}  `);
  await dialog.getByRole("button", { name: "保存到待整理" }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { level: 3, name: content })).toBeVisible();

  await page.reload();
  let row = page.getByRole("listitem").filter({ hasText: content });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "归档" }).click();
  await expect(page.getByRole("heading", { level: 3, name: content })).toBeHidden();

  const statusFilter = page.getByRole("group", { name: "按状态筛选", exact: true });
  await statusFilter.getByRole("button", { name: /^按状态筛选：/ }).click();
  await statusFilter.getByRole("option", { name: /^已归档 / }).click();
  row = page.getByRole("listitem").filter({ hasText: content });
  await expect(row).toContainText("已归档");

  await row.getByRole("button", { name: `删除记录：${content}` }).click();
  const confirmation = row.getByRole("group", { name: "确认删除记录" });
  await confirmation.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: content })).toBeHidden();

  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: content })).toBeVisible();
});

test("Ward 快速录入合成工作量并在刷新后保留", { tag: "@desktop" }, async ({ page }) => {
  const patientName = "模拟患者 E2E-031";

  await page.goto("/ward");
  await expect(page.getByRole("heading", { level: 1, name: "病房工作量" })).toBeVisible();
  await page.getByRole("button", { name: "快速录入" }).click();

  const dialog = page.getByRole("dialog", { name: "快速录入工作量" });
  await dialog.getByLabel("患者姓名").fill(patientName);
  await dialog.getByLabel("主要诊断").fill("合成眼科工作量记录");
  await dialog.getByRole("radiogroup", { name: "工作角色" }).getByText("一助", { exact: true }).click();
  await dialog.getByLabel("疾病大类").selectOption({ label: "其他" });
  await dialog.getByLabel("眼别").selectOption({ label: "OU · 双眼" });
  await dialog.getByLabel("手术 / 操作").fill("合成操作演练");
  await dialog.getByLabel("简短备注").fill("仅用于 E2E 自动化验证");
  await dialog.getByRole("button", { name: "保存记录" }).click();

  await expect(dialog).toBeHidden();
  let row = page.getByRole("listitem").filter({ hasText: patientName });
  await expect(row).toContainText("合成眼科工作量记录");
  await expect(row).toContainText("一助");
  await expect(row).toContainText("其他");

  await page.reload();
  row = page.getByRole("listitem").filter({ hasText: patientName });
  await expect(row).toContainText("合成操作演练");

  await page.goto("/");
  await expect(page.getByRole("region", { name: "近期收病人", exact: true }).getByText(patientName, { exact: true })).toBeVisible();
});

test("Project 下一步保留在详情，首页合并列表显示对应项目", { tag: "@desktop" }, async ({ page }) => {
  const nextAction = "合成 E2E：完成项目下一步同步验证";
  await seedProjects(page);

  await page.goto("/projects");
  await page.getByRole("button", { name: "更新下一步" }).first().click();
  const editor = page.getByRole("textbox", { name: "新的唯一下一步" });
  await editor.fill(`  ${nextAction}  `);
  await page.getByRole("button", { name: "保存下一步" }).click();

  await expect(page.getByText(nextAction).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText(nextAction).first()).toBeVisible();

  await page.goto("/");
  const projectModule = page.getByRole("region", { name: "项目与论文", exact: true });
  const project = projects[0]!;
  await expect(projectModule.getByRole("link", { name: `${project.shortCode} ${project.name}`, exact: true })).toBeVisible();
  const snapshot = await page.evaluate(() => JSON.parse(localStorage.getItem("ophth-workbench:v1") ?? "{}"));
  expect(snapshot.projects.some((record: { nextAction: string }) => record.nextAction === nextAction)).toBe(true);
});

test("390px 与 320px 视口下核心页面没有整页横向溢出", { tag: "@mobile" }, async ({ page }) => {
  const routes = [
    "/",
    "/cases",
    "/learn",
    "/projects",
    "/ward",
    "/calendar",
    "/inbox",
    "/review",
    "/todo-list",
    "/settings",
  ];

  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of routes) {
    await page.goto(route);
    await expectNoPageOverflow(page, route);
  }

  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const longReminderTitle = `SYNTHETIC-REMINDER-${"X".repeat(120)}`;
  const todoListModule = page.getByRole("region", { name: "Todo List", exact: true });
  await todoListModule.getByLabel("新建提醒事项", { exact: true }).fill(longReminderTitle);
  await todoListModule.getByLabel("提醒时间", { exact: true }).fill("2026-09-05T09:45");
  await todoListModule.getByRole("button", { name: "添加提醒事项", exact: true }).click();
  await expect(todoListModule.getByRole("listitem").filter({ hasText: longReminderTitle })).toBeVisible();
  await expectNoPageOverflow(page, "/ with long Todo List item @ 320px");

  await page.goto("/todo-list");
  const longLocation = `SYNTHETIC-LOCATION-${"Y".repeat(96)}`;
  await page.getByRole("textbox", { name: "事项", exact: true }).fill("合成 E2E：长地点提醒");
  await page.getByRole("textbox", { name: "地点", exact: true }).fill(longLocation);
  await page.getByRole("button", { name: "添加事项", exact: true }).click();
  await expect(page.getByText(longLocation, { exact: true })).toBeVisible();
  await expectNoPageOverflow(page, "/todo-list with long location @ 320px");

  for (const route of routes) {
    await page.goto(route);
    await expectNoPageOverflow(page, `${route} @ 320px`);
  }
});

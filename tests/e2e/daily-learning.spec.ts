import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import path from "node:path";
import { isDailyLearningEntry, isDailyLearningResponse, type DailyLearningEntry, type DailyLearningKind, type DailyRunStatus } from "@ophth-workbench/shared";

import { normalizeStoredState, type PersistedState } from "../../apps/web/src/lib/snapshot-schema";
import { canonicalSnapshot, type RemoteSnapshot, type SyncWriteRequest } from "../../apps/web/src/lib/sync-contract";

const today = "2026-09-16";
const timestamp = `${today}T02:00:00.000Z`;
const storageKey = "ophth-workbench:v1";
const screenshots = path.resolve(__dirname, "../../docs/screenshots/daily-learning");

function dailyEntry(kind: DailyLearningKind, suffix: string, title: string): DailyLearningEntry {
  const id = `daily-${kind}-${today}-${suffix}`;
  const sectionTitles = kind === "case"
    ? ["就诊线索", "病史与背景", "关键检查", "诊断推理", "鉴别过程", "治疗经过", "随访结果", "精读要点"]
    : ["核心识别", "临床表现", "诊断路径", "关键检查", "鉴别诊断", "治疗原则", "随访与预后", "学习要点"];
  const entry: DailyLearningEntry = {
    id, kind, date: today, title, englishTitle: "Synthetic source-based learning example", specialty: "retina",
    summary: "合成测试材料：沿着原文记录梳理学习线索，并用证据编号回看出处。", topicKey: `synthetic-${suffix}`,
    vocabulary: kind === "case" ? Array.from({ length: 5 }, (_, index) => ({ term: `Synthetic term ${index + 1}`, meaningZh: `合成词汇 ${index + 1}` })) : [],
    summaryEvidenceIds: ["synthetic-evidence"],
    sections: [...sectionTitles.map((title, index) => ({ key: `synthetic-section-${index + 1}`, title, items: [{ text: `合成学习记录 ${index + 1}：此处演示从原文梳理信息的方式，点击证据编号可查看对应的合成引文。`, evidenceIds: ["synthetic-evidence"] }] })),
      ...(kind === "case" ? [{ key: "vocabulary", title: "合成病例词汇专节", items: [{ text: "仅首页展示的合成病例词汇", evidenceIds: ["synthetic-evidence"] }] }] : [])],
    sources: Array.from({ length: kind === "case" ? 1 : 2 }, (_, index) => ({
      id: `synthetic-source-${index}`, title: `Synthetic learning source ${index + 1}`, url: `https://example.com/synthetic-learning-${index + 1}`,
      doi: null, pmid: null, pmcid: null, publicationDate: "2026-09-01", accessedAt: today, license: "Synthetic source used for interface verification only",
    })),
    evidence: [{ id: "synthetic-evidence", sourceId: "synthetic-source-0", locator: "Synthetic source, paragraph 1", quote: "This synthetic passage exists only to verify source attribution in the interface." }],
    figures: [{ id: "synthetic-figure", sourceId: "synthetic-source-0", figureNumber: "Synthetic Figure 1", caption: "合成图注：图像从来源页面查看，这里保留图注、署名与许可信息。", url: null, license: null, credit: "Synthetic test authors" }],
    quiz: kind === "case" ? [] : Array.from({ length: 5 }, (_, index) => ({
      id: `${id}:q${index + 1}`, prompt: `合成自测 ${index + 1}：哪一项对应本节提供的来源？`,
      choices: ["合成来源中的记录", "合成干扰选项乙", "合成干扰选项丙", "合成干扰选项丁"], correctChoiceIndex: 0,
      explanation: "合成解析：第一项对应本节提供的合成来源记录。", evidenceIds: ["synthetic-evidence"],
    })),
    createdAt: timestamp, generation: { provider: "codex", model: "synthetic-test-model", effort: "high", generatedAt: timestamp, version: 1 },
  };
  if (!isDailyLearningEntry(entry)) throw new Error("Synthetic daily E2E entry violates the shared contract");
  return entry;
}

const entries = [
  dailyEntry("case", "abcdef123456", "合成病例一：由检查线索回到原文证据"),
  dailyEntry("case", "abcdef654321", "合成病例二：串联诊疗经过与随访记录"),
  dailyEntry("lesson", "123456abcdef", "合成疾病学习：建立可追溯的知识路径"),
];

function emptySnapshot(): PersistedState {
  return { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [] };
}

function mockService() {
  let remote: RemoteSnapshot = { protocol: 1, serverId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", revision: 0, contentHash: null, updatedAt: null, snapshot: null };
  let catalogEntries = entries;
  let catalogFailure = false;
  let catalogUnauthorized = false;
  let statusFailure = false;
  let run: DailyRunStatus = { date: today, status: "completed", startedAt: timestamp, finishedAt: timestamp, caseCount: 2, lessonCount: 1, message: null };
  const mutations = new Map<string, RemoteSnapshot>();
  return {
    remote: () => remote,
    waiting() {
      catalogEntries = [];
      run = { ...run, status: "running", finishedAt: null, caseCount: 0, lessonCount: 0 };
    },
    publish() {
      catalogEntries = entries;
      run = { ...run, status: "completed", finishedAt: timestamp, caseCount: 2, lessonCount: 1 };
    },
    exhaustBudget() {
      catalogEntries = entries.slice(0, 1);
      run = { ...run, status: "partial", finishedAt: timestamp, caseCount: 1, lessonCount: 0, message: "provider_budget_exhausted" };
    },
    failCatalog() { catalogFailure = true; },
    stall() {
      catalogEntries = entries.slice(0, 1);
      run = { ...run, status: "running", finishedAt: null, heartbeatAt: `${today}T01:54:00.000Z`, caseCount: 1, lessonCount: 0 };
    },
    resumeHeartbeat() { run = { ...run, heartbeatAt: timestamp }; },
    loseSessionCheck() { catalogUnauthorized = true; statusFailure = true; },
    recoverSessionCheck() { catalogUnauthorized = false; statusFailure = false; },
    async install(context: BrowserContext) {
      let authenticated = false;
      await context.addInitScript(({ key, snapshot }) => {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(snapshot));
      }, { key: storageKey, snapshot: emptySnapshot() });
      await context.route("**/api/sync/**", async (route) => {
        const request = route.request();
        const pathname = new URL(request.url()).pathname;
        if (pathname === "/api/sync/status") {
          if (statusFailure) { await route.fulfill({ status: 503, json: { error: "unavailable" } }); return; }
          await route.fulfill({ json: { configured: true, authenticated, ...(authenticated ? { backup: { lastSuccessAt: null, lastRestoreCheckAt: null, lastErrorAt: null } } : {}) } });
        } else if (pathname === "/api/sync/session") {
          authenticated = request.method() === "POST";
          await route.fulfill({ status: 204 });
        } else if (!authenticated) {
          await route.fulfill({ status: 401, json: { error: "unauthorized" } });
        } else if (pathname === "/api/sync/snapshot") {
          if (request.method() === "PUT") {
            const input = request.postDataJSON() as SyncWriteRequest;
            if (mutations.has(input.mutationId)) {
              await route.fulfill({ json: mutations.get(input.mutationId) });
              return;
            }
            if (input.serverId !== remote.serverId || input.expectedRevision !== remote.revision) {
              await route.fulfill({ status: 409, json: { error: "conflict", remote } });
              return;
            }
            const snapshot = normalizeStoredState(input.snapshot);
            if (!snapshot) throw new Error("Synthetic daily progress produced an invalid sync snapshot");
            remote = { protocol: 1, serverId: remote.serverId, revision: remote.revision + 1,
              contentHash: createHash("sha256").update(canonicalSnapshot(snapshot)).digest("hex"), updatedAt: timestamp, snapshot };
            mutations.set(input.mutationId, remote);
          }
          await route.fulfill({ json: remote });
        } else if (pathname === "/api/sync/learning") {
          if (catalogUnauthorized) { await route.fulfill({ status: 401, json: { error: "unauthorized" } }); return; }
          if (catalogFailure) { await route.fulfill({ status: 503, json: { error: "unavailable" } }); return; }
          const catalog = { configured: true, run, entries: catalogEntries.map(({ id, kind, date, title, englishTitle, specialty, summary, vocabulary }) => ({ id, kind, date, title, englishTitle, specialty, summary, vocabulary })) };
          if (!isDailyLearningResponse(catalog)) throw new Error("Synthetic catalog violates the shared contract");
          await route.fulfill({ json: catalog });
        } else if (pathname === "/api/sync/submissions") {
          await route.fulfill({ json: { configured: false, service: { online: false, heartbeatAt: null }, providers: [], submissions: [], deletedSubmissions: [] } });
        } else if (pathname.startsWith("/api/sync/learning/")) {
          const entry = entries.find((item) => item.id === decodeURIComponent(pathname.split("/").at(-1)!));
          await route.fulfill(entry ? { json: entry } : { status: 404, json: { error: "not_found" } });
        } else {
          throw new Error(`Unexpected synthetic sync request: ${pathname}`);
        }
      });
    },
  };
}

async function signIn(page: Page, connect: "local" | "remote" | null = null) {
  await page.goto("/settings");
  const region = page.getByRole("region", { name: "私人服务器同步", exact: true });
  await region.getByLabel("服务密码", { exact: true }).fill("synthetic service login");
  await region.getByRole("button", { name: "登录私人服务", exact: true }).click();
  // 刷新与退出登录放在旁边的“服务器自动备份”卡片底部。
  await expect(page.getByRole("button", { name: "退出登录", exact: true })).toBeVisible();
  if (connect === "local") {
    await region.getByRole("button", { name: "以本机数据开始同步", exact: true }).click();
    await region.getByRole("button", { name: "确认开始同步", exact: true }).click();
  } else if (connect === "remote") {
    await region.getByRole("button", { name: "从服务器载入并同步", exact: true }).click();
    await region.getByRole("button", { name: "确认载入服务器版本", exact: true }).click();
  }
  if (connect) await expect(region.getByText("已同步", { exact: true })).toBeVisible();
}

async function capture(page: Page, name: string, project: string, fullPage = false) {
  await page.setViewportSize({ width: project === "desktop" ? 1440 : 390, height: project === "desktop" ? 1000 : 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: path.join(screenshots, `${name}-${project}.png`), fullPage });
}

test("主页在疾病尚未生成时显示真实额度原因并保留已发布病例", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const service = mockService();
  service.exhaustBudget();
  await service.install(page.context());
  await page.clock.setFixedTime(new Date(timestamp));
  await signIn(page);
  await page.goto("/");
  const lesson = page.getByRole("region", { name: "Learn", exact: true });
  await expect(lesson.getByText("本次更新已达到每日生成上限，尚未补齐今日内容。")).toBeVisible();
  await expect(lesson.getByRole("heading", { level: 3 })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Case", exact: true }).getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(`home-daily-budget-${testInfo.project.name}.png`), fullPage: true });
  service.publish();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(lesson.getByRole("heading", { name: entries[2]!.title })).toBeVisible();
  await expect(lesson.getByText("本次更新已达到每日生成上限，尚未补齐今日内容。")).toHaveCount(0);
});

test("每日文献登录、病例证据、五题自测和跨浏览器回顾完整贯通", { tag: ["@desktop", "@mobile"] }, async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(90_000);
  const service = mockService();
  await service.install(page.context());
  await page.clock.setFixedTime(new Date(timestamp));
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost"].includes(url.hostname)) externalRequests.push(url.hostname);
  });
  await page.goto("/cases");
  await expect(page.getByRole("region", { name: "每日病例", exact: true }).getByText("登录私人服务后查看每日内容。")).toBeVisible();
  await signIn(page, "local");
  await page.goto("/");
  const dailyCases = page.getByRole("region", { name: "Case", exact: true });
  await expect(dailyCases.getByRole("article")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Learn", exact: true }).getByRole("heading", { name: entries[2]!.title })).toBeVisible();
  await capture(page, "home", testInfo.project.name);

  await page.goto("/cases");
  const caseLibrary = page.getByRole("region", { name: "每日病例", exact: true });
  await expect(caseLibrary.getByRole("listitem")).toHaveCount(2);
  await caseLibrary.getByRole("link", { name: entries[0]!.title, exact: true }).click();
  await expect(page.getByRole("heading", { name: entries[0]!.title, exact: true })).toBeVisible();
  await expect(page.getByText("合成病例词汇专节", { exact: true })).toHaveCount(0);
  await expect(page.getByText("仅首页展示的合成病例词汇", { exact: true })).toHaveCount(0);
  const caseReading = page.getByRole("region", { name: "我的阅读", exact: true });
  await caseReading.getByRole("button", { name: "开始阅读", exact: true }).click();
  await caseReading.getByRole("button", { name: "标记完成", exact: true }).click();
  await page.getByRole("link", { name: "查看证据 1", exact: true }).first().click();
  await expect(page.locator("#daily-evidence-1")).toContainText("This synthetic passage");
  await expect(page.getByRole("link", { name: "在原文中查看图像", exact: true })).toHaveAttribute("rel", "noopener noreferrer");
  await capture(page, "case-detail", testInfo.project.name, true);

  await page.goto("/learn");
  const lessonLibrary = page.getByRole("region", { name: "每日疾病学习", exact: true });
  await lessonLibrary.getByRole("link", { name: entries[2]!.title, exact: true }).click();
  const reading = page.getByRole("region", { name: "我的学习", exact: true });
  await reading.getByRole("button", { name: "开始学习", exact: true }).click();
  const quiz = page.getByRole("form", { name: "疾病学习自测", exact: true });
  await expect(quiz.locator("fieldset")).toHaveCount(5);
  for (let index = 0; index < 5; index += 1) {
    await expect(quiz.locator("fieldset").nth(index).getByRole("radio")).toHaveCount(4);
    await quiz.locator("fieldset").nth(index).getByRole("radio").first().check();
  }
  await quiz.getByRole("button", { name: "提交自测", exact: true }).click();
  await expect(quiz.getByRole("status")).toContainText("答对 5 / 5 题");
  await reading.getByRole("button", { name: "标记完成", exact: true }).click();
  await expect.poll(() => service.remote().snapshot?.readingRecords.filter((record) => record.status === "completed").length).toBe(2);
  const savedLesson = service.remote().snapshot!.readingRecords.find((record) => record.contentId === entries[2]!.id)!;
  expect(savedLesson.contentTitle).toBe(entries[2]!.title);
  expect(Object.keys(savedLesson.quizAnswers)).toHaveLength(5);
  await capture(page, "lesson-detail", testInfo.project.name, true);
  await page.goto("/review");
  await expect(page.getByRole("region", { name: "本周摘要", exact: true }).locator(".kpi .v .vh")).toHaveText(["1", "1", "0", "0"]);
  await expect(page.getByRole("region", { name: "学习积累", exact: true }).getByRole("link", { name: entries[2]!.title, exact: true })).toHaveAttribute("href", `/learn/daily/${entries[2]!.id}`);
  await capture(page, "review", testInfo.project.name);

  const peer = await browser.newContext({ baseURL, timezoneId: "Asia/Shanghai", viewport: { width: 390, height: 844 } });
  try {
    await service.install(peer);
    const otherPage = await peer.newPage();
    await otherPage.clock.setFixedTime(new Date(timestamp));
    await signIn(otherPage, "remote");
    await otherPage.goto("/review");
    await expect(otherPage.getByRole("region", { name: "本周摘要", exact: true }).locator(".kpi .v .vh")).toHaveText(["1", "1", "0", "0"]);
    await expect(otherPage.getByRole("region", { name: "学习积累", exact: true }).getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
    await otherPage.goto(`/learn/daily/${entries[2]!.id}`);
    await expect(otherPage.getByRole("form", { name: "疾病学习自测", exact: true }).getByRole("status")).toContainText("答对 5 / 5 题");
  } finally {
    await peer.close();
  }
  expect(externalRequests).toEqual([]);
});

test("每日任务失联保留已发布内容，恢复心跳后更新状态", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const service = mockService();
  service.stall();
  await service.install(page.context());
  await page.clock.setFixedTime(new Date(timestamp));
  await signIn(page);
  await page.goto("/cases");
  const library = page.getByRole("region", { name: "每日病例", exact: true });
  await expect(library.getByRole("status")).toHaveText("更新任务暂时没有响应，已发布内容仍可阅读。");
  await expect(library.getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
  await capture(page, "worker-unresponsive", testInfo.project.name);
  if (testInfo.project.name === "mobile") {
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: path.join(screenshots, "worker-unresponsive-320.png") });
  }
  await page.goto("/");
  const homeCard = page.getByRole("region", { name: "Case", exact: true });
  await expect(homeCard.getByRole("status")).toHaveText("更新任务暂时没有响应，已发布内容仍可阅读。");
  await capture(page, "worker-unresponsive-home", testInfo.project.name);
  await page.goto("/learn");
  await expect(page.getByRole("region", { name: "每日疾病学习", exact: true }).getByRole("status")).toHaveText("更新任务暂时没有响应，已发布内容仍可阅读。");
  await page.goto("/cases");
  service.resumeHeartbeat();
  await library.getByRole("button", { name: "刷新目录", exact: true }).click();
  await expect(library.getByText("正在准备今天的内容。", { exact: true })).toBeVisible();
  await expect(library.getByText("更新任务暂时没有响应，已发布内容仍可阅读。", { exact: true })).toHaveCount(0);
  await expect(library.getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
});

test("目录登录失效且会话检查失败后，恢复联网可重新读取", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const service = mockService();
  await service.install(page.context());
  await page.clock.setFixedTime(new Date(timestamp));
  await signIn(page);
  await page.goto("/cases");
  const library = page.getByRole("region", { name: "每日病例", exact: true });
  await expect(library.getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
  service.loseSessionCheck();
  const failedCheck = page.waitForResponse((response) => response.url().endsWith("/api/sync/status") && response.status() === 503);
  await library.getByRole("button", { name: "刷新目录", exact: true }).click();
  await failedCheck;
  await expect(library.getByText("登录私人服务后查看每日内容。", { exact: true })).toBeVisible();
  await expect(library.getByRole("link", { name: entries[0]!.title, exact: true })).toHaveCount(0);
  service.recoverSessionCheck();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(library.getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
});

test("每日内容生成状态和刷新失败均保留真实可读目录", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const service = mockService();
  service.waiting();
  await service.install(page.context());
  await page.clock.setFixedTime(new Date(timestamp));
  await signIn(page);
  await page.goto("/cases");
  const library = page.getByRole("region", { name: "每日病例", exact: true });
  await expect(library.getByRole("status")).toHaveText("正在准备今天的内容，发布后会自动更新。");
  service.publish();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(library.getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
  service.failCatalog();
  await library.getByRole("button", { name: "刷新目录", exact: true }).click();
  await expect(library.getByRole("alert")).toContainText("暂时无法刷新");
  await expect(library.getByRole("link", { name: entries[0]!.title, exact: true })).toBeVisible();
  await capture(page, "catalog-retained", testInfo.project.name);
  if (testInfo.project.name === "mobile") {
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: path.join(screenshots, "catalog-retained-320.png") });
  }
});

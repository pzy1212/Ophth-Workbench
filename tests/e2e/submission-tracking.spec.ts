import { expect, test, type BrowserContext } from "@playwright/test";

import {
  isSubmissionsResponse,
  type SubmissionAction,
  type SubmissionRecord,
  type SubmissionsResponse,
} from "../../apps/web/src/lib/submissions-contract";

const timestamp = "2026-10-25T06:00:00.000Z";
const syntheticTitle = "Synthetic corneal material study for submission interface verification";
const detailUrl = "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555";

async function installSyntheticSubmissions(context: BrowserContext) {
  const actions: SubmissionAction[] = [];
  const catalog: SubmissionsResponse = {
    configured: true,
    service: { online: true, heartbeatAt: timestamp },
    providers: [
      { id: "bmmb", label: "Springer Nature", platform: "snapp", loginUrl: "https://link.springernature.com/home/", connectionState: "connected", lastCheckedAt: timestamp, lastSuccessAt: timestamp, errorCode: null, autoRefresh: false, nextRefreshAt: null, activeJob: null, discoveredAt: null, discoveredItems: [] },
      { id: "iovs", label: "IOVS", platform: "ejp", loginUrl: "https://iovs.msubmit.net/", connectionState: "disconnected", lastCheckedAt: null, lastSuccessAt: null, errorCode: null, autoRefresh: false, nextRefreshAt: null, activeJob: null, discoveredAt: null, discoveredItems: [] },
    ],
    submissions: [],
    deletedSubmissions: [],
  };
  const removed = new Map<string, SubmissionRecord>();
  let failNextRefresh = false;
  let idCounter = 0;

  await context.route("**/api/sync/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname === "/api/sync/status") {
      await route.fulfill({ json: { configured: true, authenticated: true, backup: { lastSuccessAt: null, lastRestoreCheckAt: null, lastErrorAt: null } } });
      return;
    }
    if (pathname === "/api/sync/snapshot" && request.method() === "GET") {
      await route.fulfill({ json: { protocol: 1, serverId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", revision: 0, contentHash: null, updatedAt: null, snapshot: null } });
      return;
    }
    if (pathname === "/api/sync/learning" && request.method() === "GET") {
      await route.fulfill({ json: { configured: false, run: null, entries: [] } });
      return;
    }
    if (pathname !== "/api/sync/submissions") throw new Error(`Unexpected synthetic fixture request: ${request.method()} ${pathname}`);
    if (request.method() === "POST") {
      const action = request.postDataJSON() as SubmissionAction;
      actions.push(action);
      if (action.action === "track") {
        if (!catalog.providers.some((p) => p.id === action.provider)) {
          catalog.providers.push({
            id: action.provider,
            label: action.providerLabel ?? action.provider,
            platform: action.platform ?? "generic",
            loginUrl: action.loginUrl ?? "https://example.org/",
            connectionState: "disconnected",
            lastCheckedAt: null, lastSuccessAt: null, errorCode: null,
            autoRefresh: false, nextRefreshAt: null, activeJob: null,
            discoveredAt: null, discoveredItems: [],
          });
        }
        idCounter += 1;
        const obs = action.initialObservation ?? null;
        const autoFill = !action.title;
        catalog.submissions.push({
          id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb0${idCounter}`,
          provider: action.provider,
          journalName: action.journalName ?? null,
          title: action.title ?? "待自动读取（11111111）",
          manuscriptId: action.manuscriptId,
          projectId: action.projectId,
          detailUrl: action.detailUrl ?? null,
          autoFillIdentity: autoFill,
          enabled: true,
          rawStatus: obs?.rawStatus ?? null,
          status: obs?.status ?? "unknown",
          statusDate: obs?.statusDate ?? null,
          lastCheckedAt: obs ? timestamp : null,
          lastSuccessAt: obs ? timestamp : null,
          lastErrorCode: null,
          history: obs ? [{ id: `cccccccc-cccc-4ccc-8ccc-cccccccccc0${idCounter}`, rawStatus: obs.rawStatus, status: obs.status, statusDate: obs.statusDate, observedAt: timestamp }] : [],
        });
      } else if (action.action === "discover") {
        const provider = catalog.providers.find((p) => p.id === action.provider);
        if (provider) {
          provider.connectionState = "connected";
          provider.discoveredAt = timestamp;
          provider.discoveredItems = [
            { title: "Synthetic Discovered Ophthalmology Paper", manuscriptId: "BMCO-26-009", journal: "BMC Ophthalmology", rawStatus: "With Editor", status: "with-editor", statusDate: "2026-10-24", detailUrl: null },
          ];
        }
      } else if (action.action === "refresh") {
        if (failNextRefresh) {
          failNextRefresh = false;
          await route.fulfill({ status: 503, json: { error: "network_unavailable" } });
          return;
        }
        for (const record of catalog.submissions.filter((record) => record.provider === action.provider && record.enabled)) {
          if (record.autoFillIdentity) {
            record.title = syntheticTitle;
            record.journalName = "BMMB";
            record.manuscriptId = "SYN-BMMB-2026-001";
            record.autoFillIdentity = false;
          }
          Object.assign(record, { rawStatus: "Under Review", status: "under-review", statusDate: "2026-10-24", lastCheckedAt: timestamp, lastSuccessAt: timestamp });
          record.history = [
            { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", rawStatus: "Under Review", status: "under-review", statusDate: "2026-10-24", observedAt: timestamp },
            { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", rawStatus: "With Editor", status: "with-editor", statusDate: "2026-10-20", observedAt: "2026-10-20T06:00:00.000Z" },
          ];
        }
      } else if (action.action === "update") {
        const record = catalog.submissions.find((record) => record.id === action.id);
        if (!record) throw new Error("Synthetic submission missing");
        if (action.enabled !== undefined) record.enabled = action.enabled;
      } else if (action.action === "delete") {
        const record = catalog.submissions.find((item) => item.id === action.id)!;
        removed.set(record.id, record);
        catalog.submissions = catalog.submissions.filter((item) => item.id !== record.id);
        catalog.deletedSubmissions.push({ id: record.id, provider: record.provider, journalName: record.journalName, title: record.title, manuscriptId: record.manuscriptId, deletedAt: timestamp });
      } else if (action.action === "restore") {
        const record = removed.get(action.id)!;
        removed.delete(action.id);
        catalog.deletedSubmissions = catalog.deletedSubmissions.filter((item) => item.id !== record.id);
        catalog.submissions.push({ ...record, enabled: true });
      } else if (action.action === "settings") {
        const provider = catalog.providers.find((provider) => provider.id === action.provider)!;
        provider.autoRefresh = action.autoRefresh;
        provider.nextRefreshAt = action.autoRefresh ? "2026-10-25T12:00:00.000Z" : null;
      } else {
        throw new Error("Browser login is not part of this synthetic test");
      }
    }
    if (!isSubmissionsResponse(catalog)) throw new Error("Synthetic submission fixture violates the response contract");
    await route.fulfill({ json: catalog });
  });
  return { actions, catalog, failNextRefresh: () => { failNextRefresh = true; } };
}

test("主页直接显示独立投稿状态并可进入跟踪详情", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: testInfo.project.name === "mobile" ? 320 : 1440, height: 1000 });
  const fixture = await installSyntheticSubmissions(context);
  fixture.catalog.submissions.push({
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", provider: "bmmb", journalName: "BMMB", title: syntheticTitle,
    manuscriptId: "SYN-BMMB-2026-001", projectId: null, detailUrl: null, autoFillIdentity: false, enabled: true,
    rawStatus: "With Editor", status: "with-editor", statusDate: "2026-10-24", lastCheckedAt: timestamp,
    lastSuccessAt: timestamp, lastErrorCode: null, history: [],
  });
  await page.goto("/");
  const summary = page.getByRole("region", { name: "项目与论文", exact: true });
  await expect(summary.getByText("with editor", { exact: true })).toBeVisible();
  await expect(summary.getByRole("listitem")).toHaveCount(1);
  await expect(summary.getByRole("link", { name: `BMMB：${syntheticTitle}` })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await summary.getByRole("link", { name: "查看全部项目与论文", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "投稿跟踪", exact: true }).getByRole("article", { name: syntheticTitle })).toBeVisible();
  expect(fixture.actions).toEqual([]);
});

test("智能粘贴链接自动识别、账号扫描导入及检查删除恢复流程", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  if (testInfo.project.name === "mobile") {
    await page.setViewportSize({ width: 320, height: 760 });
    await page.addInitScript(() => localStorage.setItem("ophth-workbench:appearance:v1", JSON.stringify({ palette: "night", moduleGlass: false })));
  }
  const fixture = await installSyntheticSubmissions(context);
  await page.goto("/projects");
  const section = page.getByRole("region", { name: "投稿跟踪" });
  await expect(section.getByText("还没有跟踪的稿件")).toBeVisible();

  await section.getByRole("button", { name: "添加稿件", exact: true }).click();
  let form = section.getByRole("form", { name: "添加跟踪稿件" });
  await expect(form.getByLabel("粘贴投稿链接或确认邮件（自动识别）")).toBeFocused();
  // No first-author checkbox should exist anywhere
  await expect(section.getByText(/第一作者/)).toHaveCount(0);
  // Broad journal presets available (Ophthalmology, AJO, BJO, BMC Ophthalmology, etc.)
  await expect(form.getByRole("button", { name: "Ophthalmology", exact: true })).toBeVisible();
  await expect(form.getByRole("button", { name: "BJO", exact: true })).toBeVisible();
  await expect(form.getByRole("button", { name: "BMC Ophthalmology", exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(section.getByRole("button", { name: "添加稿件", exact: true })).toBeFocused();

  // Paste Snapp detail URL with query params -> zero manual typing -> auto-fill on refresh
  await section.getByRole("button", { name: "添加稿件", exact: true }).click();
  form = section.getByRole("form", { name: "添加跟踪稿件" });
  await form.getByLabel("粘贴投稿链接或确认邮件（自动识别）").fill(`${detailUrl}?utm_source=email`);
  await expect(form.getByText("Springer Nature 详情页", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(`submissions-smart-form-${testInfo.project.name}.png`), fullPage: true });
  await form.getByRole("button", { name: "自动读取并跟踪" }).click();
  await expect(form).toBeHidden();

  const providerCard = section.getByRole("group", { name: "Springer Nature 连接" });
  await providerCard.getByRole("button", { name: "立即检查" }).click();
  const record = section.getByRole("article", { name: syntheticTitle });
  await expect(record.getByText("Under Review", { exact: true }).first()).toBeVisible();
  await record.locator("summary").click();
  await expect(record.getByText("With Editor", { exact: true })).toBeVisible();

  // Scan portal and 1-click import another manuscript
  await providerCard.getByRole("button", { name: "扫描稿件" }).click();
  await expect(section.getByRole("group", { name: "已有账号" }).getByRole("button", { name: "IOVS" })).toHaveCount(0);
  await section.getByRole("button", { name: "扫描在投稿件" }).click();
  await expect(section.getByText("Synthetic Discovered Ophthalmology Paper")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(`submissions-discover-${testInfo.project.name}.png`), fullPage: true });
  await section.getByRole("button", { name: "加入跟踪" }).click();
  await expect(section.getByText("已在跟踪")).toBeVisible();
  await section.getByRole("button", { name: "完成" }).click();
  await expect(section.getByRole("article", { name: "Synthetic Discovered Ophthalmology Paper" })).toBeVisible();

  // Pause, fail-safe error, delete and restore
  const automaticChecks = providerCard.getByLabel("自动检查 Springer Nature");
  await automaticChecks.click();
  await expect(automaticChecks).toBeChecked();
  fixture.failNextRefresh();
  await providerCard.getByRole("button", { name: "立即检查" }).click();
  await expect(section.getByRole("alert")).toContainText("暂时无法连接投稿网站");
  await expect(record.getByText("Under Review", { exact: true }).first()).toBeVisible();

  await record.getByRole("button", { name: "暂停跟踪" }).click();
  await expect(record.getByText("tracking paused")).toBeVisible();
  await record.getByRole("button", { name: "恢复跟踪" }).click();
  await record.getByRole("button", { name: "删除跟踪" }).click();
  const confirmation = record.getByRole("group", { name: `确认删除跟踪：${syntheticTitle}` });
  await confirmation.getByRole("button", { name: "确认删除" }).click();
  await expect(record).toHaveCount(0);
  await section.getByText("已删除稿件 · 1 篇", { exact: true }).click();
  await section.getByRole("button", { name: `恢复跟踪：${syntheticTitle}` }).click();
  await expect(record.getByText("状态历史 · 2 条")).toBeVisible();

  const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width + 1);
  await page.screenshot({ path: testInfo.outputPath(`submissions-board-${testInfo.project.name}.png`), fullPage: true });
});

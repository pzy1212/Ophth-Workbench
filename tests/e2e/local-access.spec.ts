import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";

import type { PersistedState } from "../../apps/web/src/lib/snapshot-schema";
import { canonicalSnapshot, type RemoteSnapshot, type SyncWriteRequest } from "../../apps/web/src/lib/sync-contract";

const storageKey = "ophth-workbench:v1";
const timestamp = "2026-11-18T00:00:00.000Z";

for (const palette of ["spectrum", "night"] as const) {
  test(`主机直接进入并自动保存，刷新不要求登录（${palette}）`, { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
    const snapshot: PersistedState = {
      version: 1, inboxItems: [], projects: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [],
      reminders: [{ id: "synthetic-local-access", title: "合成本机保存记录", createdAt: timestamp, dueAt: null, location: null, completedAt: null }],
    };
    let remote: RemoteSnapshot = {
      protocol: 1, serverId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", revision: 0, contentHash: null, updatedAt: null, snapshot: null,
    };
    let writes = 0;
    let sessionRequests = 0;
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(({ storageKey, snapshot, palette }) => {
      if (!localStorage.getItem(storageKey)) localStorage.setItem(storageKey, JSON.stringify(snapshot));
      localStorage.setItem("ophth-workbench:appearance:v1", JSON.stringify({ palette, moduleGlass: true }));
    }, { storageKey, snapshot, palette });
    // Keep the browser fixture independent of the owner's database. Server tests
    // separately verify that mixed loopback/HTTPS origins produce these modes.
    await page.route("**/api/sync/**", async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname === "/api/sync/status") {
        await route.fulfill({ json: { configured: true, authenticated: true, localAccess: true,
          backup: { lastSuccessAt: timestamp, lastRestoreCheckAt: timestamp, lastErrorAt: null } } });
      } else if (pathname === "/api/sync/session") {
        sessionRequests += 1;
        await route.fulfill({ status: 500, json: { error: "unexpected_session_request" } });
      } else if (pathname === "/api/sync/snapshot") {
        if (request.method() === "PUT") {
          const write = request.postDataJSON() as SyncWriteRequest;
          expect(write.serverId).toBe(remote.serverId);
          expect(write.expectedRevision).toBe(remote.revision);
          remote = { ...remote, revision: remote.revision + 1, snapshot: write.snapshot, updatedAt: timestamp,
            contentHash: createHash("sha256").update(canonicalSnapshot(write.snapshot)).digest("hex") };
          writes += 1;
        }
        await route.fulfill({ json: remote });
      } else {
        await route.fulfill({ status: 503, json: { error: "unavailable" } });
      }
    });

    await page.goto("/settings");
    const region = page.getByRole("region", { name: "本机保存与备份", exact: true });
    await expect(region.getByText("已保存", { exact: true })).toBeVisible();
    await expect(region.getByLabel("服务密码", { exact: true })).toHaveCount(0);
    await expect(region.getByRole("button", { name: /登录|退出登录|开始同步/ })).toHaveCount(0);
    expect(writes).toBe(1);
    expect(remote.snapshot?.reminders).toEqual(snapshot.reminders);
    await page.context().clearCookies();
    await page.reload();
    await expect(region.getByText("已保存", { exact: true })).toBeVisible();
    expect(writes).toBe(1);
    expect(sessionRequests).toBe(0);
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey) as PersistedState;
    expect(saved.reminders).toEqual(snapshot.reminders);
    expect(saved.syncBinding?.serverId).toBe(remote.serverId);
    await region.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`local-access-${palette}.png`) });
    expect(errors).toEqual([]);
  });
}

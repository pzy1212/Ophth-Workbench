import type { BrowserContext } from "@playwright/test";
import { isDailyLearningEntry, isDailyLearningResponse, type DailyLearningEntry, type DailyLearningKind, type DailyRunStatus } from "@ophth-workbench/shared";

// Same synthetic source/evidence contract as daily-learning.spec.ts. These entries
// exist only in intercepted test responses, never in the production catalog.
const today = "2026-09-12";
const timestamp = `${today}T02:00:00.000Z`;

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
    figures: Array.from({ length: kind === "case" ? 1 : 5 }, (_, index) => ({ id: `synthetic-figure-${index}`, sourceId: "synthetic-source-0", figureNumber: `合成图 ${index + 1}`, caption: `合成图注 ${index + 1}：仅用于验证图像查看器。`, url: "https://example.com/synthetic-learning-0", license: "Synthetic fixture license", credit: "Synthetic test authors", assetKey: String(index + 1).repeat(64) })),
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

export const dailyEntries = [
  dailyEntry("case", "abcdef123456", "合成病例一：由检查线索回到原文证据"),
  dailyEntry("case", "abcdef654321", "合成病例二：串联诊疗经过与随访记录"),
  dailyEntry("lesson", "123456abcdef", "合成疾病学习：建立可追溯的知识路径"),
];

/** Install an isolated, signed-in daily service without connecting snapshot sync. */
export async function mockDailyLearning(context: BrowserContext, lessonItems?: Record<string, string[]>): Promise<void> {
  const run: DailyRunStatus = { date: today, status: "completed", startedAt: timestamp, finishedAt: timestamp, caseCount: 2, lessonCount: 1, message: null };
  const catalog = {
    configured: true, run,
    schedule: { intervalDays: 2, anchorDate: today, issueDate: today, nextUpdateDate: "2026-09-14" },
    entries: dailyEntries.map(({ id, kind, date, title, englishTitle, specialty, summary, vocabulary, sources, figures }) => ({ id, kind, date, title, englishTitle, specialty, summary, vocabulary,
      preview: { sources, figures, sections: ["recognition", "diagnosis", "imaging", "differential", "treatment"].map((key) => ({ key, title: "合成学习章节", text: `合成${key}预览：所有图形均为界面验证用的虚构示意。`, ...(kind === "lesson" && lessonItems?.[key] ? { items: lessonItems[key] } : {}) })) } })),
  };
  if (!isDailyLearningResponse(catalog)) throw new Error("Synthetic daily catalog violates the shared contract");
  await context.route("**/api/sync/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() !== "GET") throw new Error(`Unexpected daily fixture mutation: ${request.method()} ${pathname}`);
    if (pathname === "/api/sync/status") {
      await route.fulfill({ json: { configured: true, authenticated: true, backup: { lastSuccessAt: null, lastRestoreCheckAt: null, lastErrorAt: null } } });
    } else if (pathname === "/api/sync/snapshot") {
      await route.fulfill({ json: { protocol: 1, serverId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", revision: 0, contentHash: null, updatedAt: null, snapshot: null } });
    } else if (pathname === "/api/sync/learning") {
      await route.fulfill({ json: catalog });
    } else if (pathname === "/api/sync/submissions") {
      await route.fulfill({ json: { configured: false, service: { online: false, heartbeatAt: null }, providers: [], submissions: [], deletedSubmissions: [] } });
    } else if (pathname.startsWith("/api/sync/learning/media/")) {
      const number = pathname.slice(-1);
      await route.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220"><rect width="320" height="220" fill="#18252e"/><circle cx="160" cy="98" r="76" fill="#7f594b"/><circle cx="160" cy="98" r="42" fill="#bd8e67"/><circle cx="145" cy="94" r="11" fill="#e5ceb1"/><path d="M145 94L210 65M145 94L215 120M145 94L106 148M145 94L98 49" stroke="#624845" stroke-width="4"/><text x="160" y="203" text-anchor="middle" font-family="sans-serif" font-size="17" fill="white">SYNTHETIC FIGURE ${number}</text></svg>` });
    } else if (pathname.startsWith("/api/sync/learning/")) {
      const entry = dailyEntries.find((item) => item.id === decodeURIComponent(pathname.split("/").at(-1)!));
      await route.fulfill(entry ? { json: entry } : { status: 404, json: { error: "not_found" } });
    } else {
      throw new Error(`Unexpected daily fixture request: ${pathname}`);
    }
  });
}

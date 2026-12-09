#!/usr/bin/env node

import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoots = ["apps", "packages", "services", "scripts", "tests", "fixtures"];
const ignoredDirectories = new Set([
  ".git",
  ".next",
  ".turbo",
  ".venv",
  "__pycache__",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "playwright-report",
  "test-results",
  "venv",
]);
const textExtensions = new Set([
  ".cjs",
  ".css",
  ".csv",
  ".html",
  ".js",
  ".json",
  ".jsx",
  ".md",
  ".mjs",
  ".py",
  ".sql",
  ".toml",
  ".ts",
  ".tsx",
  ".txt",
  ".yaml",
  ".yml",
]);
const allowedEnvironmentTemplates = new Set([".env.example", ".env.sample", ".env.template"]);
const homepageVocabularyFiles = new Set([
  "apps/web/src/app/page.tsx",
  "apps/web/src/app/today.module.css",
  // This card is rendered only on Today; its Case vocabulary stays inside it.
  "apps/web/src/components/daily-learning-card.tsx",
  "apps/web/src/components/daily-learning.module.css",
  "packages/shared/src/data/knowledge.ts",
  "packages/shared/src/types.ts",
  // Transport contracts only; vocabulary remains a home-only display.
  "packages/shared/src/daily-learning.ts",
  "apps/web/src/lib/server/daily-learning.ts",
]);

const secretSignatures = [
  {
    name: "private-key",
    pattern: /-----BEGIN (?:DSA |EC |OPENSSH |PGP |RSA )?PRIVATE KEY-----/g,
    message: "发现私钥头。私钥不得进入源码或 fixture。",
  },
  {
    name: "aws-access-key",
    pattern: /\b(?:A3T[A-Z0-9]|AKIA|ASIA)[A-Z0-9]{16}\b/g,
    message: "发现疑似 AWS access key。",
  },
  {
    name: "github-token",
    pattern: /\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[oprsu]_[A-Za-z0-9]{20,})\b/g,
    message: "发现疑似 GitHub token。",
  },
  {
    name: "service-token",
    pattern: /\b(?:glpat-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,})\b/g,
    message: "发现疑似服务访问 token。",
  },
  {
    name: "google-api-key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    message: "发现疑似 Google API key。",
  },
  {
    name: "literal-secret-assignment",
    pattern:
      /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|secret[_-]?key)\b\s*[:=]\s*["'`](?!\s*(?:dummy|example|mock|not-configured|placeholder|replace|test|\$\{))[A-Za-z0-9+/_=.-]{16,}["'`]/gi,
    message: "发现写入源码的长 secret/token 字面量。",
  },
];

const externalTodoIntegrationSignatures = [
  {
    name: "todoist-domain",
    pattern: /\b(?:https?:\/\/)?(?:app\.|api\.)?todoist\.com\b/gi,
    message: "Todo List 必须保存在本机，不得链接或调用 Todoist 服务。",
  },
  {
    name: "todoist-sdk",
    pattern: /\b(?:@doist\/todoist-api-typescript|todoist_api_python|TodoistApi)\b/g,
    message: "Todo List 不得接入 Todoist API SDK。",
  },
  {
    name: "icloud-reminders-domain",
    pattern:
      /\b(?:https?:\/\/)?(?:(?:www\.)?icloud\.com\/reminders|(?:p\d+-)?remindersws\.icloud\.com)\b/gi,
    message: "Todo List 必须保存在本机，不得链接或调用 iCloud Reminders。",
  },
  {
    name: "apple-reminders-deep-link",
    pattern: /\b(?:x-apple-reminderkit|reminders):\/\//gi,
    message: "Todo List 不得跳转到 Apple Reminders 深链。",
  },
];

const issues = [];
const sourceFiles = [];
let wardFixtureCount = 0;
let caseSourceCount = 0;

function displayPath(filePath) {
  return relative(repositoryRoot, filePath).split(sep).join("/");
}

function lineNumberAt(content, offset) {
  return content.slice(0, offset).split("\n").length;
}

function addIssue(code, filePath, line, message) {
  issues.push({ code, file: displayPath(filePath), line, message });
}

async function walk(directory, visitor) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
    throw error;
  }

  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;

    const filePath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await walk(filePath, visitor);
    } else if (entry.isFile()) {
      await visitor(filePath, entry.name);
    }
  }
}

function findObjectRanges(content) {
  const ranges = [];
  const stack = [];
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    const next = content[index + 1];

    if (lineComment) {
      if (character === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (character === "\\") {
        escaped = true;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }

    if (character === "/" && next === "/") {
      lineComment = true;
      index += 1;
    } else if (character === "/" && next === "*") {
      blockComment = true;
      index += 1;
    } else if (character === '"' || character === "'" || character === "`") {
      quote = character;
    } else if (character === "{") {
      stack.push(index);
    } else if (character === "}") {
      const start = stack.pop();
      if (start !== undefined) ranges.push({ start, end: index + 1 });
    }
  }

  return ranges;
}

function checkSecrets(filePath, content) {
  for (const signature of secretSignatures) {
    signature.pattern.lastIndex = 0;
    let match;
    while ((match = signature.pattern.exec(content)) !== null) {
      addIssue(signature.name, filePath, lineNumberAt(content, match.index), signature.message);
    }
  }
}

function checkExternalTodoIntegration(filePath, content) {
  const relativePath = displayPath(filePath);
  const isProductionSource =
    /^(?:apps|packages|services)\//.test(relativePath) &&
    !/\.(?:md|spec\.[cm]?[jt]sx?|test\.[cm]?[jt]sx?)$/.test(relativePath);
  if (!isProductionSource) return;

  for (const signature of externalTodoIntegrationSignatures) {
    signature.pattern.lastIndex = 0;
    let match;
    while ((match = signature.pattern.exec(content)) !== null) {
      addIssue(
        signature.name,
        filePath,
        lineNumberAt(content, match.index),
        signature.message,
      );
    }
  }
}

function isFixtureSource(relativePath) {
  return (
    /(?:^|\/)(?:fixtures?|seeds?|synthetic)(?:\/|[.-])/i.test(relativePath) ||
    relativePath.startsWith("packages/shared/src/data/")
  );
}

function checkWardFixtures(filePath, content) {
  const relativePath = displayPath(filePath);
  if (!isFixtureSource(relativePath) || !/\bpatientName\s*:/.test(content)) return;

  const objectRanges = findObjectRanges(content);
  const names = content.matchAll(/\bpatientName\s*:/g);
  for (const name of names) {
    const offset = name.index;
    const containingObject = objectRanges
      .filter(({ start, end }) => start < offset && offset < end)
      .sort((left, right) => left.end - left.start - (right.end - right.start))[0];
    const objectText = containingObject ? content.slice(containingObject.start, containingObject.end) : "";
    wardFixtureCount += 1;
    if (!/\bsynthetic\s*:\s*true\b/.test(objectText)) {
      addIssue(
        "ward-not-synthetic",
        filePath,
        lineNumberAt(content, offset),
        "Ward seed/fixture 的每条 patientName 记录都必须显式设置 synthetic: true。",
      );
    }
  }
}

function checkCaseVocabularyScope(filePath, content) {
  const relativePath = displayPath(filePath);
  const isProductionSource =
    (relativePath.startsWith("apps/web/src/") || relativePath.startsWith("packages/shared/src/")) &&
    !/\.(?:spec|test)\.[cm]?[jt]sx?$/.test(relativePath);
  if (!isProductionSource) return;

  const isCaseSource =
    relativePath.includes("/cases/") ||
    relativePath.includes("/case/") ||
    /\b(?:CaseReport|caseReports|caseData)\b/.test(content);
  if (isCaseSource) caseSourceCount += 1;

  if (
    /^apps\/web\/src\/app\/(?:[^/]+\/)*(?:vocab(?:ulary)?(?:-[^/]+)?|flashcards?)(?:\/|$)/i.test(
      relativePath,
    )
  ) {
    addIssue(
      "case-vocabulary-flow",
      filePath,
      1,
      "Case 词汇仅允许首页只读条带；不得新增独立词汇路由。",
    );
  }

  const forbiddenFlowPatterns = [
    /["'`]\/(?:cases?\/)?(?:vocab|vocabulary)(?:\/|["'`])/gi,
    /\b(?:case)?vocab(?:ulary)?(?:Cards?|Review|Stats?|Progress|Queue)\b/gi,
    /\b(?:flashcards?|spacedRepetition|reviewInterval|easeFactor)\b/gi,
    /词汇(?:卡|复习|统计|队列|掌握度)/g,
  ];
  for (const pattern of forbiddenFlowPatterns) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      addIssue(
        "case-vocabulary-flow",
        filePath,
        lineNumberAt(content, match.index),
        "Case 词汇仅允许首页只读条带；不得新增词汇卡、独立路由、复习队列或统计。",
      );
    }
  }

  if (homepageVocabularyFiles.has(relativePath)) return;

  const vocabularySurfacePatterns = [
    /\bCaseVocabulary(?:Entry)?\b/g,
    /\b(?:caseVocabulary|vocab(?:ulary)?Cards?|vocab(?:ulary)?Items?|vocabulary_items?)\b/gi,
    /\bvocabulary\s*:/gi,
    /\.vocabulary\b/gi,
    /今日词汇/g,
  ];
  for (const pattern of vocabularySurfacePatterns) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      addIssue(
        "case-vocabulary-scope",
        filePath,
        lineNumberAt(content, match.index),
        "Case 词汇数据只可在共享契约、合成 Case 数据和 Today 首页中使用。",
      );
    }
  }
}

await walk(repositoryRoot, async (filePath, fileName) => {
  if (/^\.env(?:\..+)?$/.test(fileName) && !allowedEnvironmentTemplates.has(fileName)) {
    addIssue("environment-file", filePath, 1, "发现 .env 文件；环境值不得进入仓库。 ");
  }
});

for (const sourceRoot of sourceRoots) {
  await walk(resolve(repositoryRoot, sourceRoot), async (filePath) => {
    if (!textExtensions.has(extname(filePath).toLowerCase())) return;
    const content = await readFile(filePath, "utf8");
    sourceFiles.push(filePath);
    checkSecrets(filePath, content);
    checkExternalTodoIntegration(filePath, content);
    checkWardFixtures(filePath, content);
    checkCaseVocabularyScope(filePath, content);
  });
}

issues.sort((left, right) =>
  left.file.localeCompare(right.file) || left.line - right.line || left.code.localeCompare(right.code),
);

if (issues.length > 0) {
  console.error(`Privacy scan failed (${issues.length} issue${issues.length === 1 ? "" : "s"}):`);
  for (const issue of issues) {
    console.error(`- [${issue.code}] ${issue.file}:${issue.line} — ${issue.message}`);
  }
  process.exitCode = 1;
} else {
  console.log(
    `Privacy scan passed: ${sourceFiles.length} source/fixture files; ` +
      `${wardFixtureCount} Ward fixtures; ${caseSourceCount} Case source files checked.`,
  );
}

import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { privateDirectory, privateWrite } from "../sync/lib.mjs";
import { allowedHostsForProvider, BUILTIN_PROVIDERS } from "./catalog.mjs";
import { candidatesFromSnapshots, discoverCandidatesFromSnapshots, normalizeTitle, parseSubmissionSnapshots } from "./parser.mjs";
import { isSubmissionDetailUrl, readTargetEntryPoints } from "./entrypoints.mjs";
import { restoreSessionCookies, saveSessionCookies } from "./session-cookies.mjs";
import { remoteLoginViewport } from "./remote-login.mjs";

const require = createRequire(new URL("../../package.json", import.meta.url));
export const submissionProviders = Object.freeze({
  bmmb: { id: "bmmb", label: "Springer Nature", platform: "snapp", loginUrl: "https://link.springernature.com/home/", hosts: ["springernature.com", "springer.com", "nature.com"] },
  iovs: { id: "iovs", label: "IOVS", platform: "ejp", loginUrl: "https://iovs.msubmit.net/", hosts: ["iovs.msubmit.net"] },
});
const unsafePath = /(?:^|[/?&#=_-])(?:new-submission|newsubmission|submit|delete|withdraw|upload|revision-upload|register|logout|signout)(?:$|[/?&#=_-])/iu;

function resolveProviderConfig(provider) {
  if (typeof provider === "string") return submissionProviders[provider] ?? BUILTIN_PROVIDERS[provider] ?? null;
  if (provider && typeof provider === "object" && typeof provider.id === "string" && typeof provider.loginUrl === "string") return provider;
  return null;
}

export function scratchProviderFolder(providerId) {
  if (typeof providerId === "string" && providerId.length <= 6 && /^[a-z0-9_-]+$/u.test(providerId)) return providerId;
  return `p${createHash("sha256").update(String(providerId)).digest("hex").slice(0, 5)}`;
}

export function browserSocketPathFits(scratchDir) {
  // Linux sockaddr_un.sun_path is 108 bytes including the NUL terminator.
  // Chromium creates this child under TMPDIR before its persistent profile opens.
  return Buffer.byteLength(path.join(scratchDir, "org.chromium.Chromium.XXXXXX", "SingletonSocket"), "utf8") <= 107;
}

export function isProviderUrl(provider, input) {
  const info = resolveProviderConfig(provider);
  if (!info) return false;
  try {
    const url = new URL(input);
    const { hosts } = allowedHostsForProvider(info);
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") &&
      hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)) &&
      !unsafePath.test(`${url.pathname}${url.search}`);
  } catch { return false; }
}

// Identity providers (e.g. ORCID / publisher SSO) are interactive login hops, never manuscript read surfaces.
export function isAuthenticationUrl(provider, input) {
  const info = resolveProviderConfig(provider);
  if (!info) return false;
  try {
    const url = new URL(input);
    const { authHosts } = allowedHostsForProvider(info);
    return url.protocol === "https:" && authHosts.includes(url.hostname.toLowerCase()) &&
      !url.username && !url.password && (!url.port || url.port === "443");
  } catch { return false; }
}

const isBrowserNavigationUrl = (provider, url) => isProviderUrl(provider, url) || isAuthenticationUrl(provider, url);
const originAndPath = (input) => {
  const url = new URL(input);
  return `${url.origin}${url.pathname}`;
};

export function selectReadOnlyLink(provider, currentUrl, links, { next = false, visited = new Set() } = {}) {
  const nextPattern = /^(?:next(?: page)?\s*[›»>]?|[›»])$/iu;
  const queuePattern = /^(?:your research|my research|my submissions|submissions|view all submissions|all submissions|submissions in progress|author(?: center| centre| home| area| dashboard| tasks| main menu)?|manuscripts|live manuscripts|all live manuscripts|submitted manuscripts|manuscripts in process|manuscripts with decisions|manuscripts i have co-authored|submissions being processed|submissions needing revision|revisions being processed|submissions with a decision|revisions|check status|view submissions|track your submissions)$/iu;
  for (const link of links ?? []) {
    const label = String(link.text ?? "").replace(/\s+/gu, " ").trim();
    const allowedLabel = next ? nextPattern : queuePattern;
    if (!allowedLabel.test(label) || !isProviderUrl(provider, link.href) || visited.has(link.href)) continue;
    try { if (new URL(link.href).origin !== new URL(currentUrl).origin) continue; } catch { continue; }
    return link.href;
  }
  return null;
}

/** Runs in the browser. Only rendered text and normal DOM attributes are read. */
function readSurfaceReady() {
  const visible = (node) => !!node?.getClientRects().length && getComputedStyle(node).visibility !== "hidden";
  if (Array.from(document.querySelectorAll('input[type="password"]')).some(visible)) return true;
  if (Array.from(document.querySelectorAll('input[type="email"],input[name="email"],#form-email-submit input')).some(visible) && /log in|sign in|register a new account/iu.test(document.title + " " + (document.body?.innerText ?? "").slice(0, 4000))) return true;
  const body = (document.body?.innerText ?? "").slice(0, 15000);
  if (/verify (?:that )?you are (?:a )?human|checking your browser|complete the captcha|no (?:active )?(?:submissions|manuscripts)|(?:current |manuscript |submission )?status\s*[:：\n]\s*\S/iu.test(body)) return true;
  if (Array.from(document.querySelectorAll("a[href]")).filter(visible).some((a) => /^(?:log in|login|sign in|your research|my submissions|author(?: center| home| area| tasks| dashboard| main menu)?|submissions being processed|live manuscripts|submitted manuscripts)$/iu.test(a.innerText.trim()))) return true;
  return Array.from(document.querySelectorAll("table")).filter(visible).some((table) => table.rows.length > 1 && /status/iu.test(table.rows[0].innerText) && /title|manuscript|\bid\b/iu.test(table.rows[0].innerText));
}

export function readRenderedSubmissionSnapshot() {
  const text = (node, limit = 1000) => (node?.innerText ?? node?.textContent ?? "").replace(/\s+/gu, " ").trim().slice(0, limit);
  const rawMultiline = (node, limit = 1000) => (node?.innerText ?? node?.textContent ?? "").trim().slice(0, limit);
  const visible = (node) => !!node && !!(node.getClientRects().length) && getComputedStyle(node).visibility !== "hidden";
  const bodyText = text(document.body, 12000);
  const allLinks = Array.from(document.querySelectorAll("a[href]")).filter(visible);
  const links = allLinks.slice(0, 500).map((a) => ({ text: text(a, 100), href: a.href }));
  const challengeRequired = /(?:verify|confirm|verifying) (?:that )?you are (?:a )?human|checking your browser|security verification|complete the captcha/iu.test(bodyText) || /just a moment|access denied|security check/iu.test(document.title);
  const password = Array.from(document.querySelectorAll('input[type="password"]')).some(visible);
  const emailLogin = Array.from(document.querySelectorAll('input[type="email"],input[name="email"],#form-email-submit input')).some(visible) && /log in|sign in|register a new account/iu.test(document.title + " " + bodyText.slice(0, 4000));
  const titlePattern = /^(?:(?:manuscript|article|submission|paper) )?title:?$/iu;
  const statusPattern = /^(?:(?:manuscript|article|submission|current|paper) )?status:?$/iu;
  const idHeaderPattern = /^(?:(?:manuscript|article|submission|paper) (?:id|number|no\.?|#|reference)|id|manuscript):?$/iu;
  const fieldPattern = /^(?:(?:manuscript|article|submission|paper) (?:title|status|id|number|no\.?|#|reference)|title|id|(?:current )?status|(?:current )?status date|last updated|last update|updated|date updated|status updated|status changed|status change date|journal|journal name|publication):?$/iu;
  const snappOrigin = location.origin === "https://submission.springernature.com" || location.origin === "https://submission.nature.com";
  const detailRoute = snappOrigin && /^\/submission-details\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(location.pathname);
  const extractSnappLink = (container) => {
    for (const anchor of container.querySelectorAll("a[href]")) {
      try {
        const parsed = new URL(anchor.href);
        if ((parsed.origin === "https://submission.springernature.com" || parsed.origin === "https://submission.nature.com") && /^\/submission-details\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(parsed.pathname)) {
          return `${parsed.origin}${parsed.pathname.toLowerCase()}`;
        }
      } catch { /* ignore invalid href */ }
    }
    return null;
  };
  let incomplete = allLinks.length > 500;
  const tables = [];
  for (const table of (detailRoute ? [] : Array.from(document.querySelectorAll('table,[role="table"],[role="grid"]')).filter(visible).slice(0, 80))) {
    const rows = Array.from(table.querySelectorAll('tr,[role="row"]')).filter((row) => visible(row) && row.closest('table,[role="table"],[role="grid"]') === table);
    const cells = (row, preserveLines = false) => Array.from(row.querySelectorAll('th,td,[role="cell"],[role="columnheader"]')).filter((cell) => cell.closest('tr,[role="row"]') === row).map((cell) => preserveLines ? rawMultiline(cell) : text(cell));
    const index = rows.findIndex((row) => { const values = cells(row); return values.some((value) => titlePattern.test(value) || idHeaderPattern.test(value)) && values.some((value) => statusPattern.test(value)); });
    if (index < 0) continue;
    const headers = cells(rows[index]);
    const statusCol = headers.findIndex((header) => statusPattern.test(header));
    const dataRows = rows.slice(index + 1);
    if (dataRows.length > 300) incomplete = true;
    const bounded = dataRows.slice(0, 300);
    tables.push({
      headers,
      rows: bounded.map((row) => {
        const values = cells(row);
        if (statusCol >= 0) {
          const multiline = cells(row, true);
          if (multiline[statusCol]?.includes("\n")) values[statusCol] = multiline[statusCol];
        }
        return values;
      }),
      rowLinks: bounded.map((row) => extractSnappLink(row)),
    });
  }
  const cards = [];
  let detailLayout = null;
  const blocks = detailRoute ? [] : Array.from(document.querySelectorAll('article,li,[data-testid*="submission"],[data-testid*="manuscript"],.submission-card,.manuscript-card,dl')).filter(visible);
  if (blocks.length > 300) incomplete = true;
  for (const block of blocks.slice(0, 300)) {
    const fields = {};
    let conflicting = false;
    const add = (label, value) => {
      label = label.replace(/[:：]$/u, "").trim();
      if (!fieldPattern.test(label) || !value) return;
      const old = Object.keys(fields).find((name) => name.toLowerCase() === label.toLowerCase());
      if (old && fields[old] !== value) conflicting = true;
      else fields[label] = value;
    };
    for (const term of block.querySelectorAll("dt")) { const next = term.nextElementSibling; if (next?.tagName === "DD") add(text(term, 100), text(next)); }
    const lines = (block.innerText ?? "").split(/\n/u).map((line) => line.replace(/\s+/gu, " ").trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const match = lines[i].match(/^([^:：]{1,60})[:：]\s*(.+)$/u);
      if (match) add(match[1], match[2].slice(0, 1000));
      else if (fieldPattern.test(lines[i]) && lines[i + 1] && !fieldPattern.test(lines[i + 1])) add(lines[i], lines[i + 1].slice(0, 1000));
    }
    const titles = Array.from(block.querySelectorAll("h1,h2,h3,h4")).filter(visible);
    if (!Object.keys(fields).some((name) => titlePattern.test(name)) && titles.length === 1) fields.Title = text(titles[0]);
    if (!conflicting && Object.keys(fields).some((name) => statusPattern.test(name))) {
      const detailUrl = extractSnappLink(block);
      cards.push({ fields, ...(detailUrl ? { detailUrl } : {}) });
    }
  }
  // Snapp's individual detail view presents a CURRENT STATUS card separately
  // from the manuscript title. Only this precise detail route may join them.
  if (detailRoute) {
    const lines = (document.body?.innerText ?? "").split(/\n/u).map((line) => line.replace(/\s+/gu, " ").trim()).filter(Boolean);
    const markers = lines.flatMap((line, index) => /^current status$/iu.test(line) ? [index] : []);
    detailLayout = { markerCount: markers.length, titleCount: 0, statusSentence: false, dateCount: 0 };
    if (markers.length === 1) {
      const after = lines.slice(markers[0] + 1, markers[0] + 5);
      const datePattern = /^last update(?:d)?\s*:\s*(.+)$/iu;
      const dateLines = after.filter((line) => datePattern.test(line));
      const statusLine = after.find((line) => !datePattern.test(line));
      const statusSentence = !!statusLine && (
        /^you(?:r submission| have| are| need|r manuscript)\b/iu.test(statusLine) ||
        /^we(?:['’]ve| have) received your submission and are now running technical checks$/iu.test(statusLine)
      );
      const titles = Array.from(document.querySelectorAll("h1")).filter(visible).map((node) => text(node));
      const titleLabels = lines.flatMap((line, index) => /^title:?$/iu.test(line) && lines[index + 1] ? [lines[index + 1]] : []);
      const fullTitles = [...new Set(titleLabels.length ? titleLabels : titles)].filter((value) => value && !/(?:\.\.\.|…)$/u.test(value));
      const journalLabels = lines.flatMap((line, index) => {
        const inline = line.match(/^journal(?:\s+name)?\s*[:：]\s*(.+)$/iu);
        if (inline?.[1]) return [inline[1]];
        if (/^journal(?:\s+name)?:?$/iu.test(line) && lines[index + 1] && !fieldPattern.test(lines[index + 1])) return [lines[index + 1]];
        return [];
      });
      const idLabels = lines.flatMap((line, index) => {
        const inline = line.match(/^(?:manuscript|submission)\s+(?:id|number|reference)\s*[:：]\s*(.+)$/iu);
        if (inline?.[1]) return [inline[1]];
        if (/^(?:manuscript|submission)\s+(?:id|number|reference):?$/iu.test(line) && lines[index + 1] && !fieldPattern.test(lines[index + 1])) return [lines[index + 1]];
        return [];
      }).filter((value) => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(value));
      detailLayout = { markerCount: markers.length, titleCount: fullTitles.length, statusSentence, dateCount: dateLines.length };
      // A single displayed status sentence is retained verbatim. Descriptive
      // paragraphs and the "Progress so far" checklist are not status sources.
      if (fullTitles.length === 1 && statusSentence && statusLine.length <= 300 && dateLines.length <= 1) {
        const fields = {
          Title: fullTitles[0],
          "Current status": statusLine,
          "Last update": dateLines[0]?.match(datePattern)?.[1] ?? "",
          ...(journalLabels[0] ? { Journal: journalLabels[0].slice(0, 160) } : {}),
          ...(idLabels[0] ? { "Manuscript ID": idLabels[0].slice(0, 160) } : {}),
        };
        cards.push({ fields, detailUrl: `${location.origin}${location.pathname.toLowerCase()}` });
      }
    }
  }
  const emptyAuthorQueue = /(?:you have no|there are no|no) (?:active )?(?:manuscripts|submissions)(?: to display| found| in this category| are available for you to view\b|\.)/iu.test(bodyText) && /author|your research|my submissions|manuscript/iu.test(bodyText);
  const hasStructured = tables.length > 0 || cards.length > 0 || emptyAuthorQueue;
  const loginLink = links.some((link) => /^(?:log in|login|sign in|sign in to your account)$/iu.test(link.text));
  const loginRequired = password || emailLogin || (!hasStructured && loginLink);
  return { url: location.href, tables, cards, links, loginRequired, challengeRequired, emptyAuthorQueue, incomplete, detailLayout };
}

const browserErrorCode = (error) => {
  const message = String(error?.message ?? "");
  if (/ProcessSingleton|SingletonLock|profile.*(?:in use|already running)|user data directory.*in use/iu.test(message)) return "profile_in_use";
  if (/navigation_blocked/iu.test(message)) return "navigation_blocked";
  if (/net::|timeout|timed out|ECONN|ENOTFOUND/iu.test(message)) return "network_unavailable";
  return "browser_unavailable";
};

export function createSubmissionReader({ runtimeDir, browserFactory, timeoutMs = 30000, maxPages = 6, idleMs = 15 * 60 * 1000 } = {}) {
  if (typeof runtimeDir !== "string" || !path.isAbsolute(runtimeDir) || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000 || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 12 || !Number.isInteger(idleMs) || idleMs < 1) throw new TypeError("Invalid submission reader configuration");
  const sessions = new Map();
  const busy = new Set();
  const errorResult = (targets, code, connectionState = "error") => ({ connectionState, observations: [], candidates: [], errors: targets.map(({ id }) => ({ id, code })), errorCode: code });
  const factory = browserFactory ?? (async ({ userDataDir, options }) => {
    if (process.platform === "linux" && !browserSocketPathFits(options.env.TMPDIR)) throw new Error("browser_scratch_path_too_long");
    return require("@playwright/test").chromium.launchPersistentContext(userDataDir, options);
  });

  const discardSession = async (providerId) => {
    const session = sessions.get(providerId);
    if (!session) return;
    sessions.delete(providerId);
    clearTimeout(session.idleTimer);
    try { await saveSessionCookies(session.context, session.providerInfo, session.cookieFile); }
    finally { await session.context.close(); }
  };
  const scheduleIdle = (providerId) => {
    const session = sessions.get(providerId);
    if (!session) return;
    clearTimeout(session.idleTimer);
    session.idleTimer = setTimeout(() => { if (!busy.has(providerId)) void discardSession(providerId).catch(() => undefined); }, idleMs);
    session.idleTimer.unref?.();
  };
  const ensureSession = async (provider, headed) => {
    const info = resolveProviderConfig(provider);
    if (!info) throw new TypeError("Unknown submission provider");
    const providerId = info.id;
    let session = sessions.get(providerId);
    if (session && headed && !session.headed) { await discardSession(providerId); session = undefined; }
    if (session) {
      session.providerInfo = info;
      clearTimeout(session.idleTimer);
      return session;
    }
    const base = await privateDirectory(path.join(runtimeDir, "submissions", providerId));
    const userDataDir = await privateDirectory(path.join(base, "browser-profile"));
    const artifactsDir = await privateDirectory(path.join(base, "browser-artifacts"));
    const downloadsPath = await privateDirectory(path.join(artifactsDir, "downloads"));
    const tracesDir = await privateDirectory(path.join(artifactsDir, "traces"));
    const scratchDir = await privateDirectory(path.join(runtimeDir, "submissions", "tmp", scratchProviderFolder(providerId)));
    const browserEnv = Object.fromEntries(["PATH", "HOME", "USER", "LOGNAME", "DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "XAUTHORITY", "LANG", "LC_ALL", "TZ", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy"].filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]));
    const options = { headless: !headed, acceptDownloads: false, artifactsDir, downloadsPath, tracesDir, serviceWorkers: "block", timeout: timeoutMs, env: { ...browserEnv, TMPDIR: scratchDir, TMP: scratchDir, TEMP: scratchDir } };
    const context = await factory({ provider: providerId, userDataDir, options });
    const cookieFile = path.join(base, "session-cookies.json");
    try { await restoreSessionCookies(context, info, cookieFile); }
    catch (error) { await context.close(); throw error; }
    session = { context, cookieFile, headed, providerInfo: info, idleTimer: null };
    sessions.set(providerId, session);
    context.on("close", () => { if (sessions.get(providerId) === session) { clearTimeout(session.idleTimer); sessions.delete(providerId); } });
    await context.route("**/*", async (route) => {
      const request = route.request();
      if (request.isNavigationRequest() && !isBrowserNavigationUrl(info, request.url())) { await route.abort().catch(() => undefined); return; }
      await route.continue().catch(() => undefined);
    });
    return session;
  };
  const getPage = async (session) => session.context.pages().find((page) => !page.isClosed()) ?? session.context.newPage();
  const navigate = async (provider, page, url) => {
    if (!isProviderUrl(provider, url)) throw new Error("navigation_blocked");
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    if (!isBrowserNavigationUrl(provider, page.url())) throw new Error("navigation_blocked");
  };
  const capture = async (provider, page, detail) => {
    if (!isProviderUrl(provider, page.url())) throw new Error("navigation_blocked");
    const snapshots = [];
    for (const frame of (detail ? [page.mainFrame()] : page.frames())) {
      if (!isProviderUrl(provider, frame.url())) continue;
      await frame.waitForFunction(readSurfaceReady, null, { timeout: Math.min(timeoutMs, 10000) }).catch(() => undefined);
      snapshots.push(await frame.evaluate(readRenderedSubmissionSnapshot));
    }
    return snapshots;
  };

  const crawlPages = async (provider, page, targets, entrypoint, detail = false) => {
    const info = resolveProviderConfig(provider);
    if (isAuthenticationUrl(info, page.url())) return { authRequired: true, snapshots: [], incomplete: false };
    const previous = page.url();
    const queue = isProviderUrl(info, previous) && !isSubmissionDetailUrl(info, originAndPath(previous)) ? previous : info.loginUrl;
    await navigate(info, page, entrypoint ?? queue);
    const snapshots = [];
    const visited = new Set();
    let incomplete = false;
    for (let index = 0; index < maxPages; index++) {
      if (isAuthenticationUrl(info, page.url())) return { authRequired: true, snapshots: [], incomplete: false };
      visited.add(page.url());
      const current = await capture(info, page, detail);
      await privateWrite(path.join(runtimeDir, "submissions", info.id, "last-read-diagnostics.json"), JSON.stringify({
        checkedAt: new Date().toISOString(), detail,
        frames: current.map((item) => ({ tables: item.tables?.length ?? 0, cards: item.cards?.length ?? 0, loginRequired: item.loginRequired === true, challengeRequired: item.challengeRequired === true, detailLayout: item.detailLayout ?? null })),
        matches: candidatesFromSnapshots(current).map((item) => ({
          titleLength: item.title.length, targetTitleLengths: targets.map((target) => target.title.length),
          exactTitle: targets.some((target) => normalizeTitle(item.title) === normalizeTitle(target.title)),
          dashSpacingTitle: targets.some((target) => normalizeTitle(item.title).replace(/\s*-\s*/gu, "-") === normalizeTitle(target.title).replace(/\s*-\s*/gu, "-")),
          alphanumericTitle: targets.some((target) => normalizeTitle(item.title).replace(/[^\p{L}\p{N}]/gu, "") === normalizeTitle(target.title).replace(/[^\p{L}\p{N}]/gu, "")),
          hasManuscriptId: !!item.manuscriptId, targetHasManuscriptId: targets.some((target) => !!target.manuscriptId),
        })),
      }) + "\n", { replace: true }).catch(() => undefined);
      if (current.some((item) => item.loginRequired || item.challengeRequired)) return { early: current, snapshots: current, incomplete: false };
      if (detail && originAndPath(page.url()).toLowerCase() !== originAndPath(entrypoint).toLowerCase()) return { redirected: true, snapshots: [], incomplete: false };
      snapshots.push(...current);
      const session = sessions.get(info.id);
      if (session) await saveSessionCookies(session.context, info, session.cookieFile);
      if (detail) break;
      const links = current.flatMap((item) => item.links ?? []);
      const structured = current.some((item) => item.tables?.length || item.cards?.length || item.emptyAuthorQueue);
      const nextUrl = selectReadOnlyLink(info, page.url(), links, { next: structured, visited })
        ?? (structured ? selectReadOnlyLink(info, page.url(), links, { next: false, visited }) : null);
      if (!nextUrl) break;
      if (index === maxPages - 1) { incomplete = true; break; }
      await navigate(info, page, nextUrl);
    }
    return { snapshots, incomplete };
  };

  const readQueue = async (provider, page, targets, entrypoint, detail = false) => {
    const info = resolveProviderConfig(provider);
    const crawl = await crawlPages(info, page, targets, entrypoint, detail);
    if (crawl.authRequired) return errorResult(targets, "login_required", "login_required");
    if (crawl.redirected) return errorResult(targets, "page_unrecognized");
    if (crawl.early) return parseSubmissionSnapshots(info, targets, crawl.early);
    return parseSubmissionSnapshots(info, targets, crawl.snapshots, { incomplete: crawl.incomplete, boundDetail: detail });
  };

  return {
    async openRemoteLogin() {
      const info = submissionProviders.bmmb;
      if (sessions.get(info.id)?.headed) await discardSession(info.id);
      const session = await ensureSession(info, false);
      try {
        const page = await getPage(session);
        await page.setViewportSize(remoteLoginViewport);
        if (!isAuthenticationUrl(info, page.url())) await navigate(info, page, info.loginUrl);
        return {
          page,
          allowed: (url) => isBrowserNavigationUrl(info, url),
          cookieChoice: () => page.locator("dialog[data-cc-banner][open]").isVisible(),
          close: async () => { await discardSession(info.id); },
        };
      } catch (error) {
        await discardSession(info.id).catch(() => undefined);
        throw error;
      }
    },
    async connect(provider, targets = []) {
      const info = resolveProviderConfig(provider);
      if (!info) throw new TypeError("Unknown submission provider");
      if (busy.has(info.id)) return errorResult([], "profile_in_use");
      busy.add(info.id);
      try {
        const entrypoints = await readTargetEntryPoints(runtimeDir, info, targets);
        const entrypoint = entrypoints.values().next().value;
        const session = await ensureSession(info, true);
        const page = await getPage(session);
        if (entrypoint && session.entrypoint !== entrypoint && !isAuthenticationUrl(info, page.url())) {
          await navigate(info, page, entrypoint);
          session.entrypoint = entrypoint;
        } else if (!isBrowserNavigationUrl(info, page.url())) await navigate(info, page, entrypoint ?? info.loginUrl);
        await page.bringToFront();
        // Opening a window is not proof of login or verified manuscript access.
        return errorResult([], "login_required", "login_required");
      } catch (error) { return errorResult([], browserErrorCode(error)); }
      finally { busy.delete(info.id); scheduleIdle(info.id); }
    },
    async discover(provider) {
      const info = resolveProviderConfig(provider);
      if (!info) throw new TypeError("Unknown submission provider");
      if (busy.has(info.id)) return errorResult([], "profile_in_use");
      busy.add(info.id);
      try {
        const session = await ensureSession(info, false);
        const page = await getPage(session);
        const crawl = await crawlPages(info, page, [], undefined, false);
        if (crawl.authRequired) return errorResult([], "login_required", "login_required");
        if (crawl.early) return discoverCandidatesFromSnapshots(info, crawl.early);
        return discoverCandidatesFromSnapshots(info, crawl.snapshots, { incomplete: crawl.incomplete });
      } catch (error) { return errorResult([], browserErrorCode(error)); }
      finally { busy.delete(info.id); scheduleIdle(info.id); }
    },
    async refresh(provider, targets = []) {
      const info = resolveProviderConfig(provider);
      if (!info) throw new TypeError("Unknown submission provider");
      if (busy.has(info.id)) return errorResult(targets, "profile_in_use");
      busy.add(info.id);
      try {
        const entrypoints = await readTargetEntryPoints(runtimeDir, info, targets);
        const session = await ensureSession(info, false);
        const page = await getPage(session);
        if (!entrypoints.size) return await readQueue(info, page, targets);
        const result = { connectionState: "connected", errorCode: null, observations: [], candidates: [], errors: [] };
        let connected = false;
        let errorCode;
        for (const target of targets) {
          const current = await readQueue(info, page, [target], entrypoints.get(target.id) ?? info.loginUrl, entrypoints.has(target.id));
          if (current.connectionState === "login_required") return errorResult(targets, current.errorCode, current.connectionState);
          connected ||= current.connectionState === "connected";
          errorCode ??= current.errorCode;
          result.observations.push(...current.observations);
          if (current.candidates?.length) result.candidates.push(...current.candidates);
          result.errors.push(...current.errors);
        }
        return connected ? result : errorResult(targets, errorCode ?? "page_unrecognized");
      } catch (error) { return errorResult(targets, browserErrorCode(error)); }
      finally { busy.delete(info.id); scheduleIdle(info.id); }
    },
    async close() { await Promise.all([...sessions.keys()].map(discardSession)); },
  };
}

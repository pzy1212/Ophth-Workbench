import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { browserSocketPathFits, createSubmissionReader, isAuthenticationUrl, isProviderUrl, readRenderedSubmissionSnapshot, scratchProviderFolder, selectReadOnlyLink } from "./reader.mjs";
import { parseSubmissionSnapshots } from "./parser.mjs";

const { JSDOM } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("jsdom");

const scratch = process.env.TMPDIR;
if (!scratch || !path.isAbsolute(scratch)) throw new Error("Explicit registered task TMPDIR required");
const syntheticTarget = { id: "synthetic-tracked", provider: "bmmb", title: "Synthetic mechanics submission", manuscriptId: null, firstAuthorConfirmed: true };
const tableSnapshot = { tables: [{ headers: ["Title", "Current status"], rows: [[syntheticTarget.title, "Under review"]] }], links: [] };
const syntheticDetailUrl = "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555";

async function bindDetail(runtimeDir, target = syntheticTarget, url = syntheticDetailUrl) {
  await mkdir(path.join(runtimeDir, "submissions"), { recursive: true, mode: 0o700 });
  await writeFile(path.join(runtimeDir, "submissions", "entrypoints.json"), JSON.stringify({ version: 1, bindings: [{ submissionId: target.id, provider: target.provider, title: target.title, manuscriptId: target.manuscriptId, url }] }), { mode: 0o600 });
}

function fakeBrowser({ snapshots, initialUrl = "about:blank", failGoto = null, redirectUrl = null } = {}) {
  const calls = { launches: [], visits: [], closes: 0, broughtToFront: 0, routes: [], readyWaits: 0 };
  const factory = async (input) => {
    calls.launches.push(input);
    let url = initialUrl;
    let closed = false;
    const events = {};
    const frame = { url: () => url, waitForFunction: async () => { calls.readyWaits++; }, evaluate: async () => snapshots?.[url] ?? tableSnapshot };
    const page = {
      url: () => url,
      isClosed: () => closed,
      goto: async (destination) => { if (failGoto) throw failGoto; calls.visits.push(destination); url = redirectUrl ?? destination; },
      bringToFront: async () => { calls.broughtToFront++; },
      mainFrame: () => frame,
      frames: () => [frame],
    };
    return {
      on: (event, handler) => { events[event] = handler; },
      route: async (_glob, handler) => { calls.routes.push(handler); },
      pages: () => [page],
      newPage: async () => page,
      cookies: async () => [],
      addCookies: async () => {},
      close: async () => { calls.closes++; closed = true; events.close?.(); },
    };
  };
  return { factory, calls };
}
async function fixture(options = {}) {
  const runtimeDir = await mkdtemp(path.join(scratch, "submission-reader-synthetic-"));
  const fake = fakeBrowser(options);
  const reader = createSubmissionReader({ runtimeDir, browserFactory: fake.factory, ...options });
  return { reader, runtimeDir, calls: fake.calls };
}

test("connect opens a visible dedicated login session and never asserts login succeeded", async () => {
  const { reader, calls } = await fixture();
  try {
    const result = await reader.connect("bmmb");
    assert.equal(result.connectionState, "login_required");
    assert.equal(calls.launches[0].options.headless, false);
    assert.deepEqual(calls.visits, ["https://link.springernature.com/home/"]);
    assert.equal(calls.broughtToFront, 1);
    assert.equal(result.observations.length, 0);
  } finally { await reader.close(); }
});

test("refresh reuses a headed login session instead of launching a second profile", async () => {
  const { reader, calls } = await fixture();
  try {
    await reader.connect("bmmb");
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(calls.launches.length, 1);
    assert.equal(calls.readyWaits, 1);
    assert.equal(result.observations[0].status, "under-review");
  } finally { await reader.close(); }
});

test("bound manuscript opens and refreshes its detail page even when the account overview is empty", async () => {
  const home = "https://link.springernature.com/home/";
  const { reader, calls, runtimeDir } = await fixture({ initialUrl: home, snapshots: {
    [home]: { emptyAuthorQueue: true, links: [] },
    [syntheticDetailUrl]: { ...tableSnapshot, links: [{ text: "Next", href: `${syntheticDetailUrl}?page=2` }] },
  } });
  await bindDetail(runtimeDir);
  try {
    assert.equal((await reader.connect("bmmb", [syntheticTarget])).connectionState, "login_required");
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(result.observations[0].status, "under-review");
    assert.deepEqual(calls.visits, [syntheticDetailUrl, syntheticDetailUrl]);
    assert.equal(calls.launches.length, 1);
  } finally { await reader.close(); }
});

test("detail URL alone never substitutes for matching the rendered manuscript identity", async () => {
  const { reader, runtimeDir } = await fixture({ snapshots: { [syntheticDetailUrl]: { cards: [{ fields: { Title: "Another synthetic manuscript", Status: "Accepted" } }] } } });
  await bindDetail(runtimeDir);
  try {
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.deepEqual(result.observations, []);
    assert.equal(result.errors[0].code, "manuscript_not_found");
  } finally { await reader.close(); }
});

test("a saved detail link reads the exact title even when Snapp omits the registered number", async () => {
  const target = { ...syntheticTarget, detailUrl: syntheticDetailUrl, manuscriptId: "SYN-NEW" };
  const wrongLink = syntheticDetailUrl.replace("11111111", "aaaaaaaa");
  const { reader, calls } = await fixture({ snapshots: {
    [wrongLink]: { cards: [], tables: [], links: [] },
    [syntheticDetailUrl]: snapshotDom(detailHtml({ status: "Your submission is in peer review" }), syntheticDetailUrl),
  } });
  try {
    const result = await reader.refresh("bmmb", [{ ...target, id: "synthetic-unavailable", detailUrl: wrongLink }, target]);
    assert.deepEqual(calls.visits, [wrongLink, syntheticDetailUrl]);
    assert.deepEqual(result.errors, [{ id: "synthetic-unavailable", code: "page_unrecognized" }]);
    assert.deepEqual(result.observations, [{ id: target.id, rawStatus: "Your submission is in peer review", status: "under-review", statusDate: "2026-09-28", manuscriptId: null, detailUrl: syntheticDetailUrl }]);
  } finally { await reader.close(); }
});

test("an explicit detail link that redirects to a different manuscript cannot record a status", async () => {
  const other = syntheticDetailUrl.replace("11111111", "aaaaaaaa");
  const { reader } = await fixture({ redirectUrl: other, snapshots: { [other]: tableSnapshot } });
  try {
    const result = await reader.refresh("bmmb", [{ ...syntheticTarget, detailUrl: syntheticDetailUrl }]);
    assert.equal(result.errorCode, "page_unrecognized");
    assert.deepEqual(result.observations, []);
  } finally { await reader.close(); }
});

test("changed manuscript identity refuses its old binding before opening a browser", async () => {
  const { reader, calls, runtimeDir } = await fixture();
  await bindDetail(runtimeDir);
  try {
    const result = await reader.refresh("bmmb", [{ ...syntheticTarget, title: "Changed synthetic manuscript" }]);
    assert.equal(result.errorCode, "navigation_blocked");
    assert.equal(calls.launches.length, 0);
  } finally { await reader.close(); }
});

test("bound detail redirects to authentication retain login-required state and do not record status", async () => {
  const { reader, runtimeDir } = await fixture({ redirectUrl: "https://orcid.org/signin" });
  await bindDetail(runtimeDir);
  try {
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(result.errorCode, "login_required");
    assert.deepEqual(result.observations, []);
  } finally { await reader.close(); }
});

test("background refresh is headless and explicit artifacts/profile paths survive close", async () => {
  const { reader, calls, runtimeDir } = await fixture();
  const result = await reader.refresh("bmmb", [syntheticTarget]);
  const { options, userDataDir } = calls.launches[0];
  assert.equal(result.observations.length, 1);
  assert.equal(options.headless, true);
  assert.equal(options.acceptDownloads, false);
  assert.ok(path.isAbsolute(options.artifactsDir));
  assert.ok(options.downloadsPath.startsWith(options.artifactsDir + path.sep));
  assert.equal(options.env.TMPDIR, options.env.TMP);
  assert.equal(options.env.TMPDIR, options.env.TEMP);
  assert.equal(options.env.TMPDIR, path.join(runtimeDir, "submissions", "tmp", "bmmb"));
  const retained = path.join(userDataDir, "synthetic-retention-check.txt");
  await writeFile(retained, "synthetic profile retained", { flag: "wx", mode: 0o600 });
  await reader.close();
  assert.equal(await readFile(retained, "utf8"), "synthetic profile retained");
});

test("deployed scratch path fits Chromium's real Linux SingletonSocket suffix for both built-in and long provider IDs", () => {
  const runtime = "/home/dev/.local/share/ophth-workbench";
  for (const provider of ["bmmb", "iovs", "em-survophthal", "portal-0123456789"]) {
    const scratch = path.join(runtime, "submissions", "tmp", scratchProviderFolder(provider));
    const socket = path.join(scratch, "org.chromium.Chromium.XXXXXX", "SingletonSocket");
    assert.ok(Buffer.byteLength(socket, "utf8") <= 107);
    assert.equal(browserSocketPathFits(scratch), true);
  }
  assert.equal(browserSocketPathFits(path.join(runtime, "submissions", "bmmb", "browser-scratch")), false);
  assert.equal(browserSocketPathFits("/" + "测".repeat(30)), false);
});

test("reader.discover scans Editorial Manager and ScholarOne queues and extracts candidates", async () => {
  const login = "https://www.editorialmanager.com/ophtha/";
  const queue = "https://www.editorialmanager.com/ophtha/author.aspx";
  const provider = { id: "em-ophtha", label: "Ophthalmology", platform: "editorial-manager", loginUrl: login };
  const { reader, calls } = await fixture({
    snapshots: {
      [login]: { links: [{ text: "Submissions Being Processed", href: queue }] },
      [queue]: { tables: [{ headers: ["Manuscript Number", "Title", "Current Status", "Status Date"], rows: [["OPHTHA-26-001", "Synthetic Ophthalmology paper", "Under Review", "24 Oct 2026"]] }], links: [] },
    },
  });
  try {
    const result = await reader.discover(provider);
    assert.deepEqual(calls.visits, [login, queue]);
    assert.equal(result.connectionState, "connected");
    assert.deepEqual(result.candidates, [{
      title: "Synthetic Ophthalmology paper",
      manuscriptId: "OPHTHA-26-001",
      journal: null,
      rawStatus: "Under Review",
      status: "under-review",
      statusDate: "2026-10-24",
      detailUrl: null,
    }]);
  } finally { await reader.close(); }
});

test("known rendered author navigation and bounded pagination are read without clicking actions", async () => {
  const home = "https://iovs.msubmit.net/";
  const author = "https://iovs.msubmit.net/cgi-bin/main.plex?form_type=author";
  const second = "https://iovs.msubmit.net/cgi-bin/main.plex?form_type=author&page=2";
  const { reader, calls } = await fixture({ snapshots: {
    [home]: { links: [{ text: "Submit a new manuscript", href: `${home}new-submission` }, { text: "Author", href: author }] },
    [author]: { tables: [{ headers: ["Title", "Status"], rows: [["Another synthetic paper", "Accepted"]] }], links: [{ text: "Next", href: second }] },
    [second]: tableSnapshot,
  } });
  try {
    const result = await reader.refresh("iovs", [{ ...syntheticTarget, provider: "iovs" }]);
    assert.deepEqual(calls.visits, [home, author, second]);
    assert.equal(result.observations.length, 1);
  } finally { await reader.close(); }
});

test("pagination limit produces incomplete-read error rather than an unverified match", async () => {
  const home = "https://link.springernature.com/home/";
  const { reader } = await fixture({ maxPages: 1, snapshots: { [home]: { ...tableSnapshot, links: [{ text: "Next", href: `${home}?page=2` }] } } });
  try {
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(result.observations.length, 0);
    assert.equal(result.errors[0].code, "page_unrecognized");
  } finally { await reader.close(); }
});

test("login and challenge pages are surfaced without retries or credential handling", async () => {
  for (const [field, code] of [["loginRequired", "login_required"], ["challengeRequired", "verification_required"]]) {
    const { reader, calls } = await fixture({ snapshots: { "https://link.springernature.com/home/": { [field]: true, links: [] } } });
    try {
      const result = await reader.refresh("bmmb", [syntheticTarget]);
      assert.equal(result.errorCode, code);
      assert.equal(result.connectionState, "login_required");
      assert.equal(calls.visits.length, 1);
    } finally { await reader.close(); }
  }
});

test("read-only link selection refuses foreign origins, new submissions and script actions", () => {
  const current = "https://link.springernature.com/home/";
  for (const href of ["https://evil.example/home/", "https://submission.springernature.com/new-submission/10237/3", "javascript:submitForm()", "https://link.springernature.com/home/?action=delete", "http://link.springernature.com/home/"]) {
    assert.equal(selectReadOnlyLink("bmmb", current, [{ text: "Your research", href }]), null);
  }
  assert.equal(selectReadOnlyLink("bmmb", current, [{ text: "Your research", href: "https://link.springernature.com/research/" }]), "https://link.springernature.com/research/");
  assert.equal(isProviderUrl("bmmb", "https://link.springernature.com.evil.example/"), false);
  assert.equal(isProviderUrl("iovs", "https://other.msubmit.net/"), false);
});

test("navigation route blocks unapproved destinations", async () => {
  const { reader, calls } = await fixture();
  try {
    await reader.connect("bmmb");
    let aborted = false;
    await calls.routes[0]({ request: () => ({ isNavigationRequest: () => true, url: () => "https://evil.example/" }), abort: async () => { aborted = true; }, continue: async () => assert.fail("Unexpected navigation") });
    assert.equal(aborted, true);
  } finally { await reader.close(); }
});

test("ORCID authentication is restricted to its exact HTTPS host", () => {
  const url = "https://orcid.org/oauth/authorize?client_id=synthetic&state=synthetic";
  assert.equal(isAuthenticationUrl("bmmb", url), true);
  assert.equal(isAuthenticationUrl("iovs", url), true);
  assert.equal(isProviderUrl("bmmb", url), false);
  assert.equal(selectReadOnlyLink("bmmb", url, [{ text: "Your research", href: url }]), null);
  for (const invalid of ["http://orcid.org/signin", "https://orcid.org:444/signin", "https://orcid.org.evil.example/signin", "https://evil.orcid.org/signin", "https://user:pass@orcid.org/signin", "https://orcid.org@evil.example/signin", "javascript:void(0)"]) {
    assert.equal(isAuthenticationUrl("bmmb", invalid), false);
  }
});

test("BMMB route permits ORCID login and Springer callback without widening manuscript navigation", async () => {
  const { reader, calls } = await fixture();
  try {
    await reader.connect("bmmb");
    for (const url of ["https://orcid.org/oauth/authorize?state=synthetic", "https://orcid.org/signin", "https://idp-external-authenticator.springernature.com/orcid/post-auth?code=synthetic"]) {
      let continued = false;
      await calls.routes[0]({ request: () => ({ isNavigationRequest: () => true, url: () => url }), abort: async () => assert.fail("Login navigation blocked"), continue: async () => { continued = true; } });
      assert.equal(continued, true);
    }
  } finally { await reader.close(); }
});

test("connect and refresh preserve an in-progress ORCID login without reading the identity page", async () => {
  const { reader, calls } = await fixture({ initialUrl: "https://orcid.org/signin" });
  try {
    assert.equal((await reader.connect("bmmb")).connectionState, "login_required");
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(result.connectionState, "login_required");
    assert.equal(result.observations.length, 0);
    assert.deepEqual(calls.visits, []);
    assert.equal(calls.readyWaits, 0);
  } finally { await reader.close(); }
});

test("refresh redirect to ORCID reports login required without parsing the identity page", async () => {
  const { reader, calls } = await fixture({ redirectUrl: "https://orcid.org/oauth/authorize?state=synthetic" });
  try {
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(result.errorCode, "login_required");
    assert.equal(result.observations.length, 0);
    assert.equal(calls.visits.length, 1);
    assert.equal(calls.readyWaits, 0);
  } finally { await reader.close(); }
});

test("network errors disclose only stable codes, not private URLs or browser error text", async () => {
  const { reader } = await fixture({ failGoto: new Error("net::ERR_TIMED_OUT private-token-synthetic") });
  try {
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(result.errorCode, "network_unavailable");
    assert.ok(!JSON.stringify(result).includes("private-token-synthetic"));
  } finally { await reader.close(); }
});

test("idle browser context closes while dedicated profile files remain", async () => {
  const { reader, calls } = await fixture({ idleMs: 10 });
  await reader.connect("bmmb");
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls.closes, 1);
  await reader.close();
});

function snapshotDom(html, url = "https://link.springernature.com/home/") {
  const dom = new JSDOM(html, { url, runScripts: "outside-only" });
  // jsdom has no layout engine; provide synthetic visibility and innerText.
  dom.window.HTMLElement.prototype.getClientRects = () => [{ width: 100, height: 30 }];
  Object.defineProperty(dom.window.HTMLElement.prototype, "innerText", { get() { return this.textContent; } });
  const result = dom.window.eval(`(${readRenderedSubmissionSnapshot.toString()})()`);
  dom.window.close();
  return result;
}

test("observed Springer email-first login surface is identified without password inputs", () => {
  const result = snapshotDom('<title>Springer Nature account - log in or register</title><h1>Log in, or register a new account, to track your submissions and check your impact</h1><form id="form-email-submit"><label>Email address <input type="email" name="email"></label><button>Continue</button></form>');
  assert.equal(result.loginRequired, true);
  assert.equal(result.tables.length, 0);
});

test("Springer account with no visible submissions is connected but cannot provide a manuscript status", async () => {
  const snapshot = snapshotDom('<title>Your research</title><h1>Welcome back, Synthetic Author</h1><h2>Your research</h2><p>No active submissions are available for you to view</p> <p>Only submitting or corresponding authors can view the status of a manuscript.</p>');
  assert.equal(snapshot.emptyAuthorQueue, true);
  assert.equal(snapshot.loginRequired, false);
  const { reader } = await fixture({ snapshots: { "https://link.springernature.com/home/": snapshot } });
  try {
    const result = await reader.refresh("bmmb", [syntheticTarget]);
    assert.equal(result.connectionState, "connected");
    assert.equal(result.errorCode, null);
    assert.deepEqual(result.observations, []);
    assert.deepEqual(result.errors, [{ id: syntheticTarget.id, code: "manuscript_not_found" }]);
  } finally { await reader.close(); }
});

test("Springer access guidance alone is not evidence of an empty queue or a successful login", () => {
  const guidance = '<h2>Your research</h2><p>Only submitting or corresponding authors can view the status of a manuscript.</p>';
  const unknown = snapshotDom(guidance);
  assert.equal(unknown.emptyAuthorQueue, false);
  assert.equal(parseSubmissionSnapshots("bmmb", [syntheticTarget], [unknown]).errorCode, "page_unrecognized");
  const login = snapshotDom(guidance + '<p>No active submissions are available for you to view</p><input type="password">');
  assert.equal(parseSubmissionSnapshots("bmmb", [syntheticTarget], [login]).errorCode, "login_required");
});

test("synthetic rendered IOVS table is captured using semantic header columns", () => {
  const result = snapshotDom('<table><tr><th>Manuscript #</th><th>Title</th><th>Status</th></tr><tr><td>IOVS-SYNTHETIC-001</td><td>Synthetic mechanics submission</td><td>Under Review</td></tr></table>', "https://iovs.msubmit.net/");
  assert.equal(result.loginRequired, false);
  assert.deepEqual(Array.from(result.tables[0].headers), ["Manuscript #", "Title", "Status"]);
  assert.equal(result.tables[0].rows[0][2], "Under Review");
});

function detailHtml({ title = syntheticTarget.title, status = "You have an editor assessing your submission", date = "28 September 2026", duplicate = false } = {}) {
  return `<h1>${title}</h1>\n<div>\n<span>CURRENT STATUS</span>\n${date === null ? "" : `<span>Last update: ${date}</span>\n`}<h2>${status}</h2>\n<p>Your submission has passed the technical checks and is with the editor who may look for peer reviewers.</p>\n</div>\n<aside>\n<h2>Progress so far</h2>\n<p>Submission received</p>\n<p>Technical check</p>\n<p>Editorial assignment</p>\n<p>With editor</p>\n<h2>Your submission</h2>\n<p>Title</p>\n<p>${title}</p>\n</aside>${duplicate ? '\n<section>\nCURRENT STATUS\nYou have another status\n</section>' : ''}`;
}

test("Snapp peer-review card overrides the stale with-editor progress entry", () => {
  const rawStatus = "Your submission is in peer review";
  const snapshot = snapshotDom(detailHtml({ status: rawStatus, date: "20 October 2026" }), syntheticDetailUrl);
  const parsed = parseSubmissionSnapshots("bmmb", [syntheticTarget], [snapshot]);
  assert.equal(parsed.connectionState, "connected");
  assert.equal(parsed.observations.length, 1);
  assert.equal(parsed.observations[0].rawStatus, rawStatus);
  assert.equal(parsed.observations[0].status, "under-review");
  assert.equal(parsed.observations[0].statusDate, "2026-10-20");
});

test("Snapp detail card extracts the current status and website date without promoting history or explanatory text", () => {
  const snapshot = snapshotDom(`<article data-testid="submission-details">\n${detailHtml()}\n<table><tr><th>Title</th><th>Status</th></tr><tr><td>${syntheticTarget.title}</td><td>Submitted</td></tr></table>\n</article>`, syntheticDetailUrl);
  const parsed = parseSubmissionSnapshots("bmmb", [syntheticTarget], [snapshot]);
  assert.equal(parsed.connectionState, "connected");
  assert.equal(parsed.observations.length, 1);
  assert.equal(parsed.observations[0].rawStatus, "You have an editor assessing your submission");
  assert.equal(parsed.observations[0].status, "with-editor");
  assert.equal(parsed.observations[0].statusDate, "2026-09-28");
});

test("Snapp details do not invent a date or classify an unfamiliar status sentence", () => {
  const parsed = parseSubmissionSnapshots("bmmb", [syntheticTarget], [snapshotDom(detailHtml({ status: "Your submission is in a new workflow stage", date: null }), syntheticDetailUrl)]);
  assert.equal(parsed.observations[0].status, "unknown");
  assert.equal(parsed.observations[0].statusDate, null);
});

test("Snapp URL-only detail reads the publisher's current technical-check wording", () => {
  const target = { ...syntheticTarget, title: "Synthetic URL-only placeholder", autoFillIdentity: true };
  for (const rawStatus of ["We've received your submission and are now running technical checks", "We’ve received your submission and are now running technical checks", "We have received your submission and are now running technical checks"]) {
    const markup = detailHtml({ status: rawStatus, date: "28 September 2026" }).replace(`<h2>${rawStatus}</h2>`, `<h1>${rawStatus}</h1>`);
    const snapshot = snapshotDom(markup, syntheticDetailUrl);
    const parsed = parseSubmissionSnapshots("bmmb", [target], [snapshot], { boundDetail: true });
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.observations[0].rawStatus, rawStatus);
    assert.equal(parsed.observations[0].status, "technical-check");
    assert.equal(parsed.observations[0].statusDate, "2026-09-28");
    assert.equal(parsed.observations[0].title, syntheticTarget.title);
  }
  const future = snapshotDom(detailHtml({ status: "We've received your submission and may run technical checks later" }), syntheticDetailUrl);
  assert.deepEqual(parseSubmissionSnapshots("bmmb", [target], [future], { boundDetail: true }).observations, []);
});

test("Snapp card requires a unique current status and an exact full title on a detail route", () => {
  for (const [html, url] of [[detailHtml({ duplicate: true }), syntheticDetailUrl], [detailHtml({ title: "Synthetic truncated…" }), syntheticDetailUrl], [detailHtml(), "https://link.springernature.com/home/"], [detailHtml().replace('CURRENT STATUS', 'Progress so far'), syntheticDetailUrl]]) {
    assert.equal(parseSubmissionSnapshots("bmmb", [syntheticTarget], [snapshotDom(html, url)]).observations.length, 0);
  }
  const mismatch = parseSubmissionSnapshots("bmmb", [syntheticTarget], [snapshotDom(detailHtml({ title: "Another synthetic manuscript" }), syntheticDetailUrl)]);
  assert.equal(mismatch.observations.length, 0);
  assert.equal(mismatch.errors[0].code, "manuscript_not_found");
});

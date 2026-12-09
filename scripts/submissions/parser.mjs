import { BUILTIN_PROVIDERS, canonicalJournalName, isSnappDetailUrl } from "./catalog.mjs";

const clean = (value, limit = 1000) => typeof value === "string" ? value.normalize("NFKC").replace(/\s+/gu, " ").trim().slice(0, limit) : "";
const key = (value) => clean(value).toLowerCase().replace(/[:：]$/u, "").trim();
export const normalizeTitle = (value) => clean(value).toLowerCase().replace(/[’‘]/gu, "'").replace(/[–—−]/gu, "-").replace(/\s*-\s*/gu, "-");
export const normalizeManuscriptId = (value) => clean(value, 160).toUpperCase().replace(/\s+/gu, "");

/** Keep only an unambiguous calendar date; do not guess numeric day/month order. */
export function normalizeStatusDate(input) {
  const value = clean(input, 160);
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  let year; let month; let day;
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2}))?$/u);
  const dmy = value.match(/^(\d{1,2})[ -]+([A-Za-z]+)[ ,\-]+(\d{4})$/u);
  const mdy = value.match(/^([A-Za-z]+)[ -]+(\d{1,2}),?\s+(\d{4})$/u);
  const chinese = value.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/u);
  if (iso || chinese) [, year, month, day] = iso ?? chinese;
  else if (dmy || mdy) {
    year = (dmy ?? mdy)[3];
    day = dmy ? dmy[1] : mdy[2];
    const name = (dmy ? dmy[2] : mdy[1]).toLowerCase();
    const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
    const index = monthNames.findIndex((full, i) => name === full || name === months[i] || (i === 8 && name === "sept"));
    if (index < 0) return null;
    month = index + 1;
  } else return null;
  year = Number(year); month = Number(month); day = Number(day);
  if (year < 1900 || year > 2200) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const fieldNames = {
  title: /^(?:(?:manuscript|article|submission|paper) )?title$/u,
  manuscriptId: /^(?:(?:manuscript|article|submission|paper) (?:id|number|no\.?|reference|#)|reference(?: number)?|id|manuscript)$/u,
  rawStatus: /^(?:(?:manuscript|article|submission|current|paper) )?status$/u,
  statusDate: /^(?:status date|current status date|last updated|last update|updated|date updated|status updated|status changed|status change date)$/u,
  journal: /^(?:journal|journal name|publication)$/u,
};

function cleanStatusCell(raw) {
  if (typeof raw !== "string") return "";
  // ScholarOne status cells often prepend "ADM: Name" / "AE: Name" / "EIC: Name" lines above the status.
  const lines = raw.split(/\n/u).map((line) => line.replace(/\s+/gu, " ").trim()).filter(Boolean);
  const meaningful = lines.filter((line) => !/^(?:ADM|AE|EIC|EE|SE)\s*:/iu.test(line));
  return clean(meaningful[0] ?? lines[0] ?? raw, 500);
}

/** Normalize a fixed subject prefix, then match the entire status phrase. */
export function normalizeSubmissionStatus(rawStatus) {
  // The source is a labelled status field, not page prose. Removing only this
  // explicit subject keeps negations and compound/ambiguous statements unknown.
  const value = key(rawStatus).replace(/[’‘]/gu, "'").replace(/^your (?:submission|manuscript) is /u, "");
  const phrases = {
    submitted: [
      "submitted", "manuscript submitted", "submitted to journal", "submission received",
      "submission complete", "received", "new submission",
    ],
    "technical-check": [
      "technical check", "initial technical check", "in technical check", "submission checks",
      "quality check", "initial checks", "initial quality check", "awaiting admin processing",
      "awaiting admin checklist", "initial assessment", "undergoing initial checking",
      "with journal administrator", "editorial office check", "pending technical check",
      "we've received your submission and are now running technical checks",
      "we have received your submission and are now running technical checks",
    ],
    "with-editor": [
      "with editor", "editor assigned", "editor assignment", "editorial assessment",
      "editor invited", "awaiting editor assignment", "awaiting ae assignment",
      "awaiting eic assignment", "editor evaluation", "you have an editor assessing your submission",
      "with handling editor", "with associate editor", "with section editor",
      "under editorial consideration", "awaiting editorial office processing",
    ],
    "reviewer-invited": [
      "reviewer invited", "reviewers invited", "reviewer(s) invited", "reviewer selection",
      "awaiting reviewer selection", "awaiting reviewer invitation", "awaiting referee selection",
      "awaiting reviewer assignment", "inviting reviewers", "reviewer accepted", "reviewers accepted",
    ],
    "under-review": [
      "under review", "in review", "peer review", "in peer review", "under peer review",
      "peer review in progress", "review in progress", "reviews in progress",
      "awaiting reviewer scores", "awaiting reviewer reports", "awaiting referee reports",
      "reviewers assigned", "under consideration",
    ],
    "reviews-received": [
      "reviews received", "required reviews completed", "reviews completed",
      "all reviews received", "all reviewer reports received", "referee reports received",
      "review complete",
    ],
    "decision-pending": [
      "decision pending", "pending decision", "decision in process", "decision in progress",
      "awaiting decision", "awaiting editor decision", "awaiting final decision",
      "awaiting eic decision", "awaiting ae decision", "awaiting editor-in-chief decision",
      "awaiting recommendation", "awaiting ae recommendation",
    ],
    "revision-requested": [
      "revision required", "revision requested", "revisions required",
      "major revision", "minor revision", "major revision required", "minor revision required",
      "major revisions required", "minor revisions required", "revise",
      "awaiting revision", "awaiting author revision", "revise and resubmit",
      "sent back to author", "pending revision",
    ],
    "revision-submitted": [
      "revision submitted", "revised manuscript submitted", "revised manuscript received",
      "revised submission received", "revisions being processed", "revision received",
      "revised version submitted",
    ],
    accepted: [
      "accepted", "manuscript accepted", "accepted for publication", "accept",
      "accept for publication", "completed - accept", "accepted in principle",
    ],
    rejected: [
      "rejected", "manuscript rejected", "reject", "declined", "reject and resubmit",
      "completed - reject", "rejected without review", "desk rejected",
    ],
    withdrawn: ["withdrawn", "manuscript withdrawn", "submission withdrawn"],
    published: ["published", "article published", "published online", "online publication"],
  };
  return Object.entries(phrases).find(([, values]) => values.includes(value))?.[0] ?? "unknown";
}

function fromFields(fields, detailUrl = null) {
  const result = {
    title: "",
    manuscriptId: "",
    rawStatus: "",
    statusDate: null,
    journal: "",
    detailUrl: isSnappDetailUrl(detailUrl) ? detailUrl : null,
  };
  for (const [label, value] of Object.entries(fields ?? {})) {
    for (const [field, pattern] of Object.entries(fieldNames)) {
      if (!pattern.test(key(label))) continue;
      if (field === "rawStatus") result[field] = cleanStatusCell(value);
      else result[field] = clean(value, field === "title" ? 1000 : 160) || (field === "statusDate" ? null : "");
    }
  }
  return result;
}

/** Parse only semantic fields extracted from rendered DOM; never infer status from page prose. */
export function candidatesFromSnapshots(snapshots) {
  const result = [];
  for (const snapshot of snapshots) {
    for (const table of snapshot.tables ?? []) {
      const links = table.rowLinks ?? [];
      for (let rowIndex = 0; rowIndex < (table.rows ?? []).length; rowIndex++) {
        const cells = table.rows[rowIndex];
        if (cells.length !== table.headers.length) continue;
        const fields = Object.fromEntries(table.headers.map((label, index) => [label, cells[index]]));
        result.push(fromFields(fields, links[rowIndex] ?? null));
      }
    }
    for (const card of snapshot.cards ?? []) result.push(fromFields(card.fields, card.detailUrl ?? null));
  }
  // The same rendered item may be discovered both as a card and as table data.
  return [...new Map(result.filter((item) => item.title || item.manuscriptId).map((item) => [JSON.stringify(item), item])).values()];
}

function journalMatchesTarget(itemJournal, targetJournal, providerId, autoFillIdentity) {
  if (!itemJournal) return true;
  if (autoFillIdentity) return true;
  const expected = canonicalJournalName(targetJournal) ?? (providerId === "bmmb" ? "BMMB" : null);
  if (!expected || expected === "Springer Nature") return true;
  const observed = canonicalJournalName(itemJournal);
  return observed?.toLowerCase() === expected.toLowerCase();
}

export function discoverCandidatesFromSnapshots(provider, snapshots, { incomplete = false } = {}) {
  const fail = (code, connectionState) => ({ candidates: [], connectionState, errorCode: code });
  if (snapshots.some((page) => page.challengeRequired)) return fail("verification_required", "login_required");
  if (snapshots.some((page) => page.loginRequired)) return fail("login_required", "login_required");
  if (incomplete || snapshots.some((page) => page.incomplete)) return fail("page_unrecognized", "error");
  const raw = candidatesFromSnapshots(snapshots);
  const structured = raw.some((item) => item.rawStatus || item.title) || snapshots.some((page) => page.emptyAuthorQueue === true);
  if (!structured) return fail("page_unrecognized", "error");
  const deduped = new Map();
  for (const item of raw) {
    if (!item.title && !item.manuscriptId) continue;
    const identityKey = item.detailUrl
      ? `url:${item.detailUrl}`
      : item.manuscriptId
        ? `id:${normalizeManuscriptId(item.manuscriptId)}`
        : `title:${normalizeTitle(item.title)}`;
    if (deduped.has(identityKey)) continue;
    deduped.set(identityKey, {
      title: item.title || item.manuscriptId,
      manuscriptId: item.manuscriptId || null,
      journal: canonicalJournalName(item.journal),
      rawStatus: item.rawStatus || null,
      status: item.rawStatus ? normalizeSubmissionStatus(item.rawStatus) : "unknown",
      statusDate: normalizeStatusDate(item.statusDate),
      detailUrl: item.detailUrl ?? null,
    });
    if (deduped.size >= 100) break;
  }
  return { candidates: [...deduped.values()], connectionState: "connected", errorCode: null };
}

export function parseSubmissionSnapshots(provider, targets, snapshots, { incomplete = false, boundDetail = false } = {}) {
  const providerId = typeof provider === "string" ? provider : provider?.id;
  const platform = typeof provider === "string" ? BUILTIN_PROVIDERS[provider]?.platform : provider?.platform;
  const observations = [];
  const errors = [];
  const failAll = (code, connectionState) => ({ observations, errors: targets.map(({ id }) => ({ id, code })), connectionState, errorCode: code, candidates: [] });
  if (snapshots.some((page) => page.challengeRequired)) return failAll("verification_required", "login_required");
  if (snapshots.some((page) => page.loginRequired)) return failAll("login_required", "login_required");
  if (incomplete || snapshots.some((page) => page.incomplete)) return failAll("page_unrecognized", "error");
  const allCandidates = candidatesFromSnapshots(snapshots);
  const structured = allCandidates.some((item) => item.rawStatus) || snapshots.some((page) => page.emptyAuthorQueue === true);
  for (const target of targets) {
    if (target.provider !== providerId) { errors.push({ id: target.id, code: "invalid_submission" }); continue; }
    const candidates = allCandidates.filter((item) => journalMatchesTarget(item.journal, target.journalName, providerId, target.autoFillIdentity === true));
    const manuscriptId = normalizeManuscriptId(target.manuscriptId);
    const title = normalizeTitle(target.title);
    let matches;
    if (boundDetail && target.autoFillIdentity === true) {
      // Explicit Snapp detail page for a newly added URL-only target: adopt the page's unique rendered manuscript.
      matches = candidates.filter((item) => item.title && item.rawStatus);
    } else {
      matches = candidates.filter((item) => {
        const titleMatches = title && normalizeTitle(item.title) === title;
        if (boundDetail) return titleMatches && (!manuscriptId || !item.manuscriptId || normalizeManuscriptId(item.manuscriptId) === manuscriptId);
        return manuscriptId ? normalizeManuscriptId(item.manuscriptId) === manuscriptId : titleMatches;
      });
    }
    if (!matches.length) { errors.push({ id: target.id, code: structured ? "manuscript_not_found" : "page_unrecognized" }); continue; }
    if (matches.length !== 1) { errors.push({ id: target.id, code: "ambiguous_match" }); continue; }
    const match = matches[0];
    if (!match.rawStatus) { errors.push({ id: target.id, code: "page_unrecognized" }); continue; }
    observations.push({
      id: target.id,
      rawStatus: match.rawStatus,
      status: normalizeSubmissionStatus(match.rawStatus),
      statusDate: normalizeStatusDate(match.statusDate),
      manuscriptId: match.manuscriptId || null,
      ...(match.title && target.autoFillIdentity === true ? { title: match.title } : {}),
      ...(match.journal ? { journal: canonicalJournalName(match.journal) } : {}),
      ...(platform === "snapp" && match.detailUrl ? { detailUrl: match.detailUrl } : {}),
    });
  }
  const discovered = boundDetail ? [] : discoverCandidatesFromSnapshots(provider, snapshots).candidates;
  return { observations, errors, connectionState: structured ? "connected" : "error", errorCode: structured ? null : "page_unrecognized", candidates: discovered };
}

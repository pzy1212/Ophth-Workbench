import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalJournalName,
  cleanSnappDetailUrl,
  findJournalPreset,
  isSafePortalUrl,
  JOURNAL_PRESETS,
  parseSmartSubmissionInput,
  resolvePortalFromUrl,
} from "./catalog.mjs";

const snappUrl = "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555";

test("journal catalog offers broad ophthalmology and publisher presets beyond BMMB and IOVS", () => {
  assert.ok(JOURNAL_PRESETS.length >= 25);
  assert.equal(findJournalPreset("Biomechanics and Modeling in Mechanobiology")?.name, "BMMB");
  assert.equal(findJournalPreset("Ophthalmology")?.providerId, "em-ophtha");
  assert.equal(findJournalPreset("British Journal of Ophthalmology")?.providerId, "s1-bjo");
  assert.equal(findJournalPreset("BMC Ophthalmology")?.providerId, "bmmb");
  assert.equal(canonicalJournalName("Investigative Ophthalmology & Visual Science"), "IOVS");
  assert.equal(canonicalJournalName("Custom Ophthalmology Journal"), "Custom Ophthalmology Journal");
});

test("portal URL validation blocks SSRF, credentials, non-HTTPS and unsafe mutating paths", () => {
  assert.equal(isSafePortalUrl("https://www.editorialmanager.com/ophtha/"), true);
  assert.equal(isSafePortalUrl("https://mc.manuscriptcentral.com/bjo"), true);
  for (const bad of [
    "http://www.editorialmanager.com/ophtha/",
    "https://localhost/ophtha/",
    "https://127.0.0.1/ophtha/",
    "https://192.168.1.5/portal/",
    "https://[::1]/portal/",
    "https://internal.local/portal/",
    "https://user:pass@editorialmanager.com/ophtha/",
    "https://www.editorialmanager.com:8443/ophtha/",
    "https://submission.springernature.com/new-submission/10237/3",
    "https://iovs.msubmit.net/?action=withdraw",
  ]) {
    assert.equal(isSafePortalUrl(bad), false, `expected unsafe URL to fail: ${bad}`);
  }
});

test("Snapp detail URL cleaner strips query strings and hashes without accepting unrelated hosts", () => {
  assert.equal(cleanSnappDetailUrl(`${snappUrl}?utm_source=email#status`), snappUrl);
  assert.equal(
    cleanSnappDetailUrl("https://submission.nature.com/submission-details/AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE?tab=1"),
    "https://submission.nature.com/submission-details/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  );
  assert.equal(cleanSnappDetailUrl("https://evil.example/submission-details/11111111-2222-4333-8444-555555555555"), null);
});

test("resolvePortalFromUrl detects major academic platforms and supports arbitrary HTTPS portals", () => {
  assert.deepEqual(resolvePortalFromUrl(`${snappUrl}?ref=mail`), {
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    detailUrl: snappUrl,
    journalName: null,
  });
  assert.equal(resolvePortalFromUrl("https://www.editorialmanager.com/ophtha/default2.aspx")?.providerId, "em-ophtha");
  assert.deepEqual(resolvePortalFromUrl("https://www.editorialmanager.com/myeye/default2.aspx", "My Eye Journal"), {
    providerId: "em-myeye",
    providerLabel: "My Eye Journal",
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/myeye/",
    detailUrl: null,
    journalName: "My Eye Journal",
  });
  assert.equal(resolvePortalFromUrl("https://mc.manuscriptcentral.com/bjo")?.providerId, "s1-bjo");
  assert.equal(resolvePortalFromUrl("https://tvst.msubmit.net/cgi-bin/main.plex")?.providerId, "tvst");
  const custom = resolvePortalFromUrl("https://portal.ophth-society.org/author/", "Ophth Society");
  assert.equal(custom?.platform, "generic");
  assert.equal(custom?.providerLabel, "Ophth Society");
  assert.match(custom?.providerId ?? "", /^portal-[a-f0-9]{10}$/u);
});

test("parseSmartSubmissionInput extracts fields from Snapp links, confirmation emails and portal text", () => {
  const fromLink = parseSmartSubmissionInput(`Track here: ${snappUrl}?token=abc`);
  assert.equal(fromLink.detailUrl, snappUrl);
  assert.equal(fromLink.portal?.providerId, "bmmb");

  const email = [
    "Dear Author,",
    'Thank you for submitting your manuscript "Synthetic Corneal OCT Biomechanics" to Ophthalmology.',
    "Manuscript Number: OPHTHA-D-26-00412",
    "Track your status at https://www.editorialmanager.com/ophtha/default2.aspx",
  ].join("\n");
  const fromEmail = parseSmartSubmissionInput(email);
  assert.equal(fromEmail.journalName, "Ophthalmology");
  assert.equal(fromEmail.manuscriptId, "OPHTHA-D-26-00412");
  assert.equal(fromEmail.title, "Synthetic Corneal OCT Biomechanics");
  assert.equal(fromEmail.portal?.providerId, "em-ophtha");

  const bmc = parseSmartSubmissionInput([
    "Journal: BMC Ophthalmology",
    "Manuscript Title: Synthetic Keratoconus Biomechanics Cohort",
    "Submission ID: BMCO-D-26-00987",
    `Link: ${snappUrl}?utm_medium=email`,
  ].join("\n"));
  assert.equal(bmc.journalName, "BMC Ophthalmology");
  assert.equal(bmc.title, "Synthetic Keratoconus Biomechanics Cohort");
  assert.equal(bmc.manuscriptId, "BMCO-D-26-00987");
  assert.equal(bmc.detailUrl, snappUrl);
  assert.equal(bmc.portal?.providerId, "bmmb");
});

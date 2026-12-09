export const SUBMISSION_PLATFORMS = Object.freeze([
  "snapp",
  "ejp",
  "editorial-manager",
  "scholarone",
  "wiley",
  "mdpi",
  "frontiers",
  "nature-mts",
  "generic",
]);

export const PLATFORM_LABELS = Object.freeze({
  snapp: "Springer Nature",
  ejp: "eJournalPress",
  "editorial-manager": "Editorial Manager",
  scholarone: "ScholarOne",
  wiley: "Wiley Research Exchange",
  mdpi: "MDPI SuSy",
  frontiers: "Frontiers",
  "nature-mts": "Nature Portfolio",
  generic: "期刊投稿系统",
});

export const JOURNAL_PRESETS = Object.freeze([
  // Springer Nature (Snapp) — share the existing "bmmb" account session seamlessly
  {
    id: "bmmb",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "BMMB",
    fullName: "Biomechanics and Modeling in Mechanobiology",
    aliases: ["bmmb", "biomechanics and modeling in mechanobiology"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "生物力学 / Springer Nature",
    featured: true,
  },
  {
    id: "bmc-ophthalmology",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "BMC Ophthalmology",
    fullName: "BMC Ophthalmology",
    aliases: ["bmc ophthalmology", "bmc ophthalmol", "bmco"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "眼科 / Springer Nature",
    featured: true,
  },
  {
    id: "graefes",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "Graefe's Archive",
    fullName: "Graefe's Archive for Clinical and Experimental Ophthalmology",
    aliases: ["graefe's archive", "graefes archive", "graefe's archive for clinical and experimental ophthalmology", "graefe"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "眼科 / Springer Nature",
    featured: true,
  },
  {
    id: "int-ophthalmol",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "International Ophthalmology",
    fullName: "International Ophthalmology",
    aliases: ["international ophthalmology", "int ophthalmol"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "眼科 / Springer Nature",
    featured: false,
  },
  {
    id: "scientific-reports",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "Scientific Reports",
    fullName: "Scientific Reports",
    aliases: ["scientific reports", "sci rep"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "综合 / Springer Nature",
    featured: false,
  },
  {
    id: "nature-communications",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "Nature Communications",
    fullName: "Nature Communications",
    aliases: ["nature communications", "nat commun"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "综合 / Springer Nature",
    featured: false,
  },
  {
    id: "npj-digital-medicine",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "npj Digital Medicine",
    fullName: "npj Digital Medicine",
    aliases: ["npj digital medicine", "npj digit med"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "医工交叉 / Springer Nature",
    featured: false,
  },
  {
    id: "springer-nature-other",
    providerId: "bmmb",
    providerLabel: "Springer Nature",
    name: "Springer Nature",
    fullName: "Springer Nature（旗下任意 Snapp 期刊）",
    aliases: ["springer nature", "snapp", "springer", "bmc"],
    platform: "snapp",
    loginUrl: "https://link.springernature.com/home/",
    category: "平台 / Springer Nature",
    featured: false,
  },
  // ARVO / eJournalPress
  {
    id: "iovs",
    providerId: "iovs",
    providerLabel: "IOVS",
    name: "IOVS",
    fullName: "Investigative Ophthalmology & Visual Science",
    aliases: ["iovs", "investigative ophthalmology & visual science", "investigative ophthalmology and visual science"],
    platform: "ejp",
    loginUrl: "https://iovs.msubmit.net/",
    category: "眼科 / ARVO",
    featured: true,
  },
  {
    id: "tvst",
    providerId: "tvst",
    providerLabel: "TVST",
    name: "TVST",
    fullName: "Translational Vision Science & Technology",
    aliases: ["tvst", "translational vision science & technology", "translational vision science and technology"],
    platform: "ejp",
    loginUrl: "https://tvst.msubmit.net/",
    category: "眼科 / ARVO",
    featured: true,
  },
  {
    id: "jov",
    providerId: "jov",
    providerLabel: "JOV",
    name: "JOV",
    fullName: "Journal of Vision",
    aliases: ["jov", "journal of vision"],
    platform: "ejp",
    loginUrl: "https://jov.msubmit.net/",
    category: "眼科 / ARVO",
    featured: false,
  },
  // Editorial Manager
  {
    id: "em-ophtha",
    providerId: "em-ophtha",
    providerLabel: "Ophthalmology",
    name: "Ophthalmology",
    fullName: "Ophthalmology (AAO)",
    aliases: ["ophthalmology", "ophtha"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/ophtha/",
    category: "眼科 / Editorial Manager",
    featured: true,
  },
  {
    id: "em-ajo",
    providerId: "em-ajo",
    providerLabel: "AJO",
    name: "AJO",
    fullName: "American Journal of Ophthalmology",
    aliases: ["ajo", "american journal of ophthalmology", "am j ophthalmol"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/ajo/",
    category: "眼科 / Editorial Manager",
    featured: true,
  },
  {
    id: "em-xops",
    providerId: "em-xops",
    providerLabel: "Ophthalmology Science",
    name: "Ophthalmology Science",
    fullName: "Ophthalmology Science",
    aliases: ["ophthalmology science", "xops"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/xops/",
    category: "眼科 / Editorial Manager",
    featured: false,
  },
  {
    id: "em-ogla",
    providerId: "em-ogla",
    providerLabel: "Ophthalmology Glaucoma",
    name: "Ophthalmology Glaucoma",
    fullName: "Ophthalmology Glaucoma",
    aliases: ["ophthalmology glaucoma", "ogla"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/ogla/",
    category: "眼科 / Editorial Manager",
    featured: false,
  },
  {
    id: "em-cornea",
    providerId: "em-cornea",
    providerLabel: "Cornea",
    name: "Cornea",
    fullName: "Cornea",
    aliases: ["cornea"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/cornea/",
    category: "眼科 / Editorial Manager",
    featured: true,
  },
  {
    id: "em-retina",
    providerId: "em-retina",
    providerLabel: "Retina",
    name: "Retina",
    fullName: "Retina",
    aliases: ["retina"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/retina/",
    category: "眼科 / Editorial Manager",
    featured: false,
  },
  {
    id: "em-jcrs",
    providerId: "em-jcrs",
    providerLabel: "JCRS",
    name: "JCRS",
    fullName: "Journal of Cataract & Refractive Surgery",
    aliases: ["jcrs", "journal of cataract & refractive surgery", "journal of cataract and refractive surgery"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/jcrs/",
    category: "眼科 / Editorial Manager",
    featured: true,
  },
  {
    id: "em-yexer",
    providerId: "em-yexer",
    providerLabel: "Experimental Eye Research",
    name: "Experimental Eye Research",
    fullName: "Experimental Eye Research",
    aliases: ["experimental eye research", "exp eye res", "yexer", "eer"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/yexer/",
    category: "眼科 / Editorial Manager",
    featured: false,
  },
  {
    id: "em-jtos",
    providerId: "em-jtos",
    providerLabel: "The Ocular Surface",
    name: "The Ocular Surface",
    fullName: "The Ocular Surface",
    aliases: ["the ocular surface", "ocular surface", "jtos"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/jtos/",
    category: "眼科 / Editorial Manager",
    featured: false,
  },
  {
    id: "em-survophthal",
    providerId: "em-survophthal",
    providerLabel: "Survey of Ophthalmology",
    name: "Survey of Ophthalmology",
    fullName: "Survey of Ophthalmology",
    aliases: ["survey of ophthalmology", "surv ophthalmol", "survophthal"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/survophthal/",
    category: "眼科 / Editorial Manager",
    featured: false,
  },
  {
    id: "em-bm",
    providerId: "em-bm",
    providerLabel: "Journal of Biomechanics",
    name: "Journal of Biomechanics",
    fullName: "Journal of Biomechanics",
    aliases: ["journal of biomechanics", "j biomech"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/bm/",
    category: "生物力学 / Editorial Manager",
    featured: false,
  },
  {
    id: "em-cmpb",
    providerId: "em-cmpb",
    providerLabel: "CMPB",
    name: "CMPB",
    fullName: "Computer Methods and Programs in Biomedicine",
    aliases: ["cmpb", "computer methods and programs in biomedicine"],
    platform: "editorial-manager",
    loginUrl: "https://www.editorialmanager.com/cmpb/",
    category: "医工交叉 / Editorial Manager",
    featured: false,
  },
  // ScholarOne Manuscripts
  {
    id: "s1-bjo",
    providerId: "s1-bjo",
    providerLabel: "BJO",
    name: "BJO",
    fullName: "British Journal of Ophthalmology",
    aliases: ["bjo", "british journal of ophthalmology", "br j ophthalmol"],
    platform: "scholarone",
    loginUrl: "https://mc.manuscriptcentral.com/bjo",
    category: "眼科 / ScholarOne",
    featured: true,
  },
  {
    id: "s1-acta",
    providerId: "s1-acta",
    providerLabel: "Acta Ophthalmologica",
    name: "Acta Ophthalmologica",
    fullName: "Acta Ophthalmologica",
    aliases: ["acta ophthalmologica", "acta ophthalmol"],
    platform: "scholarone",
    loginUrl: "https://mc.manuscriptcentral.com/acta",
    category: "眼科 / ScholarOne",
    featured: false,
  },
  {
    id: "s1-ncer",
    providerId: "s1-ncer",
    providerLabel: "Current Eye Research",
    name: "Current Eye Research",
    fullName: "Current Eye Research",
    aliases: ["current eye research", "curr eye res", "ncer"],
    platform: "scholarone",
    loginUrl: "https://mc.manuscriptcentral.com/ncer",
    category: "眼科 / ScholarOne",
    featured: false,
  },
  {
    id: "s1-opo",
    providerId: "s1-opo",
    providerLabel: "OPO",
    name: "OPO",
    fullName: "Ophthalmic & Physiological Optics",
    aliases: ["opo", "ophthalmic & physiological optics", "ophthalmic and physiological optics"],
    platform: "scholarone",
    loginUrl: "https://mc.manuscriptcentral.com/opo",
    category: "眼科 / ScholarOne",
    featured: false,
  },
  {
    id: "s1-ceo",
    providerId: "s1-ceo",
    providerLabel: "CEO",
    name: "CEO",
    fullName: "Clinical & Experimental Ophthalmology",
    aliases: ["ceo", "clinical & experimental ophthalmology", "clinical and experimental ophthalmology"],
    platform: "scholarone",
    loginUrl: "https://mc.manuscriptcentral.com/ceo",
    category: "眼科 / ScholarOne",
    featured: false,
  },
  // Other Major Publishers
  {
    id: "mts-eye",
    providerId: "mts-eye",
    providerLabel: "Eye",
    name: "Eye",
    fullName: "Eye (Nature Portfolio)",
    aliases: ["eye", "eye (lond)", "nature eye"],
    platform: "nature-mts",
    loginUrl: "https://mts-eye.nature.com/",
    category: "眼科 / Nature Portfolio",
    featured: true,
  },
  {
    id: "jama-ophth",
    providerId: "jama-ophth",
    providerLabel: "JAMA Ophthalmology",
    name: "JAMA Ophthalmology",
    fullName: "JAMA Ophthalmology",
    aliases: ["jama ophthalmology", "jama ophthalmol"],
    platform: "generic",
    loginUrl: "https://manuscripts.jama.com/",
    category: "眼科 / JAMA Network",
    featured: false,
  },
  {
    id: "wiley",
    providerId: "wiley",
    providerLabel: "Wiley Research Exchange",
    name: "Wiley",
    fullName: "Wiley Research Exchange（旗下期刊）",
    aliases: ["wiley", "wiley research exchange", "atyponrex"],
    platform: "wiley",
    loginUrl: "https://wiley.atyponrex.com/",
    category: "平台 / Wiley",
    featured: false,
  },
  {
    id: "mdpi",
    providerId: "mdpi",
    providerLabel: "MDPI SuSy",
    name: "MDPI",
    fullName: "MDPI SuSy（旗下期刊）",
    aliases: ["mdpi", "susy", "diagnostics", "journal of clinical medicine", "jcm", "bioengineering"],
    platform: "mdpi",
    loginUrl: "https://susy.mdpi.com/",
    category: "平台 / MDPI",
    featured: false,
  },
  {
    id: "frontiers",
    providerId: "frontiers",
    providerLabel: "Frontiers",
    name: "Frontiers",
    fullName: "Frontiers in Medicine / Bioengineering 等",
    aliases: ["frontiers", "frontiers in medicine", "frontiers in bioengineering and biotechnology", "frontiers in neuroscience"],
    platform: "frontiers",
    loginUrl: "https://review.frontiersin.org/",
    category: "平台 / Frontiers",
    featured: false,
  },
]);

export const BUILTIN_PROVIDERS = Object.freeze(
  Object.fromEntries(
    JOURNAL_PRESETS.reduce((list, preset) => {
      if (!list.some(([id]) => id === preset.providerId)) {
        list.push([preset.providerId, { id: preset.providerId, label: preset.providerLabel, platform: preset.platform, loginUrl: preset.loginUrl }]);
      }
      return list;
    }, []),
  ),
);

const unsafePathPattern = /(?:^|[/?&#=_-])(?:new-submission|newsubmission|submit|delete|withdraw|upload|revision-upload|register|logout|signout)(?:$|[/?&#=_-])/iu;
const controlPattern = /[\p{Cc}\p{Cf}]/u;
const snappDetailPathPattern = /^\/submission-details\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const snappDetailOrigins = new Set(["https://submission.springernature.com", "https://submission.nature.com"]);

export function isSafeProviderId(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/u.test(value);
}

export function isValidPlatform(value) {
  return typeof value === "string" && SUBMISSION_PLATFORMS.includes(value);
}

export function isPublicHttpsHost(hostname) {
  if (typeof hostname !== "string" || !hostname || hostname.length > 253) return false;
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".arpa")) return false;
  if (host.includes(":") || host.startsWith("[")) return false;
  if (/^\d+(?:\.\d+){1,3}$/u.test(host)) return false;
  const labels = host.split(".");
  if (labels.length < 2) return false;
  if (!/^[a-z]{2,63}$/u.test(labels.at(-1))) return false;
  return labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label));
}

export function isSafePortalUrl(input) {
  if (typeof input !== "string" || input.length < 10 || input.length > 500 || controlPattern.test(input)) return false;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    if (url.port && url.port !== "443") return false;
    if (!isPublicHttpsHost(url.hostname)) return false;
    if (unsafePathPattern.test(`${url.pathname}${url.search}`)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isSnappDetailUrl(input) {
  if (typeof input !== "string" || input.length > 256 || controlPattern.test(input)) return false;
  try {
    const url = new URL(input);
    return snappDetailOrigins.has(url.origin) && !url.username && !url.password && (!url.port || url.port === "443") &&
      !url.search && !url.hash && snappDetailPathPattern.test(url.pathname);
  } catch {
    return false;
  }
}

/** Strips query strings / hashes from a pasted Snapp submission-details link. */
export function cleanSnappDetailUrl(input) {
  if (typeof input !== "string") return null;
  const trimmed = input.trim().replace(/[).,;>\]'"]+$/gu, "");
  try {
    const url = new URL(trimmed);
    if (!snappDetailOrigins.has(url.origin) || url.username || url.password || (url.port && url.port !== "443")) return null;
    if (!snappDetailPathPattern.test(url.pathname)) return null;
    return `${url.origin}${url.pathname.toLowerCase()}`;
  } catch {
    return null;
  }
}

export function allowedHostsForProvider(provider) {
  const info = typeof provider === "string" ? BUILTIN_PROVIDERS[provider] : provider;
  if (!info) return { hosts: [], authHosts: [] };
  let loginHost = "";
  try {
    const parsed = new URL(info.loginUrl);
    if (isPublicHttpsHost(parsed.hostname)) loginHost = parsed.hostname.toLowerCase();
  } catch {
    loginHost = "";
  }
  const uniq = (values) => [...new Set(values.filter(Boolean))];
  switch (info.platform) {
    case "snapp":
      return { hosts: uniq(["springernature.com", "springer.com", "nature.com", loginHost]), authHosts: ["orcid.org"] };
    case "ejp":
      return { hosts: uniq([loginHost]), authHosts: ["orcid.org"] };
    case "editorial-manager":
      return {
        hosts: uniq(["editorialmanager.com", loginHost]),
        authHosts: ["orcid.org", "id.elsevier.com", "login.elsevier.com", "identity.springernature.com"],
      };
    case "scholarone":
      return {
        hosts: uniq(["manuscriptcentral.com", loginHost]),
        authHosts: ["orcid.org", "access.clarivate.com", "login.clarivate.com"],
      };
    case "wiley":
      return {
        hosts: uniq(["wiley.atyponrex.com", "submission.wiley.com", "onlinelibrary.wiley.com", loginHost]),
        authHosts: ["orcid.org", "connect.wiley.com"],
      };
    case "mdpi":
      return { hosts: uniq(["susy.mdpi.com", "login.mdpi.com", loginHost]), authHosts: ["orcid.org"] };
    case "frontiers":
      return { hosts: uniq(["review.frontiersin.org", "frontiersin.org", loginHost]), authHosts: ["orcid.org", "iam.frontiersin.org"] };
    case "nature-mts":
      return { hosts: uniq([loginHost, "idp.nature.com", "springernature.com"]), authHosts: ["orcid.org"] };
    default:
      return { hosts: uniq([loginHost]), authHosts: ["orcid.org"] };
  }
}

function slugify(value, maxLen = 28) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, maxLen);
}

function shortHash(value, length = 10) {
  const input = String(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`.slice(0, length);
}

export function findJournalPreset(query) {
  const normalized = String(query ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, " ");
  if (!normalized) return null;
  for (const preset of JOURNAL_PRESETS) {
    if (
      preset.id === normalized ||
      preset.name.toLowerCase() === normalized ||
      preset.fullName.toLowerCase() === normalized ||
      preset.aliases.some((alias) => alias === normalized)
    ) {
      return preset;
    }
  }
  return null;
}

export function canonicalJournalName(rawJournal) {
  const cleaned = String(rawJournal ?? "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  if (!cleaned) return null;
  const preset = findJournalPreset(cleaned);
  return preset ? preset.name : cleaned.slice(0, 200);
}

export function normalizePortalLoginUrl(rawUrl) {
  const trimmed = String(rawUrl ?? "").trim().replace(/[).,;>\]'"]+$/gu, "");
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || !isPublicHttpsHost(url.hostname)) return null;
    const host = url.hostname.toLowerCase();
    // Normalize known platform login roots so deep links still produce a clean portal loginUrl.
    if (host === "submission.springernature.com" || host === "submission.nature.com" || host === "link.springernature.com" || host.endsWith(".springernature.com")) {
      return "https://link.springernature.com/home/";
    }
    if (host === "editorialmanager.com" || host.endsWith(".editorialmanager.com")) {
      const code = url.pathname.split("/").filter(Boolean)[0];
      if (!code || !/^[a-z0-9_-]{1,40}$/iu.test(code)) return null;
      return `https://${host}/${code.toLowerCase()}/`;
    }
    if (host === "manuscriptcentral.com" || host.endsWith(".manuscriptcentral.com")) {
      const code = url.pathname.split("/").filter(Boolean)[0];
      if (!code || !/^[a-z0-9_-]{1,40}$/iu.test(code)) return null;
      return `https://${host}/${code.toLowerCase()}`;
    }
    if (host.endsWith(".msubmit.net")) {
      return `https://${host}/`;
    }
    if (host === "wiley.atyponrex.com" || host === "submission.wiley.com") {
      return "https://wiley.atyponrex.com/";
    }
    if (host === "susy.mdpi.com" || host === "login.mdpi.com") {
      return "https://susy.mdpi.com/";
    }
    if (host === "review.frontiersin.org") {
      return "https://review.frontiersin.org/";
    }
    if (/^mts-[a-z0-9-]+\.nature\.com$/u.test(host)) {
      return `https://${host}/`;
    }
    const cleanPath = unsafePathPattern.test(url.pathname) ? "/" : (url.pathname || "/");
    return `${url.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

export function resolvePortalFromUrl(rawUrl, journalNameHint = "") {
  const trimmed = String(rawUrl ?? "").trim().replace(/[).,;>\]'"]+$/gu, "");
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") || !isPublicHttpsHost(url.hostname)) return null;

  const host = url.hostname.toLowerCase();
  const cleanHint = String(journalNameHint ?? "").normalize("NFKC").replace(/\s+/gu, " ").trim().slice(0, 120);

  // 1. Springer Nature (Snapp)
  const snappDetail = cleanSnappDetailUrl(withScheme);
  if (snappDetail || host === "submission.springernature.com" || host === "submission.nature.com" || host === "link.springernature.com" || host.endsWith(".springernature.com")) {
    return {
      providerId: "bmmb",
      providerLabel: "Springer Nature",
      platform: "snapp",
      loginUrl: "https://link.springernature.com/home/",
      detailUrl: snappDetail,
      journalName: cleanHint || null,
    };
  }

  // 2. Editorial Manager
  if (host === "editorialmanager.com" || host.endsWith(".editorialmanager.com")) {
    const code = slugify(url.pathname.split("/").filter(Boolean)[0] ?? "", 32);
    if (!code) return null;
    const preset = JOURNAL_PRESETS.find((item) => item.platform === "editorial-manager" && item.providerId === `em-${code}`);
    if (preset) {
      return {
        providerId: preset.providerId,
        providerLabel: preset.providerLabel,
        platform: preset.platform,
        loginUrl: preset.loginUrl,
        detailUrl: null,
        journalName: cleanHint || preset.name,
      };
    }
    const label = cleanHint || code.toUpperCase();
    return {
      providerId: `em-${code}`,
      providerLabel: label,
      platform: "editorial-manager",
      loginUrl: `https://${host}/${code}/`,
      detailUrl: null,
      journalName: label,
    };
  }

  // 3. ScholarOne Manuscripts
  if (host === "manuscriptcentral.com" || host.endsWith(".manuscriptcentral.com")) {
    const code = slugify(url.pathname.split("/").filter(Boolean)[0] ?? "", 32);
    if (!code) return null;
    const preset = JOURNAL_PRESETS.find((item) => item.platform === "scholarone" && item.providerId === `s1-${code}`);
    if (preset) {
      return {
        providerId: preset.providerId,
        providerLabel: preset.providerLabel,
        platform: preset.platform,
        loginUrl: preset.loginUrl,
        detailUrl: null,
        journalName: cleanHint || preset.name,
      };
    }
    const label = cleanHint || code.toUpperCase();
    return {
      providerId: `s1-${code}`,
      providerLabel: label,
      platform: "scholarone",
      loginUrl: `https://${host}/${code}`,
      detailUrl: null,
      journalName: label,
    };
  }

  // 4. eJournalPress (mSubmit)
  if (host.endsWith(".msubmit.net")) {
    const sub = slugify(host.slice(0, -".msubmit.net".length), 32);
    if (!sub) return null;
    const preset = JOURNAL_PRESETS.find((item) => item.platform === "ejp" && new URL(item.loginUrl).hostname === host);
    if (preset) {
      return {
        providerId: preset.providerId,
        providerLabel: preset.providerLabel,
        platform: preset.platform,
        loginUrl: preset.loginUrl,
        detailUrl: null,
        journalName: cleanHint || preset.name,
      };
    }
    const label = cleanHint || sub.toUpperCase();
    return {
      providerId: `ejp-${sub}`,
      providerLabel: label,
      platform: "ejp",
      loginUrl: `https://${host}/`,
      detailUrl: null,
      journalName: label,
    };
  }

  // 5. Nature MTS
  if (/^mts-[a-z0-9-]+\.nature\.com$/u.test(host)) {
    const sub = slugify(host.replace(/^mts-|\.nature\.com$/gu, ""), 32);
    const preset = JOURNAL_PRESETS.find((item) => item.platform === "nature-mts" && new URL(item.loginUrl).hostname === host);
    const label = cleanHint || preset?.name || sub.toUpperCase();
    return {
      providerId: preset?.providerId ?? `mts-${sub}`,
      providerLabel: preset?.providerLabel ?? label,
      platform: "nature-mts",
      loginUrl: `https://${host}/`,
      detailUrl: null,
      journalName: label,
    };
  }

  // 6. Wiley / MDPI / Frontiers
  if (host === "wiley.atyponrex.com" || host === "submission.wiley.com") {
    return { providerId: "wiley", providerLabel: "Wiley Research Exchange", platform: "wiley", loginUrl: "https://wiley.atyponrex.com/", detailUrl: null, journalName: cleanHint || "Wiley" };
  }
  if (host === "susy.mdpi.com" || host === "login.mdpi.com") {
    return { providerId: "mdpi", providerLabel: "MDPI SuSy", platform: "mdpi", loginUrl: "https://susy.mdpi.com/", detailUrl: null, journalName: cleanHint || "MDPI" };
  }
  if (host === "review.frontiersin.org") {
    return { providerId: "frontiers", providerLabel: "Frontiers", platform: "frontiers", loginUrl: "https://review.frontiersin.org/", detailUrl: null, journalName: cleanHint || "Frontiers" };
  }
  if (host === "manuscripts.jama.com") {
    return { providerId: "jama-ophth", providerLabel: cleanHint || "JAMA Ophthalmology", platform: "generic", loginUrl: "https://manuscripts.jama.com/", detailUrl: null, journalName: cleanHint || "JAMA Ophthalmology" };
  }

  // 7. Generic HTTPS submission portal
  const loginUrl = normalizePortalLoginUrl(withScheme);
  if (!loginUrl) return null;
  const label = cleanHint || host.replace(/^www\./u, "");
  return {
    providerId: `portal-${shortHash(loginUrl, 10)}`,
    providerLabel: label,
    platform: "generic",
    loginUrl,
    detailUrl: null,
    journalName: label,
  };
}

const knownManuscriptIdPattern = /\b(?:BMMB|IOVS|TVST|JOV|OPHTHA|OPHTH|AJO|BJO|CORNEA|RETINA|JCRS|YEXER|JTOS|BMCO|GRAEF|GRAE|INTO|SREP|NCOMMS|NPJDM|JBM|CMPB|ACTA|OPO|CEO|NCER|EYE|JAMA|MDPI|F[A-Z]{2,5})[-_][A-Z0-9][A-Z0-9._-]{2,28}\b/gu;

function cleanExtractedText(value, limit = 1000) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/^[“"'\s]+|[”"'\s]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, limit);
}

/**
 * Deterministic local parser for pasted URLs, confirmation emails, or portal text.
 * Never makes network calls or uses external AI.
 */
export function parseSmartSubmissionInput(rawInput) {
  const text = String(rawInput ?? "").normalize("NFKC").trim();
  const empty = {
    url: null,
    detailUrl: null,
    portal: null,
    journalName: null,
    title: null,
    manuscriptId: null,
    extractedFields: [],
  };
  if (!text) return empty;

  // 1. Extract URLs from input (also supports bare domain like "editorialmanager.com/ophtha")
  const rawUrls = [...text.matchAll(/https?:\/\/[^\s<>"'`]+/giu)].map((match) => match[0].replace(/[).,;>\]'"]+$/gu, ""));
  if (!rawUrls.length && !text.includes(" ") && /\.[a-z]{2,}(?:\/|$)/iu.test(text)) {
    rawUrls.push(`https://${text}`);
  }

  let selectedUrl = null;
  let portal = null;
  for (const candidateUrl of rawUrls) {
    const resolved = resolvePortalFromUrl(candidateUrl);
    if (!resolved) continue;
    // Prefer a Snapp detail URL over generic links (e.g. publisher homepage in email footer)
    if (resolved.detailUrl) {
      selectedUrl = candidateUrl;
      portal = resolved;
      break;
    }
    if (!portal || (portal.platform === "generic" && resolved.platform !== "generic")) {
      selectedUrl = candidateUrl;
      portal = resolved;
    }
  }

  // 2. Extract Manuscript ID
  let manuscriptId = null;
  const idPatterns = [
    /(?:manuscript|article|submission|paper)\s*(?:id|number|no\.?|ref(?:erence)?|#)\s*[:：#]?\s*([A-Za-z0-9][A-Za-z0-9._/-]{2,60})/iu,
    /(?:tracking|reference)\s*(?:id|number|no\.?|#)\s*[:：#]?\s*([A-Za-z0-9][A-Za-z0-9._/-]{2,60})/iu,
    /稿件(?:编号|号|ID)\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9._/-]{2,60})/iu,
  ];
  for (const pattern of idPatterns) {
    const match = text.match(pattern);
    if (match?.[1] && !/^https?$/iu.test(match[1])) {
      manuscriptId = cleanExtractedText(match[1].replace(/[.,;)]+$/u, ""), 160);
      break;
    }
  }
  if (!manuscriptId) {
    const withoutUrls = text.replace(/https?:\/\/\S+/giu, " ");
    const idMatch = withoutUrls.match(knownManuscriptIdPattern);
    if (idMatch?.[0]) manuscriptId = cleanExtractedText(idMatch[0], 160);
  }

  // 3. Extract Manuscript Title
  let title = null;
  const titlePatterns = [
    /^(?:(?:manuscript|article|submission|paper)\s+)?title\s*[:：]\s*(.+)$/imu,
    /^稿件(?:标题|题目|名称)\s*[:：]\s*(.+)$/imu,
    /(?:manuscript|article|submission|paper)\s+(?:entitled|titled)\s*[“"']([^”"'\n]{6,500})[”"']/iu,
    /your\s+(?:manuscript|submission|article)\s*[“"']([^”"'\n]{6,500})[”"']/iu,
    /submitted\s+(?:your\s+)?(?:manuscript|paper|article)\s*[“"']([^”"'\n]{6,500})[”"']/iu,
  ];
  for (const pattern of titlePatterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const candidate = cleanExtractedText(match[1], 1000);
      if (candidate.length >= 4 && !/^https?:\/\//iu.test(candidate)) {
        title = candidate;
        break;
      }
    }
  }

  // 4. Extract Journal Name (explicit label -> known preset match in text -> email phrase -> portal default)
  let journalName = null;
  let matchedPreset = null;
  const journalLabelPatterns = [
    /^(?:journal(?:\s+name)?|publication)\s*[:：]\s*(.+)$/imu,
    /^(?:投稿期刊|期刊(?:名称)?)\s*[:：]\s*(.+)$/imu,
    /(?:submitted to|submission to|received by)\s+(?:the\s+)?([A-Z][A-Za-z0-9&'.,:\- ]{2,100}?)(?:\.|,|\s+(?:has been|on|with|under|for|by)\b|\n|$)/u,
  ];
  for (const pattern of journalLabelPatterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const candidate = cleanExtractedText(match[1].replace(/[.,;:]+$/u, ""), 200);
      if (candidate && !/^https?:\/\//iu.test(candidate)) {
        matchedPreset = findJournalPreset(candidate);
        journalName = matchedPreset ? matchedPreset.name : candidate;
        break;
      }
    }
  }

  if (!journalName) {
    const lowered = text.replace(/https?:\/\/\S+/giu, " ").toLowerCase();
    // Match longer aliases first so "Ophthalmology Science" wins over "Ophthalmology"
    const sorted = [...JOURNAL_PRESETS].sort((a, b) => b.fullName.length - a.fullName.length);
    for (const preset of sorted) {
      if (preset.id === "springer-nature-other" || preset.id === "wiley" || preset.id === "mdpi" || preset.id === "frontiers") continue;
      const hit = [preset.fullName.toLowerCase(), ...preset.aliases].some((alias) => {
        if (alias.length <= 3) return new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\b`, "iu").test(lowered);
        return lowered.includes(alias);
      });
      if (hit) {
        matchedPreset = preset;
        journalName = preset.name;
        break;
      }
    }
  }

  if (!portal && matchedPreset) {
    portal = {
      providerId: matchedPreset.providerId,
      providerLabel: matchedPreset.providerLabel,
      platform: matchedPreset.platform,
      loginUrl: matchedPreset.loginUrl,
      detailUrl: null,
      journalName: matchedPreset.name,
    };
  }
  if (!journalName && portal?.journalName) {
    journalName = portal.journalName;
  }

  const extractedFields = [];
  if (portal?.detailUrl) extractedFields.push("detailUrl");
  if (portal) extractedFields.push("portal");
  if (journalName) extractedFields.push("journalName");
  if (manuscriptId) extractedFields.push("manuscriptId");
  if (title) extractedFields.push("title");

  return {
    url: selectedUrl,
    detailUrl: portal?.detailUrl ?? null,
    portal,
    journalName,
    title,
    manuscriptId,
    extractedFields,
  };
}

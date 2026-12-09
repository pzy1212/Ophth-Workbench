const PUBLISHER_DOMAINS = [
  "sciencedirect.com", "linkinghub.elsevier.com", "api.elsevier.com", "elsevier.com",
  "springer.com", "link.springer.com", "link.springerhealthcare.com", "nature.com", "onlinelibrary.wiley.com",
  "ophthalmology.aaojournal.org", "aaojournal.org", "ajo.com", "journals.lww.com", "lww.com", "jamanetwork.com",
  "bmj.com", "bjo.bmj.com", "tandfonline.com", "karger.com", "kargerpublishers.com", "academic.oup.com", "oup.com",
  "sagepub.com", "liebertpub.com",
];

export const INSTITUTIONAL_LICENSE = Object.freeze({
  name: "机构订阅 · 个人学习授权", allowsDerivatives: true,
  basis: "user-authorized-institutional-access", institution: "campus",
});

export function isInstitutionalPublisherUrl(input) {
  if (typeof input !== "string") return false;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
    if (url.hostname === "doi.org") return /^\/10\.\d{4,9}\/\S+$/i.test(url.pathname);
    return PUBLISHER_DOMAINS.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  } catch { return false; }
}

const text = (value) => typeof value === "string" && value.trim().length > 0;
const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function isInstitutionalSource(source) {
  return Boolean(source && typeof source === "object" && typeof source.pmid === "string" && /^\d{1,30}$/.test(source.pmid) &&
    source.id === `pmid:${source.pmid}` && (source.pmcid === null || /^PMC\d+$/.test(source.pmcid ?? "")) &&
    text(source.title) && isInstitutionalPublisherUrl(source.url) &&
    Object.entries(INSTITUTIONAL_LICENSE).every(([key, value]) => source.license?.[key] === value) &&
    (source.doi === null || text(source.doi)) && (source.publicationDate === null || date(source.publicationDate)) &&
    typeof source.accessedAt === "string" && Number.isFinite(Date.parse(source.accessedAt)) &&
    Array.isArray(source.figures) && source.figures.length === 0 &&
    Array.isArray(source.sections) && source.sections.length > 0 && source.sections.every((section) =>
      section && text(section.id) && text(section.text) && /^publisher:(?:html:section|pdf:page)-[1-9]\d*$/.test(section.locator ?? "")));
}

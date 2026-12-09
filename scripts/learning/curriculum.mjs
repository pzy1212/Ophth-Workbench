// Search topics only. Clinical teaching content comes from the retrieved source.
const topic = (id, title, label, query, specialty, priority) => Object.freeze({
  id, title, label, query, specialty, priority,
});

export const LEARN_CURRICULUM = Object.freeze([
  topic("acute-angle-closure", "Acute angle closure", "急性房角关闭", '"acute angle closure" OR "acute primary angle closure" OR "acute angle-closure glaucoma" OR "acute closed-angle glaucoma"', "glaucoma", 1),
  topic("sudden-vision-loss", "Sudden vision loss", "突发视力下降", '"sudden vision loss" OR "acute visual loss"', "neuro-ophthalmology", 2),
  topic("retinal-detachment", "Retinal detachment", "视网膜脱离", '"retinal detachment"', "retina", 3),
  topic("chemical-eye-injury", "Chemical eye injury", "眼化学伤", '"ocular chemical injury" OR "chemical eye injury"', "anterior-segment", 4),
  topic("microbial-keratitis", "Microbial keratitis", "感染性角膜炎", '"microbial keratitis" OR "infectious keratitis"', "anterior-segment", 5),
  topic("endophthalmitis", "Endophthalmitis", "眼内炎", '"endophthalmitis"', "uveitis", 6),
  topic("open-globe-injury", "Open globe injury", "开放性眼球损伤", '"open globe injury"', "anterior-segment", 7),
  topic("giant-cell-arteritis", "Ocular giant cell arteritis", "巨细胞动脉炎眼部表现", '"giant cell arteritis" AND (ocular OR ophthalmic OR visual)', "neuro-ophthalmology", 8),
  topic("orbital-cellulitis", "Orbital cellulitis", "眶蜂窝织炎", '"orbital cellulitis"', "orbit", 9),
  topic("acute-anterior-uveitis", "Acute anterior uveitis", "急性前葡萄膜炎", '"acute anterior uveitis"', "uveitis", 10),
  topic("ocular-anatomy", "Ocular anatomy", "眼部解剖", '"ocular anatomy" OR "eye anatomy"', "anterior-segment", 11),
  topic("visual-acuity-refraction", "Visual acuity and refraction", "视力与验光", '"visual acuity" AND refraction', "anterior-segment", 12),
  topic("slit-lamp-examination", "Slit-lamp examination", "裂隙灯检查", '"slit lamp examination" OR "slit-lamp biomicroscopy"', "anterior-segment", 13),
  topic("fundus-examination", "Fundus examination", "眼底检查", '"fundus examination" OR "ophthalmoscopy"', "retina", 14),
  topic("cataract", "Cataract", "白内障", '"cataract"', "anterior-segment", 15),
  topic("dry-eye-disease", "Dry eye disease", "干眼", '"dry eye disease"', "anterior-segment", 16),
  topic("conjunctivitis", "Conjunctivitis", "结膜炎", '"conjunctivitis"', "anterior-segment", 17),
  topic("primary-open-angle-glaucoma", "Primary open-angle glaucoma", "原发性开角型青光眼", '"primary open angle glaucoma"', "glaucoma", 18),
  topic("diabetic-retinopathy", "Diabetic retinopathy", "糖尿病视网膜病变", '"diabetic retinopathy"', "retina", 19),
  topic("age-related-macular-degeneration", "Age-related macular degeneration", "年龄相关性黄斑变性", '"age related macular degeneration"', "retina", 20),
  topic("retinal-vein-occlusion", "Retinal vein occlusion", "视网膜静脉阻塞", '"retinal vein occlusion"', "retina", 21),
  topic("keratoconus", "Keratoconus", "圆锥角膜", '"keratoconus"', "anterior-segment", 22),
  topic("optic-neuritis", "Optic neuritis", "视神经炎", '"optic neuritis"', "neuro-ophthalmology", 23),
  topic("diplopia", "Diplopia", "复视", '"diplopia"', "neuro-ophthalmology", 24),
  topic("strabismus", "Strabismus", "斜视", '"strabismus"', "pediatric", 25),
  topic("amblyopia", "Amblyopia", "弱视", '"amblyopia"', "pediatric", 26),
  topic("myopia", "Myopia", "近视", '"myopia"', "pediatric", 27),
  topic("thyroid-eye-disease", "Thyroid eye disease", "甲状腺眼病", '"thyroid eye disease" OR "thyroid associated orbitopathy"', "orbit", 28),
  topic("uveitis", "Uveitis", "葡萄膜炎", '"uveitis"', "uveitis", 29),
  topic("ocular-imaging", "Ocular imaging", "眼科影像检查", '"ocular imaging" OR "ophthalmic imaging"', "retina", 30),
]);

export const CASE_SPECIALTIES = Object.freeze([
  "anterior-segment",
  "retina",
  "glaucoma",
  "neuro-ophthalmology",
  "uveitis",
  "pediatric",
  "orbit",
]);

const TOPIC_INTERVAL_MS = 30 * 24 * 60 * 60 * 1_000;

function validTimestamp(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return new Date(value).getTime();
  if (typeof value === "string" && value.trim()) return Date.parse(value);
  return Number.NaN;
}

function referenceTime(now) {
  const timestamp = validTimestamp(now);
  if (!Number.isFinite(timestamp)) throw new RangeError("学习队列的当前时间无效。");
  return timestamp;
}

function latestPublications(history, kind, key, now) {
  if (!Array.isArray(history)) throw new TypeError("学习队列历史必须是数组。");
  const latest = new Map();
  for (const entry of history) {
    if (!entry || typeof entry !== "object" || entry.kind !== kind || typeof entry[key] !== "string") continue;
    const timestamp = validTimestamp(entry.publishedAt);
    // A future timestamp is not evidence that publication has already happened.
    if (!Number.isFinite(timestamp) || timestamp > now) continue;
    if (!latest.has(entry[key]) || timestamp > latest.get(entry[key])) latest.set(entry[key], timestamp);
  }
  return latest;
}

/**
 * Select an unpublished topic first, then the least recently published topic.
 * Priority breaks ties, so the first pass starts with emergency topics.
 * History uses { kind: "learn", topic: topic.id, specialty, publishedAt }.
 * The same topic becomes eligible again after 30 complete 24-hour days.
 */
export function rankLearnTopics(history = [], now = new Date()) {
  const timestamp = referenceTime(now);
  const latest = latestPublications(history, "learn", "topic", timestamp);
  const eligible = LEARN_CURRICULUM.filter((entry) => !latest.has(entry.id) || timestamp - latest.get(entry.id) >= TOPIC_INTERVAL_MS);
  eligible.sort((left, right) => {
    const leftTime = latest.get(left.id) ?? Number.NEGATIVE_INFINITY;
    const rightTime = latest.get(right.id) ?? Number.NEGATIVE_INFINITY;
    return leftTime === rightTime ? left.priority - right.priority : leftTime < rightTime ? -1 : 1;
  });
  return eligible;
}

export function nextLearnTopic(history = [], now = new Date()) {
  return rankLearnTopics(history, now)[0] ?? null;
}

/** Return all Case specialties with unpublished/least recently published first. */
export function rankCaseSpecialties(history = [], now = new Date()) {
  const timestamp = referenceTime(now);
  const latest = latestPublications(history, "case", "specialty", timestamp);
  return [...CASE_SPECIALTIES].sort((left, right) => {
    const leftTime = latest.get(left) ?? Number.NEGATIVE_INFINITY;
    const rightTime = latest.get(right) ?? Number.NEGATIVE_INFINITY;
    // Stable sorting retains the declared order when publication times tie.
    return leftTime === rightTime ? 0 : leftTime < rightTime ? -1 : 1;
  });
}

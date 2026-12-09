/**
 * Shared, serializable domain contracts for the first Ophth Workbench release.
 *
 * IDs are deliberately plain, stable strings so fixtures can be consumed by
 * browser stores, API mocks, and tests without a conversion layer.
 */

export type EntityId = string;
export type IsoDate = `${number}-${number}-${number}`;
export type IsoDateTime = `${IsoDate}T${string}`;
export type ClockTime = `${number}:${number}`;

export const reviewStatuses = ["pending", "reviewed", "needs-update"] as const;
export type ReviewStatus = (typeof reviewStatuses)[number];
export const reviewStatusLabels = {
  pending: "待复核",
  reviewed: "已复核",
  "needs-update": "需更新",
} as const satisfies Record<ReviewStatus, string>;

export interface MedicalReviewMeta {
  readonly status: ReviewStatus;
  readonly reviewedAt: IsoDate | null;
  readonly reviewedBy: string | null;
  readonly contentUpdatedAt: IsoDate;
  readonly educationalOnly: true;
  readonly note: string;
}

export const sourceKinds = [
  "guideline",
  "journal-article",
  "official-reference",
  "synthetic-case",
] as const;
export type SourceKind = (typeof sourceKinds)[number];
export const sourceKindLabels = {
  guideline: "指南/共识",
  "journal-article": "期刊文献",
  "official-reference": "权威参考资料",
  "synthetic-case": "合成教学病例",
} as const satisfies Record<SourceKind, string>;

export interface SourceRecord {
  readonly id: EntityId;
  readonly kind: SourceKind;
  readonly title: string;
  readonly organizationOrJournal: string;
  readonly publicationDate: IsoDate | null;
  readonly accessedAt: IsoDate;
  readonly url: string | null;
  readonly doi: string | null;
  readonly pmid: string | null;
  readonly license: string | null;
  readonly verificationNote: string;
}

export interface EvidenceReference {
  readonly id: EntityId;
  readonly sourceId: SourceRecord["id"];
  readonly locator: string;
  readonly supports: string;
}

export const priorities = ["critical", "high", "medium", "low"] as const;
export type Priority = (typeof priorities)[number];
export const priorityLabels = {
  critical: "紧急",
  high: "高",
  medium: "中",
  low: "低",
} as const satisfies Record<Priority, string>;

export const todayTaskStatuses = ["todo", "in-progress", "done"] as const;
export type TodayTaskStatus = (typeof todayTaskStatuses)[number];
export const todayTaskStatusLabels = {
  todo: "待开始",
  "in-progress": "进行中",
  done: "已完成",
} as const satisfies Record<TodayTaskStatus, string>;

export const todayTaskDomains = [
  "learning",
  "research",
  "ward",
  "personal",
] as const;
export type TodayTaskDomain = (typeof todayTaskDomains)[number];
export const todayTaskDomainLabels = {
  learning: "学习",
  research: "科研",
  ward: "病房",
  personal: "个人",
} as const satisfies Record<TodayTaskDomain, string>;

export interface TodayTask {
  readonly id: EntityId;
  readonly title: string;
  readonly detail: string | null;
  readonly domain: TodayTaskDomain;
  readonly priority: Priority;
  readonly status: TodayTaskStatus;
  readonly dueAt: IsoDateTime | null;
  readonly linkedEntityId: EntityId | null;
  readonly estimatedMinutes: number | null;
}

export interface Reminder {
  readonly id: EntityId;
  readonly title: string;
  readonly createdAt: IsoDateTime;
  readonly dueAt: IsoDateTime | null;
  readonly location: string | null;
  readonly completedAt: IsoDateTime | null;
}

export interface TodayOverview {
  readonly id: EntityId;
  readonly date: IsoDate;
  readonly greeting: string;
  readonly headline: string;
  readonly primaryTaskId: TodayTask["id"];
  readonly tasks: readonly TodayTask[];
  readonly diseaseLessonId: EntityId;
  readonly caseReportIds: readonly EntityId[];
  readonly projectIds: readonly EntityId[];
  readonly calendarEventIds: readonly EntityId[];
  readonly wardSummaryId: EntityId;
  readonly systemStatusId: EntityId;
}

export const projectStatuses = [
  "idea",
  "protocol",
  "ethics",
  "data-collection",
  "cleaning",
  "analysis",
  "drafting",
  "coauthor-review",
  "submission-ready",
  "submitted",
  "under-review",
  "revision",
  "accepted",
  "proof",
  "published",
] as const;
export type ProjectStatus = (typeof projectStatuses)[number];
export const projectStatusLabels = {
  idea: "构思",
  protocol: "方案设计",
  ethics: "伦理审批",
  "data-collection": "数据收集",
  cleaning: "数据清理",
  analysis: "统计分析",
  drafting: "论文撰写",
  "coauthor-review": "合作者审阅",
  "submission-ready": "待投稿",
  submitted: "已投稿",
  "under-review": "审稿中",
  revision: "返修",
  accepted: "已接收",
  proof: "校样",
  published: "已发表",
} as const satisfies Record<ProjectStatus, string>;

export const projectSectionStatuses = [
  "not-started",
  "draft",
  "internal-review",
  "final",
  "blocked",
] as const;
export type ProjectSectionStatus = (typeof projectSectionStatuses)[number];
export const projectSectionStatusLabels = {
  "not-started": "未开始",
  draft: "草稿",
  "internal-review": "内部审阅",
  final: "已定稿",
  blocked: "受阻",
} as const satisfies Record<ProjectSectionStatus, string>;

export interface ProjectSection {
  readonly id: EntityId;
  readonly label: string;
  readonly status: ProjectSectionStatus;
  readonly note: string | null;
}

export interface ProjectProgress {
  readonly completedItems: number;
  readonly totalItems: number;
  readonly blockedItems: number;
}

export interface Project {
  readonly id: EntityId;
  readonly name: string;
  readonly shortCode: string;
  readonly researchQuestion: string;
  readonly status: ProjectStatus;
  readonly nextAction: string;
  readonly targetJournal: string | null;
  readonly manuscriptId: string | null;
  readonly reviewRound: number | null;
  readonly deadline: IsoDate | null;
  readonly repositoryAlias: string | null;
  readonly folderAlias: string | null;
  readonly lastActivityAt: IsoDateTime;
  readonly risk: string | null;
  readonly blocker: string | null;
  readonly note: string | null;
  readonly sections: readonly ProjectSection[];
  readonly progress: ProjectProgress;
}

export const wardRoles = [
  "primary-care",
  "first-assistant",
  "second-assistant",
  "surgeon",
  "consultation",
] as const;
export type WardRole = (typeof wardRoles)[number];
export const wardRoleLabels = {
  "primary-care": "管床",
  "first-assistant": "一助",
  "second-assistant": "二助",
  surgeon: "主刀",
  consultation: "会诊",
} as const satisfies Record<WardRole, string>;

export const wardDiagnosisCategories = [
  "anterior-segment",
  "retina",
  "glaucoma",
  "neuro-ophthalmology",
  "uveitis",
  "other",
] as const;
export type WardDiagnosisCategory = (typeof wardDiagnosisCategories)[number];
export const wardDiagnosisCategoryLabels = {
  "anterior-segment": "前节",
  retina: "眼底",
  glaucoma: "青光眼",
  "neuro-ophthalmology": "神经眼科",
  uveitis: "葡萄膜炎",
  other: "其他",
} as const satisfies Record<WardDiagnosisCategory, string>;

export interface WardEncounter {
  readonly id: EntityId;
  readonly date: IsoDate;
  readonly patientName: string;
  /** True only for fixtures/demos; real local records set this to false. */
  readonly synthetic: boolean;
  readonly primaryDiagnosis: string;
  readonly diagnosisCategory: WardDiagnosisCategory;
  readonly laterality: "OD" | "OS" | "OU" | null;
  readonly role: WardRole;
  readonly roles?: readonly WardRole[];
  readonly supervisingProfessor?: string | null;
  readonly procedure: string | null;
  readonly note: string | null;
  readonly createdAt: IsoDateTime;
  readonly updatedAt: IsoDateTime;
}

export function getWardRoles(encounter: Pick<WardEncounter, "role" | "roles">): readonly WardRole[] {
  return encounter.roles ?? [encounter.role];
}

export interface WardCountByRole {
  readonly role: WardRole;
  readonly count: number;
}

export interface WardSummary {
  readonly id: EntityId;
  readonly periodStart: IsoDate;
  readonly periodEnd: IsoDate;
  readonly totalEncounters: number;
  readonly surgeryOrProcedureCount: number;
  readonly consecutiveWorkDays: number;
  readonly countByRole: readonly WardCountByRole[];
  readonly trendComparedWithPreviousPeriod: "up" | "down" | "flat";
  readonly trendDelta: number;
}

export const calendarEventTypes = [
  "schedule",
  "deadline",
  "submission-reminder",
  "revision-countdown",
  "ward-task",
  "learning-task",
  "recurring-review",
  "backup-check",
] as const;
export type CalendarEventType = (typeof calendarEventTypes)[number];
export const calendarEventTypeLabels = {
  schedule: "日程",
  deadline: "截止日期",
  "submission-reminder": "投稿提醒",
  "revision-countdown": "返修倒计时",
  "ward-task": "病房任务",
  "learning-task": "学习任务",
  "recurring-review": "周期回顾",
  "backup-check": "备份检查",
} as const satisfies Record<CalendarEventType, string>;

export const calendarEventStatuses = ["scheduled", "done", "cancelled"] as const;
export type CalendarEventStatus = (typeof calendarEventStatuses)[number];
export const calendarEventStatusLabels = {
  scheduled: "已安排",
  done: "已完成",
  cancelled: "已取消",
} as const satisfies Record<CalendarEventStatus, string>;

export interface CalendarEvent {
  readonly id: EntityId;
  readonly title: string;
  readonly type: CalendarEventType;
  readonly status: CalendarEventStatus;
  readonly startsAt: IsoDateTime;
  readonly endsAt: IsoDateTime | null;
  readonly allDay: boolean;
  readonly location: string | null;
  readonly note: string | null;
  readonly linkedEntityId: EntityId | null;
  readonly recurrence: string | null;
  readonly isDeadline: boolean;
}

export const inboxItemKinds = [
  "paper-idea",
  "clinical-question",
  "disease-to-learn",
  "todo",
  "literature-id",
  "inspiration",
] as const;
export type InboxItemKind = (typeof inboxItemKinds)[number];
export const inboxItemKindLabels = {
  "paper-idea": "论文想法",
  "clinical-question": "临床问题",
  "disease-to-learn": "待查疾病",
  todo: "待办",
  "literature-id": "文献标识符",
  inspiration: "灵感",
} as const satisfies Record<InboxItemKind, string>;

export const inboxItemStatuses = ["unprocessed", "filed", "dismissed"] as const;
export type InboxItemStatus = (typeof inboxItemStatuses)[number];
export const inboxItemStatusLabels = {
  unprocessed: "待整理",
  filed: "已归档",
  dismissed: "已忽略",
} as const satisfies Record<InboxItemStatus, string>;

export interface InboxItem {
  readonly id: EntityId;
  readonly kind: InboxItemKind;
  readonly status: InboxItemStatus;
  readonly content: string;
  readonly capturedAt: IsoDateTime;
  readonly sourceContext: string | null;
  readonly externalIdentifier: string | null;
  readonly filedToEntityId: EntityId | null;
}

export const ophthalmologySpecialties = [
  "anterior-segment",
  "retina",
  "glaucoma",
  "neuro-ophthalmology",
  "uveitis",
  "pediatric",
  "orbit",
] as const;
export type OphthalmologySpecialty = (typeof ophthalmologySpecialties)[number];
export const ophthalmologySpecialtyLabels = {
  "anterior-segment": "前节",
  retina: "眼底",
  glaucoma: "青光眼",
  "neuro-ophthalmology": "神经眼科",
  uveitis: "葡萄膜炎",
  pediatric: "儿童眼病",
  orbit: "眼眶",
} as const satisfies Record<OphthalmologySpecialty, string>;

export const lateralityValues = ["OD", "OS", "OU", "not-applicable"] as const;
export type Laterality = (typeof lateralityValues)[number];
export const lateralityLabels = {
  OD: "右眼",
  OS: "左眼",
  OU: "双眼",
  "not-applicable": "不适用",
} as const satisfies Record<Laterality, string>;

export interface CaseObservation {
  readonly id: EntityId;
  readonly label: string;
  readonly value: string | null;
  readonly laterality: Laterality;
  readonly evidenceRefIds: readonly EvidenceReference["id"][];
}

export interface DiagnosticTimelineItem {
  readonly id: EntityId;
  readonly order: number;
  readonly title: string;
  readonly finding: string;
  readonly interpretation: string;
  readonly evidenceRefIds: readonly EvidenceReference["id"][];
}

export interface DifferentialDiagnosisItem {
  readonly id: EntityId;
  readonly diagnosis: string;
  readonly evidenceFor: readonly string[];
  readonly evidenceAgainst: readonly string[];
  readonly disposition: "favored" | "less-likely" | "excluded";
}

export interface CaseFigure {
  readonly id: EntityId;
  readonly modality: string;
  readonly laterality: Laterality;
  readonly altText: string;
  readonly originalCaption: string | null;
  readonly chineseCaption: string;
  readonly sourceId: SourceRecord["id"];
  readonly figureNumber: string | null;
  readonly license: string | null;
  readonly storageMode: "metadata-only" | "local-approved-copy";
  readonly assetPath: string | null;
}

export interface CaseVocabularyEntry {
  readonly term: string;
  readonly meaningZh: string;
}

export type CaseVocabulary = readonly [
  CaseVocabularyEntry,
  CaseVocabularyEntry,
  CaseVocabularyEntry,
  CaseVocabularyEntry,
  CaseVocabularyEntry,
];

export interface CaseReport {
  readonly id: EntityId;
  readonly slug: string;
  readonly chineseTitle: string;
  readonly originalTitle: string;
  readonly specialty: OphthalmologySpecialty;
  readonly contentOrigin: "synthetic-demo" | "source-extracted";
  readonly selectionReason: string;
  readonly sourceIds: readonly SourceRecord["id"][];
  readonly evidenceReferences: readonly EvidenceReference[];
  readonly review: MedicalReviewMeta;
  readonly patient: {
    readonly alias: string;
    readonly synthetic: boolean;
    readonly ageBand: string;
    readonly sex: "female" | "male" | "not-reported";
  };
  readonly chiefComplaint: string;
  readonly presentIllness: string;
  readonly history: string | null;
  readonly medicationHistory: string | null;
  readonly observations: readonly CaseObservation[];
  readonly investigations: readonly CaseObservation[];
  readonly figures: readonly CaseFigure[];
  readonly diagnosticTimeline: readonly DiagnosticTimelineItem[];
  readonly finalDiagnosis: string;
  readonly differentials: readonly DifferentialDiagnosisItem[];
  readonly treatment: string | null;
  readonly followUpAndOutcome: string | null;
  readonly takeaways: readonly [string, string, string];
  readonly limitations: readonly string[];
  readonly vocabulary: CaseVocabulary;
  readonly relatedDiseaseId: EntityId;
}

export const lessonPriorities = ["emergency", "foundation", "advanced"] as const;
export type LessonPriority = (typeof lessonPriorities)[number];
export const lessonPriorityLabels = {
  emergency: "急症优先",
  foundation: "基础",
  advanced: "进阶",
} as const satisfies Record<LessonPriority, string>;

export const lessonStatuses = ["queued", "in-progress", "completed"] as const;
export type LessonStatus = (typeof lessonStatuses)[number];
export const lessonStatusLabels = {
  queued: "待学习",
  "in-progress": "学习中",
  completed: "已完成",
} as const satisfies Record<LessonStatus, string>;

export const imageModalities = [
  "slit-lamp",
  "fundus-photography",
  "OCT",
  "OCTA",
  "FFA",
  "ICGA",
  "FAF",
  "AS-OCT",
  "UBM",
  "B-scan",
  "visual-field",
  "corneal-topography",
  "pathology",
  "radiology",
] as const;
export type ImageModality = (typeof imageModalities)[number];
export const imageModalityLabels = {
  "slit-lamp": "裂隙灯/前节照相",
  "fundus-photography": "眼底照相",
  OCT: "光学相干断层扫描 OCT",
  OCTA: "OCT 血管成像 OCTA",
  FFA: "眼底荧光血管造影 FFA",
  ICGA: "吲哚菁绿血管造影 ICGA",
  FAF: "眼底自发荧光 FAF",
  "AS-OCT": "眼前节 OCT",
  UBM: "超声生物显微镜 UBM",
  "B-scan": "眼部 B 超",
  "visual-field": "视野检查",
  "corneal-topography": "角膜地形图/断层图",
  pathology: "病理",
  radiology: "放射影像",
} as const satisfies Record<ImageModality, string>;

export interface DiagnosticPathStep {
  readonly id: EntityId;
  readonly order: number;
  readonly title: string;
  readonly detail: string;
  readonly urgent: boolean;
  readonly evidenceRefIds: readonly EvidenceReference["id"][];
}

export interface LessonTest {
  readonly id: EntityId;
  readonly name: string;
  readonly purpose: string;
  readonly required: boolean;
  readonly evidenceRefIds: readonly EvidenceReference["id"][];
}

export interface ImagingReadingGuide {
  readonly modality: ImageModality;
  readonly lookFor: readonly string[];
  readonly caveat: string | null;
}

export interface DifferentialMatrixRow {
  readonly id: EntityId;
  readonly diagnosis: string;
  readonly distinguishingFeatures: string;
  readonly decisiveCheck: string;
}

export interface TreatmentDecisionNode {
  readonly id: EntityId;
  readonly prompt: string;
  readonly action: string;
  readonly nextNodeId: EntityId | null;
  readonly evidenceRefIds: readonly EvidenceReference["id"][];
}

export interface QuizQuestion {
  readonly id: EntityId;
  readonly prompt: string;
  readonly choices: readonly string[];
  readonly correctChoiceIndex: number;
  readonly explanation: string;
}

export interface DiseaseLesson {
  readonly id: EntityId;
  readonly slug: string;
  readonly chineseName: string;
  readonly englishName: string;
  readonly specialty: OphthalmologySpecialty;
  readonly priority: LessonPriority;
  readonly status: LessonStatus;
  readonly oneLineRecognition: string;
  readonly typicalPopulationAndRiskFactors: readonly string[];
  readonly symptoms: readonly string[];
  readonly redFlags: readonly string[];
  readonly signs: readonly string[];
  readonly diagnosticPath: readonly DiagnosticPathStep[];
  readonly tests: readonly LessonTest[];
  readonly imaging: readonly ImagingReadingGuide[];
  readonly differentialMatrix: readonly DifferentialMatrixRow[];
  readonly treatmentDecisionTree: readonly TreatmentDecisionNode[];
  readonly followUp: readonly string[];
  readonly commonPitfalls: readonly string[];
  readonly quiz: readonly QuizQuestion[];
  readonly blindImageChallenge: {
    readonly modality: ImageModality;
    readonly prompt: string;
    readonly answer: string;
    readonly assetPath: string | null;
  };
  readonly relatedCaseIds: readonly EntityId[];
  readonly relatedProjectIds: readonly EntityId[];
  readonly sourceIds: readonly SourceRecord["id"][];
  readonly evidenceReferences: readonly EvidenceReference[];
  readonly review: MedicalReviewMeta;
}

export const systemHealthStates = [
  "healthy",
  "attention",
  "unavailable",
  "not-configured",
] as const;
export type SystemHealthState = (typeof systemHealthStates)[number];
export const systemHealthStateLabels = {
  healthy: "正常",
  attention: "需关注",
  unavailable: "不可用",
  "not-configured": "未配置",
} as const satisfies Record<SystemHealthState, string>;

export const systemCheckKinds = [
  "application",
  "database",
  "syncthing",
  "database-backup",
  "restic-snapshot",
  "restore-drill",
  "device",
] as const;
export type SystemCheckKind = (typeof systemCheckKinds)[number];
export const systemCheckKindLabels = {
  application: "应用",
  database: "数据库",
  syncthing: "文件同步",
  "database-backup": "数据库备份",
  "restic-snapshot": "附件快照",
  "restore-drill": "恢复演练",
  device: "设备",
} as const satisfies Record<SystemCheckKind, string>;

export interface SystemCheck {
  readonly id: EntityId;
  readonly kind: SystemCheckKind;
  readonly label: string;
  readonly state: SystemHealthState;
  readonly checkedAt: IsoDateTime;
  readonly detail: string;
  readonly nextDueAt: IsoDateTime | null;
}

export interface DeviceStatus {
  readonly id: EntityId;
  readonly displayName: string;
  readonly platform: "linux" | "macos" | "mobile";
  readonly state: SystemHealthState;
  readonly lastSeenAt: IsoDateTime;
  readonly repositoryAlias: string | null;
  readonly branch: string | null;
  readonly lastCommitShortHash: string | null;
  readonly hasUncommittedChanges: boolean | null;
  readonly changedFileCount: number | null;
  readonly ahead: number | null;
  readonly behind: number | null;
  readonly latestTestResult: "passed" | "failed" | "not-run" | null;
}

export interface SystemStatus {
  readonly id: EntityId;
  readonly state: SystemHealthState;
  readonly summary: string;
  readonly generatedAt: IsoDateTime;
  readonly checks: readonly SystemCheck[];
  readonly devices: readonly DeviceStatus[];
}

export interface WorkbenchSeed {
  readonly meta: {
    readonly schemaVersion: "1.2.0";
    readonly fixtureDate: IsoDate;
    readonly synthetic: true;
    readonly locale: "zh-CN";
  };
  readonly today: TodayOverview;
  readonly projects: readonly Project[];
  readonly ward: {
    readonly encounters: readonly WardEncounter[];
    readonly summaries: readonly WardSummary[];
  };
  readonly calendar: readonly CalendarEvent[];
  readonly inbox: readonly InboxItem[];
  readonly reminders: readonly Reminder[];
  readonly cases: readonly CaseReport[];
  readonly learn: readonly DiseaseLesson[];
  readonly system: readonly SystemStatus[];
  readonly sources: readonly SourceRecord[];
}

export type ReadingKind = "case" | "lesson";
export type ReadingStatus = "queued" | "in-progress" | "completed";

export interface ReadingRecord {
  readonly id: EntityId;
  readonly kind: ReadingKind;
  readonly contentId: EntityId;
  readonly contentTitle?: string;
  readonly status: ReadingStatus;
  readonly bookmarked: boolean;
  readonly note: string | null;
  readonly startedAt: IsoDateTime | null;
  readonly completedAt: IsoDateTime | null;
  readonly updatedAt: IsoDateTime;
  readonly quizAnswers: Record<string, number>;
}

export interface PersonalKnowledgeEntry {
  readonly id: EntityId;
  readonly kind: ReadingKind;
  readonly title: string;
  readonly englishTitle: string | null;
  readonly specialty: OphthalmologySpecialty;
  readonly body: string;
  readonly sourceTitle: string;
  readonly sourceUrl: string | null;
  readonly sourceDate: IsoDate | null;
  readonly accessedAt: IsoDate;
  readonly doi: string | null;
  readonly pmid: string | null;
  readonly createdAt: IsoDateTime;
  readonly updatedAt: IsoDateTime;
}

# Ophth Workbench 首版数据模型

> 状态：MVP contract  
> 目标：为本地交互提供最小、可验证、可迁移的领域语义，而不是预先复制完整 PostgreSQL schema

本文是语义与边界说明；代码中的可执行类型以 [`packages/shared/src/types.ts`](../packages/shared/src/types.ts) 为准。下文 TypeScript 只展示与决策有关的核心字段，实现增减字段时应同步更新本文，不建立第二份完整 schema。

## 1. 建模原则

1. 字段服务于首版界面和可见用户任务，不因“以后可能需要”增加表。
2. 对象使用稳定字符串 ID；时间点使用带时区的 ISO 8601，日期使用 `YYYY-MM-DD`。
3. 原文未报告或尚不知的事实为 `null`，不猜测；空字符串只表示用户确实输入了空文本时的 UI 过渡态，不持久化。
4. 医学内容保留来源、日期、审核状态和证据引用。
5. Ward 是本轮简化的普通本地业务数据：不做字段级加密或专用审计表。合成 Ward 数据可用于 seed、测试和截图；用户的真实运行时记录不得进入这些产物、Git 或外部 AI。
6. 每个内置 Case 内嵌恰好 5 条英中专业词汇，供 Today 首页只读展示；它不是词汇复习模型，`vocabulary_items` 实体、复习队列和统计不在首版契约中。
7. Todo List 使用独立的 `Reminder` 实体。它不复用 `TodayTask` 或 `InboxItem(kind="todo")`：TodayTask 是当日聚合内容，Inbox 的“已归档”也不等于提醒事项的“已完成”。
8. 个人整理材料和阅读进度使用独立集合；完成阅读、收藏和自测不改变内置医学材料的审核元数据。

## 2. 通用类型

```ts
type EntityId = string;
type IsoDate = string; // YYYY-MM-DD
type IsoDateTime = string; // ISO 8601 with offset or Z

type ReviewStatus = "pending" | "reviewed" | "needs-update";

type SourceRef = {
  id: EntityId;
  title: string;
  authors: string[];
  publishedAt: IsoDate | null;
  url: string | null;
  doi: string | null;
  pmid: string | null;
  accessedAt: IsoDate | null;
};

type EvidenceRef = {
  sourceId: EntityId;
  locator: string; // section/table/figure/page 等人可复核位置
  note: string | null;
};
```

合成或演示内容通过来源类型和 seed 元数据标记；`reviewStatus` 保留在模型中，Case / Learn 页面不展示审核状态或审核流程。

## 3. 实体契约

### 3.1 Project

```ts
type ProjectStatus =
  | "idea"
  | "protocol"
  | "ethics"
  | "data-collection"
  | "cleaning"
  | "analysis"
  | "drafting"
  | "coauthor-review"
  | "submission-ready"
  | "submitted"
  | "under-review"
  | "revision"
  | "accepted"
  | "proof"
  | "published";

type Project = {
  id: EntityId;
  name: string;
  shortCode: string;
  researchQuestion: string;
  status: ProjectStatus;
  nextAction: string; // 首版必填，且只有一个当前动作
  deadline: IsoDate | null;
  targetJournal: string | null;
  manuscriptId: string | null;
  reviewRound: number | null;
  repositoryAlias: string | null;
  folderAlias: string | null;
  blocker: string | null;
  note: string | null;
  lastActivityAt: IsoDateTime;
  sections: ProjectSection[];
  progress: { completedItems: number; totalItems: number; blockedItems: number };
};
```

校验：`name`、`shortCode`、`researchQuestion`、`nextAction` 去除首尾空白后不得为空；`reviewRound` 若非 `null` 必须是非负整数。`progress` 由可验证的 `sections` 计数而来，不存储主观“完成百分比”。

新增与编辑保留稳定 ID；章节状态更新同步重算 `progress`。`accepted`、`proof`、`published` 纳入已完成分组，仍可查阅和编辑。

### 3.2 WardEncounter

```ts
type WardRole = "primary-care" | "first-assistant" | "second-assistant" | "surgeon" | "consultation";

type WardEncounter = {
  id: EntityId;
  date: IsoDate;
  patientName: string;
  synthetic: boolean;
  primaryDiagnosis: string;
  diagnosisCategory: WardDiagnosisCategory;
  laterality: "OD" | "OS" | "OU" | null;
  role: WardRole;
  procedure: string | null;
  note: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
};
```

校验：`patientName` 与 `primaryDiagnosis` 不得为空。界面按用户每周科室汇报需要直接显示姓名，但不增加住院号或原始病历文本字段。seed/fixture 必须为 `synthetic: true`；用户自己的运行时记录可为 `false`。此为个人工作量记录，不是完整临床档案。

### 3.3 CalendarEvent

```ts
type CalendarEventType =
  | "schedule"
  | "deadline"
  | "submission-reminder"
  | "revision-countdown"
  | "ward-task"
  | "learning-task"
  | "recurring-review"
  | "backup-check";

type CalendarEvent = {
  id: EntityId;
  title: string;
  type: CalendarEventType;
  status: "scheduled" | "done" | "cancelled";
  startsAt: IsoDateTime;
  endsAt: IsoDateTime | null;
  allDay: boolean;
  linkedEntityId: EntityId | null;
  location: string | null;
  note: string | null;
  recurrence: string | null;
  isDeadline: boolean;
};
```

校验：`endsAt` 若存在不得早于 `startsAt`。`isDeadline` 为显式语义，截止日期必须同时有文字/图标表达，不能仅靠颜色区分。

### 3.4 InboxItem

```ts
type InboxItemKind =
  | "paper-idea"
  | "clinical-question"
  | "disease-to-learn"
  | "todo"
  | "literature-id"
  | "inspiration";

type InboxItem = {
  id: EntityId;
  content: string;
  kind: InboxItemKind;
  status: "unprocessed" | "filed" | "dismissed";
  capturedAt: IsoDateTime;
  sourceContext: string | null;
  externalIdentifier: string | null;
  filedToEntityId: EntityId | null;
};
```

校验：`content` 去除首尾空白后不得为空。“归档”不等于删除；删除操作需确认。

### 3.5 Reminder

```ts
type Reminder = {
  id: EntityId;
  title: string;
  createdAt: IsoDateTime;
  dueAt: IsoDateTime | null;
  location: string | null;
  completedAt: IsoDateTime | null;
};
```

校验：`title` 去除首尾空白后不得为空，持久化时只保存整理后的值；`location` 去除首尾空白后为空时保存为 `null`；`dueAt` 若存在必须是合法的带时区 ISO 8601 时间。`completedAt !== null` 是唯一完成语义：勾选未完成事项时写入当前时间，反选时恢复为 `null`，不再保存一份可能冲突的布尔值。

`/todo-list` 的读模型先显示未完成组，再显示已完成组。未完成事项按 `dueAt` 升序排列，有截止时间的事项在无截止时间事项之前，同一截止规则下以较新的 `createdAt` 优先；已完成事项按 `completedAt` 降序排列。Today 只选择 `completedAt === null` 的事项并使用同一未完成排序作为紧凑预览；两个页面不得保存重复副本。

`removeReminder(id)` 返回被删除的完整 `Reminder | null`，`restoreReminder(reminder)` 接收该原对象。撤销必须保留原 ID、标题、`dueAt`、`location`、`createdAt` 与 `completedAt`，不得通过新增逻辑重建一条近似记录。恢复时重新写入集合，可见顺序由上述 selector 根据字段重新派生。

### 3.6 CaseSample

```ts
type CaseSection = {
  key: string;
  title: string;
  content: string | null;
  evidence: EvidenceRef[];
};

type CaseVocabularyEntry = {
  term: string;
  meaningZh: string;
};

type CaseVocabulary = readonly [
  CaseVocabularyEntry,
  CaseVocabularyEntry,
  CaseVocabularyEntry,
  CaseVocabularyEntry,
  CaseVocabularyEntry,
];

type CaseSample = {
  id: EntityId;
  titleZh: string;
  titleEn: string;
  whySelected: string;
  source: SourceRef;
  reviewStatus: ReviewStatus;
  reviewedAt: IsoDateTime | null;
  sections: CaseSection[];
  vocabulary: CaseVocabulary;
  relatedDiseaseIds: EntityId[];
};
```

内置 Case 是合成高保真内容，不表示已通过学校权限执行了检索；个人材料另存于 `personalEntries`。`vocabulary` 只保存首页所需的英文术语与中文含义，不增加独立 ID、定义、例句、掌握度或复习状态；Today 通过已有 `caseReportIds` 从首篇 Case 派生展示，不复制词汇数据。任何未在来源中报告的 section 保持 `content: null`。

### 3.7 DiseaseSample

```ts
type DiseaseSample = {
  id: EntityId;
  nameZh: string;
  nameEn: string;
  recognition: string;
  redFlags: string[];
  sections: Array<{
    key: string;
    title: string;
    content: string | null;
    evidence: EvidenceRef[];
  }>;
  sourceIds: EntityId[];
  reviewStatus: ReviewStatus;
  updatedAt: IsoDate;
};
```

治疗内容必须有来源和更新日期，审核元数据保留在模型中。学习用途和系统边界集中写入设置与文档，不在阅读页重复通用声明。

### 3.8 JournalEntry

```ts
type JournalEntry = {
  id: EntityId;
  date: IsoDate;
  summary: string;
  decisions: string[];
  testsRun: string[];
  blockers: string[];
  nextActions: string[];
  repositoryAlias: string | null;
  containsSensitiveData: false;
};
```

首版仅允许合成样例或用户主动输入的摘要，不存储完整命令历史、原始 prompt、绝对路径、密钥或患者信息。

### 3.9 ReadingRecord

```ts
type ReadingRecord = {
  id: EntityId;
  kind: "case" | "lesson";
  contentId: EntityId;
  status: "queued" | "in-progress" | "completed";
  bookmarked: boolean;
  note: string | null;
  startedAt: IsoDateTime | null;
  completedAt: IsoDateTime | null;
  updatedAt: IsoDateTime;
  quizAnswers: Record<string, number>;
};
```

`kind + contentId` 在集合中唯一，并引用已有内置内容或对应类型的个人材料。未操作内容按待阅读显示，不预填完成记录。状态为 `completed` 时才有 `completedAt`；开始、完成与更新时间保持顺序。再次收藏或修改笔记不重置已完成时间，重新打开阅读则清空完成时间。

`quizAnswers` 以真实问题 ID 映射从零开始的选项索引；校验题目存在且索引在选项范围内。答题结果从提交选项与题目答案派生，不存另一份可漂移的分数。Case 与个人材料的 `quizAnswers` 必须为 `{}`；个人材料不生成自测。笔记作为纯文本保存，空白内容规范化为 `null`。

### 3.10 个人 Case / Learn 整理材料

`personalEntries` 的类型为 `PersonalKnowledgeEntry`：保存稳定 `id`、`kind`（`case` / `lesson`）、`title`、可空 `englishTitle`、`specialty`、纯文本 `body`、`sourceTitle`、可空 `sourceUrl` / `sourceDate` / `doi` / `pmid`、查阅日期 `accessedAt` 及 `createdAt` / `updatedAt`。标题、正文、来源题名非空，查阅日期必填。个人材料与内置 `CaseReport` / `DiseaseLesson` 分开，不借用其审核状态、医学事实或固定词汇结构。

来源 URL 只接受 HTTP/HTTPS，拒绝包含用户名或密码的地址；日期验证实际日历有效性，可空字段保持 `null`。正文以文本呈现，保存时不解析为 HTML，也不抓取来源网页。编辑保留原 ID、类型和创建时间。删除同时移除该材料关联的 `ReadingRecord`；撤销恢复材料、阅读状态、收藏、笔记与原时间戳。

### 3.11 个人材料内容包

`KnowledgePackage` 是独立文件格式，包含 `format: "ophth-personal-library"`、`version: 1`、导出时间 `exportedAt`、`personalEntries` 和 `readingRecords`。它不是完整工作台快照，不改变浏览器 snapshot 版本。导出字段采用白名单；关闭学习记录选项时 `readingRecords` 为 `[]`。

包内材料 ID、阅读 ID、阅读的 `kind + contentId` 分别唯一；阅读只能引用包内对应类型的个人材料，不包含内置课程答案。日期、URL、来源和阅读状态复用现有校验，未知字段不进入合并结果。格式、版本、字段或引用无效时整包拒绝；文件最大 10 MB。

合并按材料 ID 判断：新 ID 连同关联学习记录追加，原 ID、来源和时间保留；同 ID 且字段相同为“已存在”，字段不同为“冲突”，两者连同包内学习记录都跳过。不同 ID 不按标题或 DOI 自动折叠。只有新增阅读记录的 ID 与当前记录冲突时生成新阅读 ID，内容引用和时间保持不变。合并不修改其他工作集合或已有阅读记录；重复导入同一包不会新增副本。

## 4. Snapshot 与聚合读模型

顶层 `WorkbenchSeed` 只是合成启动数据契约：

```ts
type WorkbenchSeed = {
  meta: { schemaVersion: "1.2.0"; fixtureDate: IsoDate; synthetic: true; locale: "zh-CN" };
  today: TodayOverview;
  projects: Project[];
  ward: { encounters: WardEncounter[]; summaries: WardSummary[] };
  calendar: CalendarEvent[];
  inbox: InboxItem[];
  reminders: Reminder[];
  cases: CaseReport[];
  learn: DiseaseLesson[];
  system: SystemStatus[];
  sources: SourceRecord[];
};
```

`TodayOverview` 保存当日任务和源对象 ID，是页面组合清单，不复制 Projects、Ward、Calendar、Case 或 Learn 实体。Todo List 完整页和 Today 预览都从独立的可变 `Reminder` 集合读取；页面最终读模型由这些源对象派生：

```ts
type TodayView = {
  date: IsoDate;
  learningFocus: DiseaseSample | null;
  featuredCases: CaseSample[];
  topProjectAction: Pick<Project, "id" | "name" | "nextAction" | "deadline"> | null;
  events: CalendarEvent[];
  wardCount: number;
  inboxCount: number;
  incompleteReminders: Reminder[];
};
```

日界线统一按 `Asia/Shanghai` 计算，在上海午夜和窗口恢复时更新页面。Review 的学习完成数按 `ReadingRecord.completedAt` 归入含今天在内的近 7 个自然日，不计未来完成日期；Ward 统计使用同一日期范围。`incompleteReminders` 只含 `completedAt === null` 的事项。派生数据不反向写回源对象，避免两份数据漂移；新增、完成切换、删除和撤销 Reminder 必须通过 store action 写回其源集合。

持久化继续使用 `ophth-workbench:v1` 与顶层 `version: 1`。`reminders`、`readingRecords`、`personalEntries` 是加法字段：旧 v1 snapshot 缺少对应集合时规范化为 `[]`，保留其他既有集合。已有 Reminder 缺少 `dueAt` / `location` 时补 `null`，空白地点也规范化为 `null`；非法时间或非字符串地点会导致快照校验失败，不静默修改原记录。只有全新状态使用 `WorkbenchSeed.reminders`，个人材料与阅读记录初始为空。

本地 JSON 导出、导入和整库重置覆盖全部可变集合，包含个人材料、学习记录和 Ward 操作记录。导入先校验个人材料，再检查学习记录的内容引用、状态、时间及答案；任何无效记录使整份快照被拒绝，保存失败不替换现有数据。重置恢复工作模块合成样例并清空个人材料、学习记录与 Ward 操作记录。`WorkbenchSeed.meta.schemaVersion` 是合成样例版本，不等于浏览器 snapshot 主版本。

## 5. 删除、恢复和审计

首版不建设通用审计事件库。Ward 仅在同一浏览器 snapshot 中保留最小操作元数据（`action`、随机 `recordId`、`occurredAt`），不复制患者姓名、诊断、操作或备注。其余最小行为是：

- 归档优先于删除；
- 删除前明确显示对象名称和影响；
- 可在当前会话中安全实现撤销时提供 Undo，否则如实告知无法恢复；
- Reminder 删除返回完整原对象；紧接删除的 Undo 原样恢复该记录，不生成新 ID、字段值或时间戳；可见顺序继续由 `dueAt`、`createdAt` 和 `completedAt` 派生；
- 个人材料删除同时返回原条目与关联学习记录，撤销完整恢复并拒绝重复 ID，不留下无来源的学习记录；
- “重置演示数据”会覆盖所有本地状态，需二次确认，不设隐藏自动兜底。

这份本地元数据不是不可抵赖审计。未来需要多人使用、正式审计或临床系统对接时，再引入服务端 append-only audit events，不在当前 MVP 伪实现。

## 6. 持久化与 PostgreSQL 映射原则

MVP snapshot 是交互契约，不是未来关系模型的一比一设计。迁移到 PostgreSQL 时：

- 将 Projects、Ward、Calendar、Inbox、Reminder、Case、Disease、Sources 拆为各自表和关系表；
- 对外保持 ID、枚举值、时间和 `null` 语义；
- 导入前对 snapshot 执行 schema 验证，生成导入报告，不静默修复事实字段；
- 数据库变更必须有 migration、回滚说明和测试；
- 活跃数据库文件不进入 Git 或 Syncthing。

## 7. 合成数据规则

- 合成患者姓名必须显然为虚构，例如“模拟患者 W-024”，不采用可能指向真人的姓名。
- 时间、诊断、手术与备注的组合不得来自真实个案的去标识版。
- 文献样例若使用真实题录，不得捏造其正文事实或许可；最小风险做法是将整条标记为合成教学样例。
- 截图、测试失败输出和导出固定件使用同一套合成性检查。

## 8. 验收

- [ ] 所有输入边界均运行 schema 验证，错误能定位到字段。
- [ ] 不支持的枚举、无效日期、空必填项不会被持久化。
- [ ] 缺失的医学事实保持 `null`，重要内容可见来源和日期，审核信息保留在模型中。
- [ ] Today 从源对象派生，不保存第二份项目或 Ward 记录。
- [ ] 每个内置 Case 恰有 5 条非空且不重复的英中词汇；Today 只读派生展示，不提供词汇卡、导航入口、复习状态或统计。
- [ ] Ward 模型无字段级加密、专用审计库或真实 PHI 固定件。
- [ ] Reminder 标题非空，`dueAt` 为合法可空时间，空地点规范化为 `null`，完成状态只由 `completedAt` 表达；新增、完成和重新打开在刷新后保留。
- [ ] 完整页按未完成/已完成分组，Today 只派生未完成预览；两处通过同一集合和 store actions 保持一致。
- [ ] 删除前使用带具体标题的行内确认组；撤销恢复同一对象的 ID、全部字段和时间戳，可见排序由字段重新派生。
- [ ] 旧 v1 snapshot 缺少 `reminders` 时补为空数组，旧 Reminder 缺少 `dueAt`/`location` 时补 `null`，并保留其他集合；导出与重置包含 Reminder，且页面不发起第三方任务请求。
- [ ] 个人材料、阅读状态、收藏、笔记与自测答案经校验后本地保存，刷新和快照恢复保留；联动删除可完整撤销，近 7 天回顾由实际完成时间派生。
- [ ] 浏览器 snapshot 含版本号，可显式导出和重置；格式损坏时回退合成 seed，不声称自动修复。

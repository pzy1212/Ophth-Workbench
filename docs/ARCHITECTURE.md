# Ophth Workbench 当前架构

## 1. 决策摘要

应用是单用户的本地优先工作台。浏览器可独立运行，也可连接私人服务，通过同源 API 同步完整快照。

- 以 `apps/web` 的 Next.js 模块化单体为运行边界。
- 开发与运维入口都只监听本机回环地址，不对公网发布；手机/Mac 需要后续配置私网 HTTPS 入口。
- 用版本化合成数据启动，用浏览器本地存储保留交互结果。运行时数据不进入仓库。
- 数据访问通过 store actions；同步适配器连接同源 Next.js API 与 PostgreSQL，不要求各业务页面直接访问数据库。
- `services/sync` 提供数据库迁移、固定镜像的 Compose 配置与用户级 systemd 模板；`scripts/sync` 提供配置、启动、备份、隔离恢复与激活脚本。
- `scripts/learning`、`scripts/submissions`、`scripts/ward` 提供可选的学习任务、投稿跟踪和排班表识别。

## 2. 上下文和运行边界

```text
单用户
  └─ 本机浏览器
       └─ Next.js Web UI
            ├─ 功能模块（Today / Todo List / Projects / Ward / Calendar / Inbox / Review / Case / Learn）
            ├─ 共享设计系统与类型
            └─ Store 接口
                 ├─ 版本化合成种子 + 浏览器本地存储
                 └─ 可选同步适配器
                      └─ 同源 Next.js /api/sync API + 单用户会话
                           └─ PostgreSQL 完整快照 + 版本条件写入
                                └─ 仓库外 pg_dump 备份 + 隔离恢复校验
```

浏览器、私人服务与源码仓库是不同的边界：

- 仓库只包含源码、文档和明确标注的合成样例。
- 浏览器存储是可丢失的运行时数据，仍支持手动 JSON 快照。只有用户明确连接服务后，完整快照才参与同步；本地保存失败或版本冲突时暂停服务端操作。
- PostgreSQL 数据、凭据、备份和恢复配置必须放在仓库外。备份定时器针对已到达服务器的数据，不包含仍离线或尚未确认同步的浏览器修改。
- 运维 Web 服务监听 `127.0.0.1:3010`，默认数据库端口绑定 `127.0.0.1:15432`。跨设备访问可选配 Tailscale，配置步骤见 [SYNC_OPERATIONS.md](SYNC_OPERATIONS.md)。

## 3. 模块边界

| 模块 | 首版职责 | 不得承担 |
| --- | --- | --- |
| App Shell | 八个主要模块导航、独立 Settings 工具入口、上下文页头、键盘命令与快速记录、响应式布局 | 直接实现数据库写入，或添加顶部搜索/Inbox/快速记录按钮 |
| Today | 聚合当日学习、Case 词汇、科研下一步、日程、Ward 摘要与未完成 Reminder 预览；复用待办新增、编辑、完成、删除与撤销动作 | 复制完整待办历史，或自行实现 Projects、Ward、Calendar 的编辑逻辑 |
| Todo List | `/todo-list` 的新增表单、未完成/已完成分组、完成切换、确认删除与精确撤销 | 外部任务账号、API、同步或通知 |
| Projects | 新增与修订、阶段、章节进度、下一步、截止与阻塞、完成项目回看 | Git 扫描或设备代理 |
| Ward | 快速记录与修订、历史日/周/月统计、当前范围本地 CSV | 病历系统、诊断或处方支持 |
| Calendar | 任意日期查看、日程/截止日期编辑及完成/取消状态 | 外部日历同步 |
| Inbox | 快速捕获、修订和类型化归档；当天记录供 Today 只读派生 | 自动内容分类 |
| Case / Learn | 内置样例与个人纯文本整理材料、库内筛选、阅读状态、收藏、笔记和 Learn 自测；内置 Case 词汇供 Today 只读展示 | 自动文献检索、AI 摘要、机构登录；独立词汇复习 |
| Review | 近 7 天实际完成阅读和 Ward 汇总、当前项目与待处理日程 | 把样例数量或打开页面次数当成完成数量 |
| Daily Journal | 合成安全日志样例或手动条目 | 读取完整 shell 历史或原始提示词 |
| Settings / Sync | 同源服务登录、首次数据选择、整体版本冲突处理、双份快照导出与真实备份状态 | 逐条自动合并、多用户权限、第三方同步账号 |

跨模块聚合只通过 ID 引用和只读 selector 完成。`Today` 不拥有 Projects、Ward、Calendar、Case 词汇或 Reminder 的独立副本；首页词汇由首篇精选 Case 派生，Todo List 预览则筛选同一 `Reminder` 集合中的未完成项。完整页与预览都通过 Todo List 的 store actions 修改源记录，不复用 `InboxItem(kind="todo")` 或 Calendar：Inbox 的“已归档”不等于待办“已完成”，Calendar 也不应被 checkbox 隐式改写。

Todo List 的最小 action 契约包含 `addReminder`、完成切换、`removeReminder` 和 `restoreReminder`。Today 以标题和可选截止时间调用新增 action，完整页还可提交地点；两个表面共享完成、删除和撤销 action。`removeReminder` 返回被删除的完整 `Reminder | null`，`restoreReminder` 接收该原对象并重新写入集合，保留 ID、所有字段和时间戳，而不是再次调用新增 action。存储数组位置不是契约：未完成显示顺序由 `dueAt` 与 `createdAt` 派生，已完成显示顺序由 `completedAt` 派生。

Case / Learn 的静态 `CaseReport` / `DiseaseLesson` 与可变的 `personalEntries` 分开。个人条目保存纯文本正文和来源元数据；`readingRecords` 用内容类型与 ID 关联阅读状态、收藏、笔记和自测答案，不改写医学来源或审核元数据。删除个人材料与关联学习记录是同一 store 操作，撤销一并恢复。来源 URL 只作材料字段与用户主动打开的链接，保存时不发起来源抓取；已连接的私人同步服务可随完整快照接收该字段。

个人材料迁移使用独立的 `knowledge-package.ts` 边界：仅显式复制个人材料字段与包内关联阅读字段，不导出工作集合、内置教学内容或未知扩展字段。`importPersonalLibrary` 在确认时重新对当前记录计算合并计划，只追加新 ID；同 ID 已存在或内容冲突时保留本地。先原子写入完整 snapshot，成功后发布新的内存状态；损坏快照不通过内容包覆盖，交给 Settings 的完整恢复流程处理。

日期派生统一按上海时区计算。`useWorkbenchDate` 在午夜、窗口焦点与可见性恢复时通知页面，并用稳定的服务端占位配合 hydration；Ward 的默认统计日期跟随今天，手动选择的历史日期保留。

## 4. 层次和依赖方向

```text
routes/pages → feature components → domain actions/selectors → store interface
       ↘ shared UI/tokens         ↘ schemas/types
```

依赖只能向右：

1. 页面负责组合，不直接解析存储字符串。
2. 模块动作负责验证和状态转换。
3. 数据边界用 schema 验证；存储中未报告的可空事实保持 `null`，不用空字符串伪装已知值。
4. 共享 UI 不导入业务模块；业务模块不跨目录修改对方内部状态。

## 5. MVP 存储协议

本地存储必须包含顶层包装，以便格式可识别、可重置：

```ts
type WorkbenchSnapshot = {
  version: 1;
  syncBinding?: SyncBinding; // 仅当前浏览器使用，不进入同步载荷或可迁移导出
  inboxItems: InboxItem[];
  projects: Project[];
  wardEncounters: WardEncounter[];
  calendarEvents: CalendarEvent[];
  reminders: Reminder[];
  readingRecords: ReadingRecord[];
  personalEntries: PersonalKnowledgeEntry[];
  auditEvents: LocalAuditEvent[];
};
```

- key 应带应用前缀和 schema 主版本，例如 `ophth-workbench:v1`。
- 初次启动创建空白快照。合成样例用于测试及旧快照兼容。
- `reminders` 是对 v1 snapshot 的加法扩展，继续使用 `ophth-workbench:v1` 与 `version: 1`。读取不含该字段的旧 snapshot 时补为 `[]` 并保留所有既有集合；只有完全没有本地 snapshot 的首次启动才装载合成 Reminder seed。
- `readingRecords` 与 `personalEntries` 同样是 v1 加法字段，旧快照缺少时各补 `[]`；存在时按记录结构、内容引用和日期校验，不静默丢弃无效记录。
- 读取失败时本次会话回退到合成 seed 并保留原字节；设置页提供原始快照下载、重试读取、有效副本导入和显式重置。不会自动修复损坏数据。
- 破坏性 schema 变更需要显式 migration；不能只改 seed 或 key 来规避迁移。
- 本地导出、导入和重置覆盖工作记录、`readingRecords`、`personalEntries` 与 Ward 操作记录；重置清空个人材料和学习记录，恢复工作模块合成样例。
- 重置先删除持久化快照，成功后才替换页面内存；删除失败返回失败结果并保留原记录、未保存内容及恢复/冲突状态。Settings 保留确认区域供取消或明确重试，普通保存重试不会执行失败的重置。
- `snapshot-schema.ts` 校验每条记录、枚举、日期、嵌套章节和集合内 ID 唯一性；项目进度从有效章节派生。旧 `patientAlias` 迁移到 `patientName`。
- 导入先在浏览器解析和预览数量，再确认替换；store 二次校验并先写 `localStorage`，成功后更新内存。写入失败保留原有内存状态与磁盘快照。
- 每次读取或成功保存后保留对应存储原文版本；普通写入前比较当前存储版本。存在不同有效版本时进入 `conflict`，保留本页内存和存储内容；已检测冲突不会由普通编辑、重试或材料合并自动解除。`sessionStorage` 事件不参与工作台更新。
- Settings 可下载本页 JSON 与存储版本；确认后才能放弃本页更改并载入最新已保存版本。完整快照导入、空白工作台和重置仍按其显式确认执行。版本比较不是跨标签页事务锁，不保证两个标签页在同一时刻交错写入的互斥。
- 新阅读记录分配 ID 时避开已有阅读 ID；导入记录可保留原 ID，后续收藏、笔记或进度操作不会制造集合内重复 ID。
- 笔记、自测和个人材料编辑器独立保存草稿及编辑基线，不因已保存内容变化而重新挂载。检测到外部版本变化且存在草稿时暂停提交，直到用户明确选择版本；材料比较完整编辑字段及时间，不仅比较 `updatedAt`。外部删除材料时，详情页保留已打开的编辑器以便复制草稿，不把原编辑转换为新增。
- 五个工作模块的单条删除返回完整对象，撤销恢复同一 ID、时间与元数据；Ward 创建、修订、删除与恢复追加不含正文的本地操作事件。
- 本地存储本身不提供自动备份或多端同步；可选服务负责版本核对和服务器备份。明文存储、清理丢失风险、同步状态与手动快照说明集中在 Settings，保存错误发生时显示可恢复反馈。
- Review 默认跟随上海今天，手动选定的历史截至日期保持固定。七日阅读与 Ward 使用同一区间 selector；报告复用这些规则。项目、Inbox、待办和日程为当前状态，没有历史状态快照；阅读只保留目前的完成时间，不虚构重复完成历史。

## 6. 私人同步与服务端存储

同步使用完整 v1 快照，不把业务集合拆分为独立服务端 CRUD。迁移及同步保留：

- 领域 ID（不依赖数组下标）、ISO 8601 时间和显式 `null` 语义；
- `list/get/create/update/delete` 的 store 行为契约；
- 项目阶段、Inbox 类型和 Ward 角色的稳定枚举；
- Reminder 的稳定 ID、创建时间和可空完成时间；
- Reminder 的可空截止时间、地点，以及删除后恢复完整原记录的行为；
- 个人材料与学习记录的关联、来源字段、状态与时间、联动删除和撤销语义；
- 内容来源、日期、审核状态和 evidence reference。

服务端迁移位于 `services/sync/migrations`，由运维启动脚本显式运行，HTTP 请求不执行 DDL。API、数据库和备份恢复分别通过边界验证。维护和回滚步骤见 [SYNC_OPERATIONS.md](SYNC_OPERATIONS.md)。

- `/api/sync/status` 返回配置、会话及可用的备份时间；`/api/sync/session` 创建/退出单用户会话；`/api/sync/snapshot` 读取或条件写入完整快照。
- 鉴权配置使用服务密码的 scrypt 散列；初始登录密码单独保存在仓库外的受限凭据文件，会话令牌只以散列存入数据库；浏览器使用 HttpOnly、SameSite=Strict Cookie，HTTPS 入口启用 Secure。写请求校验实际 Host、允许的 Origin 与 JSON 类型，拒绝跨站来源；快照请求上限为 10 MB。
- `serverId` 标识服务器数据代次，`revision` 是单调递增版本，`contentHash` 是规范化完整快照的 SHA-256。写入携带服务器身份、预期版本与 mutation ID，数据库事务锁定当前版本后比较，过期版本返回冲突；同一 mutation 的有效重试返回原确认结果。
- 浏览器的 `syncBinding` 保存上次确认的身份、版本和散列，只留在本地。首次登录不自动上传或覆盖；用户需在 Settings 比较数量并确认使用本机或服务器数据。
- 已连接浏览器在修改后、轮询和恢复在线/可见时核对版本。只有一方修改时可自动上传或载入；双方都有修改时保留两份，允许分别导出并明确选择。当前按整份快照解决冲突，不逐条自动合并。
- 本地导入、清空与重置解除原同步关系，并推进本地 epoch；返回较晚的请求不得恢复旧绑定或覆盖新工作台。备份恢复生成新的 `serverId` 并清除旧会话与 mutation 确认记录，客户端重新登录和选择数据后再同步。
- 已打开的页面断线后继续保存本地修改，重连时核对版本；这不提供离线冷启动、页面关闭后的后台同步或跨标签页数据库事务。
- 每日定时器使用 `pg_dump` 逻辑备份；每份备份在独立数据库恢复并核对结构与内容，成功后发布备份清单与状态。正式恢复保留原库，先生成新的恢复数据库及配置，再由显式激活切换；数据库目录不作为文件同步。

## 7. 非功能底线

- 中文优先，疾病名、影像术语和文献题名保留必要英文。
- 核心操作可用键盘完成，焦点可见；桌面和移动宽度均可用。
- 异步界面有 loading / empty / error / retry；破坏性动作有确认和可理解的恢复路径。
- 测试、截图、seed 和文档只使用明确的合成数据。
- Ward 数据不发往外部 AI、分析、日历标题或通知。
- 医学内容是学习材料，不表述为针对具体患者的诊断或处方。

## 8. 验收

- [ ] 不连接数据库和外部服务也能启动并完成核心交互。
- [ ] `/todo-list` 可新增带可选截止时间与地点的事项，按未完成/已完成分组，并支持完成、重新打开、确认删除与精确撤销；刷新后本地修改仍在。
- [ ] Today 只显示 `completedAt === null` 的 Reminder 预览，支持标题/时间快速新增、完成、确认删除和撤销，并与完整页共享同一 store 数据。
- [ ] 页面不直接依赖 `localStorage` 或数据库，存储通过 store 和同步适配器边界访问。
- [ ] 旧 v1 snapshot 缺少 `reminders` 时迁移为空数组，不覆盖 Projects、Ward、Calendar、Inbox 或审计元数据。
- [ ] 旧快照缺少个人材料或学习记录集合时补空；新增集合可导出恢复，个人材料删除与学习记录一起撤销。
- [ ] 含 Ward 的完整快照只在用户明确连接后传到其同源私人服务。
- [ ] 仓库扫描不发现真实患者数据、密钥、`.env` 或运行时导出。
- [ ] 设计和数据契约与 `DESIGN_SYSTEM.md`、`DATA_MODEL.md` 一致。

## 9. 已知限制

浏览器数据可被清理，服务器只能备份已同步到达的数据。自动备份与数据库默认位于同一 Linux 主机，不能替代其他介质上的副本。同步按完整快照核对，冲突需要用户选择，无逐条合并、多用户权限或第三方任务集成。

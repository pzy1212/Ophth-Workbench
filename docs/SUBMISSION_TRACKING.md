# 本机投稿跟踪

主页「项目与论文」显示跟踪稿件与本地科研项目。使用 Projects 的「投稿跟踪」查看状态原文、日期和历史。可连接支持的期刊平台，包括 Springer Nature、BMMB 和 IOVS。

按项目 ID 关联的稿件在首页只显示一次，完整写作任务和下一步在 Projects 中管理。

稿件当前状态与规范历史标签统一使用英文小写，例如 `with editor`、`under review`、`revision requested`、`accepted`；暂停跟踪显示 `tracking paused`。首页论文列表中的本地项目状态同样显示英文。期刊原始状态句保留原文，后台状态码、历史及日期不因显示语言变化而改写。

## 状态读取的可复现性

状态来自后台实际读取的期刊页面。Snapp 详情页只使用与登记稿件身份匹配的 `CURRENT STATUS` 区域，保留原始句子和该区域的 `Last update`；说明段落和历史进度清单不作为当前状态。运行时没有 AI 看图判断、人工指定稿件阶段或按某篇稿件 ID 特判。

标准化先统一大小写、空白和撇号，再剥离固定句首 `Your submission is ` 或 `Your manuscript is `，对剩余内容做完整词组匹配。例如，`Your submission is in peer review` 归为 `under-review`。期刊当前状态原文 `We've received your submission and are now running technical checks` 按整句归为 `technical-check`。否定、条件、未来时和未支持的复合语句不会按包含关键词猜测，未知句子保留原文和 `unknown`。规则见 [解析器](../scripts/submissions/parser.mjs)。

可独立重复运行的 [DOM 回放测试](../scripts/submissions/status-replay.test.mjs) 使用 [合成详情页](../scripts/submissions/fixtures/snapp-peer-review.html)，调用生产 DOM 提取器、解析器与后台任务函数；相同页面重复读取结果一致，改变当前状态区才改变结果，缺失状态区或稿件身份不匹配时不产生可入库状态。此测试不访问账号、不读取正式数据库，也不替代真实网站的在线重抓核验：

```bash
node --test scripts/submissions/status-replay.test.mjs
```

状态入库仍由正常后台刷新产生：保留 `rawStatus`、期刊状态日期和实际读取时间；同一原文、归类及期刊日期的重复读取只更新检查时间，沿用现有历史幂等规则。修正规则不会直接重写已保存的稿件或历史。只有重启后台并重新读取实际期刊页面后，新结果才通过正常写入流程更新；规则更新本身不表示已完成在线核验。

## 使用

1. 打开本机 `http://127.0.0.1:3010/projects`，本机服务自动连接；使用需要认证的其他私人入口时，先在 Settings 登录工作台服务。
2. 在「投稿跟踪」点「添加稿件」，提供两种免重复输入的添加方式（不再要求“确认本人第一作者”）：
   - **智能识别 / 链接**：在顶部输入框直接粘贴 Springer Nature 详情页链接（自动清理查询参数，无需手填标题与稿号，后台读取页面后自动补全真实标题、期刊名与稿号）、期刊投稿系统网址（Editorial Manager / ScholarOne / eJournalPress / Wiley / MDPI / Frontiers 或任意 HTTPS 投稿入口），或整段投稿确认邮件（自动提取期刊、标题、稿号与入口网址）。也可直接搜索或点选 33+ 本常见眼科/生物力学期刊，或输入任意自定义期刊名与网址，或关联工作台项目一键带入信息。
   - **从账号导入**：选择已有投稿账号或任意期刊，点「连接账号」在 Linux 本机专用浏览器完成登录，再点「扫描在投稿件」，即可直接看到账号下的在投稿件并一键「加入跟踪」（同步带入当前状态与日期，无需手填标题与稿号）。
3. 已有 BMMB 登录会话自动作为 Springer Nature 统一账号复用，BMMB、BMC Ophthalmology、Graefe's Archive 等同平台期刊共享登录态，各自保留独立期刊标签。
4. 开启期刊卡片的「自动检查」后，已连接账号每 6 小时检查启用的稿件。单篇稿件可暂停、恢复、删除及在「已删除稿件」中还原。

### 删除跟踪和重新投稿

- 在稿件卡片点「删除跟踪」，再点「确认删除」。这条记录会从看板与首页移除，并停止参与检查。删除操作只作用于工作台的跟踪记录。
- 展开投稿跟踪底部的「已删除稿件」可恢复原记录和状态历史。若已有同一期刊的标题、稿号或详情链接重复，请先核对现有跟踪。
- 没有在列稿件的期刊会自动收起；「添加稿件」仍可选该期刊。原稿结束后重新投稿时，用新的稿号或详情页链接另建跟踪。对同刊同题的重投，可以先删除旧跟踪再添加新稿。新记录从首次读取开始建立自己的历史。

BMMB 支持跳转至 ORCID 登录后回到 Springer Nature。若登录窗口仍停留在授权流程，完成授权后再刷新稿件。

若已登录的 Your research 页面显示 “No active submissions are available for you to view”，工作台会识别为已连接但未找到跟踪稿件，不写入任何稿件状态。该页面提示只有投稿人或通讯作者可查看稿件状态；访问能力由该期刊账号的权限决定。应核对实际投稿账号及其关联，不能据此推断稿件未投稿、被拒或已撤稿。

跟踪 Springer Nature 的指定稿件时，可粘贴 `https://submission.springernature.com/submission-details/<UUID>`。后台核对详情页地址与完整标题，页面存在稿号时也会核对。

链接只接受 BMMB 的上述 HTTPS 主机与 UUID 详情路径。请去掉查询参数和片段。新录入的链接优先于原来的私有 `submissions/entrypoints.json`（0600）；旧绑定仍可用于未在表单录入链接的稿件。旧文件迁移主机时需单独保留。表单链接和旧绑定均应留在私有运行环境。

Springer Nature 支持在电脑上远程登录。使用已配置的 Tailscale 私网 HTTPS 地址登录 Workbench，打开「项目 → 投稿跟踪」，在 Springer Nature 卡片上点击「远程登录」。如出现出版社的 Cookie 弹窗，先在画面中选择偏好，再点击邮箱框输入。登录画面支持滚轮和触屏滑动。在专用浏览器画面中完成 Springer Nature 或 ORCID 登录，再点击「已登录，检查稿件」。后台会立即安排检查，读取成功后才更新稿件状态。专用窗口 10 分钟后关闭；需要时可重新打开。Linux 本机和其他投稿平台继续使用本机登录窗口。

远程窗口仅向发起操作的 Workbench 登录会话开放。画面和输入只经私网 HTTPS 与本机私有套接字转发，不会写入运行日志、数据库或文件。Linux 保留专用浏览器会话供后台检查。关闭 Workbench 网页后后台任务继续运行；Linux 关机期间不检查，开机后处理到期任务。

显示网站原文状态、规范标签、状态日期、最近检查与成功时间，以及变化历史。未报告或无法确定的日期为空；未知状态保留原文。读取失败保留上次成功状态并显示错误。状态重复不增加历史。明确操作“采用到项目阶段”才更新关联项目，后台不会写整份工作区快照。

## 运行和边界

- API：`/api/sync/submissions`，沿用私人同步会话、同源校验、8 KiB 请求限制和禁止缓存响应。
- 后台：`workbench-submissions.service`，数据库任务队列、单实例锁、15 秒心跳、中断任务恢复；不使用外部 AI。
- 数据：独立投稿表由 `003.sql` 初始化，`004.sql` 增加可恢复的删除和 BMMB 详情页链接。投稿目录随 PostgreSQL 备份保存，队列只读取投稿目录。
- 登录会话：`$WORKBENCH_RUNTIME_DIR/submissions/{bmmb,iovs}/browser-profile`，权限 0700，Cookie 不进入数据库、仓库、快照或日志。无浏览器页面截图、HTML、密码收集。15 分钟闲置关闭浏览器，保留会话目录。
- 为后台关闭后复用网站的会话 Cookie，读取成功及受控关闭前保存同目录 `session-cookies.json`（0600），下次启动仅恢复对应期刊与身份认证域名的未过期 Cookie；不保存密码，不延长网站的会话有效期。文件保留在本机私有运行区，数据库备份不包含它。页面诊断文件 `last-read-diagnostics.json` 仅含数量、布尔标志和检查时间，不含页面正文、网址、账号标识或凭据。
- 读取：读取受支持网站上的稿件状态与字段；稿号优先、无稿号时准确标题匹配；歧义不更新。不点击投稿、修回、撤稿等操作。
- 当前适配支持结构化作者表格、带字段标签的卡片、Snapp 详情页和有限分页。页面结构变化、需要验证码或未识别页面会明确失败，不自动猜测，也不代表已覆盖 Springer Nature 全部期刊系统。
- Snapp 详情页从明确的 CURRENT STATUS 区域读取当前状态句与 Last update，结合完整题目匹配目标；进度清单与历史表格不用于推断当前阶段。截图可用于设计合成解析测试，但不作为自动状态入库的来源。

## 安装、验证和回退

```sh
pnpm sync:migrate --env /absolute/private/workbench.env
pnpm submissions:install --env /absolute/private/workbench.env --enable
systemctl --user restart workbench-web.service
systemctl --user status workbench-submissions.service
```

需要 Node.js 22+、已安装的 Playwright Chromium 和本机图形桌面。Chromium 报套接字路径过长时，使用路径较短的仓库外运行目录。安装器导入当前桌面会话环境，生成独立私有临时目录，并保留旧配置。桌面会话改变后可重新运行安装器。

```sh
pnpm test:submissions
node scripts/submissions/integration-runner.mjs --env /absolute/private/workbench.env
```

集成 runner 创建合成隔离数据库，验证迁移、重复升级、任务互斥、历史幂等、删除与恢复、同题重投、旧结果保护和 API 认证。完整发布还需常规 lint/typecheck/test/privacy/build 与投稿页面桌面/移动验证。

回退先停止并禁用 `workbench-submissions.service`，把私有配置的 `WORKBENCH_SUBMISSIONS_ENABLED` 设为 `0`，恢复保留的旧 Web 构建并重启。新增表和会话目录保留，旧应用忽略这些表；无需删除投稿记录或回退整份工作区。详见 [迁移说明](../services/sync/migrations/README.md)。

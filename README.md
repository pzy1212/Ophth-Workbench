# Ophth Workbench

Pan's lab for Wan's lab中文眼科工作台，用于文献学习、科研项目管理、病房工作量记录和日程管理。病例与疾病资料供教学和个人学习使用。

## 安装与启动

使用 Node.js 22 或更新版本，以及 pnpm 10.15.1。在项目根目录依次运行以下命令。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。首次启动是空白工作区，记录保存在当前浏览器。同一浏览器里的不同访问地址各有独立存储。可在 Settings 导出 JSON，或预览后导入已有快照。

日常使用也可运行生产构建。

```bash
pnpm build
pnpm --filter @ophth-workbench/web start
```

## 功能

- **Today、Todo List、Calendar、Review** 汇总待办、日程、学习进度和近七天工作量。
- **Case / Learn** 管理个人病例整理和疾病学习资料，支持来源链接、笔记、收藏与自测。
- **Projects** 管理项目下一步、论文写作与投稿进度。
- **Ward** 录入工作量、粘贴排班表、按教授与时间筛选，并导出 CSV。[排班表与工作量](docs/WARD_IMPORT.md)

## 可选服务

本机使用只需完成上方安装。需要跨设备保存、自动备份、文献生成或投稿状态跟踪时，按需配置自己的运行目录和账号。

- Linux 上的 PostgreSQL 同步、备份和私网访问。[同步服务与备份](docs/SYNC_OPERATIONS.md)
- 文献检索与 Case / Learn 定时生成。[学习任务](docs/DAILY_LEARNING.md)
- 期刊账号连接与投稿状态更新。[投稿跟踪](docs/SUBMISSION_TRACKING.md)
- 浏览器存储、临床记录和备份的数据边界。[隐私与本地数据](docs/PRIVACY.md)

## 开发检查

```bash
pnpm verify
pnpm exec playwright install chromium
PLAYWRIGHT_PRODUCTION=1 pnpm test:e2e
```

[项目架构](docs/ARCHITECTURE.md) · [数据模型](docs/DATA_MODEL.md) · [设计系统](docs/DESIGN_SYSTEM.md) · [开发流程](docs/DEVELOPMENT_WORKFLOW.md)

---

Copyright: Pan for Wan's lab

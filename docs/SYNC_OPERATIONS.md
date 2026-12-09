# 本机同步服务与自动备份

可选的同步服务在 Linux 上运行 Next.js 和 PostgreSQL。浏览器保留本机副本，通过同一站点的 API 同步。Web 默认监听 `127.0.0.1:3010`，数据库默认监听 `127.0.0.1:15432`。Mac 可用 SSH 拉取已校验的备份。

由配置中的允许来源决定登录方式。HTTP 回环来源可本机免登录，私网 HTTPS 来源使用服务密码。允许 HTTPS 时需配置 `WORKBENCH_PASSWORD_HASH`。

免登录只使用经过允许来源校验的 Host / Origin，不能由 `X-Forwarded-*` 决定；私网反向代理必须保留原始 Host，不能把私网请求改成回环 Host。所有写入仍校验同源 Origin 与 JSON，跨站请求被拒绝。

## 1. 首次配置

需要 Node.js 22+、pnpm 10.15.1、Docker Engine 与 Compose v2，以及 Linux 用户级 systemd。先在仓库完成依赖安装、`pnpm verify`，再部署生产构建。以下命令均在仓库根执行。运行目录必须是仓库外的**全新目录**；脚本拒绝覆盖已有目录、配置或服务文件。

```bash
node scripts/sync/configure.mjs \
  --runtime "$HOME/.local/share/ophth-workbench" \
  --origin http://127.0.0.1:3010

node scripts/sync/database.mjs \
  --env "$HOME/.local/share/ophth-workbench/workbench.env" --action up

node scripts/sync/migrate.mjs \
  --env "$HOME/.local/share/ophth-workbench/workbench.env"
```

配置器生成随机登录密码、独立数据库密码和 scrypt 散列。密码不输出到终端，只保存在 `credentials.json`（应用登录密码）和 `workbench.env`（数据库连接与应用配置）。目录权限 `0700`，文件权限 `0600`。用本机编辑器查看凭据，不粘贴到工单、聊天、仓库或终端日志。

目录布局：

```text
~/.local/share/ophth-workbench/
├── workbench.env       私密运行配置
├── credentials.json    本机登录凭据
├── postgres/           PostgreSQL 活动数据；不做文件同步
├── backups/            完成恢复核验的 dump 和清单
├── restored-*.env      显式恢复后待激活的配置（如有）
└── rollback-*.env      激活前保留的配置（如有）
```

Compose 固定 PostgreSQL 17 镜像 digest。容器 `restart: unless-stopped`，健康检查通过后启动命令才成功；数据库日志禁用 SQL 语句和错误参数输出。`--pg-port` 可更改主机回环端口；测试可通过 `--project` 使用独立 Compose 项目。`--pg-mode native --pg-bin-dir /本机/PostgreSQL/bin` 支持已有本机 PostgreSQL，但配置器不会安装或启动它，操作者需自行建立与配置匹配的数据库与用户；自动 systemd 模板使用 Docker 模式。

## 2. 自动启动和每日备份

先生成服务文件，再核验并启用；首次数据库迁移必须先完成：

```bash
node scripts/sync/install-services.mjs \
  --env "$HOME/.local/share/ophth-workbench/workbench.env"

systemd-analyze --user verify \
  "$HOME/.config/systemd/user/workbench-db.service" \
  "$HOME/.config/systemd/user/workbench-web.service" \
  "$HOME/.config/systemd/user/workbench-backup.service" \
  "$HOME/.config/systemd/user/workbench-backup.timer"

systemctl --user daemon-reload
systemctl --user enable --now workbench-web.service workbench-backup.timer
systemctl --user start workbench-backup.service
```

`install-services.mjs --enable` 可合并最后的启用操作；默认只生成文件。已有服务文件不会被覆盖，升级时先将旧文件移到仓库外的私有备份目录，再生成、核验并 `daemon-reload`。安装中途失败留下的文件同样先保留后重试，不删除运行数据。

Web 服务每次启动先检查生产构建的依赖链接，再执行幂等数据库迁移并启动。Turbopack 的 `.next/node_modules/` 可能包含指向构建目录的绝对链接或相对链接；从临时目录复制 `.next` 时，必须把它们指向本项目已安装的依赖，并确认在待启用位置与正式位置均可解析。链接名称可能带构建哈希，不能直接视为包名。启动检查会拒绝失效链接，避免首页正常但数据库接口返回 500。

`workbench-backup.timer` 每天本机时间 03:15 运行，随机延迟不超过 10 分钟；`Persistent=true` 在主机关机或用户管理器停止期间错过时补跑一次。自动化只在主机和 Docker 能运行时执行，不能在关机期间备份。

若需要退出桌面会话后和重启后自动运行，启用当前用户的 linger（主机策略可能要求管理员授权）：

```bash
loginctl enable-linger "$USER"
loginctl show-user "$USER" -p Linger
systemctl --user status workbench-web.service workbench-backup.timer
systemctl --user list-timers workbench-backup.timer
```

在浏览器打开 `http://127.0.0.1:3010`，直接使用；Settings 显示“本机保存与备份”。空白浏览器自动读取已保存记录，空白保存位置自动接收当前记录；两份非空且不同时需选择保留的版本。Mac / 手机通过私网 HTTPS 登录并明确选择首次同步数据。不同站点 origin 有独立的浏览器存储；原 `localhost:3000` 数据不会因服务启用自动转移。先在原站点导出 JSON，再在新站点校验导入并选择版本，可保留原副本。

## 3. 可验证的备份

```bash
node scripts/sync/backup.mjs \
  --env "$HOME/.local/share/ophth-workbench/workbench.env"
```

每次运行均执行以下步骤，全部成功才更新页面上的成功时间：

1. 开启 PostgreSQL 一致性快照，执行完整数据库 `pg_dump --format=custom` 到权限 `0600` 的临时文件。
2. 创建随机命名的独立临时数据库，实际执行 `pg_restore`，检查工作台元数据、所有 public 表的记录数及内容摘要、列、约束、索引和序列定义，并验证审计序列不会产生重复 ID。
3. 删除此次校验数据库，将导出文件原子改名，写入 SHA-256、文件大小、校验时间和结构摘要清单，再更新 `workbench_backup_status`。
4. 保留最近 14 天内的全部成功备份，且至少保留最近 30 份；只有**早于 14 天且排在最新 30 份之外**的成功备份才会清理。未知文件或损坏清单不会自动删除。

序列运行计数不受 MVCC 快照约束，不能用它与并发写入时的原库逐值比对；脚本核验序列定义以及恢复后下一 ID 的安全性。每个 dump 都是真实 PostgreSQL 逻辑备份，包含数据库对象与数据，不是应用 JSON 导出；不包含集群级角色、主机环境、应用构建和凭据文件。当前工作台表在 public schema，恢复比对覆盖这些表。

备份、迁移、恢复和配置切换共用运行目录的维护锁，避免互相重叠。进程意外终止后若留下 `.operations.lock`，先确认没有运行中的维护进程，再移除该空目录后重试。失败不标记备份健康；原已成功备份保留，界面可显示最近错误时间。清单只有摘要和结构，不含临床原文；dump 包含实际数据库内容。

**Linux 默认备份在本机磁盘，且文件本身未加密。** 它们保护误删、错误修改和恢复需要；第 6 节的 Mac 副本可在另一台设备上保留数据，Mac 建议启用 FileVault，外置存储使用加密卷。当前没有配置 Restic、Syncthing 或外部存储目标。Settings 的服务器备份时间不代表 Mac 副本已经完成，Mac 副本有独立的状态文件。

## 4. 恢复、激活和回滚

先选择一份 `backups/*.manifest.json`。恢复命令验证清单与 SHA-256，先为当前数据库做一次完整且经过恢复核验的安全备份，再将选定 dump 恢复到全新数据库：

```bash
node scripts/sync/restore.mjs \
  --env "$HOME/.local/share/ophth-workbench/workbench.env" \
  --manifest /绝对路径/选定备份.manifest.json \
  --confirm restore-new-database
```

命令打印安全备份路径和 `restored-*.env` 待激活配置路径。此时原服务、原数据库、原配置继续保留。恢复后的结构与内容先与清单比对，再执行当前迁移；之后更换 `server_id`、清除会话和幂等请求凭据，保留快照修订号与历史版本，写入恢复审计。原浏览器不能拿恢复前的服务身份静默覆盖新数据库。

核对恢复来源后，显式激活：

```bash
node scripts/sync/activate.mjs \
  --env "$HOME/.local/share/ophth-workbench/workbench.env" \
  --pending /绝对路径/restored-生成的标识.env \
  --confirm activate-restored-database
```

激活保存 `rollback-*.env`，停止 Web，原子切换运行配置，重新启动并等待本机同步接口就绪。PostgreSQL 和原数据库保留。重新登录后，浏览器会要求处理服务端恢复；先核对两份内容再继续同步。若服务启动失败，命令不会报告激活成功，原库和回滚配置仍可用于恢复。

推荐的**数据回滚**是以“恢复前安全备份”的清单再次执行上述 `restore` → `activate`。这会创建另一个验证过的新数据库，并再次更换服务身份，避免旧客户端误写。`rollback-*.env` 同时保留原数据库连接，供主机故障诊断或人工紧急回切；不要删除旧库，直到完成客户端复核和后续备份。未经明确操作，脚本永远不会覆盖或删除原工作数据库。

## 5. 手机与 Mac 私网访问

本机服务完成后，仍需要在 Linux、手机、Mac 登录**用户自己的同一个 Tailscale 网络**，并按需要收紧 tailnet ACL。不要把数据库端口、Web 回环端口做路由器转发，不启用 Funnel。

完成 Tailscale 用户交互登录、确认允许访问的设备范围后，先在仓库外的私有目录保留当前 `workbench.env` 副本。保留现有 `WORKBENCH_PASSWORD_HASH` 和 `credentials.json`；本版无需切换 `WORKBENCH_LOCAL_ACCESS`，加入私网来源后本机仍免登录，私网 HTTPS 仍要求密码。无需重新生成或更改服务密码；密码、数据库连接与完整配置不得输出到聊天或日志。

然后在 Linux 配置 Serve（命令依据 [Tailscale Serve 官方说明](https://tailscale.com/docs/features/tailscale-serve)）：

```bash
tailscale status
tailscale serve --bg http://127.0.0.1:3010
tailscale serve status
```

用本机编辑器将 Serve 给出的 `https://设备名.网络名.ts.net` 加入 `workbench.env` 的 `WORKBENCH_ALLOWED_ORIGINS`，与本机 origin 用逗号分隔，保持文件 `0600`，然后 `systemctl --user restart workbench-web.service`。私网代理须保留实际 `Host`，应用不以转发头替代来源校验。

在手机或 Mac 的浏览器中打开 Serve 输出的 HTTPS 地址，使用工作台服务密码登录。首次开启 Tailscale HTTPS 时，设备域名会出现在公开证书透明度日志中。

在 Mac 上直接使用浏览器访问此地址，无需再运行一份 Next.js 或 PostgreSQL。在 Settings 的“私人服务器同步”输入“服务密码”，点击“登录私人服务”；首次选择“从服务器载入并同步”，再点击“确认载入服务器版本”。如果 Mac 浏览器已有需要保留的记录，先导出 JSON 并核对双方数量，再选择同步版本。Linux 固定使用免登录的 `http://127.0.0.1:3010`，Mac 固定使用私网 HTTPS；两者浏览器缓存独立，通过同一数据库核对版本。首次实际验收只需在一端新增一条普通待办，确认另一端出现，然后在另一端勾选完成并确认返回；该记录可在验收后删除。

### 回退到仅本机使用

先关闭工作台的 Serve 入口并用 `tailscale serve status` 确认已停止转发；本节后台运行的默认 HTTPS 443 入口可用 `tailscale serve --bg --https=443 off` 关闭，其他 Serve 配置应保留启动时的端口、路径等选项逐项关闭，见 [Serve 关闭命令](https://tailscale.com/docs/reference/tailscale-cli/serve#disable-tailscale-serve)。**确认没有私网转发后**，再恢复此前保存的本机配置，或将允许来源限制为两个 HTTP 回环地址，重启 `workbench-web.service` 并核对本机接口。保留现有数据库、密码及备份，不重新运行首次配置器。不要在 Serve 仍转发时先恢复免登录模式。

## 6. Mac 独立备份副本

Mac 的浏览器同步负责日常记录；以下任务负责主机故障后还能取回的数据库备份。它通过已配置的 SSH 连接拉取 `backups` 中已发布的 `.dump` 与 `.manifest.json`，不接触活动数据库、运行配置或密码文件。SSH 传输加密，备份文件本身保持原格式。每份副本重新核对文件大小与 SHA-256，成功后才发布清单。Mac 保留旧副本，不跟随 Linux 的保留策略删除，也不会把内容反向写回 Linux。

前提：Mac 安装 Node.js 22+，本机和 Linux 均有 `rsync`，Linux 已有可通过私网访问的 SSH 服务；SSH 密钥、服务器指纹与访问范围由用户配置。仅配置网页的 Tailscale Serve 不会自动提供 SSH 权限。不要将备份目标选到 iCloud Drive、共享目录或代码仓库。

从项目根目录运行 `node scripts/sync/package-mac-backup.mjs --output /绝对路径/mac-backup` 生成安装包。将该文件夹复制到 Mac，按 [快速说明](MAC_BACKUP_QUICKSTART.md) 双击 `install.command`。包内脚本使用 Node.js 自带模块，首轮复制校验通过后启用定时任务。

在 Mac 的 `~/.ssh/config` 中为已经核验过主机指纹的 Linux 设置别名，例如：

```sshconfig
Host workbench-linux
    HostName 你的Linux设备名.你的网络名.ts.net
    User linux-user
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    StrictHostKeyChecking yes
```

首次用 `ssh -o StrictHostKeyChecking=ask workbench-linux true` 人工核对指纹并完成连接，再用 `ssh -o BatchMode=yes -o StrictHostKeyChecking=yes workbench-linux true` 确认后台能使用已解锁的密钥。脚本使用 `BatchMode=yes` 和 `StrictHostKeyChecking=yes`：遇到未确认指纹、需要输入密码、私网未连接时直接失败并保留上次成功副本。它不会在后台等待密码，也不会自动接受陌生主机。

在 **Mac 的项目根目录**先手动拉取一次：

```bash
node scripts/sync/replicate-backups.mjs \
  --host workbench-linux \
  --remote-directory /home/linux-user/.local/share/ophth-workbench/backups \
  --destination "$HOME/Library/Application Support/Ophth Workbench/backups"
```

只有传输完成且所有收到的清单与 dump 均通过核对，命令才报告成功。若远端刚好在清理旧备份，传输可能失败；下次运行会重试，现有副本保留。目标目录为 `0700`、文件为 `0600`；已存在的同名副本如有差异会停止而不覆盖。中断产生的 `.incoming-*` 属于未完成传输，恢复使用的始终是目标目录顶层的配对 dump 和清单。正常失败会清理此次临时目录；异常断电后的维护锁处理方式同第 3 节。

手动成功后生成并启用 Mac 用户级任务：

```bash
node scripts/sync/install-mac-backup.mjs \
  --host workbench-linux \
  --remote-directory /home/linux-user/.local/share/ophth-workbench/backups \
  --destination "$HOME/Library/Application Support/Ophth Workbench/backups"

launchctl bootstrap "gui/$(id -u)" \
  "$HOME/Library/LaunchAgents/local.ophth-workbench.backup-replica.plist"
launchctl print "gui/$(id -u)/local.ophth-workbench.backup-replica"
```

安装器只生成并用 `plutil` 校验任务文件，不启动连接，已有任务文件不会被覆盖。任务在载入时、本机时间每天 04:15 及每小时尝试一次，以便 Mac 睡眠、离线或尚未完成 Linux 备份时稍后补齐；不让 Mac 保持唤醒。时间调度和用户登录限制依据 [Apple launchd 文档](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)，文件传输选项依据 [rsync 官方手册](https://download.samba.org/pub/rsync/rsync.1)。任务只在该 Mac 用户登录后运行；Node 和项目路径更换后需重新生成任务。

查看 `backups/replica-status.json`：`lastVerifiedCopyAt` 是最近复制核对成功时间，`latestBackupCreatedAt` 是最新 Linux 备份产生时间，`lastErrorAt` 是最近失败时间。两种成功时间需要一起看；复制旧备份成功不代表 Linux 今日已备份。此状态只有时间、文件名和数量，不含工作台记录。任务输出不保存数据库或远端命令日志。Mac 上没有 PostgreSQL 恢复演练；原清单记录的是 Linux 端已经完成的实际隔离恢复，Mac 端检查传输完整性。

停止任务（保留全部副本）：

```bash
launchctl bootout "gui/$(id -u)" \
  "$HOME/Library/LaunchAgents/local.ophth-workbench.backup-replica.plist"
```

不再需要自动任务时，将该 plist 移出 `~/Library/LaunchAgents` 后保留，防止下次登录重新载入。需要恢复时，把选定的 `.dump` 与同名 `.manifest.json` 复制到 Linux 仓库外的私有目录，保持目录 `0700`、文件 `0600`，按第 4 节恢复到新数据库；原库与 Mac 副本继续保留。新主机还需重新配置应用、数据库角色和凭据，因为逻辑备份不包含这些主机配置。

脚本的文件传输与损坏拒绝可在 Linux 隔离目录验证；真实 Mac 的 SSH、LaunchAgent 和设备同步需要在 Mac 实际运行后才能记为交付验收完成。

## 7. 日常检查与更新

```bash
systemctl --user is-active workbench-web.service
systemctl --user list-timers workbench-backup.timer
systemctl --user status workbench-backup.service
```

Settings 的备份时间来自数据库中的真实成功/恢复校验/错误记录；未运行备份时为空。查看服务日志时不要复制连接配置或数据库内容。备份子进程的错误输出可能包含 SQL 或连接信息，因此脚本只报告受控错误与退出码。

更新代码前运行手动备份，再执行 `systemctl --user stop workbench-web.service`。当前构建与运行共用 `.next` 目录，应在停服期间运行 `pnpm verify`，成功后执行 `systemctl --user start workbench-web.service` 并确认本机页面与同步接口正常。数据库迁移与回滚边界见 [迁移说明](../services/sync/migrations/README.md)。停用自动化可执行 `systemctl --user disable --now workbench-web.service workbench-backup.timer`，再停止 `workbench-db.service`；这不会删除数据库或备份。

可重复验证：

```bash
node --test scripts/sync/operations.test.mjs
WORKBENCH_OPERATIONS_TEST_ENV=/测试环境/workbench.env \
  node --test scripts/sync/integration.test.mjs
```

集成测试只建立随机隔离数据库和合成记录，验证并发写入期间的备份、完整恢复、旧会话清除、原库保留、拒绝缺少确认和 SHA-256 损坏；结束后删除自己的测试数据库与临时文件。运行测试的 PostgreSQL 用户需有创建数据库权限。不要将测试环境配置指向外部数据库服务。

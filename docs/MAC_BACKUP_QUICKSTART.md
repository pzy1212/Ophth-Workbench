# Mac 备份副本安装包

此安装包把 Linux 已完成恢复核验的 PostgreSQL 备份单向复制到 Mac，再次检查每个文件的 SHA-256。日常工作台仍在浏览器通过同一个私人 HTTPS 地址同步；备份不需要在 Mac 上运行数据库或网站。

## 首次安装

1. 将整个文件夹放到 Mac 长期保留的位置，例如 `~/Applications/Ophth Backup`。需要 **Node.js 22 或更新版本**，可从 [Node.js 官方网站](https://nodejs.org/) 安装；不需要 pnpm、npm install 或完整项目。
2. Mac 连接自己的 Tailscale 网络，确认 Linux 可达。Linux 必须已有 SSH 服务，并在 Mac 的 `~/.ssh/config` 中配置 `workbench-linux` 别名、用户和私钥。首次执行 `ssh -o StrictHostKeyChecking=ask workbench-linux true` 并人工核对服务器指纹，再确保 `ssh -o BatchMode=yes -o StrictHostKeyChecking=yes workbench-linux true` 成功。网页能打开不代表 SSH 已配置。
3. 双击 `install.command`，按提示输入 SSH 别名及自己 Linux 主机上的备份目录绝对路径。
4. 安装器先实际拉取并校验备份，成功后才创建、启用 Mac 用户级自动任务。失败会保留已存在的副本，修复连接后可重新运行；若已经生成任务文件，按下文处理，不覆盖它。

为自己的 Linux 服务器配置 SSH 别名，主机名、用户名和私钥路径按实际设置替换。

```sshconfig
Host workbench-linux
    HostName workbench.example.ts.net
    User linux-user
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    StrictHostKeyChecking yes
```

服务器指纹需在首次人工连接时核验；后台不会自动信任新指纹。密钥需要交互解锁时，先确保当前 Mac 登录会话可在无提示模式使用该密钥。安装包不创建 SSH 账户、密钥或端口映射。

## 日常使用

自动任务每小时检查一次，并在本机每天 04:15 和任务载入时检查。Mac 需要登录该用户、连接私网并可访问 Linux；任务不阻止睡眠，离线时下次再试。默认目录是：

```text
~/Library/Application Support/Ophth Workbench/backups/
```

其中 `replica-status.json` 的 `lastVerifiedCopyAt` 是最近复制校验成功时间，`latestBackupCreatedAt` 是最新 Linux 备份的产生时间，`lastErrorAt` 是最近失败时间。复制旧文件成功不能代表 Linux 今日已备份，检查时一起看这两个时间。Mac 上仅执行文件完整性核对；实际数据库恢复核验由 Linux 备份任务完成。

备份包含完整工作台数据，文件本身未加密。建议启用 Mac FileVault，不要把这个目录迁入 iCloud Drive 或共享目录。旧副本会一直保留，Linux 清理过期备份不影响 Mac 既有副本；磁盘空间需定期查看。任务不会复制运行中的数据库或配置密码。

## 查看、重试与停止

在终端查看任务：

```bash
launchctl print "gui/$(id -u)/local.ophth-workbench.backup-replica"
```

在安装包目录手动重试：

```bash
node scripts/sync/replicate-backups.mjs \
  --host workbench-linux \
  --remote-directory /home/linux-user/.local/share/ophth-workbench/backups \
  --destination "$HOME/Library/Application Support/Ophth Workbench/backups"
```

停止任务但保留全部副本：

```bash
launchctl bootout "gui/$(id -u)" \
  "$HOME/Library/LaunchAgents/local.ophth-workbench.backup-replica.plist"
```

需要永久停用、更新安装包或变更 Node 路径时，停止后将上述 plist 移出 `~/Library/LaunchAgents` 并保留，再运行新位置的 `install.command`。若仅 `bootstrap` 失败且 plist 已生成，可排查后重新执行：

```bash
launchctl bootstrap "gui/$(id -u)" \
  "$HOME/Library/LaunchAgents/local.ophth-workbench.backup-replica.plist"
```

备份任务异常断电可能留下 `.operations.lock`。先确认没有运行的 `replicate-backups.mjs`，再移除这个空锁目录后重试；不要在任务正在运行时处理锁。`.incoming-*` 是未完成传输，恢复只使用备份目录顶层配对的 dump 和清单。

## 从 Mac 副本恢复

将选定的 `.dump` 和同名 `.manifest.json` 复制回 Linux 仓库外的私有目录，目录权限 `0700`，文件 `0600`，再按工作台 `docs/SYNC_OPERATIONS.md` 的“恢复、激活和回滚”执行。恢复先保留当前库，再创建新库，原 Linux 数据和 Mac 副本均保留。完全更换 Linux 主机时，先重新配置应用、数据库角色和凭据；备份不包含主机配置。

本安装包不代表真实 Mac 已连接；以该设备首轮实际复制核对和任务运行结果为准。

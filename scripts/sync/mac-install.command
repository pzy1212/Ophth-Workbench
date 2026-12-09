#!/bin/bash
set -euo pipefail

bundle_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
agent_file="$HOME/Library/LaunchAgents/local.ophth-workbench.backup-replica.plist"
backup_directory="$HOME/Library/Application Support/Ophth Workbench/backups"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "请将这个安装包复制到 Mac 后运行；当前机器未被修改。"
  exit 1
fi
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  echo "请先安装 Node.js 22 或更新版本，再重新打开此文件。"
  echo "官方安装包：https://nodejs.org/"
  exit 1
fi
if ! command -v rsync >/dev/null 2>&1 || [ ! -x /usr/bin/ssh ]; then
  echo "此 Mac 需要 rsync 和系统 SSH 命令。"
  exit 1
fi
if [ -e "$agent_file" ]; then
  echo "已有 Mac 备份任务，安装器不会覆盖：$agent_file"
  echo "更新或迁移安装路径请按同目录 README.md 的说明操作。"
  exit 1
fi

echo "Ophth Workbench：Mac 自动备份副本"
echo "请先把此安装包放到长期保留的位置；任务将使用这里的脚本。"
echo "需要已配置好的 Linux SSH 别名、密钥和已核验的主机指纹。"
read -r -p "Linux SSH 别名 [workbench-linux]：" backup_host
backup_host="${backup_host:-workbench-linux}"
read -r -p "Linux 备份目录（绝对路径）： " remote_directory
if [[ "$remote_directory" != /* ]]; then
  echo "请输入 Linux 备份目录的绝对路径。"
  exit 1
fi

echo "正在拉取并校验首份副本；失败时不会启用自动任务。"
node "$bundle_dir/scripts/sync/replicate-backups.mjs" \
  --host "$backup_host" --remote-directory "$remote_directory" --destination "$backup_directory"
node "$bundle_dir/scripts/sync/install-mac-backup.mjs" \
  --host "$backup_host" --remote-directory "$remote_directory" --destination "$backup_directory"
/bin/launchctl bootstrap "gui/$(id -u)" "$agent_file"
echo "Mac 自动备份副本任务已启用。"
echo "副本与核验状态：$backup_directory"
echo "此后每小时检查一次；原有副本始终保留。"

#!/usr/bin/env bash
set -u

# Use the established origin so the browser keeps the same local workspace.
readonly workbench_url='http://127.0.0.1:3010'
readonly service='workbench-web.service'
readonly script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly icon="$script_dir/workbench.svg"

notify() {
  if command -v notify-send >/dev/null 2>&1; then
    timeout 4 notify-send --app-name='Ophth Workbench' --icon="$icon" \
      '眼科工作台' "$1" >/dev/null 2>&1 || true
  fi
}

fail() {
  printf '%s\n' "$1" >&2
  notify "$1"
  exit 1
}

for dependency in systemctl curl timeout; do
  command -v "$dependency" >/dev/null 2>&1 || \
    fail "无法打开工作台：缺少本机命令 $dependency。"
done

if ! timeout 5 systemctl --user is-active --quiet "$service"; then
  # The web unit declares Requires/After=workbench-db.service.
  timeout 10 systemctl --user --no-block start "$service" >/dev/null 2>&1 || \
    fail '本机工作台服务无法启动，请检查 workbench-web.service。'
  notify '正在启动本机工作台，请稍候。'
fi

readonly deadline=$((SECONDS + 120))
ready=0
while (( SECONDS < deadline )); do
  if curl --noproxy '*' --fail --silent --connect-timeout 1 --max-time 2 \
    --output /dev/null "$workbench_url/api/sync/status"; then
    ready=1
    break
  fi
  sleep 1
done
if (( ready == 0 )); then
  fail '本机工作台两分钟内未能就绪，请检查 workbench-web.service 后重试。'
fi

if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$workbench_url" >/dev/null 2>&1 && exit 0
fi
if command -v gio >/dev/null 2>&1; then
  gio open "$workbench_url" >/dev/null 2>&1 && exit 0
fi
fail '浏览器未能打开。请在浏览器输入 http://127.0.0.1:3010。'

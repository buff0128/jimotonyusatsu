#!/bin/bash
# 毎朝のデータ更新（scripts/daily-update.sh）を launchd に登録する。Mac のターミナルで1回だけ実行する：
#
#   cd /Volumes/Develop/jimotonyusatsu && nvm use && sh scripts/launchd/install-daily-update.sh
#
# - 毎日 6:40 に実行（その時刻にスリープしていたら、起きたときに実行される）
# - 今のシェルの PATH（node 26・pnpm・wrangler が通っている状態）をそのまま launchd に渡す
# - やめるとき：sh scripts/launchd/install-daily-update.sh --uninstall
set -eu

LABEL="jp.jimotonyusatsu.daily-update"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

if [ "${1:-}" = "--uninstall" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "登録を外しました"
  exit 0
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo none)"
if [ "$NODE_MAJOR" != "26" ]; then
  echo "node 26 が見つかりません（今: $NODE_MAJOR）。先に nvm use してから実行してください" >&2
  exit 1
fi
command -v pnpm >/dev/null || { echo "pnpm が PATH にありません" >&2; exit 1; }

mkdir -p "$HOME/Library/LaunchAgents" "$ROOT/data/logs"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$ROOT/scripts/daily-update.sh</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$PATH</string>
    <key>HOME</key><string>$HOME</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>40</integer></dict>
  <key>StandardOutPath</key><string>$ROOT/data/logs/launchd.out.log</string>
  <key>StandardErrorPath</key><string>$ROOT/data/logs/launchd.err.log</string>
</dict>
</plist>
PLIST

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "登録しました：毎日 6:40 に $ROOT/scripts/daily-update.sh を実行します"
echo "今すぐ1回試す：launchctl kickstart gui/$(id -u)/$LABEL"

#!/bin/bash
# 毎朝のデータ更新（launchd から実行。手でも `sh scripts/daily-update.sh` で動く）
#
#   1. 官公需API：全国・直近7日の平日（公告の後追い登録を拾うため1週間ぶん取り直す）
#   2. 業種タグの付け直し
#   3. 調達ポータルの落札実績（直近7日の日次差分）→ 調達案件番号で照合
#   4. D1 へ差分同期（集計テーブルの計算・エッジキャッシュの消去を含む）
#
# AI 抽出はコストがかかるので含めない（手動のまま）。
# ログは data/logs/daily-update-YYYY-MM-DD.log、結果は data/logs/daily-update-latest.json。
# 失敗したら macOS の通知を出して、その段で止める（D1 へ中途半端なデータを送らない）。
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

LOG_DIR="$ROOT/data/logs"
mkdir -p "$LOG_DIR"
TODAY="$(TZ=Asia/Tokyo date +%F)"
LOG="$LOG_DIR/daily-update-$TODAY.log"
STATUS="$LOG_DIR/daily-update-latest.json"
LOCK="$LOG_DIR/daily-update.lock"
DIFF_FROM="$(TZ=Asia/Tokyo date -v-7d +%F 2>/dev/null || TZ=Asia/Tokyo date -d '7 days ago' +%F)"

# 二重起動を防ぐ（前回が長引いている、手で同時に流した、など）
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "[daily] $(date '+%F %T') 前回の実行が終わっていないのでスキップ" >> "$LOG"
  exit 0
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

STARTED="$(date -u +%FT%TZ)"
log() { echo "[daily] $(date '+%F %T') $*" | tee -a "$LOG"; }

finish() { # $1=ok|failed $2=失敗した段
  cat > "$STATUS" <<JSON
{"date":"$TODAY","status":"$1","failedStep":"${2:-}","startedAt":"$STARTED","finishedAt":"$(date -u +%FT%TZ)","log":"data/logs/daily-update-$TODAY.log"}
JSON
}

notify_failure() {
  osascript -e "display notification \"$1 で失敗しました。data/logs を確認してください\" with title \"じもと入札 毎朝の更新\"" 2>/dev/null || true
}

run() { # $1=段の名前、以降=コマンド
  local name="$1"; shift
  log "▶ $name"
  if ! "$@" >> "$LOG" 2>&1; then
    log "✗ $name で失敗"
    finish failed "$name"
    notify_failure "$name"
    exit 1
  fi
}

log "開始（$ROOT）"
run "官公需APIの取り込み" node scripts/fetch-kkj.mjs --lg all --days 7 --weekdays
run "業種タグ"             node scripts/tag-cases.mjs
run "落札実績の取得"       node scripts/fetch-awards.mjs --diff-from "$DIFF_FROM"
run "落札実績の照合"       node scripts/match-awards.mjs
run "D1への差分同期"       node scripts/sync-d1.mjs
# Search Console（毎朝の改善提案の材料）。鍵があるときだけ。失敗しても更新全体は成功扱い
if [ -f "$ROOT/data/secrets/gsc-service-account.json" ]; then
  log "▶ Search Console の取得"
  node scripts/fetch-gsc.mjs >> "$LOG" 2>&1 || log "✗ Search Console の取得に失敗（データ更新は完了済み）"
fi
finish ok
log "完了"

# 古いログは30日で消す
find "$LOG_DIR" -name 'daily-update-*.log' -mtime +30 -delete 2>/dev/null || true

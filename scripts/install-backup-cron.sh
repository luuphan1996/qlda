#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_ROOT="${QLDA_DATA_ROOT:-/home/tkdahcm/NAS_Data/QLDA_TKDA}"
mkdir -p "$ROOT_DIR/logs"

CRON_LINE="0 21 * * * cd $ROOT_DIR && QLDA_DATA_ROOT=$DATA_ROOT BACKUP_QUIET=1 /usr/bin/bash scripts/backup-daily.sh"
SERVER_TIMEZONE="$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || true)"

if [[ "$SERVER_TIMEZONE" != "Asia/Ho_Chi_Minh" ]]; then
  echo "Timezone máy chủ phải là Asia/Ho_Chi_Minh, hiện tại: ${SERVER_TIMEZONE:-không xác định}" >&2
  exit 1
fi

(
  crontab -l 2>/dev/null \
    | grep -v "scripts/backup-postgres.sh" \
    | grep -v "scripts/backup-daily.sh" \
    || true
  echo "$CRON_LINE"
) | crontab -

echo "Đã cài backup hằng ngày lúc 21:00 (Asia/Ho_Chi_Minh), giữ 7 và không xóa dưới 5 snapshot."

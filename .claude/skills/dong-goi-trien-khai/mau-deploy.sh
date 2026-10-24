#!/usr/bin/env bash
# Triển khai gói lên production QLDA. Xem GHI-CHU.md cùng thư mục.
#   bash deploy.sh             kiểm tra → sao lưu → chép → restart (tự hoàn tác nếu restart lỗi)
#   bash deploy.sh --kiem-tra  chỉ kiểm tra, không ghi gì
#   bash deploy.sh --hoan-tac  khôi phục bản sao lưu của lần deploy gần nhất
set -euo pipefail
R="${QLDA_ROOT:-/home/fsi/QLDA}"
D="$(cd "$(dirname "$0")" && pwd)"
BACKUP_ROOT="${QLDA_CODE_BACKUP_ROOT:-/mnt/nas/QLDA_TKDA/backups}"
MODE="${1:-}"
mapfile -t FILES < <(grep -v '^\s*$' "$D/FILES")
mapfile -t RESTART < <([ -f "$D/RESTART" ] && grep -v '^\s*$' "$D/RESTART" || true)
restart_service() { QLDA_ROOT="$R" bash "$R/scripts/restart-service.sh" "$1"; }
KNOWN="project-service identity-service notification-worker"

restart_all() { local n; for n in "${RESTART[@]}"; do restart_service "$n" || return 1; done; }

restore() { # restore <thư mục sao lưu>
  local B=$1 f
  for f in "${FILES[@]}"; do
    if [ -e "$B/$f" ]; then install -D -p "$B/$f" "$R/$f"; else rm -f "$R/$f"; fi
  done
  echo "Đã khôi phục từ $B"
}

if [ "$MODE" = "--hoan-tac" ]; then
  B=$(cat "$D/LAST_BACKUP"); restore "$B"; restart_all; echo "Hoàn tác xong."; exit 0
fi

fail=0
for f in "${FILES[@]}"; do
  [ -e "$D/files/$f" ] || { echo "✗ thiếu files/$f"; fail=1; continue; }
  if [ -e "$D/base/$f" ]; then
    cmp -s "$R/$f" "$D/base/$f" || { echo "✗ $f trên prod đã khác lúc đóng gói — gộp lại (diff3 với base/$f)"; fail=1; }
  else
    [ ! -e "$R/$f" ] || { echo "✗ $f đã tồn tại trên prod nhưng gói coi là file mới"; fail=1; }
  fi
  case "$f" in *.js|*.cjs|*.mjs) node --check "$D/files/$f" || fail=1;; esac
done
for n in "${RESTART[@]}"; do [[ " $KNOWN " == *" $n "* ]] || { echo "✗ không biết service '$n'"; fail=1; }; done
[ "$fail" = 0 ] || { echo "Dừng — chưa thay gì."; exit 1; }
echo "✓ Kiểm tra đạt: ${#FILES[@]} file, restart: ${RESTART[*]:-không}"
[ "$MODE" = "--kiem-tra" ] && exit 0

B="$BACKUP_ROOT/code-$(date +%Y%m%d-%H%M%S)-$(basename "$D")"
for f in "${FILES[@]}"; do [ -e "$R/$f" ] && install -D -p "$R/$f" "$B/$f"; done
mkdir -p "$B"; echo "$B" > "$D/LAST_BACKUP"; echo "Sao lưu: $B"

for f in "${FILES[@]}"; do install -D -p "$D/files/$f" "$R/$f"; done
echo "Đã chép ${#FILES[@]} file."

if ! restart_all; then
  echo "Restart lỗi — tự hoàn tác."; restore "$B"; restart_all || true; exit 1
fi
echo "Đã triển khai. Hoàn tác: bash $0 --hoan-tac"

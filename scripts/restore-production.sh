#!/usr/bin/env bash
set -Eeuo pipefail

umask 077
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

JOB_ID="${1:-}"
[[ "$JOB_ID" =~ ^[0-9a-fA-F-]{36}$ ]] || { echo "Restore job id không hợp lệ." >&2; exit 2; }
JOB_DIR="$ROOT_DIR/.native/restore-jobs"
JOB_FILE="$JOB_DIR/$JOB_ID.json"
STATE_FILE="$ROOT_DIR/.native/restore-status.json"
LOG_FILE="$ROOT_DIR/logs/restore-production.log"
LOCK_FILE="$ROOT_DIR/.native/restore-production.lock"
[[ -f "$JOB_FILE" ]] || { echo "Không tìm thấy restore job." >&2; exit 2; }

set -a
# shellcheck disable=SC1091
source "$ROOT_DIR/.env.server"
set +a

DATA_ROOT="${QLDA_DATA_ROOT:-/mnt/nas/QLDA_TKDA}"
DAILY_ROOT="${DAILY_BACKUP_ROOT:-$DATA_ROOT/backups/daily}"
PG_BIN="${PG_BIN:-$ROOT_DIR/.native/pg-root/usr/lib/postgresql/16/bin}"
PG_LIB="${PG_LIB:-$ROOT_DIR/.native/pg-root/usr/lib/x86_64-linux-gnu}"
POSTGRES_HOST="${POSTGRES_HOST:-127.0.0.1}"
POSTGRES_PORT="${POSTGRES_PORT:-15432}"
POSTGRES_USER="${POSTGRES_USER:-tkda}"
POSTGRES_DB="${POSTGRES_DB:-tkda}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:?Thiếu POSTGRES_PASSWORD}"
SNAPSHOT="$(jq -r '.snapshot // empty' "$JOB_FILE")"
ACTOR_NAME="$(jq -r '.actorName // empty' "$JOB_FILE")"

[[ "$SNAPSHOT" =~ ^[0-9]{8}_[0-9]{6}$ ]] || { echo "Tên snapshot không hợp lệ." >&2; exit 2; }
SNAPSHOT_DIR="$DAILY_ROOT/$SNAPSHOT"
export PATH="$PG_BIN:$PATH"
export LD_LIBRARY_PATH="$PG_LIB:${LD_LIBRARY_PATH:-}"
export PGPASSWORD="$POSTGRES_PASSWORD"
export DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${POSTGRES_HOST}:${POSTGRES_PORT}/${POSTGRES_DB}"

mkdir -p "$JOB_DIR" "$(dirname "$LOG_FILE")"
exec 9>"$LOCK_FILE"
flock -n 9 || { echo "Một tiến trình restore khác đang chạy." >&2; exit 75; }
exec >>"$LOG_FILE" 2>&1

write_state() {
  local status="$1" stage="$2" message="$3" safety="${4:-}"
  local temp="$STATE_FILE.tmp.$$"
  jq -n \
    --arg status "$status" --arg stage "$stage" --arg message "$message" \
    --arg snapshot "$SNAPSHOT" --arg safetySnapshot "$safety" \
    --arg requestedBy "$ACTOR_NAME" --arg updatedAt "$(date --iso-8601=seconds)" \
    '{status:$status,stage:$stage,message:$message,snapshot:$snapshot,safetySnapshot:$safetySnapshot,requestedBy:$requestedBy,updatedAt:$updatedAt}' \
    > "$temp"
  mv -f "$temp" "$STATE_FILE"
}

log() { printf '[%s] %s\n' "$(date '+%F %T %Z')" "$*"; }

sync_snapshot_files() {
  local source_snapshot="$1" name
  for name in uploads exports events; do
    mkdir -p "$DATA_ROOT/$name"
    rsync -a --delete --no-owner --no-group \
      "$DAILY_ROOT/$source_snapshot/files/$name/" "$DATA_ROOT/$name/"
  done
}

stop_apps() {
  local name pid_file pid
  for name in native-gateway notification-worker identity-service project-service; do
    pid_file="$ROOT_DIR/run/$name.pid"
    [[ -f "$pid_file" ]] || continue
    read -r pid < "$pid_file" || true
    [[ "$pid" =~ ^[0-9]+$ ]] && kill "$pid" 2>/dev/null || true
  done
  for _ in $(seq 1 40); do
    pgrep -f 'node (services/(project-service|identity-service|notification-worker)/|scripts/native-gateway\.js)' >/dev/null 2>&1 || return 0
    sleep 0.25
  done
  pkill -f 'node (services/(project-service|identity-service|notification-worker)/|scripts/native-gateway\.js)' 2>/dev/null || true
}

restore_database() {
  local dump="$1"
  pg_restore --list "$dump" >/dev/null
  psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${POSTGRES_DB}' AND pid <> pg_backend_pid();" >/dev/null
  pg_restore --clean --if-exists --exit-on-error --no-owner --no-privileges \
    -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$dump"
}

SAFETY_SNAPSHOT=""
ADMIN_STATE="$ROOT_DIR/.native/admin-before-restore.csv"
APPS_STOPPED=0

rollback_on_error() {
  local exit_code=$?
  trap - ERR
  set +e
  log "RESTORE FAILED stage=${CURRENT_STAGE:-unknown} exit=$exit_code"
  if [[ "$APPS_STOPPED" == "1" && "$SAFETY_SNAPSHOT" =~ ^[0-9]{8}_[0-9]{6}$ ]]; then
    write_state "rolling_back" "rollback" "Restore lỗi; đang quay lại snapshot an toàn" "$SAFETY_SNAPSHOT"
    restore_database "$DAILY_ROOT/$SAFETY_SNAPSHOT/database.dump"
    sync_snapshot_files "$SAFETY_SNAPSHOT"
    bash "$ROOT_DIR/start-native.sh" "${NATIVE_SERVER_IP:-192.168.1.14}"
    write_state "failed_rolled_back" "complete" "Restore lỗi; hệ thống đã quay lại trạng thái trước restore" "$SAFETY_SNAPSHOT"
  else
    write_state "failed" "${CURRENT_STAGE:-unknown}" "Restore thất bại trước khi thay đổi production" "$SAFETY_SNAPSHOT"
  fi
  rm -f "$ADMIN_STATE"
  exit "$exit_code"
}
trap rollback_on_error ERR

CURRENT_STAGE="verify"
write_state "running" "$CURRENT_STAGE" "Đang kiểm tra checksum và archive"
bash "$ROOT_DIR/scripts/backup-daily.sh" --verify "$SNAPSHOT"

CURRENT_STAGE="safety_backup"
write_state "running" "$CURRENT_STAGE" "Đang tạo snapshot an toàn trước restore"
KEEP_SNAPSHOTS=8 BACKUP_QUIET=1 bash "$ROOT_DIR/scripts/backup-daily.sh"
read -r SAFETY_SNAPSHOT < "$DAILY_ROOT/LATEST"
[[ "$SAFETY_SNAPSHOT" =~ ^[0-9]{8}_[0-9]{6}$ ]]
[[ -f "$DAILY_ROOT/$SAFETY_SNAPSHOT/database.dump" ]]
bash "$ROOT_DIR/scripts/backup-daily.sh" --verify "$SNAPSHOT"

CURRENT_STAGE="preserve_admin"
psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -q \
  -c "\\copy (SELECT password, must_change_password FROM identity_users WHERE lower(username)='admin') TO '$ADMIN_STATE' CSV"
chmod 600 "$ADMIN_STATE"

CURRENT_STAGE="stop_services"
write_state "running" "$CURRENT_STAGE" "Đang dừng dịch vụ ứng dụng" "$SAFETY_SNAPSHOT"
sleep 2
stop_apps
APPS_STOPPED=1

CURRENT_STAGE="restore_database"
write_state "running" "$CURRENT_STAGE" "Đang khôi phục PostgreSQL" "$SAFETY_SNAPSHOT"
restore_database "$SNAPSHOT_DIR/database.dump"

CURRENT_STAGE="restore_files"
write_state "running" "$CURRENT_STAGE" "Đang khôi phục uploads, exports và events" "$SAFETY_SNAPSHOT"
sync_snapshot_files "$SNAPSHOT"

CURRENT_STAGE="security_finalize"
psql -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -v ON_ERROR_STOP=1 -q <<SQL
CREATE TEMP TABLE admin_restore(password text, must_change_password boolean);
\copy admin_restore FROM '$ADMIN_STATE' CSV
UPDATE identity_users u
   SET password=a.password, must_change_password=a.must_change_password, updated_at=NOW()
  FROM admin_restore a
 WHERE lower(u.username)='admin';
DELETE FROM identity_sessions;
SQL
rm -f "$ADMIN_STATE"
RESTORE_SAFETY_SNAPSHOT="$SAFETY_SNAPSHOT" /home/fsi/.local/bin/node "$ROOT_DIR/scripts/log-restore-audit.js" "$JOB_FILE"

CURRENT_STAGE="restart"
write_state "running" "$CURRENT_STAGE" "Đang khởi động lại hệ thống" "$SAFETY_SNAPSHOT"
bash "$ROOT_DIR/start-native.sh" "${NATIVE_SERVER_IP:-192.168.1.14}"
rm -f "$JOB_FILE"
write_state "success" "complete" "Khôi phục hoàn tất; mọi phiên cũ đã bị thu hồi" "$SAFETY_SNAPSHOT"
log "RESTORE SUCCESS snapshot=$SNAPSHOT safety_snapshot=$SAFETY_SNAPSHOT actor=$ACTOR_NAME"
trap - ERR

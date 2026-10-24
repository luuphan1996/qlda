#!/usr/bin/env bash
# Watchdog idempotent cho QLDA native stack.
# Kiểm tra từng service; cái nào chết thì khởi động lại. An toàn khi gọi lặp
# (cron mỗi phút). KHÔNG đụng tới Postgres và KHÔNG chạy bước init/restore DB.
set -o pipefail

ROOT_DIR="/home/tkdahcm/QLDA/QL_DA_Ubuntu_Deploy_20260701_102500"
cd "$ROOT_DIR" || exit 1

# --- Nạp secrets ---
if [[ -f "$ROOT_DIR/.env.server" ]]; then
  set -a; # shellcheck disable=SC1091
  source "$ROOT_DIR/.env.server"; set +a
fi

DATA_ROOT="${QLDA_DATA_ROOT:-/home/tkdahcm/NAS_Data/QLDA_TKDA}"
UPLOAD_DIR="$DATA_ROOT/uploads"
EXPORT_DIR="$DATA_ROOT/exports"
EVENT_LOG_PATH="$DATA_ROOT/events/project-events.log"
POSTGRES_USER="${POSTGRES_USER:-tkda}"
POSTGRES_DB="${POSTGRES_DB:-tkda}"
DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD:?Thiếu POSTGRES_PASSWORD}@127.0.0.1:15432/${POSTGRES_DB}"
LOG_DIR="$ROOT_DIR/logs"
WATCHDOG_LOG="$LOG_DIR/watchdog.log"
mkdir -p "$LOG_DIR" "$UPLOAD_DIR/avatars" "$EXPORT_DIR" "$(dirname "$EVENT_LOG_PATH")"

log() { echo "$(date '+%F %T') $*" >> "$WATCHDOG_LOG"; }

port_up()    { ss -ltn 2>/dev/null | grep -q ":$1 "; }
proc_up()    { pgrep -f "$1" >/dev/null 2>&1; }
launch()     { setsid env "$@" >> "$LOG_DIR/$SVC.log" 2>&1 < /dev/null & }

# ensure_port <name> <port> <pattern> -- <env... node script>
ensure_port() {
  local name="$1" port="$2" pattern="$3"; shift 3; [[ "$1" == "--" ]] && shift
  if port_up "$port"; then return; fi
  pkill -f "$pattern" >/dev/null 2>&1   # dọn tiến trình treo (nếu có) đang giữ cổng hỏng
  sleep 1
  SVC="$name" launch "$@"
  log "RESTART $name (cổng $port không lắng nghe) -> pid $!"
}

# ensure_proc <name> <pattern> -- <env... node script>   (dịch vụ không có cổng)
ensure_proc() {
  local name="$1" pattern="$2"; shift 2; [[ "$1" == "--" ]] && shift
  if proc_up "$pattern"; then return; fi
  SVC="$name" launch "$@"
  log "RESTART $name (tiến trình không tồn tại) -> pid $!"
}

ensure_port project-service 13000 "services/project-service/src/server.js" -- \
  HOST=127.0.0.1 PORT=13000 DATABASE_URL="$DATABASE_URL" EVENT_LOG_PATH="$EVENT_LOG_PATH" \
  FILE_STORAGE_ROOT="$DATA_ROOT" EXPORT_DIR="$EXPORT_DIR" DATABASE_RETRY_LIMIT=60 \
  CHECKIN_API_KEY="${CHECKIN_API_KEY:-}" CHECKIN_API_URL="${CHECKIN_API_URL:-}" \
  HCNS_PROJECT_REQUEST_API_KEY="${HCNS_PROJECT_REQUEST_API_KEY:-}" HCNS_PROJECT_REQUEST_API_URL="${HCNS_PROJECT_REQUEST_API_URL:-}" \
  HR_PAYROLL_API_KEY="${HR_PAYROLL_API_KEY:-}" HR_PAYROLL_REQUIRE_HTTPS="${HR_PAYROLL_REQUIRE_HTTPS:-true}" \
  INTERNAL_WORKER_TOKEN="${INTERNAL_WORKER_TOKEN:?Thiếu INTERNAL_WORKER_TOKEN}" \
  node services/project-service/src/server.js

ensure_port identity-service 13001 "services/identity-service/src/server.js" -- \
  HOST=127.0.0.1 PORT=13001 DATABASE_URL="$DATABASE_URL" \
  ADMIN_USERNAME="${ADMIN_USERNAME:-admin}" ADMIN_PASSWORD="${ADMIN_PASSWORD:-}" \
  AVATAR_DIR="$UPLOAD_DIR/avatars" DATABASE_RETRY_LIMIT=60 \
  node services/identity-service/src/server.js

ensure_port native-gateway 18080 "scripts/native-gateway.js" -- \
  NATIVE_HTTP_PORT=18080 NATIVE_HTTPS_PORT=18443 NATIVE_REDIRECT_HTTP_TO_HTTPS=false \
  NATIVE_TRUSTED_PROXY_ADDRESSES="${NATIVE_TRUSTED_PROXY_ADDRESSES:-10.10.10.1}" \
  PROJECT_SERVICE_URL=http://127.0.0.1:13000 IDENTITY_SERVICE_URL=http://127.0.0.1:13001 \
  node scripts/native-gateway.js

ensure_proc notification-worker "services/notification-worker/src/worker.js" -- \
  EVENT_LOG_PATH="$EVENT_LOG_PATH" PROJECT_SERVICE_URL=http://127.0.0.1:13000 \
  INTERNAL_WORKER_TOKEN="${INTERNAL_WORKER_TOKEN:?Thiếu INTERNAL_WORKER_TOKEN}" \
  OPERATIONS_SCAN_INTERVAL_MS="${OPERATIONS_SCAN_INTERVAL_MS:-60000}" \
  node services/notification-worker/src/worker.js

#!/usr/bin/env bash
# Wrapper cho systemd: nạp env/secret từ .env.server rồi exec đúng node service.
# Dùng bởi các unit qlda-*.service. Cú pháp: run-service.sh <project-service|identity-service|notification-worker>
set -euo pipefail

ROOT_DIR="/home/fsi/QLDA"
cd "$ROOT_DIR"

set -a; # shellcheck disable=SC1091
source "$ROOT_DIR/.env.server"; set +a

DATA_ROOT="${QLDA_DATA_ROOT:-/mnt/nas/QLDA_TKDA}"
UPLOAD_DIR="$DATA_ROOT/uploads"
EXPORT_DIR="$DATA_ROOT/exports"
EVENT_LOG_PATH="$DATA_ROOT/events/project-events.log"
POSTGRES_USER="${POSTGRES_USER:-tkda}"
POSTGRES_DB="${POSTGRES_DB:-tkda}"

# Hồ sơ/chứng từ là dữ liệu tài chính: tuyệt đối không rơi về ổ local khi NAS
# mất mount. Nếu DATA_ROOT được cấu hình ở ngoài NAS thì có thể chủ động đặt
# QLDA_REQUIRE_NETWORK_STORAGE=false (chủ yếu phục vụ dev/test).
require_network_storage() {
  [[ "${QLDA_REQUIRE_NETWORK_STORAGE:-true}" == "true" ]] || return 0
  local mount_target fs_type mount_source probe
  read -r mount_target fs_type mount_source < <(findmnt -rn -T "$DATA_ROOT" -o TARGET,FSTYPE,SOURCE) || {
    echo "Không xác định được filesystem của FILE_STORAGE_ROOT: $DATA_ROOT" >&2
    return 1
  }
  [[ "$DATA_ROOT" == "$mount_target" || "$DATA_ROOT" == "$mount_target"/* ]] || return 1
  [[ "$fs_type" =~ ^(nfs|nfs4|cifs)$ ]] || {
    echo "Từ chối khởi động: $DATA_ROOT đang nằm trên $fs_type, không phải NAS." >&2
    return 1
  }
  [[ -n "$mount_source" ]] || return 1
  mkdir -p "$DATA_ROOT"
  probe="$DATA_ROOT/.qlda-write-test-$$"
  : > "$probe" || { echo "NAS không ghi được: $DATA_ROOT" >&2; return 1; }
  rm -f "$probe"
}

require_network_storage
mkdir -p "$UPLOAD_DIR/avatars" "$EXPORT_DIR" "$(dirname "$EVENT_LOG_PATH")"

export DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD:?Thiếu POSTGRES_PASSWORD}@127.0.0.1:15432/${POSTGRES_DB}"
export EVENT_LOG_PATH FILE_STORAGE_ROOT="$DATA_ROOT" EXPORT_DIR DATABASE_RETRY_LIMIT=60
export QLDA_REQUIRE_NETWORK_STORAGE="${QLDA_REQUIRE_NETWORK_STORAGE:-true}"
NODE=/home/fsi/.local/bin/node

case "${1:?Thiếu tên service}" in
  project-service)
    export HOST=127.0.0.1 PORT=13000
    export CHECKIN_API_KEY="${CHECKIN_API_KEY:-}" CHECKIN_API_URL="${CHECKIN_API_URL:-}"
    export HCNS_PROJECT_REQUEST_API_KEY="${HCNS_PROJECT_REQUEST_API_KEY:-}" HCNS_PROJECT_REQUEST_API_URL="${HCNS_PROJECT_REQUEST_API_URL:-}"
    export HR_PAYROLL_API_KEY="${HR_PAYROLL_API_KEY:-}" HR_PAYROLL_REQUIRE_HTTPS="${HR_PAYROLL_REQUIRE_HTTPS:-true}"
    export INTERNAL_WORKER_TOKEN="${INTERNAL_WORKER_TOKEN:?Thiếu INTERNAL_WORKER_TOKEN}"
    exec "$NODE" services/project-service/src/server.js ;;
  identity-service)
    export HOST=127.0.0.1 PORT=13001
    export ADMIN_USERNAME="${ADMIN_USERNAME:-admin}" ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"
    export AVATAR_DIR="$UPLOAD_DIR/avatars"
    exec "$NODE" services/identity-service/src/server.js ;;
  notification-worker)
    export PROJECT_SERVICE_URL=http://127.0.0.1:13000
    export INTERNAL_WORKER_TOKEN="${INTERNAL_WORKER_TOKEN:?Thiếu INTERNAL_WORKER_TOKEN}"
    # Quét nặng theo lô 5 phút; realtime nghiệp vụ vẫn đi qua SSE/audit. Tránh
    # cạnh tranh CPU/DB với màn Chi phí mỗi phút.
    export OPERATIONS_SCAN_INTERVAL_MS="${OPERATIONS_SCAN_INTERVAL_MS:-300000}"
    exec "$NODE" services/notification-worker/src/worker.js ;;
  *) echo "service không hợp lệ: $1" >&2; exit 2 ;;
esac

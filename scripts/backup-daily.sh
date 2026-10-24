#!/usr/bin/env bash
set -Eeuo pipefail

umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

DATA_ROOT="${QLDA_DATA_ROOT:-/home/tkdahcm/NAS_Data/QLDA_TKDA}"
DAILY_ROOT="${DAILY_BACKUP_ROOT:-$DATA_ROOT/backups/daily}"
POSTGRES_BACKUP_DIR="${POSTGRES_BACKUP_DIR:-$DATA_ROOT/backups/postgres}"
LOCAL_STATUS_DIR="${LOCAL_BACKUP_STATUS_DIR:-$ROOT_DIR/.native/backup-status}"
LOCAL_REPLICA_ROOT="${LOCAL_BACKUP_REPLICA_ROOT:-$ROOT_DIR/.native/backups/daily}"
LOCAL_REPLICA_KEEP="${LOCAL_BACKUP_REPLICA_KEEP:-3}"
LOCK_FILE="${BACKUP_LOCK_FILE:-$ROOT_DIR/.native/backup-daily.lock}"
LOG_FILE="${BACKUP_LOG_FILE:-$ROOT_DIR/logs/backup-daily.log}"
KEEP_SNAPSHOTS="${KEEP_SNAPSHOTS:-7}"
MIN_SNAPSHOTS="${MIN_SNAPSHOTS:-5}"
MIN_FREE_BYTES="${MIN_FREE_BYTES:-10737418240}"
MAX_STATUS_AGE_SECONDS="${MAX_STATUS_AGE_SECONDS:-93600}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.server.yml}"
ENV_FILE="${BACKUP_ENV_FILE:-$ROOT_DIR/.env.server}"
POSTGRES_HOST="${POSTGRES_HOST:-127.0.0.1}"
POSTGRES_PORT="${POSTGRES_PORT:-15432}"
PG_BIN="${PG_BIN:-$ROOT_DIR/.native/pg-root/usr/lib/postgresql/16/bin}"
PG_LIB="${PG_LIB:-$ROOT_DIR/.native/pg-root/usr/lib/x86_64-linux-gnu}"

MODE="backup"
VERIFY_TARGET=""
CURRENT_STAGE="initialization"
CURRENT_SNAPSHOT=""
INCOMPLETE_DIR=""
PERMISSION_RESULT="pending"
FAILURE_RECORDED=0

usage() {
  cat <<'EOF'
Usage:
  scripts/backup-daily.sh
  scripts/backup-daily.sh --status
  scripts/backup-daily.sh --verify <latest|YYYYMMDD_HHMMSS>
  scripts/backup-daily.sh --self-test
EOF
}

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*"
}

rotate_log() {
  local size=0 index
  mkdir -p "$(dirname "$LOG_FILE")"
  if [[ -f "$LOG_FILE" ]]; then
    size="$(stat -c %s "$LOG_FILE" 2>/dev/null || printf '0')"
  fi
  (( size < 10485760 )) && return 0

  rm -f "$LOG_FILE.4"
  for index in 3 2 1; do
    [[ -f "$LOG_FILE.$index" ]] && mv "$LOG_FILE.$index" "$LOG_FILE.$((index + 1))"
  done
  mv "$LOG_FILE" "$LOG_FILE.1"
}

setup_logging() {
  rotate_log
  if [[ "${BACKUP_QUIET:-0}" == "1" ]]; then
    exec >>"$LOG_FILE" 2>&1
  else
    exec > >(tee -a "$LOG_FILE") 2>&1
  fi
}

setup_pg_tools() {
  if [[ -d "$PG_BIN" ]]; then
    export PATH="$PG_BIN:$PATH"
    export LD_LIBRARY_PATH="$PG_LIB:${LD_LIBRARY_PATH:-}"
  fi
  command -v pg_restore >/dev/null 2>&1 || {
    printf 'Không tìm thấy pg_restore.\n' >&2
    return 1
  }
}

# DATA_ROOT có thể là chính điểm mount NAS, hoặc một thư mục con nằm trong điểm
# mount (ví dụ mount //192.168.1.34/TKDAHCM tại /home/tkdahcm/NAS_Data còn dữ
# liệu nằm ở .../NAS_Data/QLDA_TKDA). Cả hai đều hợp lệ; điều bắt buộc là
# DATA_ROOT phải nằm TRÊN một filesystem mạng (nfs/cifs), không phải rơi về đĩa
# local khi NAS rớt — lúc đó findmnt sẽ trả về mount local như / hoặc /home.
nas_is_mounted() {
  local mount_target fs_type mount_source
  [[ -d "$DATA_ROOT" ]] || return 1
  # systemd automounts appear as two layers (autofs, then the real CIFS/NFS
  # mount). Select the network filesystem instead of assuming the first row.
  read -r mount_target fs_type mount_source < <(
    findmnt -rn -T "$DATA_ROOT" -o TARGET,FSTYPE,SOURCE \
      | awk '$2 ~ /^(nfs|nfs4|cifs)$/ { print; exit }'
  ) || return 1
  [[ -n "$mount_target" && -n "$fs_type" && -n "$mount_source" ]] || return 1
  [[ "$DATA_ROOT" == "$mount_target" || "$DATA_ROOT" == "$mount_target"/* ]] || return 1
  [[ "$fs_type" =~ ^(nfs|nfs4|cifs)$ ]] || return 1
  [[ -n "$mount_source" ]]
}

require_nas() {
  nas_is_mounted || {
    printf 'NAS không được mount đúng tại %s.\n' "$DATA_ROOT" >&2
    return 1
  }
  mkdir -p "$DAILY_ROOT" "$POSTGRES_BACKUP_DIR"
  local probe="$DAILY_ROOT/.write-test-$$"
  : > "$probe" || {
    printf 'Không có quyền ghi vào %s.\n' "$DAILY_ROOT" >&2
    return 1
  }
  rm -f "$probe"
}

write_json_atomic() {
  local target="$1" payload="$2" temp
  mkdir -p "$(dirname "$target")"
  temp="${target}.tmp.$$"
  printf '%s\n' "$payload" > "$temp"
  mv -f "$temp" "$target"
}

write_status() {
  local type="$1" stage="$2" message="$3" snapshot="${4:-}" now_iso now_epoch payload
  now_iso="$(date --iso-8601=seconds)"
  now_epoch="$(date +%s)"
  payload="$(jq -n \
    --arg status "$type" \
    --arg stage "$stage" \
    --arg message "$message" \
    --arg snapshot "$snapshot" \
    --arg timestamp "$now_iso" \
    --argjson timestamp_epoch "$now_epoch" \
    '{status: $status, stage: $stage, message: $message, snapshot: $snapshot, timestamp: $timestamp, timestamp_epoch: $timestamp_epoch}')"

  write_json_atomic "$LOCAL_STATUS_DIR/last-${type}.json" "$payload" || true
  if nas_is_mounted; then
    write_json_atomic "$DAILY_ROOT/status/last-${type}.json" "$payload" || true
  fi
}

record_failure() {
  local message="$1" exit_code="${2:-1}" line_no="${3:-explicit}"
  if (( FAILURE_RECORDED == 0 )); then
    FAILURE_RECORDED=1
    log "BACKUP FAILED stage=$CURRENT_STAGE line=$line_no exit=$exit_code"
    write_status failure "$CURRENT_STAGE" "$message" "$CURRENT_SNAPSHOT"
  fi
}

on_error() {
  local exit_code=$? line_no="${1:-unknown}"
  trap - ERR
  set +e
  record_failure "Backup thất bại ở bước $CURRENT_STAGE" "$exit_code" "$line_no"
  exit "$exit_code"
}

is_snapshot_name() {
  [[ "$1" =~ ^[0-9]{8}_[0-9]{6}$ ]]
}

is_valid_snapshot() {
  local name="$1" dir
  is_snapshot_name "$name" || return 1
  dir="$DAILY_ROOT/$name"
  [[ -d "$dir" && -f "$dir/database.dump" && -f "$dir/metadata.json" && -f "$dir/manifest.sha256" ]]
}

list_snapshots() {
  local dir name
  [[ -d "$DAILY_ROOT" ]] || return 0
  while IFS= read -r dir; do
    name="$(basename "$dir")"
    if is_valid_snapshot "$name"; then
      printf '%s\n' "$name"
    fi
  done < <(find "$DAILY_ROOT" -mindepth 1 -maxdepth 1 -type d -printf '%p\n' | sort)
}

snapshot_count() {
  list_snapshots | awk 'NF {count++} END {print count + 0}'
}

latest_snapshot_name() {
  local name=""
  if [[ -f "$DAILY_ROOT/LATEST" ]]; then
    read -r name < "$DAILY_ROOT/LATEST" || true
    if is_valid_snapshot "$name"; then
      printf '%s\n' "$name"
      return 0
    fi
  fi
  name="$(list_snapshots | tail -n 1)"
  [[ -n "$name" ]] || return 1
  printf '%s\n' "$name"
}

safe_remove_snapshot() {
  local name="$1"
  is_snapshot_name "$name" || {
    printf 'Từ chối xóa tên snapshot không hợp lệ: %s\n' "$name" >&2
    return 1
  }
  [[ -d "$DAILY_ROOT/$name" ]] || return 0
  rm -rf --one-file-system "$DAILY_ROOT/$name"
  log "Đã xóa snapshot cũ: $name"
}

prune_to_count() {
  local target="$1" count oldest
  count="$(snapshot_count)"
  while (( count > target )); do
    oldest="$(list_snapshots | sed -n '1p')"
    [[ -n "$oldest" ]] || break
    safe_remove_snapshot "$oldest"
    count=$((count - 1))
  done
}

available_bytes() {
  df -PB1 "$DATA_ROOT" | awk 'NR == 2 {print $4}'
}

ensure_capacity() {
  local source_bytes="$1" required available count oldest
  required=$((source_bytes * 2))
  (( required < MIN_FREE_BYTES )) && required="$MIN_FREE_BYTES"
  available="$(available_bytes)"
  count="$(snapshot_count)"

  while (( available < required && count > MIN_SNAPSHOTS )); do
    oldest="$(list_snapshots | sed -n '1p')"
    [[ -n "$oldest" ]] || break
    safe_remove_snapshot "$oldest"
    count=$((count - 1))
    available="$(available_bytes)"
  done

  if (( available < required )); then
    printf 'Không đủ dung lượng NAS: còn %s byte, yêu cầu tối thiểu %s byte; đã giữ nguyên %s snapshot.\n' \
      "$available" "$required" "$count" >&2
    return 1
  fi
  log "Dung lượng đạt yêu cầu: available=$available required=$required source=$source_bytes"
}

docker_postgres_is_running() {
  command -v docker >/dev/null 2>&1 || return 1
  [[ -f "$COMPOSE_FILE" ]] || return 1
  docker compose -f "$COMPOSE_FILE" ps --status running -q postgres 2>/dev/null | grep -q .
}

database_size_bytes() {
  if docker_postgres_is_running; then
    docker compose -f "$COMPOSE_FILE" exec -T postgres \
      psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c 'SELECT pg_database_size(current_database());'
  else
    PGPASSWORD="$POSTGRES_PASSWORD" psql -At \
      -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
      -c 'SELECT pg_database_size(current_database());'
  fi
}

dump_database() {
  local target="$1"
  if docker_postgres_is_running; then
    docker compose -f "$COMPOSE_FILE" exec -T postgres pg_dump \
      -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges > "$target"
  else
    PGPASSWORD="$POSTGRES_PASSWORD" pg_dump \
      -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
      --format=custom --no-owner --no-privileges > "$target"
  fi
  pg_restore --list "$target" >/dev/null
}

tree_size_bytes() {
  local path="$1"
  [[ -d "$path" ]] && du -sb "$path" | awk '{print $1}' || printf '0\n'
}

tree_file_count() {
  local path="$1"
  [[ -d "$path" ]] && find "$path" -type f -printf '.' | wc -c || printf '0\n'
}

hardlinks_supported() {
  local first="$DAILY_ROOT/.hardlink-test-$$" second="$DAILY_ROOT/.hardlink-test-link-$$"
  printf 'test' > "$first"
  if ln "$first" "$second" 2>/dev/null && [[ "$(stat -c %i "$first")" == "$(stat -c %i "$second")" ]]; then
    rm -f "$first" "$second"
    return 0
  fi
  rm -f "$first" "$second"
  return 1
}

sync_files() {
  local previous="$1" link_mode="$2" name source destination previous_dir
  for name in uploads exports events; do
    source="$DATA_ROOT/$name"
    destination="$INCOMPLETE_DIR/files/$name"
    mkdir -p "$destination"
    [[ -d "$source" ]] || continue

    previous_dir=""
    if [[ "$link_mode" == "hardlink" && -n "$previous" && -d "$DAILY_ROOT/$previous/files/$name" ]]; then
      previous_dir="$DAILY_ROOT/$previous/files/$name"
    fi

    if [[ -n "$previous_dir" ]]; then
      rsync -a --delete --no-owner --no-group --chmod=Du=rwx,Dgo=,Fu=rw,Fgo= \
        --link-dest="$previous_dir" "$source/" "$destination/"
    else
      rsync -a --delete --no-owner --no-group --chmod=Du=rwx,Dgo=,Fu=rw,Fgo= \
        "$source/" "$destination/"
    fi
  done
}

enforce_snapshot_permissions() {
  chmod -R go-rwx "$INCOMPLETE_DIR" 2>/dev/null || true
  if find "$INCOMPLETE_DIR" -perm /077 -print -quit | grep -q .; then
    PERMISSION_RESULT="nas-forced-permissions"
    log "CẢNH BÁO: NAS không áp dụng mode riêng tư; cần giới hạn ACL phía NAS."
  else
    PERMISSION_RESULT="restricted-to-operator"
  fi
}

write_metadata() {
  local checksum_result="$1" link_mode="$2" created_at="$3" created_epoch="$4"
  local db_bytes uploads_count exports_count events_count uploads_bytes exports_bytes events_bytes payload
  db_bytes="$(stat -c %s "$INCOMPLETE_DIR/database.dump")"
  uploads_count="$(tree_file_count "$INCOMPLETE_DIR/files/uploads")"
  exports_count="$(tree_file_count "$INCOMPLETE_DIR/files/exports")"
  events_count="$(tree_file_count "$INCOMPLETE_DIR/files/events")"
  uploads_bytes="$(tree_size_bytes "$INCOMPLETE_DIR/files/uploads")"
  exports_bytes="$(tree_size_bytes "$INCOMPLETE_DIR/files/exports")"
  events_bytes="$(tree_size_bytes "$INCOMPLETE_DIR/files/events")"

  payload="$(jq -n \
    --arg snapshot "$CURRENT_SNAPSHOT" \
    --arg created_at "$created_at" \
    --arg hostname "$(hostname)" \
    --arg timezone "Asia/Ho_Chi_Minh" \
    --arg file_copy_mode "$link_mode" \
    --arg checksum "$checksum_result" \
    --arg permission_result "$PERMISSION_RESULT" \
    --argjson created_at_epoch "$created_epoch" \
    --argjson database_bytes "$db_bytes" \
    --argjson uploads_files "$uploads_count" \
    --argjson exports_files "$exports_count" \
    --argjson events_files "$events_count" \
    --argjson uploads_bytes "$uploads_bytes" \
    --argjson exports_bytes "$exports_bytes" \
    --argjson events_bytes "$events_bytes" \
    --argjson keep_snapshots "$KEEP_SNAPSHOTS" \
    --argjson minimum_snapshots "$MIN_SNAPSHOTS" \
    '{
      snapshot: $snapshot,
      created_at: $created_at,
      created_at_epoch: $created_at_epoch,
      hostname: $hostname,
      timezone: $timezone,
      database: {file: "database.dump", bytes: $database_bytes, archive_check: "success"},
      files: {
        copy_mode: $file_copy_mode,
        uploads: {files: $uploads_files, bytes: $uploads_bytes, sync: "success"},
        exports: {files: $exports_files, bytes: $exports_bytes, sync: "success"},
        events: {files: $events_files, bytes: $events_bytes, sync: "success"}
      },
      checksums: {algorithm: "sha256", verification: $checksum},
      security: {umask: "077", permissions: $permission_result},
      publication: {method: "atomic_rename", status: "ready"},
      retention: {keep_successful: $keep_snapshots, minimum_successful: $minimum_snapshots}
    }')"
  printf '%s\n' "$payload" > "$INCOMPLETE_DIR/metadata.json"
}

create_manifest() {
  (
    cd "$INCOMPLETE_DIR"
    find database.dump files metadata.json -type f -print0 \
      | sort -z \
      | xargs -0 sha256sum > manifest.sha256
  )
}

verify_snapshot_dir() {
  local dir="$1"
  (
    cd "$dir"
    sha256sum --check --quiet manifest.sha256
  )
  pg_restore --list "$dir/database.dump" >/dev/null
}

publish_latest_pointer() {
  local name="$1" temp="$DAILY_ROOT/.LATEST.tmp.$$"
  printf '%s\n' "$name" > "$temp"
  mv -f "$temp" "$DAILY_ROOT/LATEST"
}

publish_compatible_dump() {
  local source="$1" temp="$POSTGRES_BACKUP_DIR/.latest.dump.tmp.$$"
  rm -f "$temp"
  if ! ln "$source" "$temp" 2>/dev/null; then
    cp "$source" "$temp"
  fi
  chmod 600 "$temp"
  mv -f "$temp" "$POSTGRES_BACKUP_DIR/latest.dump"
}

replicate_snapshot_locally() {
  local source="$1" name="$2" temp final count oldest pointer_temp
  [[ "$name" =~ ^[0-9]{8}_[0-9]{6}$ ]] || return 1
  mkdir -p "$LOCAL_REPLICA_ROOT"
  temp="$LOCAL_REPLICA_ROOT/.incomplete-$name-$$"
  final="$LOCAL_REPLICA_ROOT/$name"
  rm -rf --one-file-system "$temp"
  mkdir -p "$temp"
  rsync -a --delete "$source/" "$temp/"
  verify_snapshot_dir "$temp"
  rm -rf --one-file-system "$final"
  mv "$temp" "$final"
  chmod -R go-rwx "$final"
  pointer_temp="$LOCAL_REPLICA_ROOT/.LATEST.tmp.$$"
  printf '%s\n' "$name" > "$pointer_temp"
  mv -f "$pointer_temp" "$LOCAL_REPLICA_ROOT/LATEST"

  count="$(find "$LOCAL_REPLICA_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20??????_??????' | wc -l)"
  while (( count > LOCAL_REPLICA_KEEP )); do
    oldest="$(find "$LOCAL_REPLICA_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20??????_??????' -printf '%f\n' | sort | head -n 1)"
    [[ "$oldest" =~ ^[0-9]{8}_[0-9]{6}$ ]] || break
    rm -rf --one-file-system "$LOCAL_REPLICA_ROOT/$oldest"
    count=$((count - 1))
  done
  log "Đã tạo replica cục bộ: $final"
}

cleanup_incomplete() {
  find "$DAILY_ROOT" -mindepth 1 -maxdepth 1 -type d -name '.incomplete-*' -mmin +1440 \
    -exec rm -rf --one-file-system {} +
}

cleanup_after_success() {
  local count
  prune_to_count "$KEEP_SNAPSHOTS"
  cleanup_incomplete
  count="$(snapshot_count)"
  if (( count >= KEEP_SNAPSHOTS )); then
    find "$POSTGRES_BACKUP_DIR" -maxdepth 1 -type f -name 'tkda_*.dump' -delete
  fi
}

run_status() {
  local latest metadata completed_epoch age now
  require_nas
  latest="$(latest_snapshot_name)" || {
    printf 'Chưa có snapshot backup thành công.\n' >&2
    return 1
  }
  metadata="$DAILY_ROOT/$latest/metadata.json"
  completed_epoch="$(jq -r '.created_at_epoch // empty' "$metadata")"
  [[ "$completed_epoch" =~ ^[0-9]+$ ]] || completed_epoch="$(stat -c %Y "$DAILY_ROOT/$latest")"
  now="$(date +%s)"
  age=$((now - completed_epoch))
  jq -n \
    --arg status "$([[ $age -le $MAX_STATUS_AGE_SECONDS ]] && printf healthy || printf stale)" \
    --arg snapshot "$latest" \
    --argjson age_seconds "$age" \
    --argjson maximum_age_seconds "$MAX_STATUS_AGE_SECONDS" \
    '{status: $status, snapshot: $snapshot, age_seconds: $age_seconds, maximum_age_seconds: $maximum_age_seconds}'
  (( age <= MAX_STATUS_AGE_SECONDS ))
}

run_verify() {
  local target="$1" name
  require_nas
  setup_pg_tools
  if [[ "$target" == "latest" ]]; then
    name="$(latest_snapshot_name)" || {
      printf 'Chưa có snapshot backup thành công.\n' >&2
      return 1
    }
  else
    name="$target"
    is_valid_snapshot "$name" || {
      printf 'Snapshot không hợp lệ hoặc không tồn tại: %s\n' "$name" >&2
      return 1
    }
  fi
  verify_snapshot_dir "$DAILY_ROOT/$name"
  printf 'Snapshot hợp lệ: %s\n' "$name"
}

run_self_test() {
  local original_daily="$DAILY_ROOT" temp count index result=0
  temp="$(mktemp -d /tmp/qlda-backup-self-test.XXXXXX)"
  DAILY_ROOT="$temp"
  for index in $(seq 1 10); do
    mkdir -p "$DAILY_ROOT/202607$(printf '%02d' "$index")_210000"
    : > "$DAILY_ROOT/202607$(printf '%02d' "$index")_210000/database.dump"
    : > "$DAILY_ROOT/202607$(printf '%02d' "$index")_210000/metadata.json"
    : > "$DAILY_ROOT/202607$(printf '%02d' "$index")_210000/manifest.sha256"
  done
  prune_to_count 7
  count="$(snapshot_count)"
  [[ "$count" == "7" ]] || result=1
  prune_to_count 5
  count="$(snapshot_count)"
  [[ "$count" == "5" ]] || result=1
  DAILY_ROOT="$original_daily"
  rm -rf "$temp"
  (( result == 0 )) || return 1
  printf 'Self-test retention đạt: 10 -> 7 -> 5.\n'
}

run_backup() {
  local created_at created_epoch db_size source_bytes previous="" link_mode="full-copy" final_dir
  mkdir -p "$(dirname "$LOCK_FILE")" "$LOCAL_STATUS_DIR" "$(dirname "$LOG_FILE")"
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    printf '[%s] Một tiến trình backup khác đang chạy; dừng tiến trình này.\n' \
      "$(date '+%Y-%m-%d %H:%M:%S %Z')" >> "$LOG_FILE"
    return 75
  fi
  setup_logging
  trap 'on_error $LINENO' ERR
  log "Bắt đầu backup hằng ngày"

  CURRENT_STAGE="mount"
  require_nas
  setup_pg_tools
  command -v jq >/dev/null 2>&1
  command -v rsync >/dev/null 2>&1
  cleanup_incomplete

  CURRENT_STAGE="credentials"
  [[ -f "$ENV_FILE" ]] || {
    printf 'Không tìm thấy file credential backup.\n' >&2
    record_failure "Không tìm thấy file credential backup"
    return 1
  }
  set -a
  # shellcheck disable=SC1091
  source "$ENV_FILE"
  set +a
  POSTGRES_USER="${POSTGRES_USER:-tkda}"
  POSTGRES_DB="${POSTGRES_DB:-tkda}"
  POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-}"
  [[ -n "$POSTGRES_PASSWORD" ]] || {
    printf 'Thiếu POSTGRES_PASSWORD trong file credential backup.\n' >&2
    record_failure "Thiếu POSTGRES_PASSWORD trong file credential backup"
    return 1
  }

  CURRENT_STAGE="capacity"
  db_size="$(database_size_bytes)"
  [[ "$db_size" =~ ^[0-9]+$ ]]
  source_bytes=$((db_size + $(tree_size_bytes "$DATA_ROOT/uploads") + $(tree_size_bytes "$DATA_ROOT/exports") + $(tree_size_bytes "$DATA_ROOT/events")))
  ensure_capacity "$source_bytes"

  created_at="$(date --iso-8601=seconds)"
  created_epoch="$(date +%s)"
  CURRENT_SNAPSHOT="$(date +%Y%m%d_%H%M%S)"
  INCOMPLETE_DIR="$DAILY_ROOT/.incomplete-$CURRENT_SNAPSHOT"
  final_dir="$DAILY_ROOT/$CURRENT_SNAPSHOT"
  [[ ! -e "$INCOMPLETE_DIR" && ! -e "$final_dir" ]]
  mkdir -p "$INCOMPLETE_DIR/files/uploads" "$INCOMPLETE_DIR/files/exports" "$INCOMPLETE_DIR/files/events"

  CURRENT_STAGE="database_dump"
  dump_database "$INCOMPLETE_DIR/database.dump"
  log "Database dump đã tạo và kiểm tra archive"

  CURRENT_STAGE="file_sync"
  previous="$(latest_snapshot_name 2>/dev/null || true)"
  if hardlinks_supported; then
    link_mode="hardlink"
  fi
  sync_files "$previous" "$link_mode"
  enforce_snapshot_permissions
  log "Đã đồng bộ uploads, exports và events; mode=$link_mode"

  CURRENT_STAGE="checksum"
  write_metadata pending "$link_mode" "$created_at" "$created_epoch"
  create_manifest
  verify_snapshot_dir "$INCOMPLETE_DIR"
  write_metadata success "$link_mode" "$created_at" "$created_epoch"
  create_manifest
  verify_snapshot_dir "$INCOMPLETE_DIR"
  log "Checksum và archive validation đạt"

  CURRENT_STAGE="publish"
  mv "$INCOMPLETE_DIR" "$final_dir"
  INCOMPLETE_DIR=""
  publish_latest_pointer "$CURRENT_SNAPSHOT"
  publish_compatible_dump "$final_dir/database.dump"

  CURRENT_STAGE="local_replica"
  replicate_snapshot_locally "$final_dir" "$CURRENT_SNAPSHOT"

  CURRENT_STAGE="cleanup"
  cleanup_after_success
  write_status success complete "Backup hoàn tất và đã xác thực" "$CURRENT_SNAPSHOT"
  log "BACKUP SUCCESS snapshot=$CURRENT_SNAPSHOT"
  trap - ERR
}

case "${1:-}" in
  "") MODE="backup" ;;
  --status) MODE="status"; shift ;;
  --verify)
    MODE="verify"
    VERIFY_TARGET="${2:-}"
    [[ -n "$VERIFY_TARGET" ]] || { usage >&2; exit 2; }
    shift 2
    ;;
  --self-test) MODE="self-test"; shift ;;
  -h|--help) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac

[[ $# -eq 0 ]] || { usage >&2; exit 2; }

case "$MODE" in
  backup) run_backup ;;
  status) run_status ;;
  verify) run_verify "$VERIFY_TARGET" ;;
  self-test) run_self_test ;;
esac

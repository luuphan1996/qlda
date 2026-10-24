#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"
export PATH="$HOME/.local/bin:$PATH"
findmnt -rn -T /mnt/nas/QLDA_TKDA -o FSTYPE | grep -qx cifs || { echo "NAS chưa mount" >&2; exit 1; }

if [[ -f "$ROOT_DIR/.env.server" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT_DIR/.env.server"
  set +a
fi

PG_BIN="$ROOT_DIR/.native/pg-root/usr/lib/postgresql/16/bin"
PG_LIB="$ROOT_DIR/.native/pg-root/usr/lib/x86_64-linux-gnu"
DATA_ROOT="${QLDA_DATA_ROOT:-/home/tkdahcm/NAS_Data/QLDA_TKDA}"
NAS_PGDATA="$DATA_ROOT/postgres-data"
PGDATA="$NAS_PGDATA"
OLD_PGDATA="$ROOT_DIR/.native/pgdata"
RUN_DIR="$ROOT_DIR/run"
PG_SOCKET_DIR="$ROOT_DIR/run"
LOG_DIR="$ROOT_DIR/logs"
BACKUP_DIR="$DATA_ROOT/backups/postgres"
UPLOAD_DIR="$DATA_ROOT/uploads"
EXPORT_DIR="$DATA_ROOT/exports"
CERT_DIR="$ROOT_DIR/access/gateway/certs"
EVENT_LOG_PATH="$DATA_ROOT/events/project-events.log"
SERVER_IP="${1:-${NATIVE_SERVER_IP:-}}"
if [[ -z "$SERVER_IP" ]]; then
  SERVER_IP="$(hostname -I | awk '{
    for (i = 1; i <= NF; i += 1) if ($i == "192.168.195.90") { print $i; exit }
    for (i = 1; i <= NF; i += 1) if ($i !~ /^10\.10\.10\./) { print $i; exit }
    print $1
  }')"
fi

POSTGRES_USER="${POSTGRES_USER:-tkda}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:?Thiếu POSTGRES_PASSWORD trong .env.server}"
POSTGRES_DB="${POSTGRES_DB:-tkda}"
ADMIN_USERNAME="${ADMIN_USERNAME:-admin}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"

mkdir -p "$RUN_DIR" "$PG_SOCKET_DIR" "$LOG_DIR" "$CERT_DIR" "$BACKUP_DIR" "$UPLOAD_DIR" "$EXPORT_DIR" "$(dirname "$EVENT_LOG_PATH")"

export PATH="$PG_BIN:$PATH"
export LD_LIBRARY_PATH="$PG_LIB:${LD_LIBRARY_PATH:-}"
export PGPASSWORD="$POSTGRES_PASSWORD"

if [[ -d "$NAS_PGDATA" ]]; then
  chmod 700 "$NAS_PGDATA" >/dev/null 2>&1 || true
fi
if [[ -d "$NAS_PGDATA" && "$(stat -c '%a' "$NAS_PGDATA" 2>/dev/null || echo 755)" != "700" && "$(stat -c '%a' "$NAS_PGDATA" 2>/dev/null || echo 755)" != "750" ]]; then
  echo "Cảnh báo: NAS không hỗ trợ chmod 700/750 cho Postgres. DB live dùng $OLD_PGDATA, backup/file/export vẫn lưu tại $DATA_ROOT."
  PGDATA="$OLD_PGDATA"
fi

if [[ "$PGDATA" == "$NAS_PGDATA" && ! -s "$PGDATA/PG_VERSION" && -s "$OLD_PGDATA/PG_VERSION" ]]; then
  echo "Sao chép dữ liệu Postgres cũ sang $PGDATA ..."
  mkdir -p "$(dirname "$PGDATA")"
  cp -a "$OLD_PGDATA"/. "$PGDATA"/.
  chmod 700 "$PGDATA" >/dev/null 2>&1 || true
  touch "$DATA_ROOT/.database-restored"
fi

if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  initdb -D "$PGDATA" -U "$POSTGRES_USER" --auth-local=trust --auth-host=scram-sha-256 --pwfile=<(printf '%s\n' "$POSTGRES_PASSWORD")
  {
    echo "listen_addresses = '127.0.0.1'"
    echo "port = 15432"
    echo "unix_socket_directories = '$PG_SOCKET_DIR'"
  } >> "$PGDATA/postgresql.conf"
fi

{
  echo "listen_addresses = '127.0.0.1'"
  echo "port = 15432"
  echo "unix_socket_directories = '$PG_SOCKET_DIR'"
} >> "$PGDATA/postgresql.conf"

if pg_isready -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d postgres >/dev/null 2>&1; then
  echo "Postgres đã chạy trên 127.0.0.1:15432, dùng phiên hiện tại."
elif ! pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
  pg_ctl -D "$PGDATA" -l "$LOG_DIR/postgres.log" start
fi

until pg_isready -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d postgres >/dev/null 2>&1; do
  sleep 1
done

psql -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d postgres -tc "SELECT 1 FROM pg_database WHERE datname = '$POSTGRES_DB'" | grep -q 1 \
  || createdb -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" "$POSTGRES_DB"

psql -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d postgres -tc "SELECT 1 FROM pg_roles WHERE rolname = '$POSTGRES_USER'" | grep -q 1 \
  || psql -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d postgres -c "CREATE ROLE $POSTGRES_USER LOGIN PASSWORD '$POSTGRES_PASSWORD';"

psql -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d postgres -c "ALTER ROLE $POSTGRES_USER WITH PASSWORD '$POSTGRES_PASSWORD';" >/dev/null

# Loại bỏ rule trust mạng rộng của bản cũ; TCP chỉ xác thực bằng SCRAM.
sed -i -E '/10\.0\.0\.0\/8[[:space:]]+trust/d; /^host[[:space:]]/ s/[[:space:]]+trust([[:space:]]*(#.*)?)$/ scram-sha-256\1/' "$PGDATA/pg_hba.conf"
pg_ctl -D "$PGDATA" reload >/dev/null

if [[ ! -f "$DATA_ROOT/.database-restored" && -f "$ROOT_DIR/backups/ql_da_current.dump" ]]; then
  pg_restore --clean --if-exists --no-owner --no-privileges \
    -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$ROOT_DIR/backups/ql_da_current.dump" \
    > "$LOG_DIR/pg_restore.log" 2>&1 || true
  touch "$DATA_ROOT/.database-restored"
fi

CERT_IP_FILE="$CERT_DIR/.server-ip"
if [[ ! -f "$CERT_DIR/server.crt" || ! -f "$CERT_DIR/server.key" || ! -f "$CERT_IP_FILE" || "$(cat "$CERT_IP_FILE" 2>/dev/null)" != "$SERVER_IP" ]]; then
  rm -f "$CERT_DIR"/root-ca.* "$CERT_DIR"/server.*
  openssl genrsa -out "$CERT_DIR/root-ca.key" 3072 >/dev/null 2>&1
  openssl req -x509 -new -sha256 -days 3650 \
    -key "$CERT_DIR/root-ca.key" \
    -out "$CERT_DIR/root-ca.crt" \
    -subj "/CN=QL DA Local Root CA/O=QL DA" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1
  openssl genrsa -out "$CERT_DIR/server.key" 2048 >/dev/null 2>&1
  openssl req -new -sha256 \
    -key "$CERT_DIR/server.key" \
    -out "$CERT_DIR/server.csr" \
    -subj "/CN=${SERVER_IP}/O=QL DA" >/dev/null 2>&1
  cat > "$CERT_DIR/server.ext" <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:${SERVER_IP}
EOF
  openssl x509 -req -sha256 -days 365 \
    -in "$CERT_DIR/server.csr" \
    -CA "$CERT_DIR/root-ca.crt" \
    -CAkey "$CERT_DIR/root-ca.key" \
    -CAcreateserial \
    -out "$CERT_DIR/server.crt" \
    -extfile "$CERT_DIR/server.ext" >/dev/null 2>&1
  openssl x509 -in "$CERT_DIR/root-ca.crt" -outform DER -out "$CERT_DIR/root-ca.cer"
  chmod 600 "$CERT_DIR"/*.key
  echo "$SERVER_IP" > "$CERT_IP_FILE"
fi

touch "$EVENT_LOG_PATH"

DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:15432/${POSTGRES_DB}"

start_node() {
  local name="$1"
  shift
  if [[ -f "$RUN_DIR/${name}.pid" ]] && kill -0 "$(cat "$RUN_DIR/${name}.pid")" >/dev/null 2>&1; then
    return
  fi
  setsid env "$@" > "$LOG_DIR/${name}.log" 2>&1 < /dev/null &
  echo $! > "$RUN_DIR/${name}.pid"
}

start_node project-service \
  HOST=127.0.0.1 PORT=13000 DATABASE_URL="$DATABASE_URL" EVENT_LOG_PATH="$EVENT_LOG_PATH" FILE_STORAGE_ROOT="$DATA_ROOT" EXPORT_DIR="$EXPORT_DIR" DATABASE_RETRY_LIMIT=60 CHECKIN_API_KEY="${CHECKIN_API_KEY:-}" CHECKIN_API_URL="${CHECKIN_API_URL:-}" HCNS_PROJECT_REQUEST_API_KEY="${HCNS_PROJECT_REQUEST_API_KEY:-}" HCNS_PROJECT_REQUEST_API_URL="${HCNS_PROJECT_REQUEST_API_URL:-}" HR_PAYROLL_API_KEY="${HR_PAYROLL_API_KEY:-}" HR_PAYROLL_REQUIRE_HTTPS="${HR_PAYROLL_REQUIRE_HTTPS:-true}" INTERNAL_WORKER_TOKEN="${INTERNAL_WORKER_TOKEN:?Thiếu INTERNAL_WORKER_TOKEN trong .env.server}" \
  node services/project-service/src/server.js

start_node identity-service \
  HOST=127.0.0.1 PORT=13001 DATABASE_URL="$DATABASE_URL" ADMIN_USERNAME="$ADMIN_USERNAME" ADMIN_PASSWORD="$ADMIN_PASSWORD" AVATAR_DIR="$UPLOAD_DIR/avatars" DATABASE_RETRY_LIMIT=60 \
  node services/identity-service/src/server.js

start_node notification-worker \
  EVENT_LOG_PATH="$EVENT_LOG_PATH" PROJECT_SERVICE_URL=http://127.0.0.1:13000 INTERNAL_WORKER_TOKEN="${INTERNAL_WORKER_TOKEN:?Thiếu INTERNAL_WORKER_TOKEN trong .env.server}" OPERATIONS_SCAN_INTERVAL_MS="${OPERATIONS_SCAN_INTERVAL_MS:-60000}" \
  node services/notification-worker/src/worker.js

start_node native-gateway \
  NATIVE_HTTP_PORT=18080 NATIVE_HTTPS_PORT=18443 NATIVE_REDIRECT_HTTP_TO_HTTPS=false NATIVE_TRUSTED_PROXY_ADDRESSES="${NATIVE_TRUSTED_PROXY_ADDRESSES:-10.10.10.1}" PROJECT_SERVICE_URL=http://127.0.0.1:13000 IDENTITY_SERVICE_URL=http://127.0.0.1:13001 \
  node scripts/native-gateway.js

cat > SERVER-INFO-NATIVE.txt <<EOF
HTTP:  http://${SERVER_IP}:18080
HTTPS: https://${SERVER_IP}:18443
CA:    http://${SERVER_IP}:18080/ql-da-local-ca.cer
Admin: ${ADMIN_USERNAME}
Password: không ghi vào file; dùng quy trình đổi/khôi phục mật khẩu an toàn
Mode: Native Ubuntu, no Docker
Data: $DATA_ROOT
EOF
chmod 600 SERVER-INFO-NATIVE.txt
cat SERVER-INFO-NATIVE.txt

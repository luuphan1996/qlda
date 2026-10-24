#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.server.yml}"
DATA_ROOT="${QLDA_DATA_ROOT:-/home/tkdahcm/NAS_Data/QLDA_TKDA}"
BACKUP_FILE="${1:-$DATA_ROOT/backups/postgres/latest.dump}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Không tìm thấy file backup: $BACKUP_FILE" >&2
  exit 1
fi

if [[ -f .env.server ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env.server
  set +a
fi

POSTGRES_USER="${POSTGRES_USER:-tkda}"
POSTGRES_DB="${POSTGRES_DB:-tkda}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:?Thiếu POSTGRES_PASSWORD trong môi trường hoặc .env.server}"

PG_BIN="$ROOT_DIR/.native/pg-root/usr/lib/postgresql/16/bin"
PG_LIB="$ROOT_DIR/.native/pg-root/usr/lib/x86_64-linux-gnu"
export PATH="$PG_BIN:$PATH"
export LD_LIBRARY_PATH="$PG_LIB:${LD_LIBRARY_PATH:-}"
pg_restore --list "$BACKUP_FILE" >/dev/null

if command -v docker >/dev/null 2>&1 && docker compose -f "$COMPOSE_FILE" ps postgres >/dev/null 2>&1; then
  docker compose -f "$COMPOSE_FILE" up -d postgres
  until docker compose -f "$COMPOSE_FILE" exec -T postgres pg_isready \
    -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; do
    sleep 2
  done
  docker compose -f "$COMPOSE_FILE" exec -T postgres pg_restore \
    --clean --if-exists --no-owner --no-privileges \
    -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$BACKUP_FILE"
else
  PGPASSWORD="$POSTGRES_PASSWORD" pg_restore \
    --clean --if-exists --no-owner --no-privileges \
    -h 127.0.0.1 -p 15432 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$BACKUP_FILE"
fi

echo "Đã restore: $BACKUP_FILE"

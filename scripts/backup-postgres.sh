#!/usr/bin/env bash
set -Eeuo pipefail

umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.server.yml}"
DATA_ROOT="${QLDA_DATA_ROOT:-/home/tkdahcm/NAS_Data/QLDA_TKDA}"
BACKUP_DIR="${BACKUP_DIR:-$DATA_ROOT/backups/postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

if [[ -f .env.server ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env.server
  set +a
fi

POSTGRES_USER="${POSTGRES_USER:-tkda}"
POSTGRES_DB="${POSTGRES_DB:-tkda}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:?Thiếu POSTGRES_PASSWORD trong môi trường hoặc .env}"
mkdir -p "$BACKUP_DIR"

timestamp="$(date +%Y%m%d_%H%M%S)"
BACKUP_PREFIX="${BACKUP_PREFIX:-pre}"
target="$BACKUP_DIR/${BACKUP_PREFIX}-${timestamp}.dump"
partial="${target}.partial"

PG_BIN="$ROOT_DIR/.native/pg-root/usr/lib/postgresql/16/bin"
PG_LIB="$ROOT_DIR/.native/pg-root/usr/lib/x86_64-linux-gnu"
export PATH="$PG_BIN:$PATH"
export LD_LIBRARY_PATH="$PG_LIB:${LD_LIBRARY_PATH:-}"

cleanup() {
  rm -f "$partial"
}
trap cleanup EXIT

if command -v docker >/dev/null 2>&1 \
  && docker compose -f "$COMPOSE_FILE" ps --status running -q postgres 2>/dev/null | grep -q .; then
  docker compose -f "$COMPOSE_FILE" exec -T postgres pg_dump \
    -U "$POSTGRES_USER" \
    -d "$POSTGRES_DB" \
    --format=custom \
    --no-owner \
    --no-privileges > "$partial"
else
  PGPASSWORD="$POSTGRES_PASSWORD" pg_dump \
    -h 127.0.0.1 \
    -p 15432 \
    -U "$POSTGRES_USER" \
    -d "$POSTGRES_DB" \
    --format=custom \
    --no-owner \
    --no-privileges > "$partial"
fi

pg_restore --list "$partial" >/dev/null
mv "$partial" "$target"

latest_partial="$BACKUP_DIR/.latest.dump.partial.$$"
rm -f "$latest_partial"
if ! ln "$target" "$latest_partial" 2>/dev/null; then
  cp "$target" "$latest_partial"
fi
mv -f "$latest_partial" "$BACKUP_DIR/latest.dump"
find "$BACKUP_DIR" -type f -name 'tkda_*.dump' -mtime +"$RETENTION_DAYS" -delete

trap - EXIT
echo "$target"

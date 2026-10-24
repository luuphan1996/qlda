#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"
DATA_ROOT="${QLDA_DATA_ROOT:-/mnt/nas/QLDA_TKDA}"
RUN_DIR="$ROOT_DIR/run"

for name in native-gateway notification-worker identity-service project-service; do
  if [[ -f "$RUN_DIR/${name}.pid" ]]; then
    pid="$(cat "$RUN_DIR/${name}.pid")"
    if kill -0 "$pid" >/dev/null 2>&1; then
      kill "$pid"
    fi
    rm -f "$RUN_DIR/${name}.pid"
  fi
  if [[ -f "run/${name}.pid" ]]; then
    pid="$(cat "run/${name}.pid")"
    if kill -0 "$pid" >/dev/null 2>&1; then
      kill "$pid"
    fi
    rm -f "run/${name}.pid"
  fi
done

export LD_LIBRARY_PATH="$ROOT_DIR/.native/pg-root/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
"$ROOT_DIR/.native/pg-root/usr/lib/postgresql/16/bin/pg_ctl" -D "$DATA_ROOT/postgres-data" stop >/dev/null 2>&1 || true
"$ROOT_DIR/.native/pg-root/usr/lib/postgresql/16/bin/pg_ctl" -D "$ROOT_DIR/.native/pgdata" stop >/dev/null 2>&1 || true

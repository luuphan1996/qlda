#!/usr/bin/env bash
# Stack thử tách biệt với production: bản sao code + bản dump DB prod, chạy ở các cổng 3xxxx.
#   bash scripts/stack-thu.sh up     [THU_MUC]   tạo bản sao code, dump prod, khởi động
#   bash scripts/stack-thu.sh down   [THU_MUC]   dừng các tiến trình (giữ dữ liệu)
#   bash scripts/stack-thu.sh xoa    [THU_MUC]   dừng và xoá thư mục
#   bash scripts/stack-thu.sh status [THU_MUC]
# Sửa code thử trong THU_MUC/code (không sửa thẳng prod). Web: http://127.0.0.1:38080 (+STACK_OFFSET)
# Nhiều phiên song song: QLDA_SRC=<worktree> lấy code từ worktree thay vì prod; STACK_OFFSET=100, 200… để tách cổng.
#   ví dụ: QLDA_SRC=$PWD STACK_OFFSET=100 bash scripts/stack-thu.sh up /tmp/qlda-stack-fix-ui
# An toàn: không mang khoá HCNS/lương/email của prod; backup/restore trỏ tới đường dẫn không tồn tại;
# file đính kèm/xuất/sự kiện ghi trong THU_MUC; không bật HTTPS.
set -euo pipefail

PROD=/home/fsi/QLDA
CMD="${1:-status}"
DIR="${2:-/tmp/qlda-stack-thu}"
case "$DIR" in "$PROD"|"$PROD"/*) echo "THU_MUC phải nằm ngoài $PROD" >&2; exit 1;; esac
PG_BIN="$PROD/.native/pg-root/usr/lib/postgresql/16/bin"
export LD_LIBRARY_PATH="$PROD/.native/pg-root/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
SRC="$(realpath "${QLDA_SRC:-$PROD}")"
OFF="${STACK_OFFSET:-0}"
PG_PORT=$((35432+OFF)) PS_PORT=$((33000+OFF)) ID_PORT=$((33001+OFF)) GW_PORT=$((38080+OFF))

dung() {
  for f in "$DIR"/run/*.pid; do
    [ -f "$f" ] || continue
    pid=$(cat "$f")
    # Chỉ kill tiến trình chạy trong THU_MUC, không bao giờ đụng tiến trình prod.
    if kill -0 "$pid" 2>/dev/null && [[ "$(readlink "/proc/$pid/cwd")" == "$DIR"* ]]; then kill "$pid"; fi
    rm -f "$f"
  done
  [ -s "$DIR/pg/PG_VERSION" ] && "$PG_BIN/pg_ctl" -D "$DIR/pg" stop -m fast >/dev/null 2>&1 || true
}

chay() { # chay <tên> <lệnh...>  — env tối thiểu, không thừa hưởng biến của shell gọi
  local name=$1; shift
  # exec để pid ghi ra là chính tiến trình node; chuyển hướng ở cấp subshell để không giữ stdout của script.
  (cd "$DIR/code" && exec setsid env -i PATH="$PATH" HOME="$HOME" "$@") >> "$DIR/logs/$name.log" 2>&1 < /dev/null &
  echo $! > "$DIR/run/$name.pid"
}

case "$CMD" in
up)
  for p in $PG_PORT $PS_PORT $ID_PORT $GW_PORT; do
    ! ss -ltn | grep -q ":$p " || { echo "Cổng $p đang bận — chạy 'down' trước hoặc kiểm tra tiến trình." >&2; exit 1; }
  done
  umask 077; mkdir -p "$DIR"/{run,logs,storage,exports,events,avatars}
  echo "1/5 Sao chép code $SRC → $DIR/code"
  mkdir -p "$DIR/code"
  rsync -a --delete --exclude node_modules --exclude dist --exclude 'access/gateway/certs' \
    "$SRC"/services "$SRC"/scripts "$SRC"/platforms "$SRC"/access "$DIR/code/"
  for s in "$PROD"/services/*/; do n=$(basename "$s"); [ -d "$s/node_modules" ] && ln -sfn "$s/node_modules" "$DIR/code/services/$n/node_modules"; done

  echo "2/5 Dump DB prod (chỉ đọc)"
  PROD_PID=$(cat "$PROD/run/project-service.pid")
  PROD_DB=$(tr '\0' '\n' < "/proc/$PROD_PID/environ" | sed -n 's/^DATABASE_URL=//p')
  [ -n "$PROD_DB" ] || { echo "Không đọc được DATABASE_URL của prod" >&2; exit 1; }
  "$PG_BIN/pg_dump" -Fc -d "$PROD_DB" -f "$DIR/prod.dump"; unset PROD_DB

  echo "3/5 Khởi tạo Postgres thử ở cổng $PG_PORT"
  if [ ! -s "$DIR/pg/PG_VERSION" ]; then
    openssl rand -hex 24 > "$DIR/.pg-pass"
    "$PG_BIN/initdb" -D "$DIR/pg" -U tkda --auth-local=trust --auth-host=scram-sha-256 --pwfile="$DIR/.pg-pass" >/dev/null
  fi
  "$PG_BIN/pg_ctl" -D "$DIR/pg" -l "$DIR/logs/postgres.log" -w \
    -o "-p $PG_PORT -k $DIR/run -c listen_addresses=127.0.0.1" start >/dev/null
  "$PG_BIN/dropdb" -h "$DIR/run" -p $PG_PORT -U tkda --if-exists tkda
  "$PG_BIN/createdb" -h "$DIR/run" -p $PG_PORT -U tkda tkda
  "$PG_BIN/pg_restore" -h "$DIR/run" -p $PG_PORT -U tkda -d tkda --no-owner --no-privileges "$DIR/prod.dump" 2> "$DIR/logs/pg_restore.log" || true

  echo "4/5 Khởi động service thử"
  DBURL="postgres://tkda:$(cat "$DIR/.pg-pass")@127.0.0.1:$PG_PORT/tkda"
  TOKEN=$(openssl rand -hex 24)
  chay identity-service HOST=127.0.0.1 PORT=$ID_PORT DATABASE_URL="$DBURL" AVATAR_DIR="$DIR/avatars" \
    EMAIL_CONFIG_PATH="$DIR/khong-co-email.json" node services/identity-service/src/server.js
  chay project-service HOST=127.0.0.1 PORT=$PS_PORT DATABASE_URL="$DBURL" INTERNAL_WORKER_TOKEN="$TOKEN" \
    FILE_STORAGE_ROOT="$DIR/storage" EXPORT_DIR="$DIR/exports" EVENT_LOG_PATH="$DIR/events/project-events.log" \
    QLDA_DATA_ROOT="$DIR/storage" APP_ROOT="$DIR/code" DAILY_BACKUP_ROOT="$DIR/backups" LOCAL_BACKUP_REPLICA_ROOT="$DIR/backups" \
    BACKUP_SCRIPT_PATH=/nonexistent/backup-daily.sh RESTORE_SCRIPT_PATH=/nonexistent/restore-production.sh \
    HR_PAYROLL_REQUIRE_HTTPS=true node services/project-service/src/server.js
  chay native-gateway NATIVE_HTTP_PORT=$GW_PORT NATIVE_HTTPS_PORT=$((38443+OFF)) NATIVE_REDIRECT_HTTP_TO_HTTPS=false \
    PROJECT_SERVICE_URL="http://127.0.0.1:$PS_PORT" IDENTITY_SERVICE_URL="http://127.0.0.1:$ID_PORT" node scripts/native-gateway.js
  unset DBURL TOKEN

  echo "5/5 Chờ health"
  for i in $(seq 1 60); do curl -sf "127.0.0.1:$PS_PORT/health" >/dev/null && curl -sf "127.0.0.1:$ID_PORT/health" >/dev/null && break; sleep 1; done
  "$0" status "$DIR"
  ;;
down) dung; echo "Đã dừng stack thử (dữ liệu còn ở $DIR)";;
xoa)  dung; rm -rf "$DIR"; echo "Đã xoá $DIR";;
status)
  for n in identity-service project-service native-gateway; do
    f="$DIR/run/$n.pid"; if [ -f "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null; then echo "✓ $n (pid $(cat "$f"))"; else echo "✗ $n"; fi
  done
  echo "project-service: $(curl -s -m3 127.0.0.1:$PS_PORT/health | head -c 80)"
  echo "web: http://127.0.0.1:$GW_PORT  —  code thử: $DIR/code"
  ;;
*) sed -n 2,9p "$0"; exit 1;;
esac

#!/usr/bin/env bash
# Restart an toàn MỘT service QLDA, giữ nguyên biến môi trường của tiến trình đang chạy.
#   bash scripts/restart-service.sh project-service|identity-service|notification-worker
# Kill đúng pid trong run/<tên>.pid (kiểm tra cwd), chạy lại bằng setsid env -i, ghi pid thật, chờ /health.
# Dùng bởi scripts/deploy-git.sh và mau-deploy.sh. QLDA_ROOT để thử trên stack thử.
set -euo pipefail
R="${QLDA_ROOT:-/home/fsi/QLDA}"
n="${1:?Thiếu tên service}"
case "$n" in
  project-service)     entry=services/project-service/src/server.js;;
  identity-service)    entry=services/identity-service/src/server.js;;
  notification-worker) entry=services/notification-worker/src/worker.js;;
  *) echo "✗ không biết service '$n'" >&2; exit 2;;
esac
pidf="$R/run/$n.pid"; pid=$(cat "$pidf")
[ "$(readlink "/proc/$pid/cwd")" = "$R" ] || { echo "✗ pid $pid ($n) không chạy trong $R" >&2; exit 1; }
envf=$(mktemp); chmod 600 "$envf"; trap 'rm -f "$envf"' EXIT
tr '\0' '\n' < "/proc/$pid/environ" > "$envf"
mapfile -t ENVV < "$envf"
port=$(sed -n 's/^PORT=//p' "$envf")
kill "$pid"; for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
(cd "$R" && exec setsid env -i "${ENVV[@]}" node "$entry") >> "$R/logs/$n.log" 2>&1 < /dev/null &
newpid=$!; echo "$newpid" > "$pidf"
if [ -n "$port" ]; then
  for _ in $(seq 1 40); do sleep 1; curl -sf "127.0.0.1:$port/health" >/dev/null && break; done
  curl -sf "127.0.0.1:$port/health" >/dev/null || { echo "✗ $n không lên — xem logs/$n.log" >&2; exit 1; }
else
  sleep 3; kill -0 "$newpid" 2>/dev/null || { echo "✗ $n đã thoát — xem logs/$n.log" >&2; exit 1; }
fi
echo "✓ $n chạy lại (pid $newpid)"

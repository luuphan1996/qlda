#!/usr/bin/env bash
# Cập nhật production từ GitHub main SAU KHI Pull Request đã merge. Người dùng chạy (hook chặn Claude, trừ --kiem-tra).
#   bash scripts/deploy-git.sh --kiem-tra        xem sẽ thay gì, không ghi gì
#   bash scripts/deploy-git.sh                   fetch → kiểm tra → fast-forward → restart service bị đổi → health
#                                                (restart lỗi thì tự quay về commit cũ)
#   bash scripts/deploy-git.sh --hoan-tac [SHA]  đưa prod về SHA (mặc định: commit trước lần deploy gần nhất)
set -euo pipefail
R="${QLDA_ROOT:-/home/fsi/QLDA}"; cd "$R"
MODE="${1:-}"; BR=main; LAST="$R/run/deploy-git.last"
die() { echo "✗ $*" >&2; exit 1; }
restart() { QLDA_ROOT="$R" bash "$R/scripts/restart-service.sh" "$1"; }

[ "$(git rev-parse --abbrev-ref HEAD)" = "$BR" ] || die "thư mục prod phải đứng ở branch $BR"

# Thay đổi chưa commit trên prod (ví dụ ai đó sửa thẳng). Chỉ cho đi tiếp nếu chúng GIỐNG HỆT bản sắp deploy.
dirty_not_in() { # in ra các file bẩn có nội dung khác commit $1
  git status --porcelain=v1 -z --untracked-files=normal | tr '\0' '\n' | sed -n 's/^...//p' | while read -r f; do
    [ -n "$f" ] || continue
    if git cat-file -e "$1:$f" 2>/dev/null; then cmp -s "$f" <(git show "$1:$f") || echo "$f"
    else [ ! -e "$f" ] || echo "$f"; fi
  done
}

services_for() { # danh sách service cần restart theo danh sách file thay đổi (stdin)
  awk '/^services\/project-service\/|^platforms\/migrations\// {print "project-service"}
       /^services\/identity-service\// {print "identity-service"}
       /^services\/notification-worker\// {print "notification-worker"}' | sort -u
}

if [ "$MODE" = "--hoan-tac" ]; then
  T="${2:-$(cat "$LAST" 2>/dev/null || true)}"; [ -n "$T" ] || die "không biết quay về commit nào (truyền SHA)"
  [ -z "$(dirty_not_in HEAD)" ] || die "prod có thay đổi chưa commit — xử lý trước (scripts/prod-sang-branch.sh)"
  mapfile -t SV < <(git diff --name-only "$T" HEAD | services_for)
  echo "Quay prod từ $(git rev-parse --short HEAD) về $(git rev-parse --short "$T")"
  git reset --hard "$T"
  for s in "${SV[@]}"; do restart "$s"; done
  echo "Đã hoàn tác. Lưu ý: GitHub main vẫn còn commit lỗi — mở PR 'git revert' để lần deploy sau không đưa lại."
  exit 0
fi

git fetch --quiet origin "$BR"
OLD=$(git rev-parse HEAD); NEW=$(git rev-parse "origin/$BR")
[ "$OLD" != "$NEW" ] || { echo "✓ Prod đã ở bản mới nhất ($(git rev-parse --short HEAD))."; exit 0; }
git merge-base --is-ancestor "$OLD" "$NEW" || die "origin/$BR không nối tiếp prod (prod có commit riêng?). Không tự gộp."

BAD=$(dirty_not_in "$NEW")
[ -z "$BAD" ] || die "prod có thay đổi chưa commit khác với bản sắp deploy:
$BAD
→ đưa các thay đổi này lên branch bằng: bash scripts/prod-sang-branch.sh <tên>, mở PR, rồi deploy lại."

echo "== Commit sẽ lên prod"; git log --oneline "$OLD..$NEW"
echo "== File thay đổi"; git diff --stat "$OLD" "$NEW" | tail -25
mapfile -t CHANGED < <(git diff --name-only "$OLD" "$NEW")
mapfile -t SV < <(printf '%s\n' "${CHANGED[@]}" | services_for)

fail=0
python3 scripts/kiem-tra-secret.py --push "$OLD..$NEW" || fail=1
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
for f in "${CHANGED[@]}"; do
  case "$f" in
    *.js|*.cjs|*.mjs)
      git cat-file -e "$NEW:$f" 2>/dev/null || continue
      case "$f" in workspace/*|*/vendor/*) continue;; esac
      ext="${f##*.}"; git show "$NEW:$f" > "$tmp/c.$ext"; node --check "$tmp/c.$ext" || { echo "✗ cú pháp: $f"; fail=1; };;
    services/*/package.json|services/*/package-lock.json)
      echo "✗ $f thay đổi — cần cài lại thư viện (npm ci) theo hướng dẫn riêng, deploy-git không tự làm"; fail=1;;
    scripts/native-gateway.js|start-native.sh|stop-native.sh|access/*)
      echo "⚠ $f thay đổi — cần 'systemctl --user restart qlda.service' sau deploy (gateway không restart tự động)";;
  esac
done
[ "$fail" = 0 ] || die "kiểm tra không đạt — chưa thay gì."
echo "✓ Kiểm tra đạt. Restart: ${SV[*]:-không (chỉ giao diện / tài liệu)}"
[ "$MODE" = "--kiem-tra" ] && exit 0

echo "$OLD" > "$LAST"
git merge --ff-only --quiet "$NEW" 2>/dev/null || { git reset --hard --quiet "$NEW"; }   # chỉ tới đây khi file bẩn giống hệt NEW
for s in "${SV[@]}"; do
  if ! restart "$s"; then
    echo "✗ Restart $s lỗi — tự quay về $(git rev-parse --short "$OLD")"
    git reset --hard --quiet "$OLD"; for s2 in "${SV[@]}"; do restart "$s2" || true; done; exit 1
  fi
done
curl -sf -o /dev/null http://127.0.0.1:18080/ && echo "✓ Gateway 18080 OK" || echo "⚠ Gateway 18080 không phản hồi"
echo "✓ Đã deploy $(git rev-parse --short HEAD). Hoàn tác: bash scripts/deploy-git.sh --hoan-tac"

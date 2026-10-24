#!/usr/bin/env bash
# Đưa thay đổi CHƯA COMMIT trên thư mục prod (ví dụ Codex / hotfix sửa thẳng) lên một branch GitHub
# mà KHÔNG đụng tới file đang chạy. Sau đó mở PR từ branch đó; merge xong thì deploy-git.sh chạy được.
#   bash scripts/prod-sang-branch.sh <tên-ngắn>      → branch prod/<yyyymmdd>-<tên-ngắn>
set -euo pipefail
R="${QLDA_ROOT:-/home/fsi/QLDA}"; cd "$R"
name="${1:?Thiếu tên ngắn, ví dụ: codex-ke-hoach}"
br="prod/$(date +%Y%m%d)-$name"
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || { echo "✗ prod phải đứng ở main"; exit 1; }
[ -n "$(git status --porcelain)" ] || { echo "Prod không có thay đổi chưa commit."; exit 0; }
git status --short
# Dùng index tạm để không đổi index / working tree của prod.
export GIT_INDEX_FILE; GIT_INDEX_FILE=$(mktemp); trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git read-tree HEAD
git add -A
python3 scripts/kiem-tra-secret.py --staged || { echo "✗ Có secret — dừng, chưa đẩy gì."; exit 1; }
tree=$(git write-tree)
c=$(git commit-tree "$tree" -p HEAD -m "Đưa thay đổi trực tiếp trên prod vào git ($name)")
git push origin "$c:refs/heads/$br"
echo "✓ Đã đẩy lên branch $br (prod không bị đổi file nào)."
echo "  Tạo PR: gh pr create --base main --head $br --title \"Thay đổi trực tiếp trên prod: $name\""

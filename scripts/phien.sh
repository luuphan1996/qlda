#!/usr/bin/env bash
# Quản lý phiên Claude Code song song bằng git worktree (mỗi phiên = 1 worktree + 1 branch + 1 phạm vi).
#   bash scripts/phien.sh moi <tên> <feature|fix|docs|chore> "<nhiệm vụ>" <phạm vi glob>...
#        ví dụ: bash scripts/phien.sh moi fix-ui fix "Sửa tab Chi phí trên điện thoại" 'services/web-admin/src/**'
#   bash scripts/phien.sh ds                 liệt kê phiên, branch, phạm vi, file đã sửa, cảnh báo chồng lấn
#   bash scripts/phien.sh xong <tên>         gỡ worktree + branch khi PR đã merge và không còn thay đổi
# Phiên tạo bằng `claude --worktree <tên>` cũng nằm trong .claude/worktrees/<tên>; Claude sẽ tự tạo .phien khi bắt đầu.
set -euo pipefail
R=/home/fsi/QLDA; WT="$R/.claude/worktrees"; cd "$R"
die() { echo "✗ $*" >&2; exit 1; }

scope_of() { awk '/^pham-vi:/{f=1;next} f&&/^ *- /{sub(/^ *- */,"");print;next} f&&NF{f=0}' "$1/.phien" 2>/dev/null; }
field() { sed -n "s/^$2: *//p" "$1/.phien" 2>/dev/null | head -1; }
overlap() { # hai glob có thể trùng nhau không (so tiền tố trước ký tự đại diện đầu tiên)
  local a=${1%%[*?]*} b=${2%%[*?]*}; [[ "$a" == "$b"* || "$b" == "$a"* ]]; }

case "${1:-ds}" in
moi)
  name="${2:?tên}"; kind="${3:?loại}"; task="${4:?nhiệm vụ}"; shift 4; [ $# -gt 0 ] || die "cần ít nhất 1 phạm vi"
  [[ "$name" =~ ^[a-z0-9][a-z0-9-]*$ ]] || die "tên chỉ gồm a-z, 0-9, '-'"
  [[ "$kind" =~ ^(feature|fix|docs|chore)$ ]] || die "loại: feature|fix|docs|chore"
  [ ! -e "$WT/$name" ] || die "phiên $name đã có"
  for d in "$WT"/*/; do [ -f "$d/.phien" ] || continue
    for g in "$@"; do while read -r h; do [ -n "$h" ] && overlap "$g" "$h" && \
      echo "⚠ phạm vi '$g' có thể chồng với phiên $(basename "$d") ('$h') — cân nhắc gộp hoặc chia lại."; done < <(scope_of "$d"); done
  done
  git fetch --quiet origin main
  git worktree add --quiet "$WT/$name" -b "$kind/$name" origin/main
  { echo "nhiem-vu: $task"; echo "branch: $kind/$name"; echo "tao-luc: $(date '+%F %R')"; echo "pham-vi:"
    for g in "$@"; do echo "  - $g"; done; } > "$WT/$name/.phien"
  used=$(ls -d "$WT"/*/ 2>/dev/null | wc -l)
  echo "✓ Phiên $name: $WT/$name  (branch $kind/$name)"
  echo "  Mở phiên:   cd $WT/$name && claude"
  echo "  Stack thử:  QLDA_SRC=$WT/$name STACK_OFFSET=$((used*100)) bash $R/scripts/stack-thu.sh up /tmp/qlda-stack-$name"
  ;;
ds)
  printf "%-16s %-26s %-6s %s\n" "PHIÊN" "BRANCH" "+/-" "NHIỆM VỤ / PHẠM VI"
  declare -A seen
  for d in "$WT"/*/; do [ -d "$d" ] || continue; n=$(basename "$d")
    br=$(git -C "$d" rev-parse --abbrev-ref HEAD); ab=$(git -C "$d" rev-list --left-right --count origin/main...HEAD 2>/dev/null | awk '{print "-"$1"+"$2}')
    printf "%-16s %-26s %-6s %s\n" "$n" "$br" "$ab" "$(field "$d" nhiem-vu || true)"
    printf "%-50s phạm vi: %s\n" "" "$(scope_of "$d" | tr '\n' ' ')"
    [ -f "$d/.phien" ] || printf "%-50s ⚠ chưa có .phien\n" ""
    while read -r f; do [ -n "$f" ] || continue
      if [ -n "${seen[$f]:-}" ]; then echo "  ⚠ $f đang được sửa ở cả phiên ${seen[$f]} và $n"; fi; seen[$f]=$n
    done < <({ git -C "$d" diff --name-only origin/main...HEAD; git -C "$d" status --porcelain | sed 's/^...//'; } | grep -v '^\.phien$' | sort -u)
  done
  ;;
xong)
  name="${2:?tên}"; d="$WT/$name"; [ -d "$d" ] || die "không có phiên $name"
  br=$(git -C "$d" rev-parse --abbrev-ref HEAD)
  [ -z "$(git -C "$d" status --porcelain | grep -v ' \.phien$')" ] || die "worktree còn thay đổi chưa commit — commit/đẩy hoặc hỏi người dùng"
  git fetch --quiet origin
  if ! git merge-base --is-ancestor "$br" origin/main; then
    state=$(gh pr view "$br" --json state -q .state 2>/dev/null || echo "?")
    [ "$state" = MERGED ] || die "branch $br chưa merge vào main (PR: $state). Không gỡ."
  fi
  git worktree remove "$d"; git branch -D "$br" >/dev/null 2>&1 || true
  echo "✓ Đã gỡ phiên $name (branch $br đã merge)."
  ;;
*) sed -n 2,8p "$0"; exit 1;;
esac

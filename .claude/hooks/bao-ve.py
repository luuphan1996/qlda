#!/usr/bin/env python3
"""PreToolUse hook — chặn thao tác nguy hiểm với production QLDA, git và GitHub.

Chặn luôn (exit 2):
  1. Đọc / in secret: .env.server, .native/*password*|*token*|*credentials*, SERVER-INFO-NATIVE.txt, *.key.
  2. Xoá chốt an toàn NAS (postgres-data/, .database-restored), xoá pgdata / pg-root / /mnt/nas.
  3. pkill -f / killall node|postgres.
Chặn cho tới khi NGƯỜI DÙNG tự tạo .claude/cho-phep-sua-prod trong /home/fsi/QLDA (hiệu lực 2 giờ):
  4. Ghi vào phần live của prod, dừng / restart prod, ghi SQL vào DB prod, sửa hook / settings.
  5. Git thay đổi file trong thư mục prod (pull, merge, checkout, reset, commit…) — prod chỉ cập nhật bằng scripts/deploy-git.sh.
  6. Git / GitHub khó hoàn tác: push --force, push thẳng main, reset --hard, clean -f, branch -D, xoá worktree có thay đổi,
     gh repo create/delete/edit, gh pr merge, gh pr review --approve.
Phiên trong worktree (.claude/worktrees/<tên>): chỉ được sửa file thuộc phạm vi khai trong <worktree>/.phien.
"""
import fnmatch, json, os, re, shlex, subprocess, sys, time

PROD = "/home/fsi/QLDA"
WT_DIR = os.path.join(PROD, ".claude", "worktrees")
FLAG = os.path.join(PROD, ".claude", "cho-phep-sua-prod")
FLAG_TTL = 2 * 3600
PROJECT = os.path.realpath(os.environ.get("CLAUDE_PROJECT_DIR", os.getcwd()))

SECRET = re.compile(
    r"\.env\.server(?!\.example)|\.native/[^\s'\"]*(password|token|credentials)|"
    r"SERVER-INFO-NATIVE|certs/[^\s'\"]*\.key\b|\.smbcredentials|\.cloudflared/[^\s'\"]*\.json")
NAS_GUARD = re.compile(r"postgres-data|\.database-restored")
DESTRUCTIVE = re.compile(r"\b(rm|rmdir|mv|unlink|shred|truncate)\b|-delete\b|>\s*[^\s&|]")
CORE_DATA = re.compile(r"\.native/(pgdata|pg-root)|/mnt/nas\b")
PROD_LIVE = re.compile(
    r"^(services/[^/]+/(src|package(-lock)?\.json)|platforms/|scripts/|access/|\.native/|"
    r"start-native\.sh|stop-native\.sh|\.claude/(settings[^/]*\.json|hooks/)|\.githooks/)")
SQL_WRITE = re.compile(r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY)\b", re.I)
GIT_MUTATING = {"pull", "merge", "rebase", "reset", "checkout", "switch", "restore", "stash", "clean",
                "cherry-pick", "revert", "am", "apply", "commit", "mv", "rm"}
ALWAYS_IN_SCOPE = ["PLAN.md", "MAP.md", "contexte/**", ".phien"]


def block(reason):
    print(f"⛔ Hook bảo vệ QLDA: {reason}", file=sys.stderr)
    sys.exit(2)


def unlocked():
    try:
        return time.time() - os.path.getmtime(FLAG) < FLAG_TTL
    except OSError:
        return False


def need_unlock(what, kind="prod"):
    if unlocked():
        return
    if kind == "prod":
        block(f"{what} là thao tác lên PRODUCTION. Quy trình: làm trong worktree / stack thử, mở Pull Request, "
              "sau khi merge người dùng chạy scripts/deploy-git.sh.")
    block(f"{what} là thao tác git/GitHub khó hoàn tác — cần người dùng xác nhận. Đề nghị người dùng tự chạy lệnh, "
          "hoặc nếu họ đồng ý cho Claude làm: người dùng chạy `touch /home/fsi/QLDA/.claude/cho-phep-sua-prod` (2 giờ).")


def absp(p, base=None):
    return os.path.realpath(p if os.path.isabs(p) else os.path.join(base or os.getcwd(), p))


def in_worktree(a):
    return a.startswith(WT_DIR + "/")


def is_prod_path(p, base=None):
    if not p:
        return False
    a = absp(p, base)
    if in_worktree(a) or not (a == PROD or a.startswith(PROD + "/")):
        return False
    return bool(PROD_LIVE.search(os.path.relpath(a, PROD)))


def session_worktree():
    return PROJECT if in_worktree(PROJECT + "/") or in_worktree(PROJECT) else None


def check_scope(path):
    """Phiên worktree chỉ được sửa file trong phạm vi .phien."""
    wt = session_worktree()
    if not wt:
        return
    a = absp(path)
    if not a.startswith(wt + "/"):
        return
    rel = os.path.relpath(a, wt)
    phien = os.path.join(wt, ".phien")
    if rel == ".phien":
        return
    if not os.path.isfile(phien):
        block("phiên worktree chưa khai báo nhiệm vụ / phạm vi. Hỏi người dùng rồi tạo file .phien ở gốc worktree "
              "(mẫu: scripts/phien.sh moi) trước khi sửa file.")
    scope, in_list = [], False
    for line in open(phien, encoding="utf-8", errors="ignore"):
        s = line.strip()
        if s.lower().startswith("pham-vi:"):
            in_list = True
            rest = s.split(":", 1)[1].strip()
            if rest: scope += rest.split()
        elif in_list and s.startswith("- "):
            scope.append(s[2:].strip())
        elif in_list and s and not s.startswith("#"):
            in_list = False
    if not any(fnmatch.fnmatch(rel, g) or rel.startswith(g.rstrip("*").rstrip("/") + "/") and g.endswith("**")
               for g in scope + ALWAYS_IN_SCOPE):
        block(f"{rel} nằm ngoài phạm vi của phiên này ({', '.join(scope) or 'trống'}). "
              "Nếu cần mở rộng phạm vi, hỏi người dùng rồi cập nhật .phien; hoặc để phiên phụ trách file đó làm.")


def write_targets(cmd):
    out = re.findall(r">>?\s*([^\s;&|]+)", cmd)
    for seg in re.split(r"&&|\|\||[;|\n]", cmd):
        try:
            t = shlex.split(seg)
        except ValueError:
            t = seg.split()
        while t and (t[0] in ("sudo", "env", "command") or re.match(r"^\w+=", t[0])):
            t = t[1:]
        if not t:
            continue
        args = [x for x in t[1:] if not x.startswith("-")]
        if t[0] in ("cp", "mv", "rsync", "install", "ln") and args:
            out.append(args[-1])
        elif t[0] == "tee":
            out += args
        elif t[0] in ("sed", "perl") and any(x.startswith("-i") or x.startswith("-pi") for x in t[1:]):
            out += args[1:]
        elif t[0] in ("rm", "touch", "chmod", "chown", "truncate"):
            out += args
    return out


def git_segments(cmd):
    """(thư mục chạy, danh sách tham số git) cho từng lệnh git trong chuỗi; theo dõi `cd` và `git -C`."""
    cwd, res = os.getcwd(), []
    for seg in re.split(r"&&|\|\||[;\n]", cmd):
        try:
            t = shlex.split(seg)
        except ValueError:
            continue
        while t and re.match(r"^\w+=", t[0]):
            t = t[1:]
        if len(t) >= 2 and t[0] == "cd":
            cwd = absp(os.path.expanduser(t[1]), cwd)
        elif t and t[0] == "git":
            d, a = cwd, t[1:]
            while a and a[0] in ("-C", "-c"):
                if a[0] == "-C" and len(a) > 1: d = absp(a[1], d)
                a = a[2:]
            res.append((d, a))
        elif t and t[0] == "gh":
            res.append((cwd, ["__gh__"] + t[1:]))
    return res


def current_branch(d):
    try:
        return subprocess.run(["git", "-C", d, "rev-parse", "--abbrev-ref", "HEAD"], capture_output=True,
                              text=True, timeout=5).stdout.strip()
    except Exception:
        return ""


def check_git(d, a):
    if not a:
        return
    sub, rest = a[0], a[1:]
    flags = " ".join(rest)
    if sub == "__gh__":
        g = " ".join(rest)
        if re.match(r"(repo\s+(create|delete|edit|rename|archive|fork)|pr\s+merge|release\s+(create|delete)|"
                    r"secret\s+(set|delete)|ssh-key\s+(add|delete)|auth\s+(logout|refresh))\b", g) or \
           re.search(r"pr\s+review\b.*--approve", g) or re.search(r"\bapi\b.*-X\s*(DELETE|PUT|PATCH|POST)", g):
            need_unlock(f"gh {' '.join(rest[:2])}", "git")
        return
    in_prod = (d == PROD or d.startswith(PROD + "/")) and not in_worktree(d + "/")
    if in_prod and sub in GIT_MUTATING:
        need_unlock(f"git {sub} trong thư mục production", "prod")
    if sub == "push":
        if re.search(r"(^|\s)(-f|--force|--force-with-lease|--force-if-includes|--mirror|--delete|-d)(\s|=|$)", flags) \
           or re.search(r"(^|\s)\+\S+|(^|\s):\S+", flags):
            need_unlock("git push --force / xoá branch remote", "git")
        targets_main = re.search(r"(^|\s|:)(main|master)(\s|$)", flags)
        if targets_main or (current_branch(d) in ("main", "master") and not re.search(r"\s\S+:\S+", " " + flags)):
            need_unlock("git push lên main (main chỉ nhận thay đổi qua Pull Request)", "git")
    if sub == "reset" and "--hard" in rest or sub == "clean" and re.search(r"-\w*f", flags) or \
       sub == "branch" and re.search(r"(^|\s)(-D|--delete\s+--force|-d\s+-f)", flags) or \
       sub == "worktree" and rest[:1] == ["remove"] and re.search(r"(-f|--force)", flags) or \
       sub in ("checkout", "restore") and re.search(r"(^|\s)(--\s+)?\.(\s|$)", flags) or \
       sub == "stash" and rest[:1] in (["drop"], ["clear"]) or \
       sub in ("filter-branch", "filter-repo", "update-ref", "reflog") or \
       sub == "gc" and "--prune" in flags:
        need_unlock(f"git {sub} {flags}".strip(), "git")


def check_bash(cmd):
    if "cho-phep-sua-prod" in cmd:
        block("chỉ người dùng mới được tạo / sửa file mở khoá .claude/cho-phep-sua-prod.")
    if SECRET.search(cmd) and not re.match(r"^\s*(ls|stat|test|\[)\b", cmd):
        block("lệnh chạm vào file secret. Không đọc / in / sao chép secret; chỉ dùng tên biến hoặc hỏi người dùng.")
    if "environ" in cmd and not re.search(r"\$\(|cut -d= -f1|sed -n 's/\^[A-Z_]+=//p'|>\s*\"?\$", cmd):
        block("in /proc/*/environ sẽ lộ secret. Chỉ đọc vào biến ($(…)) hoặc chỉ in tên biến (cut -d= -f1).")
    if NAS_GUARD.search(cmd) and DESTRUCTIVE.search(cmd):
        block("postgres-data/ và .database-restored là chốt an toàn của start-native.sh — không được xoá / ghi đè.")
    if CORE_DATA.search(cmd) and re.search(r"\brm\b|\bmv\b|-delete\b|\brsync\b.*--delete", cmd):
        block("không xoá / di chuyển dữ liệu Postgres prod (.native/pgdata, pg-root) hoặc dữ liệu NAS.")
    if re.search(r"\bpkill\s+(-\w+\s+)*-f\b|\bkillall\s+(node|postgres)\b", cmd):
        block("pkill -f / killall có thể giết nhầm prod hoặc chính lệnh đang chạy. Kill theo pid và kiểm tra cwd trước.")
    if re.search(r"systemctl\s+--user\s+(stop|restart|disable|kill)\s+qlda\b", cmd) or \
       re.search(r"\b(start|stop)-native\.sh\b", cmd) or re.search(r"\bdeploy-git\.sh\b(?!.*--kiem-tra)", cmd) or \
       re.search(r"\bkill\b.*(/home/fsi/QLDA/|\s)run/[\w-]+\.pid", cmd) or re.search(r"pg_ctl\b.*\.native/pgdata", cmd):
        need_unlock("Dừng / khởi động lại / deploy service prod")
    if re.search(r"\b(psql|pg_restore)\b", cmd) and \
       re.search(r"15432|/home/fsi/QLDA/run/project-service\.pid|(^|\s)run/project-service\.pid", cmd) and \
       (re.search(r"\bpg_restore\b", cmd) or SQL_WRITE.search(cmd)):
        need_unlock("Ghi vào DB prod")
    for target in write_targets(cmd):
        if is_prod_path(target):
            need_unlock(f"Ghi vào {target}")
    for d, a in git_segments(cmd):
        check_git(d, a)


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return
    tool = data.get("tool_name", "")
    inp = data.get("tool_input", {}) or {}
    if data.get("cwd"):
        try: os.chdir(data["cwd"])
        except OSError: pass
    if tool == "Bash":
        check_bash(inp.get("command", ""))
        return
    path = inp.get("file_path") or inp.get("notebook_path") or inp.get("path") or ""
    if path and SECRET.search(path):
        block(f"{os.path.basename(path)} là file secret — không đọc hay ghi.")
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit") and path:
        if "cho-phep-sua-prod" in path:
            block("chỉ người dùng mới được tạo file mở khoá.")
        if is_prod_path(path):
            need_unlock(f"Sửa {os.path.relpath(absp(path), PROD)}")
        check_scope(path)


if __name__ == "__main__":
    main()

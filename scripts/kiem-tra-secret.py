#!/usr/bin/env python3
"""Quét secret trước khi commit / push. Không bao giờ in giá trị secret, chỉ in file:dòng + loại.

  python3 scripts/kiem-tra-secret.py --staged      nội dung đang stage (pre-commit)
  python3 scripts/kiem-tra-secret.py --push A..B   các commit sắp push (pre-push)
  python3 scripts/kiem-tra-secret.py --all         mọi file đang được git theo dõi (CI, kiểm tra định kỳ)
  python3 scripts/kiem-tra-secret.py --history     toàn bộ lịch sử (trước lần push đầu tiên)

Ba lớp kiểm tra:
  1. Đường dẫn cấm (.env.server, .native/, *.key, dump, SERVER-INFO…).
  2. Mẫu secret phổ biến (private key, chuỗi kết nối có mật khẩu, token GitHub/AWS/Slack/JWT, PASSWORD="…").
  3. Giá trị secret THẬT trên máy này (.env.server, .native/*password*|*token*, environ của service prod) —
     so khớp chính xác, chỉ chạy được trên máy chủ; trên CI tự bỏ qua.
Thoát mã 1 nếu có phát hiện. Dòng có chú thích `kiem-tra-secret: bo-qua` được bỏ qua (dùng cho placeholder).
"""
import glob, os, re, subprocess, sys

PROD = "/home/fsi/QLDA"
FORBIDDEN_PATH = re.compile(
    r"(^|/)\.env\.server$|(^|/)\.env$|^\.native/|(^|/)SERVER-INFO[^/]*\.txt$|\.(key|pem|p12|pfx|dump)$|"
    r"(^|/)[^/]*credentials[^/]*$|(^|/)\.pg-pass$|(^|/)id_(rsa|ed25519)$|^(run|logs|storage)/|cho-phep-sua-prod$")
PATTERNS = [
    ("private-key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("chuoi-ket-noi-co-mat-khau", re.compile(r"\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis|amqp)://[^\s:/@'\"]+:[^\s@'\"$<{]{3,}@")),
    ("github-token", re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b")),
    ("aws-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("slack-token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("anthropic-openai-key", re.compile(r"\bsk-(ant-)?[A-Za-z0-9_-]{30,}")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}")),
    # Gán chuỗi ký tự cố định cho biến tên secret: password = "…", apiKey: '…'
    ("gan-secret-cung", re.compile(
        r"(?i)\b\w*(password|passwd|secret|token|api_?key|private_?key)\w*['\"]?\s*[:=]\s*(['\"`])"
        r"(?!(CHANGE|GENERATE|REPLACE|YOUR|DIEN|example|placeholder|xxx|<|\$))"  # placeholder, biến shell ${X} / $X
        r"(?![a-z][a-z0-9_-]*(\.[a-z0-9_-]+)+\2)"                                    # tên khoá dạng qlda.session.token
        r"[^'\"`\s]{12,}\2")),
    # Dòng kiểu file env: API_KEY=giá-trị (không có ngoặc, không phải biến $X hay placeholder viết hoa)
    ("gan-secret-env", re.compile(
        r"^\s*(export\s+)?[A-Z0-9_]*(PASSWORD|SECRET|TOKEN|API_?KEY)[A-Z0-9_]*="
        r"(?!(CHANGE|GENERATE|REPLACE|YOUR|tkda_DIEN|<|\$|\"\$|'\$))(?![A-Z0-9_]+\s*$)[^\s'\"#]{12,}")),
]
SKIP_MARK = "kiem-tra-secret: bo-qua"
BINARY_EXT = (".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff", ".woff2", ".ttf", ".xlsx", ".pdf", ".zip")


def git(*args):
    return subprocess.run(["git", *args], capture_output=True, text=True, errors="replace", check=True).stdout


def real_secret_values():
    vals = set()
    def add(v):
        v = v.strip().strip("'\"")
        if len(v) >= 8 and not re.match(r"(?i)^(true|false|CHANGE_ME|GENERATE)", v) and "/" not in v[:1]:
            vals.add(v)
    env = os.path.join(PROD, ".env.server")
    if os.path.isfile(env):
        for line in open(env, errors="ignore"):
            k, _, v = line.partition("=")
            if re.search(r"PASSWORD|KEY|TOKEN|SECRET", k):
                add(v)
    for p in glob.glob(os.path.join(PROD, ".native", "*password*")) + glob.glob(os.path.join(PROD, ".native", "*token*")):
        if os.path.isfile(p) and os.path.getsize(p) < 4096:
            add(open(p, errors="ignore").read())
    try:  # mật khẩu trong DATABASE_URL của project-service đang chạy
        pid = open(os.path.join(PROD, "run", "project-service.pid")).read().strip()
        for kv in open(f"/proc/{pid}/environ", errors="ignore").read().split("\0"):
            k, _, v = kv.partition("=")
            if k == "DATABASE_URL":
                m = re.match(r"[^:]+://[^:]+:([^@]+)@", v)
                if m: add(m.group(1))
            elif re.search(r"PASSWORD|KEY|TOKEN|SECRET", k):
                add(v)
    except OSError:
        pass
    return vals


def scan_text(name, text, secrets, findings):
    for i, line in enumerate(text.splitlines(), 1):
        if SKIP_MARK in line:
            continue
        for v in secrets:
            if v in line:
                findings.append(f"{name}:{i}  GIÁ TRỊ SECRET THẬT")
                break
        for rule, rx in PATTERNS:
            if rx.search(line):
                findings.append(f"{name}:{i}  {rule}")


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "--staged"
    secrets = real_secret_values()
    findings = []
    items = []  # (tên hiển thị, đường dẫn, lấy-nội-dung)
    if mode == "--staged":
        for p in git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z").split("\0"):
            if p: items.append((p, p, lambda p=p: git("show", f":{p}")))
    elif mode == "--all":
        for p in git("ls-files", "-z").split("\0"):
            if p: items.append((p, p, lambda p=p: open(p, errors="replace").read()))
    elif mode in ("--push", "--history"):
        rng = sys.argv[2] if mode == "--push" else "--all"
        revs = git("rev-list", *(rng.split() if mode == "--push" else ["--all"])).split()
        seen = set()
        for rev in revs:
            for line in git("ls-tree", "-r", rev).splitlines():
                meta, path = line.split("\t", 1)
                blob = meta.split()[2]
                if blob in seen: continue
                seen.add(blob)
                items.append((f"{rev[:8]}:{path}", path, lambda b=blob: git("cat-file", "-p", b)))
    else:
        print(__doc__); return 2
    for name, path, read in items:
        if FORBIDDEN_PATH.search(path):
            findings.append(f"{name}  ĐƯỜNG DẪN CẤM (file secret / dữ liệu)")
            continue
        if path.lower().endswith(BINARY_EXT) or "/vendor/" in path or path.endswith("package-lock.json"):
            continue
        try:
            scan_text(name, read(), secrets, findings)
        except (subprocess.CalledProcessError, OSError, UnicodeDecodeError):
            pass
    note = f"so với {len(secrets)} giá trị secret thật trên máy" if secrets else "không có secret thật để so (CI / máy khác)"
    if findings:
        print(f"⛔ kiem-tra-secret: {len(findings)} phát hiện ({len(items)} mục, {note}):")
        for f in sorted(set(findings))[:200]:
            print("   ", f)
        print("Gỡ khỏi stage / sửa commit trước khi tiếp tục. Placeholder hợp lệ: thêm chú thích 'kiem-tra-secret: bo-qua'.")
        return 1
    print(f"✓ kiem-tra-secret: sạch ({len(items)} mục, {note})")
    return 0


if __name__ == "__main__":
    sys.exit(main())

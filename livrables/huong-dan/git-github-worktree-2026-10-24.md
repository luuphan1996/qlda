# Hướng dẫn Git, GitHub Private và làm việc song song — QLDA

Người đọc: người vận hành máy chủ QLDA (tài khoản `fsi`).
Các lệnh có ⚠ là thao tác không hoàn tác được hoặc đưa dữ liệu ra ngoài — chỉ chạy khi đã đọc kỹ.

## 0. Cài công cụ (một lần, cần sudo)

```bash
sudo apt update && sudo apt install -y git gh
git config --global user.name  "Tên của bạn"
git config --global user.email "email-github-cua-ban@…"
git config --global init.defaultBranch main
gh auth login            # chọn GitHub.com → HTTPS → đăng nhập bằng trình duyệt
```

Claude Code CLI (để chạy `claude --worktree …` trong terminal): `npm install -g @anthropic-ai/claude-code`.

## 1. Khởi tạo Git cho /home/fsi/QLDA (Claude làm được, chưa đẩy gì ra ngoài)

```bash
cd /home/fsi/QLDA
git init
git config core.hooksPath .githooks        # bật kiểm tra secret khi commit / push
git add -A
git status --short | head -50               # xem lại: KHÔNG được có .env.server, .native/, run/, logs/, storage/, *.key
python3 scripts/kiem-tra-secret.py --staged # phải báo "sạch"
QLDA_CHO_COMMIT_MAIN=1 git commit -m "Khởi tạo repo QLDA"
python3 scripts/kiem-tra-secret.py --history
```

`.gitignore` đã loại trừ: `.env.server` (chỉ đưa `.env.server.example`), `.native/` (DB, mật khẩu, backup), `run/`, `logs/`, `storage/`, `access/uploads/`, `*.key`, `*.dump`, `SERVER-INFO*.txt`, file mở khoá `.claude/cho-phep-sua-prod`, worktree `.claude/worktrees/`.

## 2. ⚠ Tạo repo Private và đẩy lần đầu

```bash
gh repo create <tài-khoản-hoặc-tổ-chức>/qlda --private --source=. --remote=origin
gh repo view --json visibility -q .visibility     # phải là PRIVATE
QLDA_CHO_PUSH_MAIN=1 git push -u origin main
```

Sau khi đẩy: GitHub → Settings → **Branches → Add rule** cho `main`: *Require a pull request*, *Require status checks: kiem-tra*. (Repo private của tài khoản cá nhân cần gói GitHub Pro / Team mới bật được; nếu không có, quy tắc vẫn được giữ bằng hook trên máy.)

**Nếu lỡ đẩy secret**: coi như đã lộ — đổi ngay khoá / mật khẩu đó (`scripts/rotate-*.js`, cập nhật `.env.server`), rồi mới tính chuyện xoá khỏi lịch sử.

## 3. Hai phiên Claude Code song song

```bash
# Terminal 1
cd /home/fsi/QLDA
bash scripts/phien.sh moi feature-api feature "Thêm API danh mục công đoạn" 'services/project-service/src/**' 'platforms/migrations/**'
cd .claude/worktrees/feature-api && claude

# Terminal 2
cd /home/fsi/QLDA
bash scripts/phien.sh moi fix-ui fix "Sửa tab Chi phí trên điện thoại" 'services/web-admin/src/**'
cd .claude/worktrees/fix-ui && claude
```

Hoặc dùng thẳng `claude --worktree feature-api` (Claude tự tạo worktree, branch `worktree-feature-api`); đầu phiên Claude sẽ hỏi nhiệm vụ / phạm vi để ghi `.phien`.

- Mỗi phiên **chỉ sửa được file trong phạm vi của mình** (hook chặn phần còn lại) → hai phiên không ghi đè nhau.
- Xem tổng thể và cảnh báo trùng file: `bash scripts/phien.sh ds`.
- Chạy thử song song: phiên 1 `STACK_OFFSET=100`, phiên 2 `STACK_OFFSET=200` (cổng web 38180, 38280).

## 4. Commit, push, Pull Request

Trong worktree (Claude làm, hoặc bạn):
```bash
git add -A && git commit -m "fix: tab Chi phí tràn cột trên điện thoại"   # pre-commit quét secret
git fetch && git rebase origin/main
git push -u origin fix/fix-ui                                              # pre-push quét secret, chặn push lên main
gh pr create --base main --fill
```

## 5. Review và merge (bạn làm)

1. Mở PR trên GitHub: đọc mô tả theo mẫu, tab *Files changed*, chờ CI **kiem-tra** xanh.
2. Có thể nhờ Claude rà: `gh pr diff <số>` hoặc agent `ra-soat-trien-khai`.
3. ⚠ Merge: nút *Squash and merge* (hoặc `gh pr merge <số> --squash`).

## 6. Deploy lên production (bạn làm)

```bash
cd /home/fsi/QLDA
bash scripts/deploy-git.sh --kiem-tra   # xem commit / file / service sẽ restart, quét secret, kiểm cú pháp
bash scripts/deploy-git.sh              # fast-forward + restart đúng service + kiểm health; lỗi thì tự quay lại
bash scripts/deploy-git.sh --hoan-tac   # khi cần quay lại bản trước; sau đó mở PR revert
```

Rồi dọn phiên: `bash scripts/phien.sh xong fix-ui`.

## 7. Máy khác (đồng bộ nhiều máy)

```bash
gh repo clone <tài-khoản>/qlda && cd qlda && git config core.hooksPath .githooks
git pull                                 # cập nhật trước khi làm
```
Máy khác **không có** `.env.server`, DB hay dữ liệu NAS — chỉ dùng để đọc / sửa code và mở PR; chạy thử và deploy vẫn trên máy chủ.

## 8. Khi prod bị sửa thẳng (Codex, hotfix)

`deploy-git.sh` sẽ dừng và liệt kê file. Chạy `bash scripts/prod-sang-branch.sh <tên>` — đẩy các thay đổi đó lên branch `prod/<ngày>-<tên>` mà không đổi file đang chạy — rồi mở PR, merge, deploy như thường. Nên cho Codex làm việc trong worktree riêng như Claude.

## Bảng chặn tự động

| Lớp | Chặn |
|---|---|
| `.githooks/pre-commit` | commit có secret; commit thẳng lên main trong `/home/fsi/QLDA` |
| `.githooks/pre-push` | push có secret (mọi commit trong lần push); push thẳng lên main |
| CI `kiem-tra` | secret, lỗi cú pháp JS / shell / Python / JSON, số migration trùng |
| Hook Claude `bao-ve.py` | git pull / commit / reset… trong thư mục prod; push --force, push main, reset --hard, clean -f, branch -D; gh repo create/edit/delete, gh pr merge / approve; sửa ngoài phạm vi phiên |

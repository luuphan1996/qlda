---
paths:
  - "services/**"
  - "platforms/**"
  - "scripts/**"
  - "access/**"
  - "start-native.sh"
  - "stop-native.sh"
  - "livrables/trien-khai/**"
---

# Sửa code và triển khai lên production

`scripts/native-gateway.js` phục vụ **thẳng** `services/web-admin/src` (không cache). Mọi thay đổi trong cây này là **live ngay**. `services/web-admin/dist/` không phải thứ người dùng nhận.

## Quy trình bắt buộc: Staging → duyệt → deploy

**Khi repo đã có git** (có `/home/fsi/QLDA/.git`), theo `git-worktree.md`:
1. Làm trong worktree của phiên, chạy thử bằng `QLDA_SRC=$PWD STACK_OFFSET=… bash scripts/stack-thu.sh up …`.
2. Commit → push branch → `gh pr create`, điền mẫu PR. Có thể gọi agent `ra-soat-trien-khai` trên diff của PR.
3. **Người dùng** review và merge, rồi chạy `bash scripts/deploy-git.sh` (fast-forward, restart đúng service, tự quay lại nếu lỗi).

**Khi chưa có git**, dùng gói triển khai:
1. **Stack thử**: chạy `bash scripts/stack-thu.sh up` (dùng skill `stack-thu`). Sửa code trong `/tmp/qlda-stack-thu/code`, kiểm tra ở http://127.0.0.1:38080.
2. **Đóng gói**: dùng skill `dong-goi-trien-khai` để tạo `livrables/trien-khai/<tên>-<yyyymmdd>/`, gồm file mới, `*.base`, `deploy.sh`, `GHI-CHU.md`.
3. **Rà soát**: gọi agent `ra-soat-trien-khai` trên gói đó. Sửa hết lỗi mức chặn.
4. **Chờ người dùng duyệt.** Người dùng tự chạy `bash livrables/trien-khai/<gói>/deploy.sh`.

Sau deploy (cả hai cách): kiểm tra `curl 127.0.0.1:13000/health` và `curl 127.0.0.1:13001/health`, cập nhật PLAN.md, ghi quyết định nếu có.

Muốn sửa thẳng prod (hotfix) thì người dùng phải đồng ý rõ ràng và tự chạy `touch .claude/cho-phep-sua-prod`. File này mở khoá hook trong 2 giờ. Khi đó vẫn phải sao lưu file vào `/mnt/nas/QLDA_TKDA/backups/code-<timestamp>/` trước khi sửa.

## Lưu ý kỹ thuật

- **Codex làm trong worktree theo phiếu giao việc** (từ 2026-12-11, xem `phe-duyet-va-phoi-hop.md` mục "Phân vai Claude – Codex" và `AGENTS.md`). Nếu vẫn thấy prod bị sửa thẳng (hotfix, phiên Codex cũ): không ghi đè; so prod với `*.base`, gộp bằng `diff3` rồi đóng gói lại, hoặc để người dùng chạy `scripts/prod-sang-branch.sh`.
- Sửa `app.js` hoặc file JS/CSS của web-admin thì tăng `?v=` tương ứng trong `src/index.html` (assets có max-age=300).
- `server.js` khoảng 1 MB: tìm theo đường dẫn route (`url.pathname === "/api/…"`), đừng đọc cả file.
- Kiểm tra cú pháp: `node --check <file>`. Repo **không có bộ test**; kiểm chứng bằng stack thử.
- Restart một service prod: `bash scripts/restart-service.sh <tên>` (người dùng chạy, hoặc qua deploy-git.sh / deploy.sh). Script lưu environ, kill đúng pid, chạy `setsid env -i`, ghi pid thật vào `run/*.pid` rồi chờ health. Không dùng `pkill -f`.
- Không để file tạm, file test hay bản `.bak` trong repo. Bản sao lưu đặt trong gói triển khai hoặc trên NAS.

## Nhiệm vụ
<!-- Lấy từ .phien của worktree: nhiệm vụ + phạm vi. Liên kết mục trong PLAN.md (ví dụ A1, B5). -->

## Thay đổi gì và vì sao

## Ảnh hưởng khi deploy
- [ ] Chỉ giao diện / tài liệu (không restart)
- [ ] Restart: project-service / identity-service / notification-worker
- [ ] Có migration mới (số: ___), chỉ thêm bảng / cột
- [ ] Đổi `package.json` (cần `npm ci`) · đổi gateway / `start-native.sh` (cần restart `qlda.service`)
- [ ] Web-admin: đã tăng `?v=` trong `index.html`

## Đã kiểm tra trên stack thử
<!-- Lệnh stack-thu đã chạy, màn hình / API đã thử, tài khoản vai trò nào. -->

## Rủi ro và cách hoàn tác
<!-- Mặc định: bash scripts/deploy-git.sh --hoan-tac, sau đó mở PR revert. -->

## Rà soát
- [ ] Không có secret (CI `kiem-tra` xanh)
- [ ] Không sửa ngoài phạm vi của phiên
- [ ] Đã cập nhật PLAN.md / MAP.md / `contexte/quyet-dinh.md` nếu cần

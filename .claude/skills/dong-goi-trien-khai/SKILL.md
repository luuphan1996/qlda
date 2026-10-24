---
name: dong-goi-trien-khai
description: Đóng gói một thay đổi đã kiểm tra trên stack thử thành gói triển khai production QLDA (file mới, bản gốc *.base để phát hiện Codex sửa song song, deploy.sh có sao lưu, restart an toàn và hoàn tác, ghi chú cho người duyệt). Dùng mỗi khi chuẩn bị đưa code, giao diện hoặc migration lên prod.
---

# Đóng gói triển khai

> Khi repo đã có git (`/home/fsi/QLDA/.git`), quy trình chính là **Pull Request + `scripts/deploy-git.sh`** (rule `git-worktree.md`). Chỉ dùng gói này khi chưa có git hoặc khi người dùng yêu cầu gói riêng.

Gói nằm ở `livrables/trien-khai/<ten-ngan>-<yyyymmdd>/`:

```
<gói>/
├── FILES          danh sách đường dẫn tương đối trong /home/fsi/QLDA, mỗi dòng một file
├── RESTART        service cần restart, mỗi dòng một tên (project-service, identity-service, notification-worker); rỗng nếu chỉ sửa web
├── files/<path>   bản mới
├── base/<path>    bản prod lúc đóng gói (không có nghĩa là file mới)
├── deploy.sh      chép từ mau-deploy.sh, không cần sửa
└── GHI-CHU.md     cho người duyệt
```

## Các bước

1. Tạo gói. Với mỗi file đã sửa trên stack thử:
   ```bash
   G=livrables/trien-khai/<gói>; mkdir -p $G/files $G/base
   f=services/web-admin/src/app.js           # ví dụ
   install -D /tmp/qlda-stack-thu/code/$f $G/files/$f
   [ -e /home/fsi/QLDA/$f ] && install -D /home/fsi/QLDA/$f $G/base/$f
   echo $f >> $G/FILES
   ```
   - `base/` phải lấy từ **prod tại thời điểm đóng gói**, không lấy từ bản sao trong stack thử. Nếu prod đã khác bản sao thì gộp bằng `diff3` trước.
   - Có sửa `app.js` hoặc file JS/CSS web thì đưa thêm `index.html` vào gói, với `?v=` đã tăng.
   - Migration mới: `platforms/migrations/025_….sql` (file mới, không có `base`), và thêm `project-service` vào RESTART.
2. `cp .claude/skills/dong-goi-trien-khai/mau-deploy.sh $G/deploy.sh && chmod +x $G/deploy.sh`.
3. Viết `GHI-CHU.md`, dòng đầu ghi `Người đọc: người duyệt deploy`. Gồm:
   - thay đổi gì và vì sao;
   - file nào, migration nào;
   - đã kiểm tra những gì trên stack thử;
   - rủi ro;
   - cách hoàn tác: `deploy.sh --hoan-tac`.
4. Chạy thử phần kiểm tra mà không ghi gì: `bash $G/deploy.sh --kiem-tra`.
5. Gọi agent `ra-soat-trien-khai` với đường dẫn gói. Sửa hết lỗi mức **Chặn**.
6. Báo người dùng: đường dẫn gói, tóm tắt GHI-CHU, lệnh `bash <gói>/deploy.sh`. **Không tự chạy deploy.sh**; hook sẽ chặn nếu chưa mở khoá.
7. Sau khi người dùng deploy: cập nhật PLAN.md, ghi quyết định nếu có, và cập nhật MAP.md nếu cấu trúc đổi.

## deploy.sh làm gì

Các bước theo thứ tự:
1. So mọi file prod với `base/`. Nếu khác (Codex đã sửa), hoặc file mới đã tồn tại, thì **dừng, chưa ghi gì**.
2. Chạy `node --check` cho mọi file `.js` mới.
3. Sao lưu các file sắp bị thay vào `/mnt/nas/QLDA_TKDA/backups/code-<ts>-<gói>/`. Đường dẫn bản sao lưu được ghi vào `<gói>/LAST_BACKUP`.
4. Chép bản mới vào prod.
5. Restart từng service trong RESTART theo cách an toàn: lưu environ, kill đúng pid và kiểm tra cwd, chạy `setsid env -i`, ghi pid thật, chờ health.
6. Nếu restart lỗi thì **tự hoàn tác** về bản sao lưu.

`--hoan-tac` khôi phục từ LAST_BACKUP, xoá các file mới đã thêm, rồi restart lại.

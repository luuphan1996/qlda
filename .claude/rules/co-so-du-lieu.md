---
paths:
  - "platforms/**"
  - "services/project-service/src/**"
  - "services/identity-service/src/**"
---

# Cơ sở dữ liệu

- DB prod: PostgreSQL 16, `127.0.0.1:15432`, DB `tkda`. `psql` không có trong PATH:
  ```bash
  P=/home/fsi/QLDA; PID=$(cat $P/run/project-service.pid)
  DB=$(tr '\0' '\n' </proc/$PID/environ | sed -n 's/^DATABASE_URL=//p')
  LD_LIBRARY_PATH=$P/.native/pg-root/usr/lib/x86_64-linux-gnu $P/.native/pg-root/usr/lib/postgresql/16/bin/psql "$DB" -Atc "SELECT …"
  ```
- **Trên prod chỉ chạy SELECT.** Mọi thay đổi dữ liệu hay schema đều thử trên stack thử trước, rồi đóng gói. Hook chặn ghi SQL vào cổng 15432.
- **Migration** (`platforms/migrations/NNN_ten.sql`):
  - Số tiếp theo là **025**. Kiểm tra `ls platforms/migrations | tail -1` trước khi đặt số.
  - Chỉ **thêm** bảng hoặc cột (`IF NOT EXISTS`). Không sửa migration cũ, không DROP dữ liệu nếu chưa có quyết định trong `contexte/quyet-dinh.md`.
  - `project-service` tự áp migration khi khởi động (`initDatabase`), nên migration lên prod khi service restart.
  - `workspace/migrations/024_*` của pilot **trùng số** với prod; phải đánh số lại trước khi dùng.
- `file_attachments.storage_path` lưu **đường dẫn tuyệt đối** `/mnt/nas/QLDA_TKDA/...`. Vì vậy không đổi tên thư mục NAS.
- Dữ liệu nhân sự và lương: **HCNS là nguồn chuẩn**. Không tự sửa mã nhân sự hay lương trong DB.
- Tài khoản tạm cho UAT: chèn `identity_sessions` với token tiền tố `uat-`, rồi **xoá ngay sau khi xong**. Việc này chỉ được làm khi người dùng đã cho phép.

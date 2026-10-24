# Bảo mật và secrets

Áp dụng mọi lúc. Hook `.claude/hooks/bao-ve.py` chặn phần lớn các vi phạm dưới đây, nhưng đừng dựa vào hook: tự tuân thủ.

## Secret nằm ở đâu (không đọc, không in, không chép, không commit)

| File | Chứa |
|---|---|
| `.env.server` | Mật khẩu DB, token nội bộ, khoá API HCNS / lương (nạp bởi `start-native.sh`) |
| `.native/postgres-password`, `internal-worker-token`, `admin-temporary-password`, `pending-user-temporary-credentials.tsv`, `email-recovery.credentials.json` | Secret và mật khẩu tạm |
| `SERVER-INFO-NATIVE.txt` | Thông tin truy cập máy chủ |
| `access/gateway/certs/*.key` | Khoá riêng của chứng chỉ HTTPS nội bộ và CA |
| `/proc/<pid>/environ` của service prod | Toàn bộ biến môi trường, kể cả secret |

## Cách làm đúng

- Cần biết **có** biến nào: `sed 's/=.*//' .env.server.example`, hoặc `tr '\0' '\n' </proc/<pid>/environ | cut -d= -f1`.
- Cần **dùng** giá trị (ví dụ `DATABASE_URL` để chạy truy vấn đọc): đọc thẳng vào biến shell `DB=$(… | sed -n 's/^DATABASE_URL=//p')`, không `echo`. Khi in chuỗi kết nối thì che: `sed 's#://[^@]*@#://***@#'`.
- Thêm biến mới: thêm **tên + giá trị mẫu** vào `.env.server.example`; giá trị thật do người dùng tự điền vào `.env.server`.
- Không bao giờ ghi secret vào code, tài liệu, `livrables/`, `contexte/`, log, commit message hay output trả lời người dùng.
- Mật khẩu mặc định ghi cứng trong code là nợ bảo mật: ghi vào PLAN.md, không tự sửa trên prod.

## Dữ liệu không được xoá

- NAS `/mnt/nas/QLDA_TKDA/postgres-data/` (rỗng) và `/mnt/nas/QLDA_TKDA/.database-restored`. Thiếu một trong hai, `start-native.sh` có thể chạy DB trên NAS hoặc `pg_restore --clean` đè lên prod.
- `.native/pgdata`, `.native/pg-root`, `/mnt/nas/QLDA_TKDA/uploads`, `backups`.

## Khi phát hiện secret bị lộ

Dừng việc đang làm, báo người dùng: file nào, dòng nào (không trích giá trị), và đề xuất xoay vòng khoá (`scripts/rotate-*.js`).

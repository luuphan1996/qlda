# Tách Admin hệ thống và Admin dự án

Người đọc: người kiểm duyệt, Admin dự án, người vận hành kỹ thuật.
Phạm vi được người dùng duyệt ngày 01/11/2026: triển khai và kiểm thử trên stack riêng; chưa duyệt push/PR/production.

## Hai nhóm

- `system-admin` — **Admin hệ thống**: tài khoản, sao lưu/phục hồi, nhật ký. Không được đọc hoặc duyệt nghiệp vụ chi phí qua API dự án; kể cả bị gán vào vị trí PM cũng không có quyền chi phí.
- `project-admin` — **Admin dự án**: giữ quyền dự án, chi phí, công tác phí, dự toán, tài sản hiện có; chỉ đọc danh mục tài khoản, không quản trị tài khoản hệ thống và không quản trị backup/restore.
- BLĐ giữ quyền nghiệp vụ và quyền backup cũ, không có quyền restore. PM/Leader/Support giữ quyền nghiệp vụ; PM vẫn quản trị tài khoản cấp dưới theo quyền đã có.
- Tên người kiểm duyệt thực tế lấy từ lịch sử, không gán cứng tên chị Hạnh vào mọi phiếu. Trạng thái chờ cuối ghi “Chờ Admin dự án/BLĐ duyệt”, trạng thái hoàn tất là “Đã duyệt cuối”, không đồng nghĩa đã chi tiền.

## Tài khoản đã đối chiếu trên bản sao DB thử

| Tài khoản | ID trong bản sao | Vai đích |
|---|---|---|
| `admin` | `35b22975-228d-4f10-88b8-62ae0639fa7a` | `system-admin` |
| `hanhnth` — Nguyễn Thị Hồng Hạnh | `500ceb30-b500-4f2e-a913-a4c53d9468de` | giữ `project-admin` |

Chỉ chuyển nhóm trên DB thử ở cổng **37632**; đã đọc lại đúng vai và trạng thái active. Không đổi tên, mật khẩu hoặc vai người dùng production. Trước production phải xác minh lại UUID/username/trạng thái, không dùng tên để tự cấp quyền.

## Chuyển đổi khi được duyệt production riêng

Không tự chuyển tài khoản cũ khi khởi động. Seed chỉ áp dụng cho cài mới; `ON CONFLICT DO NOTHING` bảo toàn người dùng hiện có. Vì vậy không được deploy rồi bỏ qua bước chuyển nhóm: có thể không ai quản trị tài khoản cho tới khi người vận hành chuyển đúng tài khoản kỹ thuật.

1. Xác nhận bản sao lưu, quyền truy cập vận hành và đúng hai UUID/username trên DB đích.
2. Trong cửa sổ chuyển đổi có kiểm soát, người vận hành nạp kết nối DB đúng môi trường vào `DATABASE_URL` (không in hoặc ghi giá trị vào tài liệu/log).
3. Chạy xem trước:
   ```bash
   node scripts/tach-nhom-admin.cjs --system-user-id 35b22975-228d-4f10-88b8-62ae0639fa7a --system-username admin --project-user-id 500ceb30-b500-4f2e-a913-a4c53d9468de --project-username hanhnth
   ```
4. Chỉ sau khi kết quả khớp và được phép ghi, thêm `--apply`; phối hợp chuyển nhóm và khởi động bản code mới trong cùng cửa sổ vận hành, không để kéo dài trạng thái chưa có Admin hệ thống. Script khóa transaction, ghi audit và đọc lại vai; không reset mật khẩu.
5. Kiểm tra đăng nhập mới `/me` của cả hai tài khoản, trang tài khoản/backup của kỹ thuật và nghiệp vụ chi phí của Admin dự án. Đăng xuất/đăng nhập lại để UI không dùng vai cũ trong sessionStorage.
6. Nếu quay lại code cũ, phải đối chiếu cả vai DB: code cũ không có `system-admin`; không chỉ revert file rồi coi như hoàn tác xong. Cần kế hoạch hoàn tác vai có audit do người vận hành thực hiện.

## Bảo vệ và giới hạn

- Chặn tự đổi vai, tự xóa; chặn khóa/hạ vai/xóa Admin hệ thống active cuối cùng. Khóa advisory dùng chung transaction; so sánh UUID bằng kiểu uuid để không lách bằng chữ hoa.
- Admin dự án không đổi mật khẩu/email/avatar của Admin hệ thống qua các route quản trị. Hồ sơ người dùng nghiệp vụ khác vẫn giữ cơ chế sửa profile cũ, cần đánh giá riêng nếu muốn thu quyền thêm.
- Admin hệ thống quản trị tài khoản nên về bản chất là vai đáng tin cậy: có thể cấp vai/reset tài khoản người khác. Tách hai nhóm không phải bảo đảm chống lại người quản trị kỹ thuật có chủ ý lạm dụng; cần quy trình cấp quyền và kiểm tra nhật ký.
- Các bypass trạng thái của API chi phí cũ đã ghi nhận trong khảo sát chưa được xử lý trong đợt chỉ tách vai này. Chưa thêm phân công người duyệt theo phiếu, quy trình đã chi tiền hoặc nhắc hạn.
- Backup/restore script bị vô hiệu hóa trong stack thử theo thiết kế; chỉ kiểm tra quyền truy cập, không chạy phục hồi thật. Stack có cảnh báo health degraded nền ngay trước thay đổi (DB/storage vẫn ok), không coi là toàn hệ thống xanh.

## Bằng chứng

`/home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/`: `verify.cjs`, `api-results.json`, `conversion.cjs`, `conversion-checks.json`, ảnh trình duyệt. Bộ API/browser dùng tài khoản fixture, không in hoặc lưu token vào artifact. Lệnh `node .../verify.cjs` với `BROWSER=1` kiểm UI 1280/390 và quyền HTTP; `conversion.cjs` kiểm dry-run, apply/readback, giữ vai nghiệp vụ, idempotent và chặn username không khớp.

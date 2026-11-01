# Thanh toán: chứng từ không bắt buộc — nghiệm thu 02/11/2026

Người đọc: người kiểm duyệt và Dev/AI agent. Trạng thái: accepted_for_preview; người dùng sau đó yêu cầu push, không tự merge/deploy.

## Phạm vi
- Base `ea8c432a381577d2faf6e966f73e97d185cba8d6`, worktree `/home/fsi/QLDA/.claude/worktrees/thanh-toan-file-tuy-chon`, branch `fix/thanh-toan-file-tuy-chon`.
- Người dùng yêu cầu bỏ ràng buộc file trong Thanh toán, duyệt phương án bằng “Duyệt”, rồi cho phép “push cho tôi nhé”.
- Không file hoặc file vật lý đã mất không chặn gửi/PM duyệt/duyệt cuối; vẫn giữ guard dòng chi tiết, UUID/metadata và đúng dự án, quyền/phạm vi/trạng thái hồ sơ.
- Giữ upload/xem/tải file, liên kết/payload cũ; mở file mất vẫn404/410. Không thay công tác phí, schema, công thức hoặc tắt health; không tự xóa dữ liệu/file production.

## Mã và phân công
- `payment-evidence-B1`, attempt1, `sa-0-dd3eaff1`, delegation `deleg_c68f37f4`, base `ea8c432`: Worker backend commit `58eee8e` → tích hợp `48f7dbd`, chỉ `services/project-service/src/server.js`. Architect đọc toàn diff và kiểm thử HTTP/DB thật.
- `payment-evidence-F1`, attempt1, `sa-1-8724c908`, cùng delegation/base: Worker commit `88dfe7c` → tích hợp `5295c86`, chỉ `src/index.html` và `docs/huong-dan-su-dung-cac-tab-du-an.md`. Architect review diff; không sửa app.js hoặc giới hạn upload.
- Architect phát hiện việc đồng bộ liên kết cũ tự đổi missing/lost thành attached. Đã tái hiện FAIL sau tích hợp Worker, rồi sửa hẹp UPDATE để giữ hai trạng thái này. Không fake lifecycle để làm health xanh. Worker raw backend chỉ accepted trong bản tích hợp đã sửa và kiểm thử, không nghiệm thu riêng từ tóm tắt Worker.
- Runtime completion xác nhận Worker `deepseek-v4.1-flash`; usage unknown. Không dùng source worktree production để triển khai thử.

## Kiểm chứng do Architect tự chạy

Stack riêng40480/DB37832, actor và hồ sơ/file ghi bởi test đều là fixture. Các lệnh cuối đều exit0:

```bash
BROWSER=1 node /home/fsi/.hermes/cache/scratch/qlda-payment-optional-verify.cjs
BROWSER=1 IAM_TEST=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/payment-optional/regression/custom-verify.cjs
BROWSER=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/payment-optional/regression/verify.cjs
# services/project-service:
npm run check
# root worktree:
git diff --check
```

| Suite | Checks đạt |
|---|---:|
| File tùy chọn: API/DB + browser1280/390 | 117 |
| Hồi quy custom/IAM | 132 |
| Hồi quy hai nhóm Admin | 82 |
| Tổng | 331 |

- Baseline trước sửa: submit không file trả422. Sau sửa: không file, file hợp lệ, file vật lý mất/missing/lost đều qua đủ submit→pending_pm, pm-review→pending_admin, admin-review→approved, DB readback đúng.
- Giữ liên kết payment_evidence và payload qua từng bước; missing/lost không bị đổi. Không sinh link giả cho phiếu không file. File tồn tại vẫn tải200, file mất404/410.
- File sai dự án/UUID giả/UUID không tồn tại bị chặn ở các action và rollback trạng thái; thiếu dòng chi tiết vẫn422. Giữ kiểm quyền Leader/PM/Admin/kỹ thuật/người ngoài, chống duyệt lặp và sửa approved. Công tác phí vẫn qua luồng cũ.
- Trình duyệt thật: tạo/gửi không file, click PM duyệt dòng, BLĐ chọn mục dự toán và click duyệt cuối ở1280/390; đọc lại approved và evidence rỗng, không pageerror trong các ca này. Không đổi công thức hoặc bơm phản hồi API giả.
- Hồi quy là bản sao harness cũ chỉ thay stack/root/cổng sang40480/37832, không chạy test ghi trên production.
- Ca UI bị dừng trước đó do harness gọi `openPaymentApprovalModal` với kind `payments` thay vì `payment`, và cố chọn mục dự toán ở bước PM. Đã sửa harness đúng interface và chọn dự án có dự toán dương, không sửa app.js để làm test pass. Lượt cuối117 checks mới là bằng chứng nghiệm thu.

## Artifact và giới hạn

- `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/payment-optional/`: baseline-results.json, results.json, ảnh approval1280/390, kết quả hồi quy; không chứa token/session đăng nhập.
- `cmp` xác nhận server.js và index.html trên stack thử giống bản tích hợp. Production đã đối chiếu vẫn sạch ở `ea8c432` trước push, chưa deploy đợt này.
- Không thay guard tải/xuất file, không sửa Workspace UI chưa deploy. Không tái thiết kế lưu nháp/liên kết file hoặc kiểm chứng mọi trình duyệt/thiết bị thật. Mã không đổi các công thức/ngân sách hiện hữu; kiểm thử browser duyệt cuối vẫn dùng mục dự toán thật.
- Khi rollout sau merge chỉ cần restart project-service theo quy trình; không migration/package mới. Push không phải cho phép deploy.

Người đọc: Dev / AI agent, chủ dự án

# Sửa theo rà soát 22/11/2026 — Đợt 1–3

Nhánh `fix/ra-soat-dot-123` từ production `442f6c7`. Báo cáo rà soát gốc: scratch `qlda-review/ra-soat-tong-the-qlda-2026-11-22.md`.

## Đã làm
- Chi phí: hồ sơ trạng thái cuối (approved/admin_approved/paid/done) chỉ Admin dự án/BLĐ sửa/xóa (`assertFinalCostRecordMutable`, cả PUT/DELETE `/costs/:type` và PUT cost-store). Máy chủ tính thành tiền = round(số lượng × đơn giá) khi có cả hai; điều chỉnh khi duyệt ghi `line.adjustments`. Dữ liệu production: 0 dòng lệch nên không đổi số cũ.
- Chấm công: máy chủ chặn dòng > 12h, tổng người/ngày trên mọi dự án > 12h (`assertAttendanceDailyHoursLimit`), ngày không hợp lệ. Không thêm chốt OT-sau-8h ở máy chủ (FTHUDN2026 được miễn ở UI).
- Giao dịch: tính lương (`calculatePayrollUnlocked` → transaction + `pg_advisory_xact_lock` theo kỳ), lưu chi phí + chứng từ, `runMigrations` dùng một client.
- Đăng nhập: không so mật khẩu chưa băm; khóa tài khoản 15 phút sau 10 lần sai/15 phút (mọi IP); chặn IP sau 50 lần sai; gateway 60 yêu cầu/phút/IP cho login/recovery (ngưỡng cao vì văn phòng dùng chung IP).
- Giao diện: hộp xác nhận focus Hủy, Enter không xác nhận, role=alertdialog; escape HTML ~26 điểm; lỗi HTTP/mất mạng tiếng Việt kèm mã; hết nuốt lỗi 4 chỗ; xóa hàng loạt allSettled; banner lý do nút nhập công khóa; §13.4 sửa đúng luật 12h; cache `app.js?v=20261122-ra-soat-v1`.
- Chỉ số: `progress.official` (WBS > mốc > none), mốc quá ngày chưa xong không còn 100%; dự báo không lấy nhu cầu làm năng lực, thiếu FTE kế hoạch/FTE<0,5 → insufficient, trần 500 → capped; quá hạn → requiredDaily/requiredFte null + overdue; FTE không làm tròn lên tối thiểu 1; ngày VN; CPM `invalidRows`.
- Trạng thái "Chưa lập kế hoạch" (QĐ 24/10): start=end/thiếu ngày/chưa PM → key `planned`, nhãn mới, không tính quá hạn; KPI Đang thực hiện gồm cả chậm/sắp hạn; Tiến độ TB chỉ dự án đang chạy có số liệu. Production: 7 dự án chuyển nhóm, 5 quá hạn thật.

## Kiểm chứng (Architect tự chạy, stack thử 41280 / DB bản sao)
- `api-test.cjs` 18/18: khóa hồ sơ đã duyệt (409, dữ liệu không đổi), tính tiền 37.500, 12h tạo/sửa/ngày sai, tính lương 1 kỳ, intelligence 200, khóa đăng nhập cùng IP và đổi IP.
- `ui-test.cjs` 37/37: Admin dự án + BLĐ × 1280/390, giao diện mới: bản cache mới, Chưa lập kế hoạch, hộp xác nhận, lỗi tiếng Việt, escape, không tràn ngang, 0 lỗi JS; banner.
- `test-metrics.cjs` 13/13; test giao dịch của Worker 11/11; `node --check` mọi file đổi.
- Script: `/home/fsi/.hermes/cache/scratch/qlda-dot123/{stack,metrics-arch}/`.

## Chưa làm / chờ quyết định
- Tiến độ/lương nháp chỉ tính công đã duyệt; chặn tự duyệt cho Admin/BLĐ; chính sách mật khẩu; sao lưu/khôi phục P0.
- `window.prompt`, cờ chưa lưu khi rời trang, classic thiếu tính năng, GET có tác dụng phụ ghi, chi phí lương duyệt không cập nhật kỳ — chưa làm.
- Chưa kiểm UI vai PM/Leader; chưa thao tác click thật luồng dán Excel.

## Ledger Worker (deepseek-v4.1-flash, usage unknown)
Mọi Worker hết lượt; Architect commit checkpoint và đối soát trước khi cherry-pick. sa-0-443aba32 (backend đợt 1, Architect nối chốt 12h), sa-2-e363dccc (đăng nhập, Architect nâng ngưỡng IP), sa-1-01b0b034 / sa-0-cab0bdca / sa-0-e4a59f02 (giao diện), sa-1-be7fa112 (giao dịch), sa-2-3c653803 / sa-1-9d7bf8f5 (chỉ số; Worker tự `reset --hard` trên nhánh riêng trái chỉ dẫn, nội dung không mất; Architect làm C3). Bản patch dự phòng: `qlda-dot123/ledger/`.

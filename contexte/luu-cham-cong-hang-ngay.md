# Lưu chấm công check-in/out vào DB hằng ngày — nghiệm thu 40280

Người đọc: người kiểm duyệt, Dev/AI agent. Ngày 04/11/2026. Trạng thái: **accepted_for_preview trên 40280**, chưa push/production.

## Vì sao
Sau khi deploy PR #24, bấm xuất trên production báo “Không xuất được file chấm công (lỗi 524)”. 524 là Cloudflare cắt kết nối khi origin không trả lời trong ~100 giây: endpoint gọi tuần tự API chấm công ngoài (`fsi-checkin-api.onrender.com`, 500 dòng/trang, timeout 15 giây/trang). Người dùng chọn hướng: lưu mỗi ngày vào DB, cuối tháng chỉ việc xuất.

## Quyết định của người dùng
- Lưu **toàn bộ** nhân sự API trả về; khi xuất vẫn chỉ lọc TKDA như PR #24.
- Đồng bộ tự động **12:00 và 23:30** giờ VN. Diễn giải “2 lấy 12h00” là thêm lượt 12:00; ngày bắt đầu nạp bù giữ **01/10/2026**, đổi được qua env `CHECKIN_SYNC_BACKFILL_FROM` mà không cần sửa code.

## Thiết kế
- **Migration 026** `platforms/migrations/026_attendance_checkin_daily.sql`, chỉ thêm bảng:
  - `attendance_checkin_daily`: mỗi dòng một lượt chấm. Khóa tự nhiên `(employee_code, work_date, project_code, check_in)`; **không có email/phone**.
  - `attendance_checkin_sync_runs`: nhật ký từng lần chạy (trigger schedule/startup/manual, trạng thái, số dòng, lỗi).
  - `attendance_checkin_sync_days`: trạng thái từng ngày (ok/failed), làm cơ sở báo “đồng bộ đến” và “ngày còn thiếu”.
- **Module** `services/project-service/src/checkin-attendance-store.js`:
  - Gọi `date=D` từng ngày, phân trang tới hết. Timeout 30 giây/trang; thử lại 2 lần (sau 5 và 15 giây) khi lỗi mạng/timeout/5xx/408/429; 4xx khác không thử lại.
  - Ngày lấy đủ → một transaction: upsert, xóa dòng không còn ở nguồn (chỉ trong phạm vi ngày đó), đánh dấu ok.
  - Ngày lỗi → đánh dấu failed, **giữ nguyên dữ liệu cũ**.
  - **Chặn xóa nhầm (Architect thêm):** API trả 0 dòng cho ngày đang có dữ liệu thì coi là lỗi nguồn, giữ dữ liệu cũ.
  - Khóa `pg_try_advisory_lock(736241095)` + cờ trong tiến trình để không chạy trùng.
  - Lỗi không chứa API key.
- **server.js:**
  - `GET /projects/exports/attendance-checkin` đọc DB, không gọi API ngoài nữa. Giữ 7 cột, tên file, lọc TKDA, quyền, validate, audit; thêm header `X-Export-Missing-Days`.
  - `GET .../sync-status` và `POST .../sync` (202 chạy nền, 409 khi đang chạy, ≤31 ngày, không quá hôm nay). Chỉ Admin dự án/BLĐ; ghi audit.
  - Khởi động: đánh dấu run treo là failed; sau 60 giây nạp bù các ngày thiếu từ 01/10/2026 + luôn đồng bộ lại D-3..D. Lịch 12:00/23:30 đồng bộ D-3..D.
  - Log một dòng JSON tóm tắt, không có họ tên/địa chỉ.
- **UI** (màn Xuất chấm công): “Dữ liệu đã đồng bộ đến … · lần gần nhất …”, cảnh báo ngày chưa có dữ liệu, nút **Đồng bộ lại khoảng ngày này** (poll 5 giây khi đang chạy, dừng khi rời màn); thông báo xuất kèm “(còn N ngày chưa đồng bộ)”. Cache `20261104-luu-cham-cong-v1`.

## Worker / Architect

| Task | Handle | Kết quả | Architect |
|---|---|---|---|
| Khảo sát job/migration, hợp đồng API | `deleg_d5b24d11` | Brief chỉ đọc | Chốt interface `ccd-interface.md` |
| ccd-store-W1 (migration + module) | `deleg_9cf0cea8` sa-0 → `2e9f8a3` | 12/12 test đơn vị | Đọc toàn bộ module; sửa chặn xóa khi 0 dòng, ngày run dạng chuỗi, lỗi giả ở run ok (`3d3aeb0`, `c2e7357`) |
| ccd-server-W2 (server.js) | sa-1 → `1e05cb5` | — | Review diff: quyền, thứ tự route, 202/409 không có race (cờ bật trước await đầu tiên) |
| ccd-ui-W3 (web-admin) | sa-2 → `33053db` | — | Review: dùng textContent, dọn timer đúng chỗ |

Model Worker deepseek-v4.1-flash, usage unknown.

## Kiểm thử Architect tự chạy trên 40280 (DB thử giữ nguyên, API giả `127.0.0.1:40299` dữ liệu tổng hợp)
- Khởi động lần đầu: migration 026 áp tự động; nạp bù **35 ngày 01/10–04/11 = 2.100 dòng**, 35/35 ngày ok.
- `ccd-verify.cjs` **48/48**:
  - Nguồn đổi giờ check-in → đồng bộ lại tháng 10 thay đúng dòng, không nhân đôi (1.860).
  - Xuất cả tháng 10 **221 ms**, đúng 930 dòng TKDA từng ô, **0 lượt gọi API ngoài**; lọc dự án đúng.
  - Trạng thái, quyền (Leader/PM/Admin hệ thống 403, ẩn danh 401), validate (>31 ngày, from>to, thiếu ngày, tương lai).
  - Đồng bộ thủ công có: chấm out muộn (cập nhật dòng cũ), dòng bị xóa ở nguồn (xóa đúng ngày ok), một ngày lỗi 500 (giữ dữ liệu cũ, run partial), 503 một lần (thử lại thành công), bấm trùng → 409.
  - API trả 0 dòng → không xóa, đánh dấu lỗi. Khôi phục nguồn → hết ngày thiếu, dữ liệu khớp nguồn.
  - Không có cột email/phone; có audit.
- `ui-verify.cjs` **130/130**, 10 cấu hình (Admin dự án/BLĐ × mới/classic × 1280/390, sáng/tối; PM/Leader/Admin hệ thống bị chặn), 0 lỗi JS: trạng thái “đồng bộ đến”, cảnh báo ngày thiếu, xuất khoảng thiếu báo rõ, bấm Đồng bộ lại → 202 → thành công.
- `config-regression.cjs` **55/55**; `ccd-store-test.cjs` 12/12; `npm run check` và `node --check` exit 0; `git diff --check` sạch.

## Rollout production
- Có migration 026 (chỉ thêm bảng) → cần restart `project-service`; `deploy-git.sh` restart service và migration tự áp.
- 60 giây sau khi khởi động, job nạp bù từ 01/10/2026 chạy nền với API thật. Thời gian phụ thuộc tốc độ API: khoảng 35 ngày × (1+ trang); trong lúc chạy, màn xuất hiện “Đang đồng bộ…”.
- Sau lần chạy thật đầu tiên cần kiểm: `attendance_checkin_sync_runs` (status, lỗi), số dòng mỗi ngày, có dòng nào `work_date` khác ngày gọi không (giờ UTC hay VN), `attendanceCode` có trùng không.

## Giới hạn
- Chưa chạy với API chấm công thật (stack thử không có key). Giả định: API nhận `date=YYYY-MM-DD` và trả ngày theo giờ VN, đúng như code hiện có (`checkinDateWindow`).
- Dữ liệu cá nhân (họ tên, giờ, địa chỉ) nay được lưu trong DB QLDA — khác PR #24 vốn không lưu. Người dùng đã chọn lưu toàn bộ nhân sự; chưa có chính sách xóa dữ liệu cũ.
- Lịch chạy nằm trong tiến trình `project-service`: nếu service chết đúng giờ hẹn thì lượt đó trượt, nhưng lần khởi động sau sẽ tự nạp bù.
- Artifact: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/attendance-export/` (ccd-results.json, ui-results.json, ảnh chụp).

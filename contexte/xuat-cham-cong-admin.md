# Xuất Excel chấm công phòng TKDA cho Admin dự án/BLĐ — nghiệm thu 40280

Người đọc: người kiểm duyệt, Dev/AI agent. Ngày 04/11/2026. Trạng thái: **accepted_for_preview trên 40280**, chưa push/PR/production.

## Yêu cầu và quyết định của người dùng
- Trang quản trị cho admin xuất Excel chấm công gồm các cột: Ngày, Họ tên, Dự án chấm, Địa điểm in, Địa điểm out, Giờ in, Giờ out. Chỉ lấy nhân viên phòng triển khai dự án.
- Người dùng chốt: **1a**, nghĩa là cả hai cột địa điểm cùng lấy `resolvedAddress`, vì API chỉ trả một địa chỉ mỗi dòng. Phòng là **TKDA / “Triển khai Dự án Số hóa”**. Quyền xuất: **Admin dự án và BLĐ**; Admin hệ thống không được xuất.

## Sự thật đã kiểm chứng
- Giờ in/out và địa điểm **không có trong DB QLDA**, chỉ có ở API chấm công ngoài (`CHECKIN_API_URL`, `server.js:105-106`; field map `normalizeApiAttendanceRow` `:11858-11886`). Vì vậy endpoint đọc thẳng API lúc xuất, không đồng bộ và không lưu dữ liệu cá nhân.
- Snapshot `project_staff.checkin_raw` trên DB thử (374 dòng) cho thấy: `checkIn`/`checkOut` dạng `HH:MM`; 62 dòng thiếu giờ out (xuất để trống); `department` có “Triển khai Dự án Số hóa” (22 dòng), còn lại là các mã dạng dự án (`FTHUDN2026`, `FTUVL`…) và bị loại.

## Mã — nhánh `feature/xuat-cham-cong-admin`, base `c9ed0dc`
- `services/project-service/src/server.js`:
  - `GET /api/projects/exports/attendance-checkin?from&to[&projectId]`, đặt trước route `/projects/:id`.
  - Gate `isCostAdmin` (project-admin, department-leadership); vai khác nhận 403, ẩn danh nhận 401 qua auth chung.
  - Validate: ngày ISO thật, from ≤ to, tối đa 31 ngày; `projectId` phải là UUID và tồn tại (400/404).
  - Thiếu key → 503; upstream lỗi → 502, không trả file rỗng giả.
  - Phân trang upstream tuần tự, 500 dòng/trang, trần 60 trang.
  - Lọc phòng: chuẩn hoá NFC, trim, gộp khoảng trắng, chữ thường; tập giá trị `ATTENDANCE_EXPORT_DEPARTMENT_KEYS`.
  - Sắp xếp ngày → họ tên → giờ in. Một sheet “Chấm công”, đúng 7 cột. Header `X-Export-Row-Count`.
  - `logAudit` chỉ ghi from/to/projectId/rowCount, không ghi họ tên/địa chỉ.
- `services/web-admin/src`:
  - Mục “Xuất chấm công” trong nhóm Quản trị (`nav-groups.js`, `shell-v3.js` areaOf), route `#/attendance-export`, có trong menu mobile.
  - Bật/tắt mục trong `showApp` theo `canExportCheckinAttendance()`; Admin hệ thống luôn bị ẩn.
  - Form Từ ngày / Đến ngày (ô ngày chuẩn app dd/mm/yyyy, `.value` trả ISO), chọn dự án, validate inline, khoá nút khi đang xuất, đọc filename/số dòng từ header, hiển thị đúng lỗi server.
  - CSS trong `styles.css`, dùng biến v3 có fallback classic. Cache `20261104-xuat-cham-cong-v1`.

| Task/attempt | Handle | Kết quả | Architect |
|---|---|---|---|
| Khảo sát A/B/C | `deleg_0b21d49b` | Brief chỉ đọc (đều truncated) | Tự đọc lại `server.js:11858-11886`, `:12271-12315` trước khi chốt |
| backend W1/1 | `deleg_c8e9a48b` sa-0 | Code xong, chưa commit (hết lượt) | Review toàn diff; xác minh `actor` xác thực ở `:18663`; commit `2069a1d` → `af71976` |
| ui W2/1 | `deleg_c8e9a48b` sa-1 | Thiếu bật/tắt nav, CSS, cache | Commit checkpoint `c1a3cae` → `ddb29b9`; Architect bổ sung `6831f38` |

Model Worker: deepseek-v4.1-flash (runtime), usage unknown.

## Triển khai preview 40280 (không đụng production)
- Cây preview gộp `ca0d2bf` (detached, không push) = Cấu hình gọn `a4d884d` + nhánh này. Xung đột duy nhất là cache-bust `app.js`; tag preview `20261104-preview-config-cc`.
- Chép 9 file vào `/home/fsi/.hermes/cache/scratch/qlda-stack-tach-admin/code`. `project-service` của stack được restart bằng `restart-with-mock.sh`, trỏ `CHECKIN_API_URL` tới **API giả** `127.0.0.1:40299` với dữ liệu tổng hợp, không có người thật. Stack thử không có key API thật.

## Kiểm thử Architect tự chạy (exit 0)
- `npm run check` (tsc + node --check), `node --check` server.js / nav-groups.js / shell-v3.js, `git diff --check`.
- `api-verify.cjs` **31/31**:
  - đúng 7 cột tiêu đề; 930/1860 dòng (chỉ TKDA, có cả biến thể hoa/khoảng trắng); từng ô khớp kỳ vọng và đúng thứ tự;
  - ô thiếu giờ out/địa chỉ để trống;
  - phân trang đủ 4 trang; lọc dự án gửi `projectCode`; tên file;
  - 403 cho Leader/PM/Admin hệ thống, 401 ẩn danh;
  - 400 cho các lỗi validate, 404 dự án không có, 502 upstream lỗi; đúng 31 ngày vẫn hợp lệ.
- `ui-verify.cjs` **110/110**, 10 cấu hình:
  - Admin dự án/BLĐ × giao diện mới/classic × 1280/390, sáng/tối: thấy mục, mặc định đầu tháng → hôm nay, ngày hiển thị dd/mm/yyyy, không tràn ngang;
  - >31 ngày báo lỗi inline và không gọi API;
  - tải file thật, tên đúng, “Đã xuất 930 dòng”, mở file kiểm cột/số dòng;
  - lỗi server hiển thị đúng; F5 giữ màn;
  - PM/Leader/Admin hệ thống không thấy mục, route bị chặn; 0 lỗi JS.
- `config-regression.cjs` **55/55** trên bản gộp: không còn nút khóa/checklist; link cũ `?tab=production` mở trang mới vào tab Công việc; còn Nạp tiến độ; 0 lỗi JS / 0 API ghi; dữ liệu dự án/WBS/sản lượng không đổi.

## Giới hạn và rủi ro trước production
- Chưa kiểm với API chấm công **thật**: dữ liệu thật chỉ dùng để xác định định dạng, qua snapshot. Thời gian xuất 31 ngày × tất cả dự án phụ thuộc tốc độ `fsi-checkin-api` (tuần tự 500 dòng/trang, timeout 15 giây/trang); cần đo sau khi lên production và cân nhắc giới hạn timeout của gateway.
- `resolvedAddress` chưa xác định là vị trí lúc vào hay lúc ra; hai cột địa điểm cùng nguồn theo quyết định 1a.
- Danh sách phòng là hằng số trong code; nếu HCNS đổi tên phòng thì phải sửa `ATTENDANCE_EXPORT_DEPARTMENT_KEYS`.
- Artifact: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/attendance-export/` (scratch tự dọn sau 24 giờ không dùng).

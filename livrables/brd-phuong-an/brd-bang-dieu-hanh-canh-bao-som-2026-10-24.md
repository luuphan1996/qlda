# BRD gói 1: Bảng điều hành và cảnh báo sớm

Người đọc: Phó bộ phận / BLĐ (phần 1–5), Dev / AI agent (phần 6–8). Cập nhật: 2026-10-24.
Trạng thái: **chờ duyệt**. Nguồn: 4 vòng hỏi đáp với người dùng ngày 24/10, cùng kết quả rà dữ liệu prod (chỉ đọc) cùng ngày.

## 1. Kết luận và việc cần duyệt

- **Vấn đề:** BLĐ phải mở từng dự án mới biết tình hình. Màn hình không có chi phí so với dự toán, không có xu hướng, và không biết số liệu có đáng tin hay không.
- **Giải pháp:** một bảng gồm tất cả dự án, mỗi dự án có 4 đèn: Tiến độ, Chi phí, Nhân lực, Dữ liệu. Đèn tổng lấy màu xấu nhất trong 4 đèn. Hệ thống lưu ảnh chụp hằng ngày để so với tuần trước. Cảnh báo gửi trong hệ thống và qua Telegram, phân tầng theo vai trò.
- **Thời gian dự kiến:** khoảng 8 ngày làm việc, chia 3 đợt deploy (mục 7).
- **Cần anh/chị duyệt:** phạm vi ở mục 3, ngưỡng mặc định ở mục 4, và các điểm mở D1–D6 ở mục 8.

## 2. Hiện trạng dữ liệu (rà prod ngày 24/10)

| Chỉ số | Số liệu | Hệ quả cho bảng điều hành |
|---|---|---|
| Dự án `active` | 12 | |
| Có chấm công trong 14 ngày qua | **2** (FTC2026, FTHUDN2026) | 10 dự án sẽ có đèn Dữ liệu đỏ |
| Quá hạn mà vẫn `active` và không có dữ liệu | **8** (FCLTMT_2026, FĐUTTH-CLSH, FCL-SHPT, FUBLD, FSIPHL-CL, FCLXP2026, FCLSNVAG2026, KHO_PHOQUANG) | Đèn đỏ theo quyết định của người dùng (mục 4) |
| Có dự toán đang hiệu lực | 3/12 (FTC2026 134tr, FTHUDN2026 980tr, FTUVL 208tr) | 9 dự án không có đèn Chi phí; đèn Dữ liệu báo "thiếu dự toán" |
| Đề nghị chi phí chờ duyệt quá 7 ngày | **31** | Sinh việc "Duyệt chi phí tồn" cho PM/Admin |
| Chi phí thiết bị (`cost_type = equipment`) | 23 bản ghi, tất cả `pending`, **8 bản ghi 0 đ** | Coi là chi phí thật (người dùng xác nhận); bản 0 đ bị báo "thiếu đơn giá" |
| FTHUDN2026 | 671 công, nhưng chi phí đã duyệt chỉ 3,6tr | Phải cộng nhân công ước tính từ chấm công, nếu không chi phí sẽ thấp giả |

**Nhận xét:** nếu bật bảng ngay, khoảng 10/12 dự án sẽ đỏ, phần lớn vì thiếu dữ liệu chứ không phải vì dự án hỏng. Đây là chủ ý: bảng điều hành ép PM dọn trạng thái và nhập đủ dữ liệu. Mỗi đèn đỏ phải ghi rõ **lý do** và **việc cần làm**, để PM biết sửa ở đâu.

## 3. Phạm vi

### Có trong gói 1

| # | Chức năng | Ai dùng |
|---|---|---|
| F1 | **Bảng danh mục dự án**: mỗi dự án một dòng gồm 4 đèn, đèn tổng, % khối lượng, % chi phí, ngày xong dự báo, xu hướng 7 ngày, lý do chính. Mặc định sắp từ đỏ đến xanh | BLĐ/Admin: tất cả dự án. PM: dự án của mình |
| F2 | **Chi tiết đèn**: bấm vào đèn để xem công thức, số liệu đầu vào và việc cần làm | Như F1 |
| F3 | **Chi phí so với dự toán**: chi phí thực gồm (a) đề nghị TT/CTP đã duyệt, (b) nhân công ước tính từ chấm công, (c) chi phí thiết bị; thêm dòng **cam kết** là chi phí đang chờ duyệt, tách riêng | BLĐ/Admin, PM dự án mình. Leader không thấy |
| F4 | **Ảnh chụp hằng ngày** (lúc 22:00, sau backup) để vẽ xu hướng và so với tuần trước | Hệ thống |
| F5 | **Cảnh báo trong hệ thống**: chuông và Hộp việc, chống trùng bằng `dedupe_key` | Tất cả |
| F6 | **Telegram**: BLĐ nhận tóm tắt lúc 08:00 hằng ngày và tin ngay khi dự án chuyển đỏ. PM nhận mọi cảnh báo của dự án mình. Leader được nhắc chấm công lúc 16:30 nếu hôm đó chưa nhập | BLĐ, PM, Leader đã liên kết Telegram |
| F7 | **Cấu hình ngưỡng**: Admin/BLĐ sửa trong tab Cấu hình; mọi thay đổi được ghi nhật ký | Admin/BLĐ |
| F8 | **API dùng chung** để Workspace dùng lại sau này | Dev |

### Ngoài gói 1 (làm ở giai đoạn sau)

- Báo cáo định kỳ tự sinh (Word/Excel).
- Zalo OA. Kênh gửi tin được thiết kế dạng cắm thêm, nên khi công ty có OA chỉ cần thêm một bộ gửi.
- Kế hoạch so với thực tế theo từng công đoạn (S-curve), duyệt chi phí hàng loạt, chấm công nhanh: thuộc gói 2–4.
- So với giá trị hợp đồng: người dùng chọn so với **dự toán**. Dữ liệu hợp đồng gần như trống.

## 4. Quy tắc đèn và ngưỡng mặc định

Mỗi đèn có 4 trạng thái: 🟢 Tốt, 🟡 Chú ý, 🔴 Nguy cơ, ⚪ Không đủ dữ liệu. **Đèn tổng = đèn xấu nhất.** Đèn ⚪ tính là 🟡 khi lấy đèn tổng, để thiếu dữ liệu không bị lẫn thành "tốt".

| Đèn | Chỉ số | 🟢 | 🟡 | 🔴 | ⚪ |
|---|---|---|---|---|---|
| **Tiến độ** | Số ngày dự báo xong trễ so với `end_date` (lấy từ review-snapshot) | ≤ 0 ngày | 1–10 ngày | > 10 ngày, **hoặc đã quá `end_date` mà dự án vẫn active** | Không dự báo được (thiếu tốc độ hoặc thiếu kế hoạch) |
| **Chi phí** | CPI = % khối lượng xong ÷ % dự toán đã dùng. Thêm điều kiện: (thực + cam kết) so với dự toán | CPI ≥ 0,95 | 0,85–0,95, hoặc (thực + cam kết) > 90% dự toán | CPI < 0,85, hoặc chi phí thực > 100% dự toán | Không có dự toán đang hiệu lực |
| **Nhân lực** | Số người chấm công trung bình 5 ngày gần nhất ÷ số người cần theo kế hoạch | ≥ 90% | 70–90% | < 70% | Không có số người cần theo kế hoạch |
| **Dữ liệu** | Số ngày làm việc chưa có chấm công, tính đến hôm qua (Thứ 2–Thứ 7, trừ ngày nghỉ) | ≤ 1 | 2–3 | ≥ 4, hoặc không có dữ liệu nào | — |

Bổ sung cho đèn Dữ liệu (chỉ hạ xuống 🟡, không bao giờ lên 🔴): thiếu dự toán, chi phí thiết bị 0 đ, đề nghị chờ duyệt quá 7 ngày, sản lượng lệch với chấm công (lỗi B7).

**Dự án treo** (quá `end_date`, vẫn `active`): **đỏ** theo quyết định của người dùng ngày 24/10. Lý do hiển thị: "Đã quá hạn N ngày. Cần Đóng, Gia hạn hoặc ghi rõ Chưa khởi công". PM nhận việc tương ứng trong Hộp việc.

**Xu hướng:** so đèn tổng và CPI hôm nay với ảnh chụp 7 ngày trước, hiển thị ▲, ▼ hoặc ─. Chỉ hiển thị sau khi đã có ít nhất 7 ảnh chụp.

## 5. Chi phí thực tế được tính thế nào

| Thành phần | Nguồn | Công thức |
|---|---|---|
| (a) Đề nghị đã duyệt | `project_cost_records` có `cost_type` là `payments` hoặc `leader`, `status = approved` | Tổng `amount` |
| (b) Nhân công ước tính | `attendance_entries` | Số công (`approved_hours`, nếu không có thì `work_hours`, chia 8) × lương ngày của profile lương đang áp dụng (`project_salary_profiles.project_salary_day`). Chủ nhật áp dụng `ot_rate_sunday` nếu có. Nhân viên công ty (mã NV): xem D2 |
| (c) Thiết bị | `project_cost_records` có `cost_type = equipment`, mọi trạng thái trừ `rejected` | Tổng `amount`. Bản ghi 0 đ được tính 0 và gắn cờ |
| Cam kết (tách riêng) | `payments` và `leader` ở trạng thái `pending_pm` hoặc `pending_admin` | Tổng `amount` |

Khi HCNS chốt lương kỳ, (b) của kỳ đó được thay bằng số lương thật (`salary_employee_results`), nếu số đó có. Xem D3.

## 6. Thiết kế kỹ thuật (Dev)

**Nguyên tắc:** mở rộng module có sẵn, không viết bộ tính mới.

| Thành phần | Vị trí | Việc |
|---|---|---|
| Bộ tính sức khỏe | `services/project-service/src/portfolio-health.js` (mới, hàm thuần) | `buildProjectHealth({ snapshot, costs, attendance, plan, thresholds, asOf })` trả về `{ lights:{progress,cost,staffing,data}, overall, reasons[], actions[], metrics }`. Tiến độ lấy từ `project-review-snapshot.js`; giá thành tham khảo lấy từ `delivery-metrics.js` |
| Chi phí | cùng file, `buildCostActuals()` | Công thức như mục 5 |
| Ảnh chụp | migration mới `project_health_snapshots (project_id, as_of date, overall, lights jsonb, metrics jsonb, created_at, PK(project_id, as_of))` | Job lúc 22:00 trong project-service, chạy theo kiểu tự tạo dự án lúc 00:00 đã có |
| Ngưỡng | bảng `portfolio_health_settings` (một dòng jsonb, theo mẫu `plan_builder_settings`) | Có giá trị mặc định trong code; Admin/BLĐ ghi; thay đổi ghi vào `audit_logs` |
| API | `GET /api/portfolio/health?asOf=` · `GET /api/projects/:id/health` · `GET /api/portfolio/health/history?days=30` · `GET/PUT /api/portfolio/health-settings` | Lọc quyền bằng `access-scope.js`. PM chỉ thấy dự án mình. Leader nhận 403 với các trường chi phí |
| Cảnh báo | `notifications` có sẵn, `dedupe_key = health:<project>:<light>:<as_of>` | Chỉ báo khi **đổi màu** theo chiều xấu đi, không báo lặp lại mỗi ngày |
| Telegram | `services/project-service/src/notify-telegram.js` (mới); tách hàm `sendTelegram` từ `scripts/backup-alert.mjs` thành dùng chung | Bảng `user_notification_channels (user_id, channel, chat_id, verified_at)`. Người dùng liên kết bằng lệnh `/start <mã>` gửi cho bot. Token lấy từ cấu hình hiện tại, không đưa vào code |
| Giao diện | `services/web-admin/src/` | Thêm khối "Danh mục dự án" vào đầu `#/summary`, cùng ngăn chi tiết đèn và mục ngưỡng trong `#/settings`. Có bố cục điện thoại (thẻ thay cho bảng) |

**Hiệu năng:** 12 dự án đang chạy, 28 tổng cộng. Tính trực tiếp khi gọi API, cache 5 phút; ảnh chụp chỉ dùng cho xu hướng.

**Kiểm thử:** repo không còn bộ test. Kiểm bằng `node --check`, chạy stack thử (`scripts/stack-thu.sh`) với bản dump prod, rồi đối chiếu tay đèn của FTC2026, FTHUDN2026 và FTUVL với số liệu ở mục 2.

**Hoàn tác:** API và UI nằm sau cờ `PORTFOLIO_HEALTH_ENABLED`. Migration chỉ thêm bảng, không sửa bảng cũ; muốn gỡ thì `DROP` 3 bảng mới.

## 7. Lộ trình

| Đợt | Nội dung | Ngày công | Deploy |
|---|---|---|---|
| 1 | `portfolio-health.js`, chi phí, API đọc, bảng danh mục và chi tiết đèn (F1–F3, F8) | 4 | Gói `livrables/trien-khai/bang-dieu-hanh-dot1-<ngày>/` |
| 2 | Ngưỡng cấu hình được, ảnh chụp hằng ngày, xu hướng, cảnh báo trong hệ thống (F4, F5, F7) | 2 | Gói đợt 2 |
| 3 | Telegram: liên kết tài khoản, tóm tắt 08:00, tin đỏ ngay, nhắc Leader 16:30 (F6) | 2 | Gói đợt 3 |

Mỗi đợt đi theo quy trình: stack thử → người dùng xem → gói triển khai → người dùng chạy `deploy.sh`.

## 8. Điểm mở cần chốt

| # | Câu hỏi | Mặc định tạm nếu chưa trả lời |
|---|---|---|
| D1 | Ngưỡng ở mục 4 có phù hợp không? | Dùng như mục 4 |
| D2 | Nhân viên công ty (mã NV) làm trong dự án có tính vào nhân công ước tính không, và theo đơn giá nào? | Chưa tính, để tránh lộ lương; ghi chú "chưa gồm lương NV" |
| D3 | Khi HCNS có lương thật của kỳ, có thay số ước tính bằng số thật không? | Có |
| D4 | Ai nhận tóm tắt Telegram 08:00: toàn bộ BLĐ hay chỉ Phó bộ phận? | Tất cả tài khoản `department-leadership` đã liên kết |
| D5 | Có dùng nhóm Telegram chung của phòng không, hay chỉ nhắn riêng từng người? | Chỉ nhắn riêng |
| D6 | Chi phí thiết bị `pending` không bao giờ được duyệt. Có cần thêm bước duyệt cho loại này không? | Không; coi là chi phí thật (đã xác nhận 24/10) |

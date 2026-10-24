# Yêu cầu nghiệp vụ — Lập kế hoạch dự án — 23/10/2026

Người đọc: Phó bộ phận, BLĐ, PM (mục 1–10); Kỹ thuật (mục 11).
Nguồn: hai vòng phỏng vấn BA ngày 23/10/2026. Tài liệu này **thay** các đề xuất mặc định trong [phương án 14/10](phuong-an-lap-ke-hoach-du-an-so-hoa-2026-10-14.md) ở những chỗ hai bên khác nhau.

## 1. Mục đích và phạm vi

- Công cụ giúp **PM, Leader, Phó bộ phận** lập nhanh kế hoạch cho một dự án mới. Kế hoạch gồm: timeline, nhân sự, thiết bị, chi phí và Gantt.
- Công cụ là **tuỳ chọn**. Dự án vẫn được lập kế hoạch tay như hiện nay.
- Mỗi dự án có **một kế hoạch hiệu lực**. Kế hoạch được gán vào một dự án có sẵn chưa có kế hoạch.
- Áp dụng cho dự án **số hóa** (khối lượng tính bằng trang A4 quy đổi) và **chỉnh lý** (khối lượng tính bằng mét giá).

## 2. Người dùng, quyền và luồng duyệt

| Vai trò | Lập / sửa | Gửi duyệt | Duyệt / trả lại |
|---|---|---|---|
| PM | ✓ | ✓ | |
| Leader | ✓ | ✓ | |
| Phó bộ phận | ✓ | | ✓ |
| Admin | ✓ | | ✓ |

Luồng: **Nháp → Chờ duyệt → Đã duyệt (hiệu lực ngay, thành đường cơ sở)**. Khi trả lại phải ghi lý do, và kế hoạch quay về trạng thái Nháp.

**Thay thế kế hoạch:**
- Kế hoạch mới đi lại luồng duyệt.
- Khi được duyệt, kế hoạch mới thay kế hoạch cũ. Kế hoạch cũ được **lưu làm lịch sử** và xem so sánh trước/sau được.
- WBS được cập nhật theo kế hoạch mới:
  - Đầu việc **đã có sản lượng** thì giữ nguyên, chỉ cập nhật khối lượng, năng suất và số người.
  - Công đoạn mới thì thêm vào.
  - Công đoạn bị bỏ: nếu chưa có sản lượng thì xoá; nếu đã có sản lượng thì đánh dấu ngừng.

## 3. Đầu vào

### 3.1. Thông tin chung

| Trường | Bắt buộc | Ghi chú |
|---|---|---|
| Dự án gán vào | ✓ | Chỉ dự án chưa có kế hoạch hiệu lực, hoặc dự án đang làm kế hoạch thay thế |
| Loại dự án | ✓ | Số hóa / Chỉnh lý |
| Ngày bắt đầu | ✓ | |
| Ngày kết thúc mong muốn | ✓ | Lấy theo hợp đồng |
| Giá trị hợp đồng phần thi công | | Dùng để cảnh báo lỗ |
| Làm Chủ nhật | | Mặc định tắt. Bật khi dự án gấp |
| Ngày lễ | | Mặc định theo lịch nhà nước |

### 3.2. Địa điểm (1 hoặc nhiều)

Mỗi địa điểm có các trường sau:
- tên;
- HCM hay tỉnh (quyết định có tính chi phí đi lại, lưu trú hay không);
- khối lượng;
- cơ cấu tài liệu;
- ngày bắt đầu;
- máy bố trí;
- Leader.

Người lập chọn cách các địa điểm chạy: **song song** hay **nối tiếp**.

### 3.3. Khối lượng (số hóa)

- **Tổng trang A4 quy đổi** theo hợp đồng.
- **Quy đổi cố định: 1 A0 = 8 A3 = 16 A4.** Ví dụ: 500.000 trang quy đổi, trong đó 20% là A3, ứng với 100.000 trang quy đổi = **50.000 trang A3 thực**.
- **Cơ cấu tài liệu:** tỉ lệ theo khổ giấy (A4/A3/A0) và theo loại tài liệu (mới/rời, đóng quyển, …). Một dự án có thể trộn nhiều loại tài liệu.
- **Số trang/file:** mặc định 2,5, sửa được theo loại hồ sơ.
- **Đợt giao tài liệu:** giao một lần, hoặc một danh sách (ngày giao, khối lượng). Nghiệm thu theo đợt là tuỳ chọn, mặc định không có.

### 3.4. Khối lượng (chỉnh lý)

Số mét giá và số hồ sơ dự kiến.

### 3.5. Phạm vi công đoạn

Người lập bật/tắt các công đoạn tuỳ chọn: Đặt tên file (rename), Nhập liệu AI, Check nhập liệu.

## 4. Danh mục công đoạn và định mức (số hóa)

Định mức tính cho 1 người (1 trạm) trong 8 giờ, trừ chỗ ghi khác.

| Mã | Công đoạn | Cách tính | Định mức | Bắt buộc |
|---|---|---|---|---|
| GIAO_NHAN | Giao nhận | **Theo công**: 2 người cố định trong suốt thời gian sản xuất | — | ✓ |
| BOC_TACH | Bóc tách, gỡ ghim | Theo tốc độ | 4.000 trang/ngày | ✓ |
| SCAN_A4 | Scan A4 | Theo tốc độ, trang thực | 2.500–4.000 (tài liệu mới ≈ 4.000; đóng quyển thấp hơn) | khi có A4 |
| SCAN_A3 | Scan A3 | Theo tốc độ, trang A3 thực | 600–1.100 | khi có A3 |
| SCAN_A0 | Scan A0 | Theo tốc độ, trang A0 thực | 350–450 | khi có A0 |
| CHECK | Check scan | Theo tốc độ, trên **toàn bộ** trang A4 quy đổi | **1,5 × tốc độ Scan A4** đã chọn | ✓ |
| RENAME | Đặt tên file | Theo tốc độ, file | (xem mục 12) | tuỳ dự án |
| AI_ENTRY | Nhập liệu AI | **Theo máy thuê**: 80.000 trang A4/máy/24h, chạy 7/7 | 35 triệu/tháng/máy, tính theo ngày dùng | tuỳ dự án |
| DATA_CHECK | Check nhập liệu | Theo tốc độ, file | 350–450 file/ngày | khi có nhập liệu |

**Ma trận định mức:**
- Định mức Scan thay đổi theo **loại tài liệu × loại máy**. Phòng lưu mỗi ô dưới dạng **dải min–max**.
- Khi lập kế hoạch, **PM tự chọn giá trị trong dải**. Chọn ngoài dải thì bắt buộc ghi lý do.
- **Phó bộ phận** là người sửa ma trận. Mỗi lần sửa có ngày hiệu lực. Kế hoạch đã duyệt giữ nguyên định mức tại thời điểm lập.

**Định mức chỉnh lý:** tạm dùng khung công đoạn hiện có cho đến khi có số liệu (mục 12).

## 5. Quy tắc tính

### 5.1. Trình tự thời gian

```
Setup (3 ngày) → Pilot (1 tuần) → Sản xuất theo dây chuyền → Dự phòng (20%) → Nghiệm thu (5 ngày)
```

- **Lịch:** Thứ 2–Thứ 7, trừ ngày lễ. Bật "Làm Chủ nhật" thì lịch thành 7/7. Riêng nhập liệu AI luôn chạy 7/7.
- **Pilot:**
  - Là giai đoạn riêng, nằm giữa Setup và Sản xuất.
  - Kéo dài 1 tuần.
  - Không cần chờ khách duyệt.
  - **Dự án ngắn ngày thì không có pilot** (ngưỡng ở mục 12).
- **Dây chuyền:**
  - Công đoạn sau bắt đầu sau công đoạn trước **2 ngày làm việc**, và không được xong trước công đoạn trước + 2 ngày.
  - Với giao theo đợt: công đoạn không được xử lý vượt quá khối lượng đã giao luỹ kế.
- **Dự phòng thời gian 20%** được trừ **trước** khi tính số trạm. Nhờ vậy ngày xong, kể cả phần dự phòng, vẫn nằm trong khung mong muốn.

### 5.2. Số trạm và thiết bị

- **Số trạm khuyên dùng** = làm tròn lên (khối lượng ÷ tốc độ ÷ số ngày dành cho công đoạn).
- Người lập nhập **số máy và số người thực bố trí**. Nếu số thực ít hơn số khuyên dùng, hệ thống tính lại ngày xong và báo đỏ khi vượt khung.
- **Máy scan và máy tính là đồ thuê ngoài.** PM nhập đơn giá thuê. Số máy theo loại = số trạm cao nhất của các công đoạn dùng loại máy đó trong cùng một ngày.
- **Máy AI** = làm tròn lên (khối lượng ÷ (80.000 × số ngày dành cho nhập liệu)).

### 5.3. Nhân sự

- **CTV:** số trạm các công đoạn, cộng 2 người giao nhận.
- **Leader:** mỗi địa điểm 1 người.
- **Support:** thêm khi một địa điểm có từ 15 người trở lên (quy tắc đang có, chờ xác nhận ở mục 12).
- **Nhân sự cao điểm** = tổng nhân sự các công đoạn chạy chồng nhau trong cùng ngày, cộng Leader và Support.

## 6. Dự toán

| Nhóm | Cách tính |
|---|---|
| 1. Thuê thiết bị | Số máy × đơn giá thuê PM nhập × số ngày dùng, theo từng loại máy. Máy AI: 35 triệu/tháng quy ra ngày × số ngày dùng × số máy |
| 2. Nhân sự CTV | Người-ngày × **204.000 đ/8h**. Ngày Chủ nhật **× 1,5** |
| 3. Leader | Mỗi ngày: phụ cấp dự án ÷ 26, với **phụ cấp do PM chọn: 1, 2 hoặc 3 triệu/26 ngày**. Ngày Chủ nhật **× 2**. Có cộng lương công ty hay không: xem mục 12 |
| 4. Công tác phí và lưu trú | Chỉ tính cho địa điểm ở tỉnh: lưu trú, công tác phí, vé HCM–tỉnh, vận chuyển thiết bị/xe máy |
| 5. Chi phí khác | **PM tự nhập** từng dòng: tên, đơn vị, số lượng, đơn giá |
| 6. Dự phòng | 5% tổng chi phí |

Kết quả có thêm **đơn giá/trang** để so với giá hợp đồng.

## 7. Cảnh báo

| Mức | Khi nào |
|---|---|
| 🔴 Không kịp | Ngày xong tính ra vượt ngày kết thúc mong muốn |
| 🔴 Thiếu máy/người | Số bố trí thực ít hơn số khuyên dùng, làm kế hoạch trễ |
| 🔴 Khung quá ngắn | Còn dưới 5 ngày sản xuất sau khi trừ setup, pilot và nghiệm thu |
| 🔴 Lỗ | Tổng dự toán lớn hơn giá trị hợp đồng phần thi công |
| 🟡 Định mức ngoài dải | PM chọn tốc độ ngoài dải của phòng |
| 🟡 Định mức lạc quan | Năng suất thực tế (đủ mẫu) thấp hơn định mức trên 20% |
| 🟡 Thiếu đơn giá | Có loại máy hoặc khoản chi chưa có đơn giá |
| 🟡 Chờ tài liệu | Dây chuyền phải dừng chờ đợt giao tiếp theo |

## 8. Đầu ra

1. **Trên màn hình:** tóm tắt, bảng công đoạn, biểu đồ nhân sự theo ngày, **Gantt** và dự toán. Mọi thay đổi đầu vào được tính lại ngay.
2. **Excel theo mẫu BM-TKDA-01-05**, đầy đủ: chi phí, nhân sự, thiết bị, timeline và Gantt.
3. **PDF trình duyệt** (dùng chức năng xuất kế hoạch thi công hiện có).
4. Khi duyệt, hệ thống ghi đồng thời vào **Kế hoạch thi công, WBS và Dự toán** để ba phân hệ khớp nhau.

## 9. Thư viện năng suất thực tế

- Năng suất thực tế được tổng hợp từ chấm công, theo từng công đoạn: trung vị, P25 và số người-ngày mẫu.
- Lập kế hoạch ở chế độ **thận trọng**: chỉ dùng số thực tế khi thực tế thấp hơn định mức **và** đủ mẫu (≥ 20 người-ngày, ≥ 2 dự án, mỗi dự án ≥ 5 ngày).
- **Loại dự án khỏi thư viện:** Phó bộ phận đánh dấu được những dự án có số liệu không tin cậy. Áp dụng ngay cho **FTHUDN2026**, vì năng suất Scan A3 và Check scan ở đây là số giả do nhập sai. Sau khi loại, giai đoạn đầu chủ yếu lập theo định mức phòng.
- Hệ thống **không tự đổi định mức**. Phó bộ phận xem lại thư viện năng suất định kỳ.

## 10. Ngoài phạm vi đợt này

- Lấy số máy tự động từ phân hệ Tài sản, và lấy nhân sự sẵn có từ HCNS. Người lập tự bố trí.
- Tự động chọn phương án tối ưu giữa nhiều kịch bản. Mỗi dự án chỉ có một kế hoạch.

## 11. Thay đổi so với bộ tính hiện tại (Kỹ thuật)

Bộ tính hiện tại: `services/project-service/src/plan-builder.js`.

| # | Thay đổi | Mục |
|---|---|---|
| T1 | **Sửa lỗi quy đổi khổ giấy**: trang A3 thực = phần quy đổi ÷ 2, trang A0 thực = phần quy đổi ÷ 16. Hiện bộ tính lấy thẳng phần quy đổi làm số trang thực, nên tính dư gấp 2 lần (A3) và 16 lần (A0) | 3.3 |
| T2 | Tách INTAKE thành GIAO_NHAN (2 người cố định trong thời gian sản xuất) và BOC_TACH (4.000) | 4 |
| T3 | Tốc độ CHECK lấy theo Scan A4: 1,5 × tốc độ Scan A4 đã chọn | 4 |
| T4 | NAMING thành RENAME tuỳ chọn. Thêm AI_ENTRY tính theo máy, chạy 7/7, chi phí theo ngày. DATA_CHECK 350–450. Số trang/file mặc định 2,5 | 4 |
| T5 | Ma trận định mức (loại tài liệu × loại máy × dải min–max) có ngày hiệu lực. Phó bộ phận quản lý. Cơ cấu tài liệu trộn nhiều loại | 3.3, 4 |
| T6 | Thêm giai đoạn Pilot giữa Setup và Sản xuất; bỏ pilot khi dự án ngắn | 5.1 |
| T7 | Giao theo đợt: giới hạn khối lượng xử lý theo khối lượng đã giao luỹ kế; nghiệm thu theo đợt là tuỳ chọn | 3.3, 5.1 |
| T8 | Nhiều địa điểm: mỗi địa điểm là một kế hoạch con, chạy song song hoặc nối tiếp; tổng hợp lên dự án | 3.2 |
| T9 | Làm Chủ nhật: lịch 7/7; hệ số ×1,5 cho CTV, ×2 cho Leader | 5.1, 6 |
| T10 | Đơn giá: CTV 204.000; Leader = phụ cấp do PM chọn ÷ 26; thiết bị là đồ thuê, PM nhập giá; dòng chi phí khác nhập tự do | 6 |
| T11 | Tách số khuyên dùng và số bố trí thực; tính lại ngày xong theo số thực | 5.2 |
| T12 | Cờ loại dự án khỏi thư viện năng suất; loại FTHUDN2026 | 9 |
| T13 | Quyền: Leader được lập và gửi duyệt; Phó bộ phận duyệt và kế hoạch có hiệu lực ngay. **Hệ thống chưa có vai trò Phó bộ phận**, hiện chỉ Admin/BLĐ duyệt (xem mục 12) | 2 |
| T14 | `builder-apply` chuyển sang cơ chế **thay thế có lịch sử** (thay cho việc trả 409), và đồng bộ WBS theo quy tắc ở mục 2 | 2 |
| T15 | Xuất Excel theo BM-TKDA-01-05, kèm Gantt | 8 |
| T16 | Cột "Nhân sự tối thiểu" của WBS tính theo lịch làm việc, không đếm Chủ nhật | 5.1 |
| T17 | Bật lại mục menu (`PLAN_BUILDER_IN_MENU = true`) sau khi nghiệm thu | — |

Thứ tự làm đề xuất:
1. **Đợt A:** T1–T5, T10–T13, T16. Đây là phần cần để kế hoạch tính đúng.
2. **Đợt B:** T6–T9, T14.
3. **Đợt C:** T15, T17.

## 12. Điểm còn mở

Trong lúc chờ chốt, hệ thống dùng số mặc định ở cột phải.

| # | Câu hỏi | Mặc định tạm |
|---|---|---|
| M1 | Ai trong hệ thống là "Phó bộ phận": tạo vai trò mới, hay gán cho tài khoản BLĐ/Admin hiện có? | Gán quyền duyệt kế hoạch cho một danh sách tài khoản do Admin chọn |
| M2 | Leader lập kế hoạch cho mọi dự án hay chỉ dự án mình phụ trách? | Chỉ dự án mình phụ trách |
| M3 | Tỉ lệ khổ giấy nhập theo % trang quy đổi, hay nhập số trang thực từng khổ? | % trang quy đổi, kèm hiển thị số trang thực |
| M4 | Định mức Scan cho tài liệu đóng quyển và các loại tài liệu, loại máy khác (ma trận đầy đủ) | Mới: 4.000; đóng quyển: 2.500; A3 600–1.100; A0 350–450 |
| M5 | Khi PM chưa chọn, giá trị mặc định trong dải là bao nhiêu? | Cận dưới (thận trọng) |
| M6 | Pilot: năng suất trong tuần pilot đạt bao nhiêu % định mức? Dự án ngắn đến mức nào thì bỏ pilot? | 70%; bỏ pilot khi khung dưới 30 ngày làm việc |
| M7 | Dự toán Leader có cộng lương công ty không? (Mẫu BM-TKDA-01-05 đang tính 115.385 đ/ngày = 3 triệu ÷ 26, tức chỉ phần phụ cấp) | Chỉ tính phụ cấp dự án |
| M8 | Có cần Support hoặc QC không? Đơn giá bao nhiêu? | Support khi có từ 15 người trở lên, đơn giá CTV |
| M9 | Định mức Đặt tên file (rename) và nhập liệu tay (nếu còn dùng) | Rename 3.000 file/ngày; nhập tay 300 file/ngày |
| M10 | Thuê máy scan/PC tính theo ngày hay theo tháng? Tiền thuê AI 35 triệu/tháng quy ra ngày chia cho 30 hay 26? | Theo ngày; AI chia 30 |
| M11 | Đơn giá lưu trú, công tác phí, vé, vận chuyển khi đi tỉnh (chưa có bảng đơn giá) | Số mẫu BM-TKDA-01-05; PM sửa được |
| M12 | Bóc tách 4.000 trang tính theo trang thực hay trang quy đổi? | Trang quy đổi |
| M13 | Định mức chỉnh lý (mét giá, hồ sơ) | Khung công đoạn hiện có; PM nhập tốc độ |
| M14 | Gửi giúp một file BM-TKDA-01-05 thật để làm mẫu xuất Excel | Dựng theo mẫu trắng trong skill lập kế hoạch |

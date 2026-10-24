# Phương án lập kế hoạch cụ thể cho dự án số hóa — 14/10/2026

Người đọc: BLĐ, Phó phòng TKDA, các PM; phần 6–7 dành cho Kỹ thuật.
Số liệu lấy từ production QLDA ngày 14/10/2026.

## 1. Vấn đề cần giải quyết

QLDA đã có ba phân hệ liên quan đến kế hoạch: **WBS**, **Kế hoạch thi công** (có phiên bản, trình duyệt, đường găng, xuất PDF) và **Dự toán**. Nhưng:

| Hiện trạng | Hệ quả |
|---|---|
| Ba phân hệ nhập tay, riêng rẽ, mỗi nơi một bộ số (số người, số ngày, ngày bắt đầu/kết thúc) | Kế hoạch và dự toán của cùng một dự án không khớp nhau, sửa một nơi phải nhớ sửa hai nơi kia |
| Chỉ 7/25 dự án có kế hoạch thi công và dự toán; 13/22 dự án đang chạy chưa có WBS | Phần lớn dự án không có đường cơ sở để đo chậm/nhanh |
| Số trạm (người/máy) do PM tự ước, không có công thức chung | Không giải thích được vì sao chọn 5 hay 8 máy; khó so sánh giữa các dự án |
| Định mức dùng để lập kế hoạch chưa từng được đối chiếu với năng suất thực tế | Kế hoạch lạc quan, dự án chậm ngay từ đầu (xem bảng dưới) |
| Tên công đoạn và đơn vị không thống nhất ("Scan A4" khi là `trang`, khi là `Trang A4`; "Check scan" / "Check Scan tài liệu") | Không gộp được số liệu thực tế giữa các dự án |

**Định mức so với thực tế** (sản lượng chấm công đã quy về 8 giờ công, trung vị):

| Công đoạn | Định mức đang đặt | Thực tế | Mẫu | Nhận xét |
|---|---|---|---|---|
| Scan A4 | 2.500–3.500 | 3.132–3.580 | 159 người-ngày, 2 dự án | Định mức sát thực tế |
| Scan A3 | 700–1.100 | **350–369** | 41 người-ngày; 37 trong số đó ở FTHUDN2026 | Thực tế chỉ bằng 1/2–1/3 định mức |
| Check scan | 4.500 | **1.740** | 139 người-ngày, 1 dự án (FTHUDN2026) | Thực tế chỉ bằng ~40% |
| Nhổ ghim | 3.000 | 1 | 11 người-ngày (FB03_LĐ) | Nhập sai: ghi số 1 thay cho số trang. Cần sửa cách nhập |

Mẫu Scan A3 và Check scan mới có ở một dự án, nên chưa đủ để thay định mức. Nhưng đây là tín hiệu rõ ràng rằng kế hoạch đang thiếu người ở đúng hai công đoạn nút cổ chai.

## 2. Mục tiêu

1. **Một lần nhập, ra đủ ba thứ:** từ một bộ đầu vào, hệ thống sinh ra WBS, kế hoạch thi công và dự toán khớp nhau.
2. **Số trạm có căn cứ:** mỗi con số người/máy đều truy được về khối lượng ÷ tốc độ ÷ số ngày.
3. **Định mức tự hiệu chỉnh:** năng suất thực tế từ chấm công quay lại làm định mức cho dự án sau.
4. **Cảnh báo trước khi ký:** nếu khung thời gian, số máy hoặc định mức không khả thi thì phải biết ngay lúc lập kế hoạch, không phải giữa dự án.
5. **Giữ quy trình duyệt hiện có:** bản sinh ra là **bản nháp**. PM chỉnh rồi trình, BLĐ duyệt như hiện nay.

## 3. Quy trình lập kế hoạch đề xuất

```
① Nhập đầu vào ─► ② Hệ thống đề xuất ─► ③ PM điều chỉnh ─► ④ Trình duyệt ─► ⑤ Theo dõi & hiệu chỉnh
 (1 màn hình)       số trạm, timeline,     (sửa số trạm,       (luồng duyệt       (thực tế so kế hoạch,
                    thiết bị, dự toán,     định mức, ngày)      kế hoạch thi        cập nhật định mức)
                    cảnh báo                                    công hiện có)
```

### ① Đầu vào (bắt buộc ✱)

| Nhóm | Trường | Ghi chú |
|---|---|---|
| Dự án | Loại ✱ (số hóa / chỉnh lý), địa điểm ✱ (HCM / tỉnh), ngày bắt đầu ✱, ngày kết thúc mong muốn ✱ | Ngày kết thúc lấy từ hợp đồng nếu có |
| Khối lượng | Số hóa: tổng trang A4 quy đổi ✱, tỉ lệ A4/A3/A0 ✱, số trang/hồ sơ (hoặc số file). Chỉnh lý: số mét giá ✱, số hồ sơ dự kiến | Theo hợp đồng / biên bản khảo sát |
| Phạm vi | Bật thêm công đoạn: nhập liệu, check nhập liệu, OCR, chuyển đổi định dạng | Mặc định chỉ có dây chuyền scan |
| Định mức | Tốc độ từng công đoạn ✱ | Hệ thống điền sẵn định mức phòng, kèm số thực tế để so |
| Ràng buộc | Số máy scan tối đa sẵn có theo loại, số người tối đa tại công trường | Lấy từ phân hệ Tài sản; PM sửa được |
| Đơn giá | Nhân công/ngày, Leader, thiết bị/ngày, lưu trú, công tác phí, vé, vận chuyển ✱ | Một bảng đơn giá chung, Admin quản lý, có hiệu lực theo ngày |
| Lịch | Ngày làm việc (mặc định Thứ 2–Thứ 7, đúng thực tế chấm công), ngày lễ | |

Thiếu trường ✱ thì không sinh kế hoạch. Hệ thống không đoán định mức hay đơn giá, vì kết quả dùng để trình duyệt.

### ② Cách hệ thống tính

**Dây chuyền công đoạn.** Số hóa: Giao nhận + phân loại/nhổ ghim → Scan A4 / A3 / A0 → Check scan → Đặt tên file → (Nhập liệu → Check nhập liệu). Công đoạn sau bắt đầu sau công đoạn trước **2 ngày làm việc**, và không được xong trước công đoạn trước + 2 ngày.

**Khung thời gian.**
- Số ngày sản xuất ròng = (số ngày làm việc trong khung − setup 3 ngày − nghiệm thu 5 ngày) ÷ (1 + 20% dự phòng).
- Dự phòng được trừ **trước** khi tính số trạm. Vì vậy ngày kết thúc, kể cả phần dự phòng, vẫn nằm trong khung mong muốn.

**Số trạm từng công đoạn** = làm tròn lên (khối lượng ÷ tốc độ ÷ số ngày dành cho công đoạn đó).
- Nếu vượt số máy tối đa thì giữ ở mức tối đa và báo đỏ "không kịp", kèm ngày kết thúc thực tế.
- Công đoạn nhẹ (ví dụ đặt tên file chỉ cần 2 ngày) được dời về cuối dây chuyền, không giữ người chờ việc.

**Chọn tốc độ** (mặc định "thận trọng"):
- Nếu định mức thấp hơn thực tế, dùng định mức.
- Nếu thực tế thấp hơn định mức **và đủ mẫu** (≥ 20 người-ngày, ≥ 2 dự án), dùng thực tế và cảnh báo vàng.
- Chưa đủ mẫu thì vẫn dùng định mức, nhưng cảnh báo vàng để PM xác nhận.

**Thiết bị:**
- Số máy scan theo loại = số trạm cao nhất của các công đoạn scan đó trong cùng ngày.
- Số máy tính = số trạm cao nhất của các công đoạn check/đặt tên/nhập liệu, cộng 1 máy cho Leader.

**Nhân sự cao điểm** = tổng số trạm các công đoạn chạy chồng nhau trong cùng ngày, cộng Leader, cộng Support nếu từ 15 người trở lên.

**Dự toán**, theo đúng nhóm của mẫu BM-TKDA-01-05:
1. Khấu hao thiết bị = số máy × đơn giá/ngày × số ngày dùng.
2. Nhân sự thi công = số trạm × đơn giá/ngày × số ngày của từng công đoạn, cộng Leader và Support.
3. Công tác phí & lưu trú, **chỉ khi ở tỉnh**: lưu trú và công tác phí Leader, công tác phí PM, vé HCM–tỉnh.
4. Chi phí khác: nước uống theo người-ngày; ở tỉnh thêm vận chuyển thiết bị và xe máy.
5. Dự phòng 5%, cùng đơn giá/trang để so với giá hợp đồng.

**Cảnh báo:**

| Mã | Mức | Khi nào |
|---|---|---|
| Không kịp | 🔴 | Tổng số ngày cần > khung mong muốn |
| Thiếu máy | 🔴 | Số trạm cần > số máy sẵn có |
| Khung quá ngắn | 🔴 | Còn dưới 5 ngày sản xuất sau khi trừ dây chuyền |
| Định mức lạc quan | 🟡 | Thực tế đủ mẫu thấp hơn định mức trên 20% |
| Định mức chưa kiểm chứng | 🟡 | Thực tế chưa đủ mẫu nhưng đã thấp hơn định mức trên 20% |
| Thiếu đơn giá | 🟡 | Có công đoạn dùng thiết bị chưa có đơn giá |
| Lỗ | 🔴 | Tổng dự toán > giá trị hợp đồng phần thi công (khi đã có hợp đồng) |

### ③ PM điều chỉnh

PM sửa được số trạm, tốc độ và ngày của từng công đoạn. Mỗi lần sửa, hệ thống tính lại toàn bộ timeline, dự toán và cảnh báo ngay trên màn hình.

Mỗi chỉnh sửa so với đề xuất được lưu kèm lý do, ví dụ "Scan A3 chỉ có 4 máy". Lý do này giúp BLĐ thấy chỗ nào PM đã chủ động chấp nhận rủi ro.

### ④ Trình duyệt

Bấm **"Tạo bản nháp"** thì hệ thống ghi cùng lúc ba thứ:

| Phân hệ | Ghi gì |
|---|---|
| Kế hoạch thi công | Một phiên bản **nháp** mới: Setup → Thi công (các công đoạn, quan hệ SS + 2 ngày) → Nghiệm thu |
| WBS | Đầu việc theo công đoạn: khối lượng, đơn vị, năng suất mục tiêu, số người dự kiến, trọng số theo manday (tổng đúng 100%) |
| Dự toán | Một phiên bản dự toán nháp theo các nhóm ở trên |

Sau đó đi theo luồng duyệt kế hoạch thi công đang có: PM trình, rồi BLĐ duyệt hoặc trả lại. Khi được duyệt, kế hoạch thành **đường cơ sở**.

Dự án đã có WBS thì không ghi đè. Hệ thống chỉ hiện bảng so sánh để PM chọn giữ hay cập nhật.

### ⑤ Theo dõi và hiệu chỉnh

- **Mỗi tuần**, so sản lượng thực tế với kế hoạch theo từng công đoạn, theo ngưỡng của phòng: 🟢 lệch < 5%, 🟡 5–10%, 🔴 > 10%.
- **Dự báo ngày xong** theo năng suất 2 tuần gần nhất. Nếu trễ, gợi ý cần thêm bao nhiêu trạm ở công đoạn nào để kịp. Phần dự báo này dùng chính bộ tính ở bước ②.
- **Thư viện định mức:** hệ thống tự tổng hợp năng suất thực tế mỗi công đoạn từ các dự án, gồm trung vị, P25 và số người-ngày mẫu. Phó phòng xem lại mỗi quý và quyết định có cập nhật định mức phòng hay không. Hệ thống không tự đổi định mức.
- **Chuẩn hóa danh mục công đoạn:** một danh mục mã công đoạn chung (`SCAN_A3`, `CHECK`, …) với đơn vị cố định. Các tên đang có được ánh xạ về danh mục này để gộp được số liệu.

## 4. Ví dụ minh họa

Dự án giả định: 500.000 trang A4 quy đổi (80% A4, 20% A3), 90 trang/hồ sơ, ở tỉnh, bắt đầu 02/11/2026, phải xong trước 31/12/2026. Khung có 52 ngày làm việc.

| | Lập theo định mức phòng | Lập theo năng suất thực tế (A3 = 350, Check = 1.740) |
|---|---|---|
| Ngày xong (gồm 20% dự phòng) | 31/12/2026 | 29/12/2026 |
| Scan A4 | 5 trạm × 27 ngày | 5 trạm × 27 ngày |
| Scan A3 | 6 trạm × 24 ngày | **11 trạm** × 26 ngày |
| Check scan | 4 trạm × 28 ngày | **11 trạm** × 27 ngày |
| Giao nhận + phân loại | 5 trạm × 25 ngày | 5 trạm × 25 ngày |
| Đặt tên file | 1 trạm × 2 ngày | 1 trạm × 2 ngày |
| Nhân sự cao điểm | 22 người | **34 người** |
| Thiết bị | 5 scan A4, 6 scan A3, 5 máy tính | 5 scan A4, **11 scan A3**, **12 máy tính** |
| Tổng manday | 518 | 845 |
| Tổng dự toán (gồm 5% dự phòng) | 180,1 triệu | **254,8 triệu** |
| Đơn giá/trang | 360 đ | **510 đ** |

**Đọc kết quả:**
- Nếu năng suất Scan A3 và Check scan thực tế đúng như dữ liệu FTHUDN2026, một kế hoạch lập theo định mức sẽ thiếu khoảng **12 người** và **5 máy scan A3**.
- Phần dự toán sẽ hụt khoảng **75 triệu (≈ 41%)**.
- Đây là lý do cần bước ⑤ (thư viện định mức) trước khi chào giá các dự án tiếp theo.

Đơn giá dùng trong ví dụ là đơn giá mẫu của BM-TKDA-01-05 (nhân công 200.000 đ/ngày, Leader 115.385 đ/ngày, …). Khi triển khai thật, Admin nhập bảng đơn giá chính thức.

## 5. Lộ trình

| Giai đoạn | Thời gian | Nội dung | Kết quả |
|---|---|---|---|
| **GĐ1 — Bộ tính** | Đã xong 14/10 | Bộ tính số trạm, timeline, thiết bị, dự toán, cảnh báo, bản nháp WBS/kế hoạch. Có API chỉ đọc (xem trước kế hoạch, năng suất thực tế) | `project-service/src/plan-builder.js`; đã chạy trên production |
| **GĐ1b — Rà soát bộ tính + "Tạo bản nháp" (API)** | Đã code 14/10, **chưa đưa lên production** | Sửa 4 lỗi bộ tính (xem mục 8); PM sửa số trạm/tốc độ kèm lý do; định mức phòng (`norms`) tách khỏi chỉnh tay; cảnh báo lỗ; API `builder-apply` ghi kế hoạch nháp + WBS + dự toán nháp; tổng dự toán chỉ tính phiên bản đang áp dụng. 18 test tự động | Đã thử trên bản sao DB production: bản nháp sinh ra gửi duyệt và duyệt được |
| **GĐ2 — Danh mục & dữ liệu nền** | 20–24/10 | Danh mục mã công đoạn chuẩn và ánh xạ tên cũ; bảng đơn giá có hiệu lực theo ngày; truy vấn năng suất thực tế theo công đoạn; sửa cách nhập sản lượng Nhổ ghim | Admin nhập bảng đơn giá; Phó phòng duyệt danh mục và định mức phòng |
| **GĐ3 — Màn hình "Lập kế hoạch"** | Đã làm 14/10, chờ triển khai (`deploy-staging/plan-builder-20261014/deploy.sh`) | Một **mục menu riêng "Lập kế hoạch"** (`#/plan-builder`, Admin/BLĐ/PM), dùng được cả khi chưa có dự án (chào giá): nhập đầu vào → xem đề xuất và cảnh báo → chỉnh → "Tạo bản nháp" (ghi kế hoạch + WBS + dự toán). Còn thiếu: xuất Excel theo BM-TKDA-01-05 | Chạy thử trên 2 dự án mới, so với kế hoạch PM tự lập |
| **GĐ4 — Theo dõi & hiệu chỉnh** | 10–21/11 | So thực tế với kế hoạch theo công đoạn; dự báo ngày xong và gợi ý thêm trạm; thư viện định mức theo quý | Báo cáo tuần có cột "lệch kế hoạch theo công đoạn" |
| **GĐ5 — Chỉnh lý tài liệu** | Sau GĐ4 | Bộ định mức chỉnh lý (mét giá, hồ sơ) khi có đủ số liệu thực tế; hiện mới có khung công đoạn mặc định | |

Khối lượng kỹ thuật GĐ2–GĐ4 khoảng 8–10 ngày công. Phần này làm sau Đợt 3 của [phương án khắc phục UAT](phuong-an-khac-phuc-uat-2026-10-14.md), hoặc xen kẽ nếu BLĐ ưu tiên.

## 6. Quyết định cần BLĐ / Phó phòng chốt

| # | Câu hỏi | Đề xuất |
|---|---|---|
| K1 | Định mức phòng hiện hành cho từng công đoạn (số hóa và chỉnh lý)? | Phó phòng gửi bảng; tạm dùng định mức trong mẫu BM-TKDA-01-05 |
| K2 | Bảng đơn giá chính thức (nhân công, Leader, thiết bị, lưu trú, công tác phí, vé, vận chuyển)? | Admin nhập, có ngày hiệu lực |
| K3 | Lập kế hoạch theo định mức hay theo thực tế khi hai số lệch nhau? | Chế độ "thận trọng": lấy số thấp hơn khi thực tế đủ mẫu |
| K4 | Thông số mặc định: dự phòng thời gian 20%, chi phí 5%, setup 3 ngày, nghiệm thu 5 ngày, dây chuyền trễ 2 ngày, làm Thứ 2–Thứ 7? | Giữ như đề xuất, PM sửa được từng dự án |
| K5 | Có bắt buộc mọi dự án mới phải có kế hoạch duyệt qua màn "Lập kế hoạch" trước khi chấm công? | Có, áp dụng từ dự án ký sau 01/11 |
| K6 | Năng suất Scan A3 (350) và Check scan (1.740) ở FTHUDN2026 là thực tế hay do nhập sản lượng thiếu? | PM FTHUDN2026 xác nhận trước 21/10 (trùng việc rà dự án này ở VĐ8 phương án UAT) |

## 7. Ghi chú kỹ thuật

- **Bộ tính:** `services/project-service/src/plan-builder.js`, hàm `buildDigitizationPlan(input)`. Hàm thuần, không đọc hay ghi DB. Test ở `test/plan-builder.test.js`.
- **Kết quả trả về:**
  - `summary`: ngày, nhân sự cao điểm, thiết bị, manday, tổng chi phí, đơn giá/trang.
  - `stages`, `headcountCurve`, `cost.groups`, `warnings`, `assumptions`.
  - `drafts.wbsTasks` / `drafts.planItems`: đã khớp cột của `project_tasks` (`work_volume`, `volume_unit`, `target_productivity`, `planned_capacity_fte`, `weight`) và `construction_plan_items` (`item_no`, `item_type`, `milestone_stage`, `dependency_type`, `lag_days`).
- **API đã có (GĐ1, chỉ đọc):**
  - `GET /api/projects/:id/construction-plans/builder-productivity`: năng suất thực tế theo mã công đoạn (trung vị, P25, số người-ngày, số dự án).
  - `POST /api/projects/:id/construction-plans/builder-preview`: nhận đầu vào ở mục ③ và trả kết quả bộ tính. Mặc định tự nạp năng suất thực tế; gửi `useActualRates: false` nếu muốn bỏ qua.
  - Quyền: PM của dự án và Admin/BLĐ, theo quy tắc ở VĐ7a. Leader nhận 403.
- **`POST /api/projects/:id/construction-plans/builder-apply`** (đã code, chưa lên production). Body `{ input, reason, include: { plan, wbs, estimate } }`. Server tính lại từ `input`, không dùng số client gửi. Ghi lần lượt:
  - **Kế hoạch thi công:** chưa có kế hoạch thì tạo V1 nháp. Đã có bản duyệt thì tạo phiên bản điều chỉnh (bắt buộc `reason`). Đang có bản nháp/chờ duyệt thì trả 409.
  - **WBS:** chỉ tạo khi dự án chưa có đầu việc sản xuất. Tỉ trọng chia phần còn lại sau việc ngoài để tổng đúng 100%. Đã có WBS thì không ghi, trả `wbs.comparison` theo mã công đoạn, và dòng kế hoạch gắn vào tên đầu việc đang có.
  - **Dự toán:** thêm một phiên bản mới **không áp dụng**, trừ khi dự án chưa có dự toán. Dự toán cũ chưa có phiên bản được ghi thành "Dự toán gốc" trước.
  - Ba phân hệ có transaction riêng nên bước sau lỗi thì xoá ngược bước trước. Mỗi lần chạy ghi `audit_logs` với `action = builder_apply`.
  - Bắt buộc chọn `location`. Mỗi dòng trong `stageOverrides` (số trạm/tốc độ PM sửa) phải có `reason`.
- **Lỗi đầu vào** của `builder-preview` / `builder-apply` trả 400 kèm `details[]` theo từng trường.
- **Lọc dữ liệu thực tế:**
  - Bỏ mẫu dưới 10 đơn vị/ngày, vì đó là chỗ ghi số lượt thay cho số trang (Nhổ ghim FB03_LĐ).
  - Bỏ trung vị cao hơn 3 lần định mức, vì đó là chỗ ghi cả khối lượng vào một ngày (có một dòng Giao nhận 488.585 trang/ngày).
  - Một dự án chỉ được tính vào "số dự án" khi góp ít nhất 5 người-ngày.
- **Năng suất thực tế:** lấy từ `attendance_entries`, nối với `project_tasks` qua `work_task_id`. Chỉ lấy dòng có `quantity > 0` và `is_valid`, tính trên `approved_hours`/`work_hours`, gộp theo (người, ngày, đầu việc) rồi quy về 8 giờ. Không dùng `task_production_entries` vì 417/422 dòng nhập theo tổ, không chia được theo người.
- **Đường găng:** công đoạn sinh ra dùng quan hệ SS + lag, tương thích `plan-cpm.js` hiện có, nên đường găng và PDF xuất ra dùng được ngay.

## 8. Rà soát bộ tính 14/10 (tối) — lỗi đã sửa

| # | Lỗi | Hậu quả | Đã sửa |
|---|---|---|---|
| R1 | Dây chuyền nối SS theo khối ngày công thực. Công đoạn nhẹ (Đặt tên file) bị dời về cuối nên kéo công đoạn sau dồn theo | Bật Nhập liệu thì ra **10 trạm × 2 ngày** ở cuối dự án | Nối SS theo ngày công đoạn bắt đầu chạy. Công đoạn nhẹ vẫn dồn ngày công về cuối nhưng trên kế hoạch trải từ đầu (làm rải rác theo lô). Nhập liệu còn 1 trạm × 19 ngày |
| R2 | Thiếu tỉ lệ A4 thì mặc định 100% | Chỉ nhập `{A3: 0.2}` là tổng khối lượng thành 120% | A4 = phần còn lại; tổng tỉ lệ khác 100% thì báo lỗi |
| R3 | Bản nháp kế hoạch đánh số 1/2/3, không có mốc ROLLOUT, không gắn WBS | Không lưu được vào phân hệ Kế hoạch thi công (lỗi "chưa nằm trong giai đoạn cha"), và không gửi duyệt được | Sinh đúng mẫu: I Chuẩn bị (SETUP) · II Triển khai (ROLLOUT, mỗi công đoạn gắn WBS cùng tên, dòng dự phòng tiến độ) · III Nghiệm thu (ACCEPTANCE) |
| R4 | Tổng dự toán ở phần review dự án và cảnh báo "Chi phí vượt dự toán" cộng **mọi phiên bản** dự toán | Đăk Lăk báo 363 triệu thay vì 315 triệu của bản đang áp dụng; thêm bản nháp sẽ còn lệch hơn | Chỉ tính phiên bản đang áp dụng, cùng quy tắc với màn Dự toán |
| R5 | Ngày kết thúc trước ngày bắt đầu báo "Cần ngày kết thúc" | Báo sai nguyên nhân | Kiểm tra đầu vào theo từng trường |

**Việc cần xử lý dữ liệu (không sửa tự động):**
- **Đà Nẵng:** dự toán đang áp dụng là "Dự toán gốc" nhưng bản này không có dòng nào. Dòng nằm ở Pilot / V1, và V1 cũng mang cờ "đang áp dụng". Màn Dự toán hiện đã hiển thị bản rỗng; sau khi sửa R4 thì phần review cũng báo 0 đ. PM cần chọn lại phiên bản áp dụng.
- **WBS:** cột "Nhân sự tối thiểu" tính theo ngày lịch, gồm cả Chủ nhật. Vì vậy nó ra thấp hơn số trạm của bộ tính (lịch Thứ 2–Thứ 7), ví dụ Scan A3 hiện 5 trong khi bộ tính đề xuất 6. Số trạm đề xuất được ghi vào ghi chú đầu việc. Cần chốt cùng K4 xem WBS có chuyển sang lịch làm việc hay không.


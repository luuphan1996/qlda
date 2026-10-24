# Yêu cầu nghiệp vụ — Tạo lập công việc (WBS) và kế hoạch — 23/10/2026

Người đọc: Phó bộ phận, BLĐ, PM (mục 1–6); Kỹ thuật (mục 7).
Nguồn: phỏng vấn BA vòng 3 ngày 23/10/2026, sau khi rà luồng tạo công việc và kế hoạch thi công đang chạy trên prod.
Tài liệu này **bổ sung** [BRD lập kế hoạch 23/10](brd-lap-ke-hoach-du-an-2026-10-23.md). Hai tài liệu khác nhau ở đâu thì theo tài liệu này.

## 1. Hiện trạng (rà ngày 23/10/2026)

**Luồng cũ có 2 bước, nối với nhau bằng tên gõ tay:**
1. PM tạo đầu việc WBS, nhập tay hoặc import Excel. Lúc tạo, đầu việc chưa có ngày.
2. PM lập kế hoạch thi công. Mỗi dòng WBS trỏ tới đầu việc **bằng tên**. Admin/BLĐ duyệt xong thì ngày và mốc đổ xuống WBS.

**Vấn đề thấy trên dữ liệu thật:**

| Vấn đề | Số liệu |
|---|---|
| Phần lớn dự án không có WBS hoặc kế hoạch | 28 dự án, chỉ 8 có WBS và 7 có kế hoạch. 20 dự án tạo từ 23/9 trống hoàn toàn |
| Tên và đơn vị đầu việc không thống nhất | "Scan A4" có đơn vị khi là "trang", khi là "Trang A4", có khi để trống; "Đặt Tên File" và "Đặt tên file"; có dòng loại "Check nhập liệu" mà nội dung là "Check scan" |
| Chấm công không gắn được vào đầu việc | FTHUDN2026: 420/948 dòng; FTC2026: 68/100; FB03_LĐ: 75/139 |
| Leader/Support bị nhập thành đầu việc | Làm sai tỉ trọng và tiến độ |
| Sửa kế hoạch nhiều lần | FTC2026 đã có 4 phiên bản. Mọi thay đổi, kể cả dời 1 ngày, đều phải duyệt lại |

## 2. Quyết định

| # | Chủ đề | Quyết định |
|---|---|---|
| Q1 | Thứ tự | **Kế hoạch sinh ra WBS.** Khi kế hoạch được duyệt, hệ thống tự tạo hoặc cập nhật đầu việc. PM không tạo đầu việc sản xuất riêng nữa |
| Q2 | Tên đầu việc | **Chọn từ danh mục công đoạn chuẩn**: mỗi công đoạn có mã và đơn vị cố định. Được thêm việc ngoài danh mục, nhưng phải ghi đơn vị |
| Q3 | Tỉ trọng | **Tự tính theo ngày công**: tỉ trọng = người-ngày của đầu việc ÷ tổng người-ngày các công đoạn có sản lượng. PM chỉnh tay được, có ghi lý do |
| Q4 | Phạm vi tỉ trọng | **Chỉ công đoạn có sản lượng** mới vào 100%. Leader, Support, Giao nhận, Setup và Nghiệm thu không phải đầu việc tiến độ; chúng chỉ nằm ở phần nhân sự, chi phí và lịch |
| Q5 | Bắt buộc | **Mọi dự án sản xuất** (Số hóa, Chỉnh lý) phải có kế hoạch được duyệt |
| Q6 | Loại dự án | Thêm trường **Loại dự án**: Số hóa / Chỉnh lý / **Chỉnh lý + Số hóa** / Nội bộ / Khác. PM hoặc Admin chọn khi dự án về từ HCNS. Ba loại sản xuất bắt buộc có kế hoạch |
| Q7 | Chưa có kế hoạch | **Vẫn cho chấm công và ghi sản lượng**, để không chặn lương CTV. Dự án hiện cờ đỏ "Chưa có kế hoạch" trên màn điều hành, và hệ thống nhắc PM và Phó bộ phận mỗi ngày |
| Q8 | Nhiều địa điểm | **Đầu việc tách theo địa điểm**, ví dụ "Scan A4 – Điểm A". Chấm công gắn đúng địa điểm, và tiến độ xem được theo từng điểm |
| Q9 | Lập tay | **Vẫn giữ.** Bảng kế hoạch tay có thêm các cột công đoạn (chọn từ danh mục), địa điểm, khối lượng, năng suất. Import Excel vẫn dùng được. Kế hoạch lập tay sinh WBS giống như trình lập kế hoạch |
| Q10 | Phụ trách | **Bỏ trường Người phụ trách** của đầu việc. Đầu việc thuộc về địa điểm, và người chịu trách nhiệm là Leader của địa điểm đó |
| Q11 | Dữ liệu cũ | **Chuyển tên đầu việc về danh mục chuẩn** cho 8 dự án đang có WBS. Kỹ thuật lập bảng ánh xạ để duyệt trước rồi mới ghi. Sản lượng, chấm công và ngày được giữ nguyên |
| Q13 | Chỉnh lý + Số hóa | Một kế hoạch, một dây chuyền: chỉnh lý (mét giá, số hồ sơ) chạy trước, số hóa (trang) nối sau; tỉ trọng chia chung theo ngày công (chốt 23/10) |
| Q14 | Công đoạn mới từ chấm công thật | Thêm **Kiểm đếm tài liệu** (KIEM_DEM, trang quy đổi) và **Tách file** (TACH_FILE, file) — khâu có sản lượng, chưa có định mức (chốt 23/10) |
| Q15 | Việc phụ trong chấm công | "Thử việc", "Hỗ trợ setup", "Sắp xếp hồ sơ" (dự án số hóa), "Sửa hồ sơ": tự tạo thành việc ngoài danh mục, tỉ trọng 0, khi xuất hiện trong chấm công chưa gắn đầu việc (chốt 23/10) |
| Q12 | Chỉnh lý | Danh mục công đoạn chỉnh lý dựng theo quy trình chuẩn (TT 16/2014/TT-BNV). Phòng sửa lại trước khi dùng |

## 3. Điều chỉnh kế hoạch đã duyệt

| Thay đổi | Cần duyệt lại? |
|---|---|
| Dời ngày, miễn ngày kết thúc dự án không đổi | Không |
| Đổi số người hoặc số máy bố trí | Không, nếu dự toán tăng **≤ 5%** và không vượt giá trị hợp đồng |
| Thêm công đoạn hoặc đầu việc nhỏ | Không |
| Dời ngày kết thúc dự án, dự toán tăng > 5%, vượt giá trị hợp đồng, bỏ công đoạn | **Có**: tạo phiên bản mới và đi lại luồng duyệt |

Với mọi thay đổi không cần duyệt:
- người sửa bắt buộc ghi lý do;
- hệ thống lưu lịch sử trước/sau;
- Phó bộ phận nhận thông báo, không phải bấm duyệt.

## 4. Tỉ trọng và tiến độ

- Tỉ trọng được **chốt lúc duyệt**. Giữa các phiên bản, tỉ trọng không tự trôi theo số liệu.
- Thêm đầu việc nhỏ mà không qua duyệt thì tỉ trọng toàn dự án được chia lại. Hệ thống ghi rõ **% tiến độ trước/sau** vào lịch sử và vào thông báo.
- Đầu việc mới có thể đổi tên hoặc tách theo địa điểm. Khi đó vẫn **giữ sản lượng đã ghi** bằng cách gắn qua mã công đoạn và địa điểm, không gắn qua tên.

## 4a. Dự án làm một phần quy trình

Thay cho cột "Bắt buộc" ở mục 4 và mục 3.5 của BRD gốc.

Các dạng dự án hay gặp:
- chỉ nhập liệu (có hoặc không có check);
- chỉ scan (có hoặc không có check);
- chỉ xử lý sau scan: đặt tên file, OCR, ký số, tích hợp;
- chỉnh lý một phần.

| # | Quyết định |
|---|---|
| P1 | **Không còn khâu nào bắt buộc cứng.** Mặc định mọi công đoạn của quy trình chuẩn đều được tick; PM bỏ tick những khâu không làm. Cách này áp dụng cho cả trình lập kế hoạch lẫn bảng kế hoạch tay |
| P2 | **Giao nhận** (2 người cố định) và **Bóc tách** cũng là khâu tick chọn, do PM tự quyết |
| P3 | **Khối lượng đầu vào nhập theo đơn vị của khâu đầu tiên được chọn.** Ví dụ: chỉ nhập liệu thì nhập số file hoặc số trang theo hợp đồng. Các khâu sau tự suy ra khối lượng, ví dụ đổi qua lại trang ↔ file bằng hệ số số trang/file |
| P4 | Dây chuyền và lag 2 ngày chỉ tính giữa **các khâu được chọn**. Khâu đầu tiên được chọn bắt đầu ngay khi vào sản xuất |
| P5 | Check scan vẫn lấy tốc độ bằng 1,5 × Scan A4, kể cả khi dự án không scan. Nếu dự án không scan thì PM nhập tốc độ trực tiếp |
| P6 | Tỉ trọng và WBS chỉ sinh cho các khâu được chọn, nên vẫn đủ 100% |

## 5. Luồng mới

```
Dự án về từ HCNS → chọn Loại dự án
  └ Số hóa/Chỉnh lý: cờ đỏ "Chưa có kế hoạch" cho tới khi duyệt
Lập kế hoạch (trình lập / bảng tay / Excel)
  dòng công đoạn = danh mục chuẩn × địa điểm, có khối lượng, năng suất
→ Gửi duyệt → Phó bộ phận duyệt
→ Hệ thống sinh / cập nhật WBS (mã công đoạn + địa điểm), tính và chốt tỉ trọng
→ Chấm công gắn đầu việc theo mã + địa điểm
→ Điều chỉnh nhỏ: sửa trực tiếp + lý do + báo Phó bộ phận
   Điều chỉnh lớn: phiên bản mới → duyệt lại
```

## 6. Điểm còn mở

| # | Câu hỏi | Mặc định tạm |
|---|---|---|
| N1 | Việc nhắc "Chưa có kế hoạch" gửi qua kênh nào (thông báo trong app, email)? Sau bao nhiêu ngày kể từ ngày bắt đầu dự án thì nhắc? | Thông báo trong app; nhắc từ ngày thứ 3 |
| N2 | Danh mục chuẩn: ai được thêm công đoạn mới vào danh mục? | Phó bộ phận và Admin |
| N3 | "Đầu việc nhỏ" thêm không cần duyệt: có giới hạn gì không, ví dụ tỉ trọng mới ≤ 10%? | Tỉ trọng mới ≤ 10% |
| N4 | Dự án cũ chưa có WBS (20 dự án) mà đang có Loại = Số hóa/Chỉnh lý: có cần bổ sung kế hoạch không? | Chỉ những dự án kết thúc sau 30/11/2026 |
| N5 | Bỏ trường Phụ trách thì Support không còn quyền "chuyển trạng thái việc của mình". Support có cần quyền nào trên đầu việc không? | Support chỉ xem |
| N6 | Định mức và đơn vị cho các khâu xử lý sau scan chưa có trong bộ tính: OCR, ký số, tích hợp | PM nhập tốc độ; đơn vị là file |
| N7 | Khi PM bỏ Check scan hoặc Check nhập liệu, có cần cảnh báo không (vì ảnh hưởng chất lượng)? | Cảnh báo vàng, không chặn |

## 7. Ghi chú kỹ thuật

| # | Thay đổi | Mục |
|---|---|---|
| W1 | Bảng `task_catalog` (mã, tên, đơn vị, loại dự án, có sản lượng hay không). Seed từ mã của plan-builder (SCAN_A4, CHECK, …) và khung công đoạn chỉnh lý | Q2, Q12 |
| W2 | `project_tasks` thêm `stage_code` và `site_id`. Ghép kế hoạch–WBS và chấm công–WBS bằng (`stage_code`, `site_id`), **không ghép theo tên** (thay `taskByName` trong `getPlanWbsReconciliation`, `applyPlanToWbs` và `validatePlanForSubmit`) | Q1, Q8 |
| W3 | `projects` thêm `project_type`. Màn điều hành bật cờ đỏ cho dự án Số hóa/Chỉnh lý chưa có kế hoạch `active` | Q5–Q7 |
| W4 | Duyệt kế hoạch (kể cả kế hoạch lập tay) thì sinh/cập nhật WBS theo quy tắc ở mục 2 của BRD gốc. Tab Công việc **không còn nút tạo đầu việc sản xuất**, chỉ còn nút tạo việc ngoài danh mục | Q1, Q9 |
| W5 | Tính tỉ trọng theo người-ngày lúc duyệt và lưu cố định. Bỏ ràng buộc "tổng 100% gồm việc ngoài" trong `validateTaskWeightTotal`/`validatePlanForSubmit`. Leader và Support không còn là đầu việc | Q3, Q4 |
| W6 | Bỏ `assignee` khỏi form và validate (`validateTaskAssignment`); sửa quyền `transition` của Support | Q10, N5 |
| W7 | Cho sửa trực tiếp kế hoạch `active` trong các trường hợp ở mục 3, kèm lý do, lịch sử và thông báo. Trường hợp khác vẫn đi qua `create-revision` | 3 |
| W8 | Script ánh xạ tên cũ sang danh mục cho 8 dự án. Chạy thử (dry-run) ra bảng để duyệt rồi mới ghi; gắn lại các dòng chấm công chưa có `work_task_id` | Q11 |
| W10 | `plan-builder.js`:
- bỏ phân biệt `optional`; `enabledStages` mặc định là toàn bộ danh sách, mọi khâu kể cả GIAO_NHAN và BOC_TACH lọc theo đó;
- `quantityFor` nhận khối lượng theo đơn vị khâu đầu tiên rồi quy đổi trang ↔ file;
- chuỗi SS chỉ gồm các khâu được chọn;
- thêm OCR, SIGN, INTEGRATE vào `DEFAULT_STAGES` và danh mục | 4a |
| W9 | Lưu ý triển khai: `server.js` trên prod đã sửa lúc 12:03 23/10, sau khi service khởi động lúc 10:49. DB chưa có cột `builder_payload`. Cần rà phần code này trước khi khởi động lại | — |

## 8. Ghi nhận khi triển khai (23/10/2026)

- **Mặc định công đoạn:** wizard tick sẵn cả quy trình, trừ Nhập liệu thủ công (phòng nhập liệu bằng máy AI), Kiểm đếm, Tách file, OCR, Ký số, Tích hợp (chưa có định mức) — PM tick thêm khi dự án có làm.
- **Check scan khi dự án không scan:** vẫn lấy 1,5 × định mức Scan A4 và ghi giả định "nên nhập tốc độ thực" (thay vì báo đỏ như P5) — để PM không bị chặn; PM nhập tốc độ thực ở bước Công đoạn.
- **Điều chỉnh không cần duyệt** được thực hiện bằng một phiên bản mới tự có hiệu lực (giữ đủ lịch sử V1 → V2 …) + bảng `construction_plan_changes` (lý do, kiểm tra, tiến độ trước/sau, % dự toán). Chỉ áp cho kế hoạch lập bằng trình hướng dẫn.
- **Phát hiện ngoài phạm vi:** nút "Đồng bộ tiến độ" (sẵn có) trên prod làm FTC2026 tụt 42,3% → 32,7% và FTHUDN2026 1,7% → 1% vì sản lượng đang lưu lệch với chấm công — kiểm chứng bằng code prod nguyên bản trên bản sao DB; không do thay đổi lần này.

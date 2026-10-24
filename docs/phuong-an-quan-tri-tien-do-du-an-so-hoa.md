# Phương Án Tối Ưu Quản Trị Tiến Độ Dự Án Số Hóa

| Thuộc tính | Nội dung |
| --- | --- |
| Trạng thái | Đã triển khai bản nâng cấp quản trị tiến độ trên môi trường native Ubuntu |
| Ngày lập | 16/07/2026 |
| Ngày cập nhật bàn giao | 17/07/2026 |
| Đối tượng | Bộ phận phát triển QLDA |
| Phạm vi | Quản lý tiến độ, sản lượng, Hộp việc điều hành và responsive web theo vai trò; không triển khai QC trực tiếp |
| Stack hiện tại | Node.js, PostgreSQL, Vanilla JavaScript |
| Môi trường vận hành | Native Ubuntu, gateway HTTP/HTTPS, PostgreSQL local port 15432 |
| URL nội bộ hiện tại | `http://192.168.195.90:18080` |
| Tài liệu kỹ thuật liên quan | `docs/huong-dan-su-dung-cac-tab-du-an.md`, `docs/api-contracts/project-service.openapi.yaml`, `platforms/migrations/004_progress_governance.sql`, `platforms/migrations/005_operational_work_items.sql` |

## 0. Tóm Tắt Bàn Giao

Tài liệu này vừa là phương án thiết kế nghiệp vụ, vừa là bản bàn giao tổng thể sau khi nâng cấp hệ thống QLDA. Bên nhận bàn giao cần nắm năm điểm chính:

1. Tiến độ chính thức không còn lấy từ chấm công. Nguồn tính tiến độ là `task_production_entries` và chỉ tính các dòng `status=confirmed`.
2. Chấm công vẫn giữ vai trò quản lý giờ làm, OT, đối soát, lương và chi phí. Sản lượng là phân hệ riêng để quản trị WBS, tiến độ, S-Curve và forecast.
3. Quản trị kế hoạch được mở rộng thành chuỗi: Hồ sơ khởi tạo dự án -> quy trình giai đoạn -> WBS -> mốc/checkpoint -> Kế hoạch gốc (Baseline) -> Sổ sản lượng -> nghiệm thu -> Yêu cầu thay đổi (CR)/Baseline mới.
4. `Hộp việc` quản lý yêu cầu điều hành, báo cáo ngày/tuần và nhắc deadline độc lập với WBS; trạng thái Hộp việc không làm thay đổi tiến độ dự án.
5. Mobile dùng cùng web/API và quyền hiện hữu, không còn giới hạn ở Tổng quan/Thiết bị. Người dùng xem và thao tác theo vai trò; database và hợp đồng API không thay đổi bởi phần responsive.

### Thành phần đã triển khai

| Nhóm | Trạng thái | Ghi chú |
| --- | --- | --- |
| Migration dữ liệu | Đã triển khai | File `platforms/migrations/004_progress_governance.sql`; đã ghi version `004_progress_governance` trong `schema_migrations` |
| Migration Hộp việc | Đã triển khai | File `platforms/migrations/005_operational_work_items.sql`; đã ghi version `005_operational_work_items` trong `schema_migrations` |
| Sổ sản lượng | Đã triển khai | API và UI tab `Sản lượng`; dòng nháp không ảnh hưởng tiến độ, dòng confirmed mới được roll-up |
| Trung tâm điều hành | Đã triển khai | API `/api/projects/:id/control-room`; UI `Kế hoạch tiến độ` hiển thị KPI kế hoạch/thực tế/dự báo |
| Hồ sơ khởi tạo, giai đoạn, Baseline | Đã triển khai | Có API đọc/ghi hồ sơ, giai đoạn và tạo/gửi duyệt/duyệt/từ chối Baseline |
| Sổ RAID và Yêu cầu thay đổi (CR) | Đã triển khai | CR được duyệt sẽ tạo Baseline mới và thay thế Baseline được duyệt trước đó |
| Hạng mục bàn giao, nghiệm thu, làm lại | Đã triển khai | Khối lượng không đạt có thể tạo WBS làm lại `taskKind=rework`, `weight=0` |
| Dashboard/health engine | Đã mở rộng | Cảnh báo thêm sản lượng thiếu/chưa xác nhận, rework, nghiệm thu tồn, RAID quá hạn, CR chờ duyệt |
| Hộp việc điều hành | Đã triển khai | Giao Leader, giao việc con Support, báo vướng, nộp/duyệt/trả lại, báo cáo định kỳ, nhắc việc và audit |
| Mobile toàn hệ thống | Đã triển khai | Điều hướng dưới, trang Hôm nay, Hộp việc hai màn, hub dự án bốn nhóm, bảng dạng thẻ, form toàn màn hình và lazy-load theo tab |
| OpenAPI/regression | Đã cập nhật | Contract và regression đã kiểm tra theo production ledger confirmed |

### File chính cần bàn giao

| File | Vai trò |
| --- | --- |
| `services/project-service/src/server.js` | Backend nghiệp vụ dự án, migration runner, API, tính progress/forecast/control room |
| `services/project-service/src/operational-work.js` | Nghiệp vụ Hộp việc, trạng thái, báo cáo định kỳ, snapshot và nhắc việc |
| `services/web-admin/src/app.js` | UI quản trị dự án, Hộp việc, registry mobile theo quyền và lazy-load từng phân hệ |
| `services/web-admin/src/index.html` | Khung HTML, form nghiệp vụ và cache key frontend |
| `services/web-admin/src/styles.css` | Layout desktop/mobile, thẻ dữ liệu, form toàn màn hình, safe area và breakpoint ngang |
| `platforms/migrations/004_progress_governance.sql` | Migration schema quản trị tiến độ và backfill sản lượng |
| `platforms/migrations/005_operational_work_items.sql` | Migration schema Hộp việc và báo cáo điều hành |
| `docs/api-contracts/project-service.openapi.yaml` | Contract API sau nâng cấp |
| `docs/huong-dan-su-dung-cac-tab-du-an.md` | Hướng dẫn vận hành từng tab dự án cho người mới sử dụng |
| `scripts/regression-check.js` | Regression tĩnh bảo vệ các bất biến chính của hệ thống |

### Lưu ý bảo mật khi bàn giao

- Không ghi mật khẩu admin, PostgreSQL, token worker hoặc file mật khẩu tạm vào tài liệu bàn giao.
- File nhạy cảm như `.env.server`, `.native/admin-temporary-password`, `.native/postgres-password` chỉ được chuyển giao qua kênh bảo mật riêng.
- Tại lần smoke test ngày 16/07/2026, `.native/admin-temporary-password` không còn xác thực được; không dùng file này làm nguồn credential chính thức. Cần rotate/cấp lại mật khẩu Admin qua quy trình bảo mật trước khi bàn giao tài khoản.
- Sau khi bàn giao cho đơn vị vận hành mới, nên đổi mật khẩu admin và rà lại `INTERNAL_WORKER_TOKEN`.

## 1. Mục Tiêu

QLDA tập trung trả lời các câu hỏi điều hành cốt lõi:

- Ai đang thực hiện công việc nào?
- Sản lượng hôm nay, trong tuần và lũy kế là bao nhiêu?
- Dự án đang nhanh hay chậm so với kế hoạch gốc?
- Với năng suất hiện tại, dự án dự kiến hoàn thành khi nào?
- Khối lượng nào đã sản xuất, đã bàn giao và đã được nghiệm thu?
- Rủi ro, vướng mắc hoặc thay đổi nào đang ảnh hưởng tiến độ?

Hệ thống không thực hiện quy trình QC trực tiếp. Không xây dựng cấu hình lấy mẫu, phiếu QC, danh mục lỗi hoặc luồng phân loại lỗi chi tiết. QC và xử lý lỗi chuyên môn được thực hiện ngoài QLDA; QLDA chỉ ghi nhận kết quả bàn giao, nghiệm thu và khối lượng cần làm lại.

## 2. Nguyên Tắc Thiết Kế

- WBS/công việc là đơn vị quản lý lõi.
- Sổ sản lượng được tách khỏi chấm công.
- Chấm công trả lời số giờ làm việc; sổ sản lượng/WBS trả lời khối lượng và tiến độ.
- Chỉ sản lượng đã được Leader xác nhận mới được tính vào tiến độ.
- Tiến độ sản xuất và trạng thái nghiệm thu là hai chỉ số độc lập.
- Milestone nghiệm thu là checkpoint kiểm soát cam kết, không cộng thêm trọng số vào tiến độ WBS.
- Không sửa hoặc xóa lịch sử sản lượng để phản ánh kết quả nghiệm thu.
- Thay đổi baseline phải qua Change Request và được BLĐ/Admin duyệt.
- Mọi thao tác duyệt, từ chối, hủy, ghi đè hoặc mở lại phải có lý do và audit log.
- Phát triển theo từng vòng nhỏ, ưu tiên sổ sản lượng và Control Room để sớm đưa vào vận hành.

## 3. Phạm Vi Nghiệp Vụ Và Lộ Trình Triển Khai

### P0 - Kế Hoạch Và Baseline

#### Project Charter

Bổ sung hồ sơ khởi tạo dự án gồm:

- Mục tiêu và phạm vi trong/ngoài dự án.
- Dữ liệu đầu vào và sản phẩm đầu ra.
- Tiêu chí bàn giao, nghiệm thu và SLA.
- Giá trị hợp đồng, thời gian thực hiện và các mốc cam kết.
- PM, Leader, bên liên quan và đầu mối chủ đầu tư.
- Ghi chú, ràng buộc và giả định ban đầu.

#### Pipeline dự án

Mỗi dự án được chọn các công đoạn áp dụng từ pipeline chuẩn:

1. Tiếp nhận.
2. Chuẩn bị.
3. Scan.
4. OCR.
5. Nhập liệu.
6. Xử lý dữ liệu.
7. Đóng gói.
8. Bàn giao.

PM được bật, tắt và sắp xếp công đoạn trước khi chốt baseline.

#### WBS và trạng thái công việc

Mở rộng công việc với các trường:

- Công đoạn pipeline.
- Nhóm/người phụ trách.
- Sản lượng kế hoạch và đơn vị tính.
- Năng suất mục tiêu.
- Ngày bắt đầu, ngày kết thúc.
- Công việc phụ thuộc.
- Loại công việc thường hoặc làm lại.
- Công việc gốc nếu là việc làm lại.

Chuẩn hóa trạng thái:

| Mã trạng thái | Ý nghĩa |
| --- | --- |
| `planned` | Đã lập kế hoạch nhưng chưa sẵn sàng triển khai |
| `ready` | Đã đủ đầu vào và điều kiện thực hiện |
| `in_progress` | Đã phát sinh sản lượng được xác nhận |
| `completed` | Đạt 100% sản lượng sản xuất |
| `accepted` | PM xác nhận khối lượng đã được nghiệm thu |
| `paused` | Tạm dừng có lý do |
| `cancelled` | Hủy có lý do |

#### Milestone riêng theo dự án

Mỗi dự án được tự cấu hình milestone theo thời hạn hợp đồng và cách tổ chức thực tế. Hệ thống phân biệt hai nhóm:

| Nhóm | Cách sử dụng | Ảnh hưởng tiến độ |
| --- | --- | --- |
| `phase` | Giai đoạn có khoảng thời gian, chứa các WBS và có trọng số | Tham gia roll-up tiến độ dự án |
| `checkpoint` | Mốc kiểm soát tại một ngày cụ thể | Trọng số bằng 0, không cộng trùng tiến độ |

Checkpoint có thể mang loại nghiệp vụ `internal`, `contractual_acceptance`, `handover` hoặc `closure`. PM được tạo thủ công hoặc sao chép từ template dự án.

Mỗi milestone/checkpoint cần có:

- Tên, mã, loại và người phụ trách.
- Ngày kế hoạch, ngày dự báo và ngày hoàn thành thực tế.
- Mục tiêu tiến độ lũy kế.
- Mục tiêu sản lượng hoặc deliverable cần bàn giao.
- Yêu cầu nghiệm thu và bộ hồ sơ bắt buộc.
- Trạng thái `upcoming`, `at_risk`, `due`, `completed` hoặc `overdue`.
- Ghi chú, lý do điều chỉnh và liên kết Change Request nếu có.

Ví dụ dự án kéo dài 10 tháng:

| Mốc | Thời điểm | Mục tiêu lũy kế | Loại |
| --- | --- | --- | --- |
| Khởi động | Tháng 0 | Baseline được duyệt | Nội bộ |
| Nghiệm thu đợt 1 | Cuối tháng 3 | 30% hoặc sản lượng hợp đồng tương ứng | Hợp đồng |
| Nghiệm thu đợt 2 | Cuối tháng 6 | 60% | Hợp đồng |
| Nghiệm thu đợt 3 | Cuối tháng 9 | 90% | Hợp đồng |
| Nghiệm thu cuối | Cuối tháng 10 | 100% | Hợp đồng |
| Đóng dự án | Sau nghiệm thu | Hoàn tất hồ sơ, tài sản và chi phí | Nội bộ |

Tại mỗi checkpoint, hệ thống so sánh mục tiêu lũy kế, sản lượng thực tế, khối lượng đã gửi, khối lượng được nghiệm thu và forecast. Sửa ngày hoặc mục tiêu của checkpoint hợp đồng sau khi duyệt baseline phải qua Change Request.

#### Baseline

- PM lập baseline từ Charter, WBS, milestone, lịch, sản lượng và ngân sách.
- BLĐ/Admin duyệt, từ chối hoặc trả lại kèm lý do.
- Baseline đã duyệt không được chỉnh sửa trực tiếp.
- Mỗi lần thay đổi được duyệt tạo một phiên bản baseline mới.
- Hệ thống giữ toàn bộ snapshot và lịch sử phê duyệt.

### P1 - Sổ Sản Lượng

#### Ghi nhận sản lượng

Tạo sổ sản lượng riêng với các trường tối thiểu:

- Dự án và WBS.
- Ngày làm việc và ca làm việc.
- Nhóm hoặc người thực hiện.
- Số lượng thực hiện.
- Đơn vị sản lượng.
- Nguồn nhập: thủ công, Excel hoặc backfill.
- Trạng thái `draft` hoặc `confirmed`.
- Người tạo, người xác nhận và thời điểm xác nhận.
- Ghi chú.

Luồng xử lý:

1. Support nhập hoặc import sản lượng ở trạng thái nháp.
2. Leader kiểm tra và xác nhận.
3. Chỉ dữ liệu `confirmed` được tính vào tiến độ.
4. PM/Admin có thể điều chỉnh dữ liệu đã xác nhận nhưng phải nhập lý do.
5. Mọi thay đổi lưu snapshot trước/sau trong audit log.

#### Import Excel

- Cung cấp file mẫu chuẩn.
- Có bước upload, preview, kiểm lỗi và xác nhận nhập.
- Phát hiện trùng theo dự án, WBS, ngày, ca và người/nhóm thực hiện.
- Dòng lỗi không được ghi vào database.
- Hiển thị tổng số dòng hợp lệ, cảnh báo và bị từ chối trước khi confirm.

#### Tách khỏi chấm công

- Chấm công chỉ quản lý thời gian, OT, lương và đối soát nhân sự.
- Sổ sản lượng là nguồn duy nhất để tính tiến độ.
- Chấm công có thể liên kết sản lượng để tính năng suất nhưng không tự cộng vào tiến độ.
- Dữ liệu sản lượng cũ trong chấm công được backfill một lần sang sổ sản lượng.

Hai phân hệ được trình bày độc lập trên giao diện:

| Phân hệ | Nội dung chính | Người thao tác |
| --- | --- | --- |
| `Chấm công` | Giờ làm, ca, OT, API/Excel, đối soát, duyệt công và dữ liệu lương | Nhân sự, Leader, PM, Admin |
| `Sản lượng` | Số lượng theo ngày/WBS, xác nhận sản lượng, tiến độ và forecast | Support, Leader, PM |

Hệ thống chỉ liên kết hai nguồn theo dự án, ngày, nhân sự/nhóm và WBS để tính chỉ số tham khảo như sản lượng/giờ hoặc năng suất/người. Không cho phép sửa chấm công làm thay đổi sản lượng, và không cho phép sửa sản lượng làm thay đổi giờ công.

#### Tính tiến độ

```text
Task Progress = Confirmed Produced Quantity / Baseline Volume
```

- Tiến độ task giới hạn từ 0% đến 100%.
- Task tự chuyển sang `in_progress` khi có sản lượng xác nhận đầu tiên.
- Task tự chuyển sang `completed` khi sản lượng xác nhận đạt kế hoạch.
- Tiến độ dự án được roll-up theo trọng số task và milestone loại `phase`.
- Milestone loại `checkpoint` luôn có trọng số 0 và chỉ dùng so sánh mục tiêu/cam kết.
- Công việc làm lại có trọng số bằng 0 và không làm tăng tiến độ baseline.

#### S-Curve và forecast

- Kế hoạch lũy kế được phân bổ tuyến tính theo ngày làm việc giữa ngày bắt đầu và kết thúc baseline.
- Đường thực tế lấy từ sản lượng xác nhận theo ngày.
- Forecast dùng năng suất trung bình bảy ngày làm việc gần nhất.
- Khi chưa đủ dữ liệu hoặc năng suất bằng 0, hiển thị `Chưa đủ dữ liệu` thay vì ngày dự báo sai.
- Hiển thị năng suất cần thiết còn lại để đạt deadline.

### P2 - Bàn Giao Và Nghiệm Thu Gián Tiếp

#### Deliverable

Mỗi deliverable gồm:

- Tên và mã đầu ra.
- Một hoặc nhiều WBS nguồn.
- Khối lượng yêu cầu và đơn vị tính.
- Phiên bản và deadline bàn giao.
- Tiêu chí nghiệm thu.
- File hoặc đường dẫn hồ sơ bàn giao.
- Trạng thái chuẩn bị, đã gửi, nghiệm thu một phần hoặc hoàn tất.

#### Đợt nghiệm thu

Một đợt nghiệm thu có thể chứa nhiều dòng task/deliverable:

- Khối lượng gửi.
- Khối lượng được chấp nhận.
- Khối lượng không đạt.
- Phản hồi của bên nghiệm thu.
- Ngày gửi và ngày nhận kết quả.
- Biên bản hoặc file minh chứng.

PM nhập kết quả bằng form hoặc import Excel có preview/confirm. Khách hàng không cần tài khoản QLDA.

#### Xử lý khối lượng không đạt

Khi có khối lượng không đạt, PM chọn **Tạo việc làm lại**:

- Sinh task con với `taskKind=rework`.
- Liên kết task gốc qua `parentTaskId`.
- Sản lượng kế hoạch bằng khối lượng không đạt.
- Trọng số bằng 0 để không cộng trùng tiến độ baseline.
- Sản lượng làm lại vẫn được theo dõi để tính nguồn lực và năng suất.

Nghiệm thu lần sau của task làm lại được cộng vào khối lượng chấp nhận của task gốc. Không trừ hoặc sửa lịch sử sản lượng ban đầu. Nếu yêu cầu mới làm thay đổi phạm vi hoặc tổng khối lượng baseline, PM phải tạo Change Request.

Task gốc chỉ chuyển từ `completed` sang `accepted` khi tổng khối lượng được chấp nhận đạt yêu cầu.

### P3 - Quản Trị PM Chuẩn

#### Sổ RAID

Quản lý thống nhất:

- `Risk`: rủi ro có thể xảy ra.
- `Assumption`: giả định đang được sử dụng.
- `Issue`: vướng mắc đã xảy ra.
- `Decision`: quyết định quản trị cần lưu vết.

Mỗi mục có chủ trì, mô tả, tác động, mức ưu tiên, hạn xử lý, biện pháp, trạng thái và lịch sử cập nhật.

#### Change Request

- PM mô tả thay đổi và tác động đến phạm vi, sản lượng, lịch và chi phí.
- PM gửi duyệt; BLĐ/Admin duyệt hoặc từ chối kèm lý do.
- Change Request được duyệt cập nhật dữ liệu liên quan và tạo baseline phiên bản mới.
- Không ghi đè hoặc xóa baseline cũ.

#### Điều kiện đóng dự án

Dự án chỉ được đóng khi:

- WBS baseline đã `accepted` hoặc được miễn có lý do.
- Deliverable đã nghiệm thu.
- Không còn risk/issue nghiêm trọng đang mở.
- Không còn Change Request chờ duyệt.
- Chấm công và chi phí đã được chốt.
- Tài sản đã được thu hồi hoặc có biên bản xử lý.
- Có biên bản nghiệm thu, bàn giao và lessons learned.

### P4 - Control Room Và Báo Cáo

#### Control Room dự án

Tab Tổng quan trở thành không gian điều hành của PM, hiển thị:

- Sản lượng kế hoạch và thực tế trong ngày/tuần.
- Sản lượng lũy kế.
- S-Curve baseline so với thực tế.
- Sai lệch tiến độ và số ngày nhanh/chậm.
- Năng suất trung bình và năng suất cần thiết còn lại.
- Forecast ngày hoàn thành.
- Khối lượng đã bàn giao, đã nghiệm thu và chưa được chấp nhận.
- Task chưa bắt đầu, quá hạn, tạm dừng và làm lại.
- Risk/issue nghiêm trọng và Change Request chờ duyệt.
- Chi phí thực tế so với baseline.

#### Cấu trúc màn hình

- Giữ tab `Công việc` cho WBS.
- Giữ tab `Chấm công` riêng cho giờ làm, OT, đối soát và duyệt công.
- Thêm tab `Sản lượng` riêng cho khối lượng theo WBS, xác nhận và tiến độ.
- Thêm tab `Kế hoạch & Timeline` cho Gantt và milestone dự án.
- Thêm tab `Rủi ro & Thay đổi`.
- Thêm tab `Bàn giao & Nghiệm thu`.
- Tab Tổng quan chỉ tập trung vào KPI và việc cần xử lý, không biến thành màn nhập liệu.

#### Timeline dự án

Timeline sử dụng dạng Gantt và có bộ chọn độ chi tiết:

- `Ngày`: điều hành chi tiết các công việc trong khoảng ngắn.
- `Tuần`: chế độ mặc định cho dự án trung và dài hạn, gồm cả dự án 10 tháng.
- `Tháng`: góc nhìn tổng thể dành cho PM và BLĐ.

Timeline hiển thị:

- Thanh baseline của task và phase.
- Phần tiến độ thực tế nằm trong thanh công việc.
- Ngày forecast nếu khác ngày kết thúc baseline.
- Milestone/checkpoint bằng dấu mốc tại ngày kế hoạch.
- Đường `Hôm nay` và vùng thời gian đã qua.
- Quan hệ phụ thuộc giữa các WBS.
- Màu trạng thái đúng hạn, có nguy cơ, quá hạn, tạm dừng và hoàn thành.
- Bộ lọc theo phase, checkpoint, công đoạn, người phụ trách và trạng thái.

Khi đổi chế độ ngày/tuần/tháng, hệ thống chỉ thay đổi thang hiển thị, không thay đổi dữ liệu hoặc công thức tiến độ. Trên mobile, timeline cuộn ngang và chế độ tuần vẫn là mặc định.

#### Dashboard danh mục dự án

Ưu tiên các dự án:

- Chậm baseline.
- Thiếu sản lượng hoặc chưa xác nhận sản lượng ngày.
- Có task quá hạn hoặc chưa bắt đầu đúng kế hoạch.
- Forecast vượt deadline.
- Có nghiệm thu tồn hoặc khối lượng không đạt chưa tạo việc làm lại.
- Có risk/issue quá hạn.
- Có Change Request chờ duyệt.
- Chi phí vượt baseline.

#### Báo cáo

- Báo cáo ngày cho Leader/PM: sản lượng, năng suất, task chậm và vướng mắc.
- Báo cáo tuần cho PM/BLĐ: S-Curve, forecast, bàn giao, nghiệm thu, RAID, thay đổi và chi phí.
- Hỗ trợ xuất Excel và PDF theo mẫu thống nhất.

## 4. Phân Quyền

| Vai trò | Quyền chính |
| --- | --- |
| Support | Nhập/sửa sản lượng nháp của dự án được phân công |
| Leader | Quản lý WBS trong phạm vi, xác nhận sản lượng, phân công và xử lý việc làm lại |
| PM | Quản lý Charter, WBS, baseline nháp, RAID, Change Request, deliverable và nghiệm thu |
| BLĐ | Duyệt baseline/Change Request, xem toàn danh mục và theo dõi điều hành |
| Admin | Toàn quyền quản trị, duyệt ngoại lệ, đóng/mở lại dự án và xử lý dữ liệu quản trị |

## 5. Data Model

### Bảng mới

- `project_charters`
- `project_pipeline_stages`
- `project_baselines`
- `project_task_dependencies`
- `project_milestone_targets`
- `task_production_entries`
- `project_register_items`
- `project_change_requests`
- `project_deliverables`
- `project_acceptance_rounds`
- `project_acceptance_items`

### Mở rộng `project_tasks`

- `pipeline_stage_code`
- `task_kind`
- `parent_task_id`
- `baseline_volume`
- Các trạng thái task mới.

### Mở rộng `project_milestones`

- `milestone_type`: `phase` hoặc `checkpoint`.
- `checkpoint_type`: `internal`, `contractual_acceptance`, `handover` hoặc `closure`.
- `planned_date`, `forecast_date`, `actual_date`.
- `target_progress` và `acceptance_required`.
- `owner_id` và trạng thái checkpoint.
- Checkpoint có `weight=0`; chỉ phase được phép có trọng số tiến độ.

### Ngoài phạm vi

Không tạo các bảng sau:

- `task_qc_plans`
- `qc_inspections`
- `qc_defects`

## 6. API Đã Triển Khai

### Charter, pipeline và baseline

```text
GET/PUT  /api/projects/:id/charter
GET/PUT  /api/projects/:id/pipeline
GET/POST /api/projects/:id/baselines
POST     /api/projects/:id/baselines/:baselineId/submit
POST     /api/projects/:id/baselines/:baselineId/approve
POST     /api/projects/:id/baselines/:baselineId/reject
```

### Milestone và timeline

```text
GET/POST        /api/projects/:id/milestones
PATCH/DELETE    /api/projects/:id/milestones/:milestoneId
GET             /api/projects/:id/timeline?scale=day|week|month
GET             /api/projects/:id/milestone-templates
POST            /api/projects/:id/milestones/apply-template
```

Timeline API trả baseline task, tiến độ thực tế, dependency, milestone/checkpoint, ngày hiện tại và khoảng thời gian hiển thị. Tham số `scale` chỉ điều khiển mức tổng hợp nhãn thời gian.

### Sản lượng

```text
GET/POST/PATCH/DELETE /api/projects/:id/production
POST /api/projects/:id/production/:entryId/confirm
POST /api/projects/:id/production/import-preview
POST /api/projects/:id/production/import-confirm
GET  /api/projects/:id/productivity?from=:from&to=:to
```

### RAID và thay đổi

```text
GET/POST/PUT /api/projects/:id/register
GET/POST     /api/projects/:id/changes
POST         /api/projects/:id/changes/:changeId/submit
POST         /api/projects/:id/changes/:changeId/approve
POST         /api/projects/:id/changes/:changeId/reject
```

### Bàn giao và nghiệm thu

```text
GET/POST/PUT /api/projects/:id/deliverables
GET/POST/PUT /api/projects/:id/acceptances
POST         /api/projects/:id/acceptances/import-preview
POST         /api/projects/:id/acceptances/import-confirm
POST         /api/projects/:id/acceptances/:acceptanceId/create-rework
```

### Điều hành và báo cáo

```text
GET /api/projects/:id/control-room
GET /api/projects/:id/reports/daily
GET /api/projects/:id/reports/weekly
```

### Project summary

`GET /api/projects` và health summary bổ sung:

- `baselineProgress`
- `actualProgress`
- `scheduleVariance`
- `forecastDate`
- `producedToday`
- `producedThisWeek`
- `acceptedVolume`
- `pendingAcceptanceVolume`
- `openReworkCount`
- `openRiskCount`
- `pendingChangeCount`
- `nextMilestone`
- `nextMilestoneTargetProgress`
- `nextMilestoneVariance`
- `nextMilestoneForecastStatus`

## 7. Cảnh Báo Và Trợ Lý Điều Hành

Health engine chỉ tạo cảnh báo liên quan đến tiến độ và quản trị:

- Chưa nhập sản lượng ngày.
- Sản lượng ngày chưa được Leader xác nhận.
- Năng suất thấp hơn baseline.
- Task chưa bắt đầu đúng kế hoạch.
- Task quá hạn hoặc tạm dừng quá lâu.
- Forecast vượt deadline.
- Milestone còn 14, 7 hoặc 3 ngày nhưng tiến độ chưa đạt mục tiêu.
- Forecast vượt ngày milestone/checkpoint.
- Checkpoint đến hạn nhưng chưa tạo đợt bàn giao.
- Nghiệm thu tồn quá hạn.
- Có khối lượng không đạt nhưng chưa tạo việc làm lại.
- Risk/issue quá hạn.
- Change Request chờ duyệt.
- Chi phí vượt baseline.

Mỗi cảnh báo phải có mức độ, bằng chứng, hành động đề xuất và deep-link đến đúng màn hình xử lý.

## 8. Migration Và Tương Thích Dữ Liệu

- Chuyển trạng thái task cũ:
  - `todo` thành `planned`.
  - `doing` thành `in_progress`.
  - `paused` giữ nguyên.
  - `done` thành `completed`; PM rà soát trước khi chuyển `accepted`.
- Backfill các dòng `attendance_entries` hợp lệ có sản lượng sang `task_production_entries`.
- Dữ liệu backfill có `source=attendance_backfill` và `status=confirmed`.
- Tạo khóa nguồn để migration chạy lại không sinh bản ghi trùng.
- Sau khi backfill, toàn bộ phép tính tiến độ chỉ đọc từ sổ sản lượng mới.
- Không xóa dữ liệu chấm công, lịch sử task hoặc audit log cũ.

## 9. Test Plan

### Sản lượng và tiến độ

- Support nhập sản lượng nháp không làm đổi tiến độ.
- Leader xác nhận thì tiến độ task, milestone và dự án cập nhật.
- Import Excel phát hiện đúng dòng trùng và dòng không hợp lệ.
- Task tự chuyển `in_progress` và `completed` theo sản lượng xác nhận.
- Xóa hoặc sửa sản lượng đã xác nhận yêu cầu đúng quyền, lý do và audit.
- S-Curve, sai lệch và forecast khớp dữ liệu baseline/sản lượng.
- Sửa chấm công không làm thay đổi sản lượng hoặc tiến độ WBS.
- Sửa sản lượng không làm thay đổi giờ công, OT hoặc dữ liệu lương.
- Chỉ số năng suất liên kết đúng theo ngày, nhân sự/nhóm và WBS.

### Milestone và timeline

- Mỗi dự án tạo được milestone riêng hoặc áp dụng template.
- Phase có trọng số và tham gia roll-up; checkpoint luôn có trọng số 0.
- Checkpoint tháng 3 của dự án 10 tháng so sánh đúng mục tiêu và tiến độ lũy kế.
- Thay đổi checkpoint hợp đồng sau baseline yêu cầu Change Request.
- Timeline ngày/tuần/tháng hiển thị cùng dữ liệu và không làm thay đổi tiến độ.
- Task phụ thuộc, đường hôm nay, forecast và milestone nằm đúng vị trí thời gian.
- Timeline desktop/mobile cuộn và zoom mà không chồng nội dung.

### Nghiệm thu và làm lại

- Task đạt 100% sản lượng nhưng chưa nghiệm thu vẫn là `completed`.
- Nghiệm thu một phần cập nhật đúng khối lượng accepted/pending/rejected.
- Task chỉ chuyển `accepted` khi đủ khối lượng được chấp nhận.
- Tạo việc làm lại sinh task con có trọng số 0 và liên kết task gốc.
- Sản lượng task làm lại không làm tăng tiến độ baseline.
- Kết quả nghiệm thu task làm lại được cộng về task gốc.

### Baseline và quản trị

- Baseline đã duyệt không thể sửa trực tiếp.
- Change Request được duyệt tạo baseline phiên bản mới.
- Support, Leader, PM, BLĐ và Admin có đúng quyền theo phạm vi dự án.
- Không thể đóng dự án khi còn task chưa accepted, nghiệm thu tồn hoặc risk/change chưa xử lý.

### Migration và regression

- Backfill không mất hoặc nhân đôi sản lượng cũ.
- Chạy migration nhiều lần không tạo dữ liệu trùng.
- Regression chấm công, lương, chi phí, tài sản, WBS, dashboard và audit.
- Chạy E2E trên staging cho một dự án mẫu từ Charter đến đóng dự án.

## 10. Tiêu Chí Go-Live

- PM tạo được Charter, pipeline, WBS và baseline hoàn chỉnh.
- Support nhập được sản lượng hằng ngày; Leader xác nhận được trong một luồng rõ ràng.
- Dashboard phản ánh đúng kế hoạch, thực tế, sai lệch và forecast.
- PM tạo được milestone riêng; timeline ngày/tuần/tháng hiển thị đúng baseline và thực tế.
- Chấm công và sản lượng là hai màn độc lập nhưng báo cáo năng suất đối chiếu được hai nguồn.
- PM ghi nhận được bàn giao/nghiệm thu và tạo việc làm lại khi cần.
- BLĐ/Admin duyệt được baseline và Change Request.
- Báo cáo ngày/tuần xuất đúng số liệu.
- Không có lỗi phân quyền nghiêm trọng hoặc sai lệch dữ liệu tiến độ.
- Backup và phương án rollback migration đã được kiểm thử.

## 11. Giả Định Và Giới Hạn

- QLDA không thực hiện QC trực tiếp và chưa đồng bộ công cụ QC bên ngoài.
- Tiến độ chính thức dựa trên sản lượng đã sản xuất và được Leader xác nhận.
- Milestone nghiệm thu là checkpoint trọng số 0; không được cộng trùng vào tiến độ WBS.
- Nghiệm thu là chỉ số và cổng đóng task độc lập với tiến độ sản xuất.
- Kết quả nghiệm thu do PM nhập bằng form hoặc Excel.
- Khối lượng không đạt tạo task làm lại, không trừ lịch sử sản xuất và không cộng thêm trọng số baseline.
- Không có portal khách hàng trong giai đoạn này.
- WBS là cấp quản lý chi tiết thấp nhất; chưa theo dõi từng hồ sơ hoặc tệp đơn chiếc.

## 12. Runbook Bàn Giao Hệ Thống

### 12.1 Kiến trúc triển khai hiện tại

Hệ thống đang chạy theo mô hình native Ubuntu, không phụ thuộc Docker trong môi trường vận hành hiện tại.

| Thành phần | Port nội bộ | Vai trò |
| --- | --- | --- |
| `native-gateway` | `18080`, `18443` | Phục vụ web admin và reverse proxy `/api` |
| `project-service` | `13000` | API dự án, WBS, sản lượng, tài sản, chi phí, audit, notification |
| `identity-service` | `13001` | Đăng nhập, user, role, token |
| `notification-worker` | Không public | Quét operations/health và tạo thông báo |
| PostgreSQL | `15432` | Database chính của hệ thống |

Đường dẫn quan trọng:

| Đường dẫn | Nội dung |
| --- | --- |
| `/home/tkdahcm/QLDA/QL_DA_Ubuntu_Deploy_20260701_102500` | Source và script vận hành |
| `/home/tkdahcm/NAS_Data/QLDA_TKDA` | Data runtime, log, upload, export, backup |
| `/home/tkdahcm/NAS_Data/QLDA_TKDA/logs` | Log service native |
| `/home/tkdahcm/NAS_Data/QLDA_TKDA/run` | PID file của các service |
| `.native/pgdata` | Data PostgreSQL live nếu NAS không hỗ trợ quyền `700/750` |

Lệnh vận hành cơ bản:

```bash
cd /home/tkdahcm/QLDA/QL_DA_Ubuntu_Deploy_20260701_102500
./start-native.sh
./stop-native.sh
```

Kiểm tra service:

```bash
curl -fsS http://127.0.0.1:13000/health
curl -fsS http://127.0.0.1:13001/health
curl -I http://127.0.0.1:18080/app.js
```

### 12.2 Luồng dữ liệu tiến độ sau nâng cấp

```text
Project Charter
  -> Pipeline/WBS/Milestone
  -> Baseline version
  -> Production ledger confirmed
  -> Task/Milestone/Project progress
  -> Control Room, S-Curve, Forecast
  -> Deliverable/Acceptance
  -> Rework hoặc Change Request
  -> Baseline version mới nếu CR được duyệt
```

Quy tắc quan trọng:

- `attendance_entries` không còn là nguồn tính tiến độ.
- `task_production_entries.status=confirmed` là nguồn chính thức để tính tiến độ.
- Dòng sản lượng `draft` chỉ dùng để chờ kiểm tra/xác nhận.
- Task `rework` có `weight=0`, không làm tăng tiến độ baseline.
- Checkpoint nghiệm thu có `weight=0`, chỉ dùng để so sánh cam kết và forecast.
- Baseline đã `approved` không sửa trực tiếp; thay đổi lớn đi qua Change Request.

### 12.3 Sơ đồ phân hệ nghiệp vụ

| Phân hệ | Người dùng chính | Mục tiêu |
| --- | --- | --- |
| Tổng quan dự án | PM, Leader, BLĐ | Theo dõi KPI, health, checklist, milestone, tài liệu gợi ý |
| Công việc/WBS | PM, Leader | Quản trị khối lượng, trọng số, trạng thái, assignee |
| Chấm công | Support, Leader, PM, Admin | Giờ làm, OT, đối soát API/Excel, lương |
| Sản lượng | Support, Leader, PM | Nhập/xác nhận sản lượng theo ngày/WBS |
| Kế hoạch & Timeline | PM, BLĐ, Admin | Charter, baseline, timeline, Control Room |
| Rủi ro & Thay đổi | PM, BLĐ, Admin | RAID, Change Request, duyệt thay đổi |
| Bàn giao & Nghiệm thu | PM, Leader | Deliverable, acceptance, khối lượng đạt/không đạt, rework |
| Chi phí | PM, Admin, BLĐ | Lương, thiết bị, chi phí phát sinh, cost-store |
| Tài sản | PM, Leader, Support, Admin | Tài sản công ty, thiết bị thuê/mượn, điều chuyển, nhận/trả |

### 12.4 Database và migration

Migration nâng cấp chính là:

```text
platforms/migrations/004_progress_governance.sql
```

Các nhóm bảng/cột quan trọng:

| Nhóm | Bảng/cột |
| --- | --- |
| Charter/pipeline/baseline | `project_charters`, `project_pipeline_stages`, `project_baselines` |
| WBS mở rộng | `project_tasks.pipeline_stage_code`, `task_kind`, `parent_task_id`, `baseline_volume`, `target_productivity` |
| Milestone mở rộng | `project_milestones.milestone_type`, `checkpoint_type`, `planned_date`, `forecast_date`, `target_progress` |
| Production ledger | `task_production_entries` |
| RAID/CR | `project_register_items`, `project_change_requests` |
| Bàn giao/nghiệm thu | `project_deliverables`, `project_acceptance_rounds`, `project_acceptance_items` |

Kiểm tra migration đã áp:

```sql
SELECT version
FROM schema_migrations
WHERE version = '004_progress_governance';

SELECT
  to_regclass('project_charters') AS charters,
  to_regclass('task_production_entries') AS production,
  to_regclass('project_baselines') AS baselines,
  to_regclass('project_acceptance_rounds') AS acceptances;
```

Backfill:

- Migration tự backfill sản lượng cũ từ `attendance_entries` nếu resolve được WBS.
- Dữ liệu backfill có `source='attendance_backfill'` và `status='confirmed'`.
- Có khóa chống trùng để chạy lại migration không sinh bản ghi nhân đôi.
- Trên database hiện tại sau khi áp migration, `task_production_entries` đang rỗng vì chưa có dòng attendance hợp lệ cần backfill.

### 12.5 API chính sau nâng cấp

Contract đầy đủ nằm tại:

```text
docs/api-contracts/project-service.openapi.yaml
```

Nhóm endpoint cần nắm:

| Nhóm | Endpoint |
| --- | --- |
| Charter | `GET/PUT /api/projects/:id/charter` |
| Pipeline | `GET/PUT /api/projects/:id/pipeline` |
| Baseline | `GET/POST /api/projects/:id/baselines`, `POST /submit`, `POST /approve`, `POST /reject` |
| Sản lượng | `GET/POST /api/projects/:id/production`, `PATCH/DELETE /api/projects/:id/production/:entryId`, `POST /confirm` |
| Timeline | `GET /api/projects/:id/timeline?scale=day|week|month` |
| Control Room | `GET /api/projects/:id/control-room` |
| RAID | `GET/POST/PUT /api/projects/:id/register` |
| Change Request | `GET/POST/PUT /api/projects/:id/changes`, `POST /submit|approve|reject` |
| Deliverable | `GET/POST/PUT /api/projects/:id/deliverables` |
| Nghiệm thu | `GET/POST/PUT /api/projects/:id/acceptances`, `POST /create-rework` |
| Báo cáo | `GET /api/projects/:id/reports/daily`, `GET /api/projects/:id/reports/weekly` |

### 12.6 UI đã bổ sung

Chi tiết dự án hiện có thêm bốn tab:

| Tab | Chức năng |
| --- | --- |
| `Sản lượng` | Nhập, sửa, xác nhận, xóa sản lượng; xem KPI confirmed/draft/WBS có sản lượng |
| `Kế hoạch & Timeline` | Xem Control Room, lưu Charter, tạo/duyệt baseline, xem timeline/Gantt nhẹ |
| `Rủi ro & Thay đổi` | Tạo/sửa RAID, tạo/sửa/submit/duyệt/từ chối Change Request |
| `Bàn giao & Nghiệm thu` | Tạo deliverable, ghi nghiệm thu, tạo WBS làm lại từ khối lượng không đạt |

Trạng thái task trên form đã chuẩn hóa:

```text
planned, ready, in_progress, completed, accepted, paused, cancelled
```

Các trạng thái legacy `todo`, `doing`, `done` vẫn được backend nhận và normalize để tương thích dữ liệu cũ.

Tại `Phòng tài sản > Phiếu chuyển`, thiết bị có thể được thêm bằng quét QR hoặc chọn từ danh sách theo nguồn chuyển. Hai cách được gộp và loại trùng trước khi tạo phiếu; chỉ yêu cầu có ít nhất một thiết bị hợp lệ, không bắt buộc thực hiện đồng thời cả hai cách.

### 12.7 Phân quyền cần giải thích cho bên nhận

| Vai trò | Điểm cần nắm |
| --- | --- |
| Support | Có thể nhập dữ liệu vận hành theo phạm vi dự án, đặc biệt là chấm công/sản lượng nháp |
| Leader | Xác nhận sản lượng, theo dõi WBS, xử lý việc làm lại |
| PM | Quản trị kế hoạch, WBS, Charter, RAID, CR, deliverable, nghiệm thu |
| BLĐ | Xem danh mục, kiểm soát tiến độ, duyệt baseline/Change Request |
| Admin | Toàn quyền quản trị dữ liệu, user, ngoại lệ và vận hành hệ thống |

Phân quyền thực tế phụ thuộc role trong `identity-service` và logic scope dự án trong `project-service`. Khi bàn giao user mới, không cấp chung tài khoản admin; tạo user/role riêng và kiểm tra quyền theo từng dự án.

### 12.8 Kiểm thử đã chạy sau nâng cấp

Các gate đã chạy thành công:

```bash
node --check services/web-admin/src/app.js
cd services/project-service && npm run check
python3 - <<'PY'
from pathlib import Path
import yaml
yaml.safe_load(Path('docs/api-contracts/project-service.openapi.yaml').read_text())
print('openapi ok')
PY
node scripts/regression-check.js
```

Kiểm tra vận hành sau restart:

- `project-service` health: OK.
- `identity-service` health: OK.
- Gateway phục vụ HTML, `app.js` và `styles.css`: OK.
- Các process native đang chạy: `project-service`, `identity-service`, `notification-worker`, `native-gateway`.

Kiểm tra triển khai lại Hộp việc ngày 21/07/2026:

- Đã tạo và kiểm tra bản sao lưu PostgreSQL trước migration `009_rebuild_operational_work_inbox`.
- Migration đã xóa đúng 29 việc treo và 302 thông báo liên quan, giữ một báo cáo đã duyệt, backfill một người nhận lịch sử và không để lại deep-link hỏng.
- Kiểm thử tích hợp trên database phục hồi riêng đã chạy đủ giao đích danh, giao dự án hai task/rollback, quyền PM, hoàn tất trực tiếp, báo cáo tuần nhiều người nhận và bắt buộc file.
- Worker đã được kiểm ở 16:44, lần quét đầu tiên từ 16:45, thứ Hai và thứ Sáu; chạy lặp không tạo trùng, dự án thiếu PM/Leader không tạo báo cáo một phần.
- Playwright phân quyền đạt 10 kịch bản desktop/mobile cho năm vai trò; Support không còn mục Hộp việc. Hợp đồng form Hộp việc đạt cả chế độ `Người nhận` và `Dự án nhận`.
- Cú pháp dịch vụ và hai tài liệu OpenAPI đã validate thành công.

Kiểm tra bổ sung khi chuẩn hóa nguồn lương dự án ngày 16/07/2026:

- Cả 5/5 dự án hiện có profile lương bao phủ toàn bộ thời gian dự án; chưa có chấm công nhân sự phải chuyển đổi từ fallback legacy.
- Form/cấu hình dự án, form/bảng nhân sự và file Excel nhân sự không còn hiển thị lương dự án hoặc hệ số OT trùng lặp.
- Smoke qua gateway xác nhận API profile trả `200`, mẫu Excel chỉ còn 9 cột và vẫn giữ `LuongCoBanNgay`.
- Smoke tạo dữ liệu tạm ngoài khoảng profile xác nhận tính lương trả `409`, không tạo `salary_period`; toàn bộ nhân sự/chấm công/session thử đã được xóa sau kiểm tra.
- Rà soát kiểu `DATE` phát hiện mapper cũ dùng UTC làm lùi ngày dự án/WBS/nhân sự/profile; đã chuyển sang `dateText()` theo `Asia/Ho_Chi_Minh` và đối chiếu API với PostgreSQL.
- Ngày hiệu lực của 5 profile hiện khớp chính xác ngày bắt đầu/kết thúc của 5 dự án; các lần điều chỉnh đều đi qua API và có audit.
- Backup trước khi chuẩn hóa ngày profile: `/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/postgres/pre-salary-profile-source-20260716-154337.dump` (đã kiểm tra được bằng `pg_restore --list`).

Kiểm tra bổ sung phiếu chuyển thiết bị ngày 16/07/2026:

- Phiếu chuyển không hiển thị sẵn toàn bộ thiết bị hợp lệ. Người dùng nhập tối thiểu 2 ký tự để tìm theo QR, mã tài sản, tên, serial hoặc loại thiết bị; tìm kiếm hỗ trợ không dấu và chỉ render tối đa 30 kết quả đầu.
- Kết quả tìm kiếm dùng checkbox; thiết bị đã tích được giữ trong vùng riêng nên không mất khi thay đổi từ khóa. Đổi nguồn chuyển sẽ xóa lựa chọn cũ để tránh chuyển nhầm thiết bị.
- Mô phỏng trực tiếp hàm submit đã qua bốn trường hợp: chỉ QR, chỉ tích chọn từ tìm kiếm, cả hai nguồn có thiết bị trùng và cả hai nguồn đều trống.
- Thiết bị từ QR và kết quả tìm kiếm được gộp, loại trùng; chỉ trường hợp không có thiết bị ở cả hai nguồn mới bị từ chối.
- Popup Phiếu chuyển được đưa trực tiếp lên `body` để luôn nằm trên backdrop; nút tạo phiếu không còn bị lớp nền chặn click trên desktop.
- Browser smoke desktop `1440x1000` và mobile `390x844` xác nhận kết quả/checkbox hiển thị đúng, không tràn ngang và không có lỗi runtime.
- Web chính phát đồng thời `app.js` và `styles.css` với cache key `20260716-transfer-search-picker-r1`.
- Hash `index.html`, `app.js` và `styles.css` tải từ HTTPS đã đối chiếu trùng tuyệt đối với bản local.
- Backup frontend trước thay đổi: `/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/web-admin/pre-transfer-search-picker-20260716-163741`.
- Lần đồng bộ này chỉ thay đổi frontend, không chạy migration, không gọi API ghi dữ liệu và không restart database.
- Backup frontend trước đồng bộ: `/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/web-admin/pre-cloud-transfer-sync-20260716-161010`.

Kiểm tra bổ sung khi làm sạch Cấu hình dự án ngày 16/07/2026:

- Form tạo/sửa và thẻ thông tin dự án không còn hiển thị hoặc đọc `dailyRate`, mức chuyên cần/ngày hay số giờ tối thiểu tính chuyên cần.
- Hai quy tắc chuyên cần được chuyển về đúng phạm vi `Chi phí > Lương`, có nút lưu riêng và chỉ mở sửa cho Admin/BLĐ hoặc PM phụ trách.
- Luồng tạo/sửa dự án không còn gọi lưu cấu hình lương; quyền sửa thông tin dự án dùng kiểm tra quyền dự án độc lập với quyền lương.
- Backend tiếp tục nhận `dailyRate` từ client legacy nhưng giữ nguyên giá trị hiện có khi client mới không gửi trường này.
- Lần nâng cấp này không chạy migration và không cập nhật dữ liệu lương hiện hữu.
- Regression tiếp tục khóa bất biến: cấu hình/thông tin dự án không được đưa lại các trường lương hoặc chuyên cần.
- Browser smoke trên bundle web chính qua desktop `1440x1000` và mobile `390x844` xác nhận form/thẻ thông tin dự án sạch trường lương, quy tắc chuyên cần hiển thị tại tab Lương, không tràn ngang và không có lỗi runtime.
- Loại bỏ listener ripple bị đăng ký trùng để thao tác nút không còn phát sinh lỗi `getBoundingClientRect` trên `document`.
- Backup frontend trước thay đổi: `/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/web-admin/pre-project-config-salary-cleanup-20260716-161917`.

### 12.9 Checklist nhận bàn giao

Đội nhận bàn giao nên thực hiện lần lượt:

1. Đăng nhập bằng tài khoản được bàn giao qua kênh bảo mật riêng.
2. Đổi mật khẩu tài khoản admin hoặc tài khoản tạm ngay sau khi nhận.
3. Mở một dự án mẫu và kiểm tra các tab `Sản lượng`, `Kế hoạch & Timeline`, `Rủi ro & Thay đổi`, `Bàn giao & Nghiệm thu`.
4. Tạo một dòng sản lượng `draft`, xác nhận thành `confirmed`, kiểm tra tiến độ WBS/project thay đổi.
5. Tạo một baseline nháp, submit và duyệt trên dữ liệu mẫu nếu có quyền BLĐ/Admin.
6. Tạo một Change Request, submit, duyệt và kiểm tra baseline mới được sinh.
7. Ghi một nghiệm thu có khối lượng không đạt và tạo WBS làm lại.
8. Chạy lại `node scripts/regression-check.js` trước khi chỉnh sửa code hoặc deploy.
9. Kiểm tra backup PostgreSQL và quyền truy cập thư mục `/home/tkdahcm/NAS_Data/QLDA_TKDA`.

### 12.10 Điểm còn cần phát triển tiếp

Các hạng mục dưới đây chưa phải blocker của bản nâng cấp hiện tại nhưng nên đưa vào backlog:

- Mẫu Excel import/export riêng cho sổ sản lượng và nghiệm thu nếu bên vận hành cần nhập hàng loạt thường xuyên.
- Màn Gantt nâng cao có zoom, dependency line và milestone marker trực quan hơn.
- PDF report ngày/tuần theo mẫu chính thức của phòng.
- Portal khách hàng để xem nghiệm thu/bàn giao nếu sau này có yêu cầu.
- Đồng bộ công cụ QC ngoài nếu QLDA cần nhận kết quả QC tự động.
- E2E tự động trên staging với dữ liệu mẫu từ Charter đến đóng dự án.

### 12.11 Quy tắc bảo trì code

- Không đưa logic tính tiến độ quay lại `attendance_entries`.
- Mọi thay đổi sản lượng confirmed phải giữ audit before/after và lý do.
- Mọi thay đổi baseline đã duyệt phải đi qua Change Request hoặc baseline version mới.
- Không đổi cấu trúc trạng thái task mà không cập nhật migration, API contract, UI filter và regression.
- Khi thêm endpoint mới, cập nhật `docs/api-contracts/project-service.openapi.yaml`.
- Khi thay đổi bất biến nghiệp vụ, cập nhật `scripts/regression-check.js`.

### 12.12 Nguồn Cấu Hình Lương Dự Án

Từ bản chuẩn hóa ngày 16/07/2026, nguồn cấu hình duy nhất cho lương dự án là `project_salary_profiles`:

- Mỗi profile quy định lương dự án/ngày, hệ số OT ngày thường, hệ số OT Chủ nhật và khoảng ngày hiệu lực.
- Hồ sơ `Nhân sự dự án` chỉ còn quản lý lương cơ bản/ngày của từng người; không hiển thị lương dự án hoặc hệ số OT.
- Cấu hình chung của dự án không còn hiển thị mức lương ngày công. Khi thêm profile mới, người quản trị phải nhập trực tiếp mức lương của profile.
- Mẫu Excel nhập nhân sự và file xuất danh sách nhân sự không còn các cột lương dự án, OT thường và OT Chủ nhật.
- Các cột legacy `projects.daily_rate`, `project_staff.project_salary_day`, `project_staff.ot_rate_weekday` và `project_staff.ot_rate_sunday` vẫn được giữ để tương thích dữ liệu/API cũ, nhưng không còn tham gia phép tính lương mới.
- Mỗi dòng chấm công của nhân sự không phải Leader được đối chiếu profile theo ngày làm việc. Nếu thiếu profile bao phủ, API tính lương trả `409` trước khi tạo hoặc ghi đè kết quả kỳ lương.
- Leader/PM không áp lương dự án từ profile; lương cơ bản và các khoản công tác phí riêng tiếp tục theo quy tắc hiện hữu.
- Kết quả các kỳ lương đã tính vẫn giữ snapshot `salary_profile_names` và `salary_profile_breakdown` để tra cứu lịch sử.
- Các trường kiểu PostgreSQL `DATE` của dự án, WBS, nhân sự và profile được serialize bằng `dateText()` theo `Asia/Ho_Chi_Minh`; không dùng `toISOString()` vì sẽ làm lùi ngày hiển thị.

Trước khi chốt công hoặc tính lương, PM/Admin phải kiểm tra profile bao phủ toàn bộ khoảng ngày của kỳ. Không nhập mức lương tạm vào hồ sơ nhân sự để xử lý thiếu profile.

### 12.13 Ranh Giới Cấu Hình Dự Án Và Lương

Từ bản làm sạch ngày 16/07/2026, màn `Thông tin dự án` chỉ quản lý mã/tên dự án, PM, Leader, thời gian tham gia, chủ đầu tư, trạng thái, thời gian dự án và ghi chú. Màn này không hiển thị, không gửi và không lưu bất kỳ cấu hình lương nào.

Toàn bộ thiết lập ảnh hưởng phép tính lương được quản lý tại `Chi phí > Lương`:

- `Profile lương dự án` là nguồn duy nhất của lương dự án/ngày và hệ số OT theo giai đoạn.
- `Quy tắc chuyên cần` quản lý mức chuyên cần/ngày và ngưỡng giờ tối thiểu, có thao tác lưu độc lập.
- Hồ sơ nhân sự dự án chỉ giữ lương cơ bản/ngày theo từng người; không lặp lại lương dự án hoặc hệ số OT.
- Các cột legacy trong database tiếp tục được giữ để tương thích; frontend mới không dùng chúng làm nguồn nhập liệu.
- Khi sửa thông tin dự án mà payload không có `dailyRate`, backend giữ nguyên giá trị legacy thay vì ghi giá trị mặc định đè lên dữ liệu cũ.

Quy tắc bảo trì: không đưa trường lương, OT hoặc chuyên cần vào form/thẻ thông tin dự án. Mọi thiết lập mới phục vụ bảng lương phải đặt trong `Chi phí > Lương` hoặc profile lương tương ứng.

## 13. Phương Án Nâng Cấp Hệ Thống Giao Việc Điều Hành

### 13.1 Mục tiêu và phạm vi đã triển khai

Hệ thống có thêm phân hệ `Hộp việc` để quản lý các yêu cầu điều hành phát sinh hằng ngày như:

- Báo cáo vướng mắc với chủ đầu tư hoặc điều kiện đưa máy vào thi công.
- Báo cáo thông tin máy móc, thiết bị cụ thể của dự án.
- Thống kê nhân sự đi làm, nhân sự nhận việc hoặc nhân sự mới.
- Rà soát, đếm số trang A4 sau quy đổi.
- Báo cáo ngày, báo cáo tuần và các yêu cầu nội bộ khác.

`Hộp việc` độc lập với WBS/sản lượng:

- `project_tasks` chỉ quản lý WBS và tính tiến độ dự án.
- `task_production_entries.status=confirmed` vẫn là nguồn sản lượng chính thức.
- `operational_work_items` chỉ quản lý giao việc, báo cáo, nhắc hạn và phê duyệt.
- Việc hoàn thành, quá hạn hoặc bị hủy trong `Hộp việc` không làm thay đổi trọng số WBS, sản lượng confirmed, chấm công hoặc phần trăm tiến độ dự án.

Migration bổ sung:

```text
platforms/migrations/005_operational_work_items.sql
```

### 13.2 Vai trò và phạm vi giao việc

| Vai trò | Quyền trong Hộp việc |
| --- | --- |
| Ban lãnh đạo | Giao PM, Leader hoặc dự án; xem và quản lý toàn bộ task phát sinh |
| Admin dự án | Giao PM, Leader hoặc dự án; xem và quản lý toàn bộ task phát sinh |
| PM | Giao Leader hoặc dự án mình phụ trách; nhận và hoàn tất báo cáo tuần chung |
| Leader | Tiếp nhận/hoàn tất task được giao; nộp báo cáo ngày và báo cáo tuần chung |
| Support | Không sử dụng Hộp việc |

Quy tắc bắt buộc:

1. BLĐ/Admin được chọn một PM, Leader hoặc một dự án đang hoạt động.
2. PM chỉ chọn Leader hoặc dự án mà mình phụ trách.
3. Chọn dự án tạo nguyên tử hai task độc lập, một cho PM và một cho Leader, dùng chung `assignment_group_id`.
4. Dự án thiếu PM hoặc Leader active bị từ chối toàn bộ, không tạo task một phần.
5. Leader không còn giao việc con cho Support; không còn bước duyệt/trả lại trong Hộp việc.

Các permission được khai báo trong `identity-service`:

```text
work-item:manage:any
work-item:create:any
work-item:create:own
work-item:receive:assigned
work-item:complete:assigned
```

### 13.3 Dữ liệu bắt buộc và nguồn yêu cầu

Mỗi đầu việc phải có:

| Trường | Quy tắc |
| --- | --- |
| Tiêu đề | Bắt buộc, mô tả ngắn gọn việc cần xử lý |
| Nội dung/yêu cầu | Bắt buộc, ghi rõ bối cảnh và phạm vi |
| Yêu cầu đầu ra | Bắt buộc, mô tả báo cáo/số liệu/kết quả cần nộp |
| Người giao | Lấy từ phiên đăng nhập; báo cáo hệ thống không cần người giao cá nhân |
| Người nhận | Một PM/Leader hoặc một dự án; chọn dự án sinh hai task PM/Leader |
| Mức ưu tiên | `low`, `normal`, `high`, `urgent` |
| Bắt đầu/deadline | Bắt đầu lấy giờ máy chủ; người tạo bắt buộc chọn deadline |
| Nguồn yêu cầu | Không bắt buộc; hỗ trợ `meeting`, `phone`, `zalo`, `email`, `document`, `other` |
| Căn cứ | Tham chiếu/URL không bắt buộc; cho phép nhiều file đính kèm |
| Minh chứng | Bắt buộc khi `evidence_required=true` |

Múi giờ nghiệp vụ là `Asia/Ho_Chi_Minh`. File giới hạn 10 MB theo cơ chế upload hiện tại.

### 13.4 Luồng trạng thái và kiểm soát thay đổi

Luồng chính:

```text
Đã giao
  -> Đã tiếp nhận (không bắt buộc trước khi nộp)
  -> Đang thực hiện hoặc Đang vướng
  -> Hoàn thành ngay khi nộp
```

Quá hạn là thuộc tính tính tự động từ `dueAt`; không ghi đè trạng thái nghiệp vụ.

Khi báo vướng, Leader/Support bắt buộc nhập:

- Nguyên nhân vướng mắc.
- Người/đơn vị cần hỗ trợ.
- Phương án xử lý.
- Thời điểm cập nhật tiếp theo.

Deadline không tự dừng khi chuyển `Đang vướng`.

Mọi thao tác tạo, tiếp nhận, bắt đầu, báo vướng, hoàn tất, sửa, gắn file và hủy đều được ghi vào `operational_work_events`. Đổi deadline hoặc hủy bắt buộc có lý do.

### 13.5 Báo cáo ngày và báo cáo tuần tự động

Worker gọi `POST /api/internal/operations/scan` mỗi phút và xử lý theo giờ Việt Nam:

| Mẫu | Thời điểm sinh | Deadline | Ngày áp dụng |
| --- | --- | --- | --- |
| Báo cáo ngày Leader | 16:45 | 23:59 | Thứ Hai đến thứ Sáu, theo từng dự án |
| Báo cáo tuần dự án | 16:45 | 23:59 | Thứ Sáu; một báo cáo chung PM và Leader |

Thứ Bảy/Chủ nhật không sinh báo cáo; danh sách ngày nghỉ không làm thay đổi lịch thứ Hai–thứ Sáu. Khóa duy nhất `(project_id, work_type, recurrence_key)` bảo đảm worker chạy lại không sinh trùng.

Nếu dự án chưa resolve được PM/Leader hợp lệ, worker bỏ qua dự án, tăng `configurationErrors` và ghi log vận hành; không tạo báo cáo một phần.

Draft báo cáo tự tổng hợp từ dữ liệu hệ thống:

- Nhân sự active, nhân sự có dữ liệu đi làm, nhân sự mới.
- Sản lượng confirmed trong kỳ và lũy kế, số ngày có sản lượng, năng suất trung bình.
- Tiến độ kế hoạch/thực tế, WBS quá hạn/tạm dừng và milestone.
- Thiết bị đang có vấn đề.
- Risk/issue mở, Change Request, nghiệm thu và rework.
- Hộp việc quá hạn, đang vướng và đã hoàn thành.

Khi mở form, draft được tính lại từ dữ liệu mới nhất. Khi Leader nộp, hệ thống ghi một `auto_snapshot` bất biến vào phiên bản submission. Dữ liệu nguồn thay đổi sau đó không làm thay đổi báo cáo đã nộp. Giá trị thiếu được trả về `null` và UI hiển thị `Chưa có dữ liệu`, không tự quy đổi thành `0`.

Người nhận bổ sung trước khi hoàn tất:

- Nhận xét/kết quả thực hiện.
- Vướng mắc.
- Hành động xử lý.
- Người chịu trách nhiệm.
- Kế hoạch kỳ tiếp theo.

### 13.6 Nhắc việc

Thông báo trong hệ thống được gửi ngay khi:

- Giao task phát sinh.
- Sinh báo cáo ngày/tuần lúc 16:45.
- Báo vướng.
- Hoàn tất kết quả.
- Đổi deadline hoặc hủy việc.

Các mốc worker kiểm tra:

| Điều kiện | Người nhận thông báo |
| --- | --- |
| Sinh báo cáo lúc 16:45 | Leader (ngày); PM và Leader (tuần) |
| Task phát sinh đến hạn chưa hoàn tất | Người nhận việc |

Mỗi báo cáo chỉ có một thông báo khi sinh; task phát sinh có một thông báo khi giao và một thông báo khi đến hạn. `dedupe_key` theo `work_item_id` và mốc nhắc ngăn tạo trùng.

### 13.7 Database

| Bảng | Chức năng |
| --- | --- |
| `operational_work_templates` | Dữ liệu mẫu cũ được giữ ở mức schema tương thích; hai chính sách báo cáo mới là quy tắc hệ thống cố định |
| `operational_work_items` | Đầu việc phát sinh hoặc báo cáo hệ thống, phạm vi dự án hoặc nội bộ, trạng thái và deadline |
| `operational_work_assignees` | Danh sách một hoặc nhiều người nhận; nguồn phân quyền chính |
| `operational_work_submissions` | Kết quả hoàn tất và snapshot báo cáo tại thời điểm nộp |
| `operational_work_item_attachments` | Liên kết file căn cứ/kết quả/trao đổi với đầu việc và submission |
| `operational_work_events` | Audit timeline bất biến của đầu việc |

Các UUID người giao/người nhận tham chiếu `identity_users`. `project_id` cho phép `NULL` đối với việc nội bộ phòng. Migration `009` xóa dữ liệu Hộp việc chưa đóng theo quyết định nghiệp vụ, bổ sung bảng/index/constraint mới và không chuyển hoặc thay đổi WBS hiện hữu.

Kiểm tra migration:

```sql
SELECT version FROM schema_migrations
WHERE version IN ('005_operational_work_items', '009_rebuild_operational_work_inbox');

SELECT
  to_regclass('operational_work_templates') AS templates,
  to_regclass('operational_work_items') AS items,
  to_regclass('operational_work_submissions') AS submissions,
  to_regclass('operational_work_item_attachments') AS attachments,
  to_regclass('operational_work_events') AS events,
  to_regclass('operational_work_assignees') AS assignees;
```

### 13.8 API và giao diện

Nhóm endpoint mới:

| Chức năng | Endpoint |
| --- | --- |
| Danh sách/tạo | `GET/POST /api/projects/work-items` |
| Chi tiết/sửa | `GET/PUT /api/projects/work-items/:id` |
| Audit | `GET /api/projects/work-items/:id/events` |
| Draft báo cáo | `GET /api/projects/work-items/:id/report-draft` |
| Gắn file | `POST /api/projects/work-items/:id/attachments` |
| Trao đổi | `POST /api/projects/work-items/:id/comments` |
| Action | `POST /api/projects/work-items/:id/acknowledge|start|block|submit|cancel` |
| Chính sách báo cáo | `GET /api/projects/work-item-templates` (chỉ đọc) |
| Worker | `POST /api/internal/operations/scan` |

`GET /api/projects/work-items` hỗ trợ `view`, `projectId`, `status`, `priority`, `q`, `dueFrom`, `dueTo`. Giá trị `projectId=internal` lọc việc nội bộ phòng.

UI có menu `Hộp việc` với ba tab:

```text
Việc của tôi | Đã giao | Tất cả
```

Màn hình có bộ đếm tổng việc, đến hạn hôm nay, quá hạn, đang vướng và hoàn thành. Chi tiết hiển thị yêu cầu, nguồn, một/nhiều người nhận, deadline, file, snapshot báo cáo, kết quả và audit timeline.

Dashboard `Trung tâm điều hành` nhận thêm cảnh báo Hộp việc và mở đúng đầu việc từ notification. Trang tổng quan dự án có panel `Hộp việc dự án` để PM/BLĐ/Admin xem nhanh việc quá hạn, đang vướng và đã hoàn thành.

### 13.9 Quyền file đính kèm

File có `workItemId` được kiểm tra theo chính đầu việc:

- BLĐ/Admin được xem theo quyền toàn cục.
- PM được xem khi phụ trách dự án của đầu việc.
- Người giao và mọi người nhận trong `operational_work_assignees` được xem.
- Leader ngoài đầu việc và Support không được mở file chỉ vì có quyền vận hành dự án.
- File kết quả chỉ người nhận việc được tải lên.

### 13.10 Kiểm thử chấp nhận và hồi quy

Trước khi go-live cần chạy:

```bash
node --check services/project-service/src/operational-work.js
node --check services/project-service/src/server.js
node --check services/identity-service/src/server.js
node --check services/web-admin/src/app.js
node scripts/regression-check.js
```

Các tình huống bắt buộc kiểm tra:

1. PM không tạo được việc nội bộ, giao PM/Support hoặc giao dự án không phụ trách.
2. Leader và Support không tạo được task; BQL chỉ giao đích danh PM/Leader hoặc chọn dự án.
3. Không tiếp nhận/bắt đầu/nộp thay người nhận.
4. Nộp chuyển thẳng sang `completed`; hai người cùng nộp báo cáo tuần thì chỉ giao dịch đầu tiên thành công.
5. Báo cáo tuần không nộp được khi thiếu file; báo cáo ngày và task không bật cờ vẫn nộp được không có file.
6. Giao theo dự án tạo hai task độc lập cùng nhóm và rollback toàn bộ khi thiếu PM hoặc Leader.
7. Báo cáo ngày sinh từ thứ Hai đến thứ Sáu; báo cáo tuần sinh thứ Sáu kể cả ngày nghỉ; chạy lặp không sinh trùng.
8. Báo cáo chỉ thông báo khi sinh; task phát sinh thông báo khi giao và khi đến hạn, không sinh trùng.
9. File Hộp việc không tải được bởi user không tham gia.
10. Tạo/hoàn tất/hủy Hộp việc không thay đổi WBS, sản lượng confirmed hoặc chấm công.

### 13.11 Vận hành và xử lý sự cố

- Worker phải chạy liên tục với chu kỳ một phút và `x-worker-token` đúng cấu hình.
- Theo dõi response `workItems.materialized` và `workItems.reminders` của internal scan để biết số bản ghi tạo/bỏ qua.
- Nếu báo cáo không sinh, kiểm tra lần lượt: trạng thái dự án, tài khoản PM/Leader active, múi giờ máy chủ, mốc 16:45 và unique recurrence key.
- Nếu thông báo không xuất hiện, kiểm tra `notifications.dedupe_key`, trạng thái đầu việc và người nhận active.
- Hai chính sách báo cáo ngày/tuần là quy tắc hệ thống cố định, không chỉnh sửa qua API mẫu.
- Không chỉnh sửa trực tiếp snapshot trong `operational_work_submissions`; đầu việc đã hoàn thành không mở lại hoặc nộp thêm phiên bản.
- Chưa tích hợp email, Teams hoặc Zalo; toàn bộ nhắc việc giai đoạn này nằm trong hệ thống.
- Không có import Excel Hộp việc; yêu cầu từ họp/điện thoại/Zalo/email/văn bản được nhập qua form tạo nhanh và gắn căn cứ.

## 14. Giao Diện Mobile Toàn Hệ Thống

### 14.1 Trạng thái và ranh giới triển khai

Responsive web theo vai trò đã được triển khai trên frontend hiện tại. Phần này:

- Không thêm migration, bảng, cột hoặc dữ liệu cấu hình database.
- Không đổi endpoint, payload hoặc quy tắc phân quyền backend.
- Không tạo ứng dụng native, PWA, offline cache hoặc liên kết công khai.
- Dùng chung route hash hiện hữu, session và API với desktop.
- Quyền backend tiếp tục là nguồn quyết định cuối cùng; registry frontend chỉ quyết định mục và tác vụ nào nên hiển thị.
- Desktop tiếp tục dùng sidebar và giữ các màn cấu hình/import chuyên sâu.

### 14.2 Điều hướng và route

Thanh điều hướng mobile cố định cuối màn hình gồm:

```text
Hôm nay | Hộp việc | Dự án | Tác vụ | Thêm
```

| Mục | Route/chức năng |
| --- | --- |
| Hôm nay | `#/summary`; việc cần xử lý, dự án cần chú ý và Hộp việc |
| Hộp việc | `#/work-items`; giữ các view `mine`, `approval`, `created`, `all` |
| Dự án | `#/qlda` và `#/qlda/:id?tab=...` |
| Tác vụ | Sheet tác vụ nhanh được lọc theo vai trò |
| Thêm | Tài sản, Sổ tay, thông báo, hồ sơ, giao diện, user/nhật ký nếu có quyền |

Deep link hiện hữu tiếp tục dùng được. Ví dụ:

```text
#/work-items/:id?view=all
#/qlda/:id?tab=attendance
#/qlda/:id?tab=production
#/qlda/:id?tab=risk
#/qlda/:id?tab=acceptance
#/assets
```

### 14.3 Ma trận nội dung theo vai trò

Ký hiệu: `X` được hiển thị; thao tác bên trong vẫn phụ thuộc permission backend và phạm vi dự án.

| Nội dung mobile | BLĐ | Admin | PM | Leader | Support |
| --- | :---: | :---: | :---: | :---: | :---: |
| Hôm nay, Hộp việc, Dự án | X | X | X | X | X |
| WBS và Sản lượng | X | X | X | X | X |
| Timeline | X | X | X |  |  |
| RAID và Change Request | X | X | X |  |  |
| Nghiệm thu | X | X | X | X |  |
| Nhân sự, Chấm công, Thiết bị | X | X | X | X | X |
| Chi phí theo phạm vi quyền | X | X | X | X | X |
| Cấu hình dự án | X | X | X |  |  |
| Nhật ký dự án | X | X | X | X | X |
| Quản trị user | X | X |  |  |  |

Tác vụ nhanh được cấu hình như sau:

| Tác vụ | Vai trò hiển thị |
| --- | --- |
| Việc của tôi | Tất cả |
| Giao việc | BLĐ, Admin, PM |
| Nhập sản lượng | Admin, PM, Leader, Support |
| Chấm công | Tất cả; quyền xem/nhập/duyệt do backend kiểm tra |
| Quét QR thiết bị | BLĐ, Admin, PM, Leader |
| Báo rủi ro/issue | BLĐ, Admin, PM |
| Tạo/xử lý nghiệm thu | BLĐ, Admin, PM, Leader |

Trang Hôm nay đổi trọng tâm theo vai trò:

- Leader/Support: Hộp việc, báo cáo định kỳ, chấm công, sản lượng và QR.
- PM: dự án chậm, việc chờ duyệt, công/sản lượng chờ xác nhận, RAID và nghiệm thu.
- BLĐ/Admin: danh mục dự án, cảnh báo leo thang, phê duyệt, chi phí và tài sản.

### 14.4 Các khu vực đã mở trên mobile

| Khu vực | Nội dung và thao tác chính |
| --- | --- |
| Hôm nay | Tổng việc cần xử lý, dự án chú ý, thông báo và link tới Hộp việc |
| Hộp việc | Tìm/lọc, tiếp nhận, bắt đầu, báo vướng, giao Support, nộp, duyệt, trả lại, trao đổi, file và audit |
| Dự án | Danh sách theo phạm vi, tiến độ, deadline, health và cảnh báo |
| Công việc/WBS | Xem kế hoạch; cập nhật trạng thái/phân công theo quyền |
| Nhân sự | Nhân sự tham gia, vai trò, thời gian, hồ sơ và năng suất |
| Chấm công | Công ngày, lệch công, kỳ chờ duyệt; nhập/duyệt theo quyền |
| Sản lượng | Sản lượng ngày/lũy kế, nháp/chờ xác nhận, năng suất và progress |
| Timeline | Milestone, baseline, forecast và WBS chậm; vùng timeline được phép cuộn ngang |
| RAID/CR | Risk, issue, deadline xử lý và Change Request |
| Nghiệm thu | Deliverable, đợt bàn giao, đạt/không đạt, tồn và rework |
| Thiết bị | Tổng quan, tìm, QR, nhận/trả, điều chuyển và báo hỏng |
| Chi phí | KPI, kỳ/phiếu, trạng thái duyệt/trả lại theo quyền |
| Sổ tay | Biểu mẫu, quy trình, quy định và tài liệu theo milestone |

Mobile không đưa lại trường lương dự án hoặc hệ số OT vào Nhân sự/Cấu hình dự án. `project_salary_profiles` vẫn là nguồn duy nhất. Cấu hình profile, xuất bảng lương, dự toán chi tiết và các bảng tài chính lớn tiếp tục ưu tiên desktop.

### 14.5 Hub dự án và lazy-load

Trên mobile, 13 phân hệ dự án được thay bằng bốn nhóm:

| Nhóm | Màn hình |
| --- | --- |
| Tổng quan | Tổng quan |
| Thực hiện | WBS, Sản lượng, Timeline, RAID/CR, Nghiệm thu |
| Nguồn lực | Nhân sự, Chấm công, Thiết bị |
| Khác | Chi phí, Cấu hình, Nhật ký |

Chỉ nhóm/màn được phép mới hiển thị. Chọn nhóm không tự đổi màn đang mở; chọn màn sẽ cập nhật route `?tab=` để reload hoặc thông báo deep link vẫn mở đúng chỗ.

Dữ liệu dự án được tải theo hai lớp:

1. Shell luôn tải `health` và Hộp việc của dự án.
2. Mỗi tab chỉ gọi API cần cho tab đó; kết quả được đánh dấu đã tải trong vòng đời chi tiết dự án.

Ví dụ tab Chấm công chỉ tải WBS nhẹ, nhân sự, công tháng và review công; không tải đồng thời lương, tài sản, RAID, timeline và nghiệm thu. Khi đổi dự án, cache tab được xóa để không dùng lẫn dữ liệu.

### 14.6 Quy tắc UX mobile

- Hộp việc tách danh sách và chi tiết. Chi tiết có nút quay lại danh sách và action bar cố định phía trên thanh điều hướng dưới.
- Bảng dữ liệu dự án được chuyển thành thẻ hai cột hoặc một cột ở màn `<=370px`; nhãn lấy từ header bảng. Timeline là ngoại lệ được cuộn ngang.
- Form/modal nghiệp vụ dùng toàn màn hình, chiều cao `100dvh`, footer hành động cố định và có safe area.
- Form Hộp việc, sản lượng, nhân sự, chấm công, WBS và thiết bị lưu nháp trong `sessionStorage` tối đa 24 giờ.
- Khi bấm Đóng/Hủy form có nháp, hệ thống cảnh báo. Nếu vẫn đóng, dữ liệu được giữ và khôi phục khi mở lại; submit thành công mới xóa nháp.
- Vùng bấm điều hướng tối thiểu 44px; chuỗi dài dùng wrap/ellipsis theo ngữ cảnh.
- Mobile ngang tới `932px` dùng bố cục riêng: đầu dự án được thu gọn, nhóm và mục con nằm cùng hàng.
- Các màn import Excel, chỉnh baseline/Charter, dự toán, xuất bảng lương, quản trị Sổ tay/user chuyên sâu được ẩn trên mobile và vẫn có trên desktop.

### 14.7 QR và nhập thủ công

Luồng QR dùng camera sau nếu trình duyệt hỗ trợ và người dùng cấp quyền. Nếu trang không ở HTTPS, trình duyệt không hỗ trợ, người dùng từ chối camera hoặc QR không đọc được:

- Hệ thống dừng camera và hiển thị thông báo rõ nguyên nhân.
- Luồng tra cứu nhanh chuyển về `Kho tài sản công ty`.
- Ô tìm QR/mã/serial vẫn hiện để nhập thủ công.
- Phiếu chuyển tiếp tục cho phép một trong hai nguồn: quét QR hoặc tìm tối thiểu hai ký tự rồi tích chọn; có thể gộp cả hai và tự loại trùng.

### 14.8 Kiểm thử và triển khai frontend

Các kiểm tra bắt buộc trước mỗi lần phát hành:

```bash
node --check services/web-admin/src/app.js
node scripts/regression-check.js
```

Browser smoke ngày 16/07/2026 đã kiểm tra:

- Viewport `360x800`, `390x844`, `430x932`, `844x390`, tablet `768x1024` và desktop `1440x1000`.
- Các route Hôm nay, danh sách dự án, chi tiết dự án, Hộp việc, Tài sản và Sổ tay không tràn ngang.
- Đủ 12 màn dự án tải đúng panel, không lỗi API; Timeline giữ cuộn ngang có chủ đích.
- Registry hiển thị/tác vụ đã đối chiếu đủ BLĐ, Admin, PM, Leader và Support. Smoke xác thực dùng session đang hoạt động; không tạo user hoặc dữ liệu nghiệp vụ thử.
- Hộp việc mở deep link đúng item, quay lại đúng danh sách và action bar không bị thanh dưới che.
- Đóng/mở lại form khôi phục bản nháp; không submit dữ liệu kiểm thử.
- Camera bị từ chối chuyển về kho và vẫn có tìm kiếm thủ công; không có lỗi runtime.
- Desktop không hiển thị bottom navigation và giữ sidebar/các màn cấu hình hiện hữu.

Frontend được gateway native phục vụ trực tiếp từ `services/web-admin/src`. Quy trình phát hành chỉ gồm:

1. Sao lưu ba file `index.html`, `app.js`, `styles.css`.
2. Chạy syntax/regression và browser smoke local qua gateway `:18080`.
3. Đổi đồng thời cache key CSS/JS trong `index.html`.
4. Kiểm tra HTTPS `https://ql-tkda.cloud`, route mobile/desktop và đối chiếu hash file local/live.

Backup trước nâng cấp mobile:

```text
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/web-admin/pre-mobile-redesign-20260716-201913
```

Bundle đang phát trên web chính dùng cache key `20260716-mobile-operations-r2`. Hash SHA-256 local và HTTPS đã đối chiếu trùng nhau:

| File | SHA-256 |
| --- | --- |
| `index.html` | `db5be1311b4989679749509a25829bb0883270950d7bde6dfade5ae9d4af0bfc` |
| `app.js` | `0e2542984af4e0fa8da1e1bd8dd85939235f4d1359519f04c12ea76214ebe6b5` |
| `styles.css` | `7a8f3e0b9ff991e3c5ad3193121a995ede270d8d90924f028d59d96187241366` |

Lần nâng cấp này chỉ đồng bộ logic/frontend. Không chạy migration, không thay đổi schema/database và không restart PostgreSQL.

## 15. Backup Tự Động Hằng Ngày Lúc 21:00

### 15.1 Phạm vi và lịch chạy

Backup chạy online, không dừng web, lúc `21:00` mỗi ngày theo timezone `Asia/Ho_Chi_Minh`. Một snapshot gồm:

- PostgreSQL ở định dạng custom archive.
- Toàn bộ `uploads`, `exports` và `events` tại data root.
- `metadata.json` mô tả máy chạy, thời gian, số file, dung lượng và kết quả từng bước.
- `manifest.sha256` để kiểm tra toàn vẹn DB dump và toàn bộ file.

Cron được quản lý bằng `scripts/install-backup-cron.sh`. Installer kiểm tra timezone máy chủ, xóa lịch DB-only cũ của đúng dự án và bảo toàn các cron không liên quan. Lịch chính thức:

```cron
0 21 * * * cd /home/tkdahcm/QLDA/QL_DA_Ubuntu_Deploy_20260701_102500 && QLDA_DATA_ROOT=/home/tkdahcm/NAS_Data/QLDA_TKDA BACKUP_QUIET=1 /usr/bin/bash scripts/backup-daily.sh
```

Cron không chạy bù nếu máy chủ tắt đúng thời điểm `21:00`. RPO vận hành tối đa là 24 giờ.

### 15.2 Cấu trúc lưu trữ và bảo mật

```text
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/
  daily/
    LATEST
    status/
      last-success.json
      last-failure.json
    YYYYMMDD_HHMMSS/
      database.dump
      files/uploads/
      files/exports/
      files/events/
      metadata.json
      manifest.sha256
  postgres/
    latest.dump
    pre-*.dump
```

Script dùng `umask 077`, đọc credential từ `.env.server` và không ghi mật khẩu vào cron, log, metadata, manifest hoặc tên file. Khóa `flock` nằm tại `.native/backup-daily.lock` trên ổ local để chặn hai tiến trình chạy đồng thời; không đặt lock trên NFS. Script kiểm tra lại mode vật lý và ghi kết quả vào `metadata.json`, không mặc định coi `chmod` trả mã thành công là NAS đã áp dụng quyền.

Snapshot được tạo dưới tên `.incomplete-YYYYMMDD_HHMMSS`. Chỉ sau khi `pg_restore --list` và hai lượt `sha256sum --check` đạt, thư mục mới được đổi tên nguyên tử, cập nhật `LATEST` và đồng bộ `backups/postgres/latest.dump` để tương thích script restore DB hiện hữu.

Log chính nằm tại `logs/backup-daily.log`, xoay khi đạt 10 MB và giữ tổng cộng 5 file log. Trạng thái có bản local tại `.native/backup-status` để vẫn ghi được lỗi khi NAS mất mount, đồng thời có bản trên NAS tại `backups/daily/status` khi NAS truy cập được.

### 15.3 Kiểm tra NAS và retention

Trước khi ghi dữ liệu, script bắt buộc xác nhận data root là mount `nfs`, `nfs4` hoặc `cifs`, có quyền ghi và còn tối thiểu giá trị lớn hơn giữa `10 GiB` và hai lần dung lượng nguồn. Điều này ngăn backup vô tình rơi xuống thư mục local khi NAS mất kết nối.

- Bình thường giữ 7 snapshot thành công gần nhất.
- Khi thiếu dung lượng, chỉ được xóa bản cũ cho đến khi còn 5 snapshot; nếu vẫn thiếu thì backup dừng và giữ nguyên 5 bản.
- Retention thông thường chỉ chạy sau khi snapshot mới đã xác thực và công bố thành công.
- `.incomplete-*` quá 24 giờ được dọn riêng.
- Khi đã có đủ 7 snapshot đầy đủ, các dump lịch cũ tên `tkda_*.dump` được xóa.
- Backup thủ công/trước deploy tên `pre-*` không bị quy trình daily tự xóa.
- `rsync --link-dest` được dùng nếu NAS hỗ trợ hardlink; nếu không, script tự chuyển sang sao chép đầy đủ.

### 15.4 Lệnh vận hành

```bash
cd /home/tkdahcm/QLDA/QL_DA_Ubuntu_Deploy_20260701_102500

# Chạy một snapshot đầy đủ ngay lập tức
bash scripts/backup-daily.sh

# Trả lỗi nếu chưa có snapshot hoặc lần thành công cuối quá 26 giờ
bash scripts/backup-daily.sh --status

# Kiểm tra archive DB và toàn bộ checksum, không restore
bash scripts/backup-daily.sh --verify latest
bash scripts/backup-daily.sh --verify YYYYMMDD_HHMMSS

# Backup riêng DB trước deploy hoặc bảo trì
bash scripts/backup-postgres.sh

# Cài lại cron một cách idempotent
bash scripts/install-backup-cron.sh
```

Khi `--status` lỗi, kiểm tra theo thứ tự: mount NAS, `logs/backup-daily.log`, `.native/backup-status/last-failure.json`, dung lượng NAS, `.env.server`, kết nối PostgreSQL, rồi chạy lại thủ công. Không đổi tên `.incomplete-*` thành snapshot chính thức bằng tay.

### 15.5 Runbook khôi phục production

Khôi phục là thao tác có downtime và phải chọn đúng snapshot. Các bước chuẩn cho mô hình native hiện tại:

1. Chạy `backup-daily.sh --verify <snapshot>`; không tiếp tục nếu archive hoặc checksum lỗi.
2. Chạy `backup-postgres.sh` để tạo safety dump `pre-*` của DB hiện tại.
3. Thông báo downtime và chạy `bash stop-native.sh` để ngăn phát sinh ghi mới.
4. Chỉ khởi động PostgreSQL local để restore, không khởi động gateway/API:

```bash
export LD_LIBRARY_PATH="$PWD/.native/pg-root/usr/lib/x86_64-linux-gnu:${LD_LIBRARY_PATH:-}"
.native/pg-root/usr/lib/postgresql/16/bin/pg_ctl \
  -D .native/pgdata \
  -l /home/tkdahcm/NAS_Data/QLDA_TKDA/logs/postgres.log start
```

5. Restore database và ba vùng file từ snapshot đã chọn:

```bash
SNAPSHOT=/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/daily/YYYYMMDD_HHMMSS
bash scripts/restore-postgres.sh "$SNAPSHOT/database.dump"
rsync -a --delete "$SNAPSHOT/files/uploads/" /home/tkdahcm/NAS_Data/QLDA_TKDA/uploads/
rsync -a --delete "$SNAPSHOT/files/exports/" /home/tkdahcm/NAS_Data/QLDA_TKDA/exports/
rsync -a --delete "$SNAPSHOT/files/events/" /home/tkdahcm/NAS_Data/QLDA_TKDA/events/
```

6. Dừng PostgreSQL tạm bằng `.native/pg-root/usr/lib/postgresql/16/bin/pg_ctl -D .native/pgdata stop`, chạy `bash start-native.sh`, rồi smoke test đăng nhập, danh sách dự án, tải file đính kèm, xuất báo cáo và health endpoint.
7. Nếu smoke test không đạt, dừng service và dùng safety dump `pre-*` để quay lại DB trước restore; file cần quay lại bằng snapshot phù hợp đã xác minh.

Không chạy `rsync --delete` khi biến `SNAPSHOT` chưa được kiểm tra bằng `realpath` và `--verify`. Nếu môi trường chuyển DB live khỏi `.native/pgdata`, phải xác định lại `PGDATA` trong `start-native.sh` trước bước 4.

### 15.6 Kết quả kiểm thử ngày 16/07/2026

- `bash -n` đạt cho `backup-daily.sh`, `backup-postgres.sh`, `install-backup-cron.sh` và `restore-postgres.sh`.
- Self-test retention đạt luồng `10 -> 7 -> 5`.
- Snapshot đầy đủ đầu tiên `20260716_223824` được tạo online; `pg_restore --list`, manifest và `--verify latest` đều đạt.
- NAS hiện tại không hỗ trợ hardlink qua mount đang dùng; fallback sao chép đầy đủ đã hoạt động đúng.
- NAS hiện tại cũng cưỡng bức mode `755` dù `chmod` trả thành công. Script ghi cảnh báo `nas-forced-permissions`; yêu cầu chỉ user vận hành đọc snapshot cần được hoàn tất bằng ACL phía Synology hoặc lớp mã hóa riêng.
- `--status` trả `healthy` sau snapshot.
- Restore drill vào database tạm đạt 49 bảng, 5 dự án và 5 Hộp việc; database thử đã được xóa sau đối chiếu.
- Restore file vào thư mục tạm đạt 32/32 file, nội dung khớp hoàn toàn; thư mục thử đã được xóa.
- Lock test trả mã `75` cho tiến trình thứ hai. Mô phỏng mất mount, thiếu credential, archive hỏng và thiếu dung lượng đều trả lỗi; trường hợp thiếu dung lượng giữ nguyên 5 snapshot.
- Cron đã chạy thử bằng đúng command chế độ `BACKUP_QUIET=1`; snapshot cuối của lượt nghiệm thu là `20260716_224641` và `--status` trả `healthy`.
- Việc triển khai backup không thay đổi API, migration hoặc cấu trúc database.

### 15.7 Giới hạn còn lại

DB live nằm local nhưng dữ liệu file gốc và các snapshot đều đang nằm trên cùng NAS. Phương án bảo vệ được lỗi DB local, xóa nhầm và nhu cầu quay lui theo ngày, nhưng không bảo vệ sự cố mất toàn bộ NAS. NAS hiện không tôn trọng POSIX mode nên quyền đọc phải được khóa bằng ACL tại Synology; cho đến khi hoàn tất, không xem snapshot là đã đạt yêu cầu cô lập theo user. Khi có hạ tầng phù hợp, cần bổ sung bản sao thứ hai sang thiết bị/object storage độc lập và diễn tập disaster recovery định kỳ.

### 15.8 Quản trị backup trên UI

Route `#/settings` bổ sung mục `Cấu hình hệ thống > Sao lưu dữ liệu`, chỉ hiển thị cho Admin dự án và Ban lãnh đạo phòng. Đây là cấu hình cấp hệ thống, không đặt trong tab Cấu hình của từng dự án.

Màn hình hiển thị:

- Trạng thái `healthy`, `stale`, `failed` hoặc chưa có snapshot; lần thành công cuối và tuổi snapshot.
- Snapshot mới nhất, tổng số bản đang giữ, dung lượng NAS còn lại, kiểu `hardlink` hoặc sao chép đầy đủ.
- Lịch cron `21:00`, timezone `Asia/Ho_Chi_Minh`, retention 7/5 và phạm vi DB/uploads/exports/events.
- Tối đa 7 snapshot gần nhất với dung lượng, checksum, kiểu lưu và nút kiểm tra riêng từng bản.
- Cảnh báo ACL khi metadata trả `nas-forced-permissions`; UI không che giấu giới hạn mode `755` của NAS hiện tại.

Các thao tác:

- `Làm mới` chỉ đọc status/metadata, không chạy backup.
- `Kiểm tra` gọi `backup-daily.sh --verify`; backend chỉ nhận `latest` hoặc mã `YYYYMMDD_HHMMSS`, không nhận đường dẫn tùy ý.
- `Chạy ngay` yêu cầu xác nhận và lý do, ghi audit `system_backup`, chạy nền và tự cập nhật trạng thái. Lock/validation/retention vẫn do script gốc quyết định.

API tương ứng là `GET/POST /api/projects/system/backup` và `POST /api/projects/system/backup/verify`. Không thêm bảng/cột, không migration và không lưu secret hoặc cấu hình cron trong database. Runtime không có script sẽ chỉ cho xem trạng thái và khóa nút thao tác.

Trạng thái `Đang bật` được đối chiếu trực tiếp với user crontab có dòng `0 21 * * * ... scripts/backup-daily.sh`, không phải cờ tĩnh trên frontend.

Backup an toàn trước thay đổi:

```text
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/web-admin/pre-backup-settings-20260716-225441
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/postgres/pre-backup-settings-20260716_225505.dump
```

Kết quả triển khai ngày 16/07/2026:

- API live trả `healthy`, cron đang bật, retention 7/5 và cảnh báo `nas-forced-permissions`; PM gọi trực tiếp bị từ chối `403`.
- Verify `latest` qua API đạt; đầu vào đường dẫn `../../etc/passwd` bị từ chối `400` trước khi gọi script.
- Nút `Chạy ngay` qua API tạo thành công snapshot `20260716_230715`; audit có bản ghi `run` và `verify` cho `system_backup`.
- Browser smoke `1440x1000` và `390x844` xác nhận route `#/settings`, không tràn ngang, không có lỗi runtime và cảnh báo ACL hiển thị đúng.
- Web chính dùng cache key `20260716-backup-settings-r1`; hash local và HTTPS trùng nhau:

| File | SHA-256 |
| --- | --- |
| `index.html` | `780259e4316d5ef0f2ab116892a024c5cfe446427a46e739a4f8cc8b2ef22535` |
| `app.js` | `cc1cbba820c42935ed82c86dd76e534459b40d48e084f954adc83d24ab8dcc7e` |
| `styles.css` | `75ce2c72e7fe6a07285186c7340a88ab81257666ec4dc1410fa24a0effb2a2ad` |

## 16. Rà Soát Hợp Đồng Form Và API

Ngày 16/07/2026 đã rà soát lại các cửa sổ tạo/sửa chính sau khi phát hiện form `Thêm công việc` gửi `workContent` rỗng trong khi API vẫn bắt buộc trường này.

### 16.1 Kết quả xử lý

- Form WBS giữ giao diện gọn hiện tại. Khi tạo mới, `workContent` được suy ra từ `Loại công việc` nếu giá trị nội bộ chưa có; API cũng chuẩn hóa cùng quy tắc để tương thích với frontend, import và client cũ.
- Khi sửa WBS cũ, `workContent` hiện hữu vẫn được bảo toàn; chỉ dùng fallback khi trường này thực sự trống.
- Form Chấm công ngày đã chuyển sang luồng rà soát API/Excel nhưng còn nhánh JavaScript cũ truy cập các control nhập tay đã bị gỡ. Nhánh cũ được loại bỏ; chưa dán Excel sẽ hiển thị thông báo nghiệp vụ và không còn phát sinh `TypeError`.
- Các validator Dự án, WBS, Nhân sự, Chấm công, Tài sản, Thiết bị ngoài và User không còn trả tên trường kỹ thuật kiểu `workContent`, `assignee` hoặc `assetCode`; lỗi bắt buộc được trả bằng nhãn tiếng Việt của màn hình.
- Không thay đổi bảng, cột, migration hoặc dữ liệu nghiệp vụ hiện hữu.

### 16.2 Phạm vi kiểm tra cửa sổ

Browser smoke dùng ma trận hợp đồng form trong `scripts/browser-form-smoke.js` để xác nhận form tồn tại, mở được và mọi control bắt buộc đều có thể nhập.

| Thiết bị | Cửa sổ đã mở và kiểm tra |
| --- | --- |
| Desktop `1440x1000` | Dự án, Công việc/WBS, User, Nhân sự, Chấm công, Tài sản, Thiết bị thuê/mượn, Hộp việc và biên tập Sổ tay |
| Mobile `390x844` | Dự án, Công việc/WBS, Nhân sự, Chấm công, Tài sản, Thiết bị thuê/mượn và Hộp việc |

Quản trị User chuyên sâu và biên tập tài liệu Sổ tay tiếp tục ưu tiên desktop theo phạm vi mobile đã chốt; route xem User/Sổ tay vẫn được kiểm tra tải trên mobile. Các route `Tổng quan`, `Dự án`, `Hộp việc`, `Thiết bị`, `User`, `Sổ tay` và `Cấu hình hệ thống` không có lỗi console; mobile không tràn ngang.

### 16.3 Chống tái phát

- `scripts/regression-check.js` khóa quy tắc fallback WBS, xác nhận form Chấm công không còn gọi control đã xóa và cấm validator trả mẫu `Thiếu trường ${field}`.
- `scripts/browser-form-smoke.js --strict` kiểm tra cả route và popup bằng session test được truyền qua biến môi trường; script không chứa tài khoản, mật khẩu hoặc token.
- Cache frontend được đổi sang `20260716-form-contract-r3` để web chính không giữ bundle cũ; `r3` đưa popup lên lớp cao hơn và ẩn thanh điều hướng dưới trong suốt thời gian popup mobile đang mở.

Backup an toàn trước thay đổi:

```text
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/web-admin/pre-form-contract-audit-20260716_231915
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/postgres/pre-form-contract-audit-20260716_231916.dump
```

### 16.4 Kết quả triển khai ngày 16/07/2026

- Regression và kiểm tra cú pháp JavaScript đạt. API live tạo WBS không truyền `workContent` trả `201`, tự chuẩn hóa nội dung từ `workType`; bản ghi smoke được xóa bằng API và không để lại dữ liệu thử.
- API live trả đúng thông báo tiếng Việt cho payload thiếu của Dự án, WBS, Nhân sự, Chấm công, Tài sản và User; không còn lộ tên field kỹ thuật cho các nhóm này.
- Browser smoke trên web chính đạt 9/9 popup desktop và 7/7 popup mobile. Không có lỗi runtime, route tràn ngang, control bắt buộc bị ẩn hoặc thanh điều hướng dưới che popup.
- Đã kiểm tra ảnh thực tế popup `Thêm công việc` ở `390x844`: popup chiếm trọn màn hình và thanh điều hướng mobile được ẩn cho đến khi đóng popup.
- Hash mã nguồn và nội dung phục vụ qua `https://ql-tkda.cloud` trùng nhau:

| File | SHA-256 |
| --- | --- |
| `index.html` | `0c05651f5c796a1db554814c72e10b90bb40adcb85e4b0c3f8306d42e43f487c` |
| `app.js` | `2b6657e819d8f44b02e63d9a4590c19da9f544a9bc93d579b8fb8174b1d75638` |
| `styles.css` | `54c5d5930b5ae97a759e20c0b60728cb6dc2de59d38a9108e3fcf576d9475719` |

## 17. Đồng Bộ Chi Phí Thuê Thiết Bị Vào Chi Phí Đã Dùng

Ngày 17/07/2026 đã rà soát trường hợp thiết bị thuê/mượn có chi phí phát sinh nhưng mục `Dự toán > Đã chi` vẫn bằng `0`.

### 17.1 Nguyên nhân và quy tắc xử lý

- Backend đã sinh đúng bản ghi `source=external_equipment`, nhưng trạng thái ban đầu là `pending`; frontend trước đây chỉ cộng thiết bị có trạng thái đúng bằng `approved`.
- Dòng thiết bị chưa duyệt chưa có `estimateRowId`, vì vậy phép cộng theo từng mục dự toán cũng bỏ qua toàn bộ số tiền này.
- Từ bản nâng cấp này, chi phí thuê thiết bị được ghi nhận vào chi phí dự án đã dùng ngay khi có `accruedCost > 0`, tính từ `billingStartDate` theo số lượng, số ngày và đơn giá. Trạng thái `Chờ duyệt` vẫn được giữ để đối soát cuối kỳ, không bị hiểu nhầm là đã Admin duyệt.
- Hệ thống tự phân bổ chi phí thuê vào dòng dự toán thuê/mua thiết bị. Với dự toán legacy dùng ID `legacy-rent_purchase`; với dự toán nhập chi tiết, hệ thống nhận diện nội dung có `thiết bị`, `máy móc` hoặc `thuê + mua`.
- Giá trị `amount=0` được giữ đúng là `0`, không fallback sai sang `quantity * unitPrice`; thiết bị chưa tới ngày tính tiền không làm tăng chi phí.

### 17.2 Duyệt và tính toàn vẹn dữ liệu

- Bổ sung `POST /api/projects/{id}/costs/equipment/{recordId}/approve` cho bản ghi dẫn xuất thiết bị thuê/mượn.
- Chỉ Admin dự án/BLĐ được duyệt trong ngày `01-05` của tháng kế tiếp. API bắt buộc lý do và mục dự toán cho từng dòng, đồng thời lưu người duyệt, thời gian, giải trình và số còn lại sau duyệt.
- Khi backend tính lại chi phí hằng ngày, metadata phân bổ/dữ liệu duyệt được bảo toàn trong khi số ngày, số lượng, đơn giá và thành tiền vẫn lấy lại từ thiết bị nguồn.
- Cost-store không được phép giả mạo hoặc xóa rời rạc bản ghi `external_equipment`; muốn thay đổi số tiền phải cập nhật ngày, số lượng, đơn giá hoặc trạng thái của thiết bị nguồn.
- Health engine tính chi phí thuê đã phát sinh vào tổng chi phí thực tế để cảnh báo vượt dự toán kịp thời, không chờ đến kỳ duyệt.
- Không có migration hoặc thay đổi cấu trúc database.

### 17.3 Đối chiếu dữ liệu triển khai

- Dự án đang có một lô thuê với `6` thiết bị, đơn giá `18.000đ/ngày`, `2` ngày tính tiền; backend và UI cùng trả `216.000đ`.
- Smoke test xác nhận `Thuê Thiết Bị = 216.000đ`, `Dự toán > Đã chi = 216.000đ`, trạng thái `Đã phát sinh · Chờ duyệt`.
- Thử duyệt ngày 17/07/2026 trả đúng `409` và thông báo kỳ tháng 07 chỉ được duyệt từ `01/08/2026` đến `05/08/2026`; trạng thái nguồn vẫn là `pending`, không phát sinh thay đổi thử nghiệm.
- Session PM gọi action duyệt bị từ chối đúng `403`; chỉ Admin/BLĐ được đi tiếp tới kiểm tra cửa sổ duyệt.
- Ảnh smoke phát hiện tiêu đề trong khung chi tiết còn giữ dự án mở trước đó dù route và dữ liệu chi phí đã chuyển dự án. `openProjectDetail` nay render lại header ngay sau khi cập nhật `selectedProjectId`; kiểm thử bắt buộc hai tiêu đề dự án phải trùng nhau.
- Cột tiền `Thành tiền`, `Đã chi`, `Còn lại` và tổng cuối bảng được giữ trên một dòng để tránh tách đơn vị tiền khi hiển thị desktop.
- Cache frontend: `20260717-equipment-cost-r3`.
- Hash local và nội dung phục vụ qua `https://ql-tkda.cloud` trùng nhau:

| File | SHA-256 |
| --- | --- |
| `index.html` | `1b5e2eba82ec5c37f1c86df15c35b09665ef28b508a33f83fff298eb6c9e2fe3` |
| `app.js` | `3073ecd8df9aab22ae60287e4d2b89f1faa1095223a195639f406a58b88e004c` |
| `styles.css` | `0aa3e93c3d0fdcc105a7da9d3d5d3b98cbf434d870b2dc7277f9cf07c501c528` |

Backup an toàn trước thay đổi:

```text
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/web-admin/pre-equipment-cost-spent-20260717_010709
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/postgres/pre-20260717_010709.dump
```

### 17.4 Hiển thị số tiền dự toán còn lại

Ngày 17/07/2026, thẻ `Tổng dự toán` tại phần tổng hợp Chi phí được đổi thành `Số tiền còn lại (dự kiến)`.

- Công thức dùng chung với tổng cuối bảng Dự toán: `Tổng dự toán toàn dự án - Chi phí đã ghi nhận`.
- Nếu dòng nhóm La Mã hoặc số nguyên như `I`, `2`, `3` có thành tiền, hệ thống dùng số tổng của nhóm và không cộng trùng các dòng con `1.1`, `2.1`. Nếu dòng nhóm bằng `0`, hệ thống cộng các dòng con; quy tắc này được dùng đồng thời tại UI, health engine và audit cost-store.
- Chi phí đã ghi nhận gồm chi phí ở trạng thái cuối theo luồng duyệt và chi phí thiết bị thuê đã phát sinh; vì vậy thẻ phản ánh cùng số liệu với cột `Đã chi` thay vì tự tính theo nguồn khác.
- Thẻ Lương và `Tổng chi phí dự án đã dùng` không cộng kỳ lương chưa duyệt. Tổng đã dùng và số còn lại cùng lấy một nguồn chi phí đã ghi nhận, bảo đảm tổng hai thẻ bằng tổng dự toán.
- Thẻ được tính trên toàn dự án, không thay đổi theo bộ lọc tháng. Bốn thẻ Lương, Thuê thiết bị, Công tác phí và Thanh toán vẫn hiển thị theo tháng đang chọn.
- Giá trị được cập nhật ngay sau khi xác nhận nhập dự toán. Nếu kết quả âm, hệ thống giữ số âm và hiển thị màu cảnh báo để nhận biết dự án đã vượt dự toán.
- Không thay đổi API, database hoặc dữ liệu dự toán hiện hữu.
- Regression kiểm tra trường hợp còn `75.000.000đ`, vượt `-25.000.000đ`, dòng nhóm bằng `0`, dòng nhóm đã có tổng và nhiều nhóm trộn lẫn; smoke script kiểm tra card phải bằng `Tổng dự toán - Đã chi` và khớp tổng cuối bảng.
- Đối chiếu 20 dòng dự toán hiện hữu: phép cộng phẳng cũ là `113.098.738đ` do cộng cả subtotal và dòng con; tổng đúng theo cây STT là `56.549.369đ`.
- Backup DB trước triển khai: `/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/postgres/pre-20260717_132839.dump`.
- `project-service` đã khởi động bằng runner native chuẩn; health trực tiếp, qua gateway và qua `ql-tkda.cloud` đều trả `200`, database `ok`.
- Web chính phát cache key kết hợp `20260717-cost-remaining-control-room-v4-4-wbs-r1-estimate-level-r1`; hash local và nội dung HTTPS trùng nhau: `index.html` = `455349e4f918edb19b020c7fe3b8ee1561ac8c5c76c6a92cef81b58e10e6d9ab`, `app.js` = `b5b52d3870aa135a99ea175eef6cbe73ca0af8cf732e75677d7b470cf72bf58c`, `styles.css` = `4689de48f2536c998f6ae0a468576a2caec6b4ebebf4e39f1f2268e1a6222d79`, backend `server.js` = `30d2badc8b5b1a9ee95cda799f1072e3b27f46866e087d84000d42ee4433e89b`.

### 17.5 Tự phân cấp dòng dự toán khi dán Excel

- Nguyên nhân cũ: parser chỉ đánh dấu STT La Mã như `I` là dòng nhóm; các số nguyên `2`, `3`, `4` bị xếp cùng cấp với `2.1`, `3.1`, `4.1`.
- Quy tắc mới: STT La Mã hoặc số nguyên không có dấu chấm là `Nhóm`; STT có một dấu chấm là `Chi tiết cấp 2`; nhiều dấu chấm được giữ đúng cấp sâu hơn.
- Màn xem trước hiển thị nhãn cấp ngay dưới STT, tô nền dòng nhóm và cập nhật phân cấp tức thời khi người dùng sửa STT.
- Bảng Dự toán chính tô nền dòng nhóm, in đậm và thụt lề dòng chi tiết theo cấp. Dữ liệu đã lưu được chuẩn hóa lại khi đọc nên không cần dán Excel hoặc cập nhật database lần nữa.
- Đối chiếu dữ liệu hiện hữu đạt `4` nhóm (`I`, `2`, `3`, `4`) và `16` dòng chi tiết; tổng dự toán tiếp tục đúng `56.549.369đ`.
- Regression khóa bốn trường hợp `I`, `2`, `2.1`, `2.1.1`, kiểm việc phân loại lại dữ liệu cũ và CSS thụt lề/xem trước.

## 18. Cải Thiện Tổng Thể Logic Và Trải Nghiệm QLDA

Ngày 17/07/2026 hệ thống được chuẩn hóa lại theo nguyên tắc: backend quyết định quyền và hành động hợp lệ; frontend tập trung trình bày rõ việc cần làm tiếp theo. Đợt này không migration và không thay đổi cấu trúc database.

### 18.1 Danh mục giao diện và Việt hóa

- Bổ sung `services/web-admin/src/ui-catalog.js` làm danh mục dùng chung cho thuật ngữ, trạng thái và hành động. Các thuật ngữ chuẩn gồm `Cấu trúc công việc (WBS)`, `Yêu cầu thay đổi (CR)`, `Sổ RAID`, `Kế hoạch gốc (Baseline)`, `Hồ sơ khởi tạo dự án`, `Hạng mục bàn giao`, `Bảng theo dõi công` và `Tài khoản`.
- Không đưa enum hoặc field kỹ thuật chưa nhận diện ra giao diện. Giá trị chưa có trong danh mục hiển thị `Chưa xác định` và ghi cảnh báo console để đội phát triển bổ sung mapping.
- Màn đăng nhập, điều hướng, Hộp việc, quản trị tài khoản, CR, bàn giao/nghiệm thu và bảng công được Việt hóa; ngày giờ dùng định dạng Việt Nam, giờ 24 giờ và múi giờ `Asia/Ho_Chi_Minh`.
- Trang `#/summary` giữ nguyên deep link nhưng tên hiển thị đổi thành `Hôm nay`.

### 18.2 Quyền và chuyển trạng thái

- API WBS trả `allowedActions` cho từng dòng. UI chỉ dựng nút có trong danh sách này, không tự suy diễn từ role hoặc trạng thái.
- Bổ sung `POST /api/projects/{projectId}/tasks/{taskId}/transition` với action `start`, `pause`, `resume`, `complete`, `reopen`, `cancel`. Tạm dừng, mở lại và hủy bắt buộc có lý do; API sửa thông tin cũ từ chối đổi trạng thái trực tiếp.
- Support chỉ được chuyển trạng thái WBS được giao cho chính mình, không được sửa người nhận, deadline, tỉ trọng, Baseline, mở lại hoặc hủy. PM/Leader thao tác trong dự án phụ trách; BLĐ/Admin được can thiệp và mọi action đều ghi audit.
- Hộp việc cũng trả `allowedActions`; người nhận, người giao và người duyệt chỉ thấy đúng action tại trạng thái hiện tại.

### 18.3 Hôm nay và cấu trúc dự án

- `GET /api/projects/operations/today` bổ sung `roleKey`, hàng đợi `overdue`, `dueToday`, `blocked`, `awaitingApproval`, `attention` và `primaryAction`. Có thể lọc đồng thời theo `category` và `queue` mà vẫn giữ tổng hợp toàn cục.
- Thứ tự ưu tiên thay đổi theo vai trò: Leader/Support ưu tiên việc, sản lượng, công và thiết bị; PM ưu tiên việc chờ duyệt, tiến độ, RAID/CR và nghiệm thu; BLĐ/Admin ưu tiên chi phí, phê duyệt, tài sản và cảnh báo leo thang.
- Chi tiết dự án dùng bốn nhóm `Tổng quan`, `Thực hiện`, `Nguồn lực`, `Quản trị` trên cả desktop và mobile. Tham số `?tab=` cũ được giữ nguyên để không hỏng thông báo/deep link.
- Trang Tài khoản mở mặc định ở danh sách; ma trận quyền chuyển sang tab `Quyền theo vai trò`. Danh sách không còn lặp thông tin lương HCNS.

### 18.4 Bảng, nút, popup và responsive

- Cụm thao tác trong bảng được thu về một hành động chính và nút `⋯`. Menu được render bằng lớp `position: fixed` ở cấp `body`, tự mở lên/xuống theo khoảng trống, đóng bằng Escape/bấm ngoài và trả focus về nút mở.
- Cột thao tác Tài khoản được giảm từ `226px` xuống `118px`, dính bên phải vùng bảng. Toàn bộ view có `min-width: 0`, cuộn nằm trong bảng, không làm rộng tài liệu.
- Vùng bấm tối thiểu `40px` trên desktop và `44px` trên mobile. Mobile tiếp tục chuyển bảng nghiệp vụ sang thẻ; Timeline và bảng tài chính chi tiết mới cuộn ngang có chủ đích.
- Popup dùng header/footer cố định, thân cuộn và focus trap. Nội dung form chưa gửi được lưu tạm trong session trên cả desktop/mobile, cảnh báo khi đóng và tự khôi phục khi mở lại.

### 18.5 Hiệu năng và tương thích

- Không tải danh sách tài khoản hoặc danh bạ lúc đăng nhập. Danh sách tài khoản chỉ tải tại `#/users`; danh bạ chỉ tải khi mở form cần chọn người.
- GET dùng cache ngắn và chống request trùng; request tab dự án cũ bị hủy bằng `AbortController` khi người dùng chuyển tab/dự án.
- Dữ liệu dự án tiếp tục lazy-load theo tab. Lần mở tab Chấm công gồm WBS, nhân sự, công tháng, công lũy kế và trạng thái PM duyệt từng ngày; không tải chi phí, tài sản, RAID hoặc nghiệm thu không liên quan.
- Route, database, dữ liệu hiện hữu, file, backup và phép tính tiến độ từ sản lượng confirmed được giữ tương thích.

### 18.6 Kiểm thử và triển khai

- `scripts/regression-check.js` khóa state machine WBS, quyền Support, `allowedActions`, hàng đợi Hôm nay, danh mục Việt hóa, menu nổi, kích thước vùng bấm và việc không tải tài khoản lúc khởi động.
- `scripts/browser-form-smoke.js` kiểm tra `360x800`, `390x844`, `430x932`, landscape, tablet, `1366x768` và `1440x1000`; tự phát hiện tràn tài liệu, nút giao nhau, vùng bấm nhỏ và thuật ngữ tiếng Anh bị cấm.
- `scripts/browser-role-smoke.js` kiểm đủ năm vai trò BLĐ, Admin, PM, Leader và Support trên desktop/mobile; kiểm route Hôm nay, Dự án, Hộp việc, Tài sản và không hiển thị thao tác xóa dự án ngoài phạm vi Admin/BLĐ.
- OpenAPI được nâng lên `0.4.0`, bổ sung contract transition WBS, `allowedActions` và queue Hôm nay.
- Backup an toàn trước thay đổi:

```text
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/source/pre-ux-total-20260717_091409
/home/tkdahcm/NAS_Data/QLDA_TKDA/backups/postgres/pre-20260717_091409.dump
```

Kết quả nghiệm thu ngày 17/07/2026:

- `node scripts/regression-check.js`: đạt.
- Kiểm cú pháp Node.js, toàn bộ shell script backup và parse hai tài liệu OpenAPI YAML: đạt.
- Playwright local: đạt 7 viewport, 13 route, 9 popup desktop và 7 popup mobile; không tràn ngang, không chồng nút, không còn thuật ngữ tiếng Anh bị cấm. Vùng bấm nhỏ nhất là `40px` trên desktop và `44px` trên mobile/tablet.
- Playwright 5 vai trò: đạt 10 tổ hợp vai trò/viewport và 40 lượt route; trang Hôm nay dùng tối đa 4 API, Hộp việc 1 API, Tài sản 5 API.
- Smoke test trực tiếp `https://ql-tkda.cloud`: đạt tại `360x800`, `390x844`, `430x932`, `844x390` và tablet; 7 popup mobile mở đúng, không bị thanh điều hướng che.
- Bundle web chính dùng cache key `20260717-ux-total-r2`; SHA-256 của `index.html`, `app.js`, `styles.css` và `ui-catalog.js` trên web chính trùng source triển khai.

Checksum bàn giao:

| Tệp | SHA-256 |
| --- | --- |
| `services/web-admin/src/index.html` | `bd9b541e0ca549b8a386685a6bc27c980038e2fbf6af4026281dc139b357526a` |
| `services/web-admin/src/app.js` | `ffe6d208bdcaf9e4038da91f7f34bc345716f0e203cd77a122cbfcc3d4de4a69` |
| `services/web-admin/src/styles.css` | `c6cdae852413700beca68334e25fc4acb43de1d275e78e7c32a49914def444b5` |
| `services/web-admin/src/ui-catalog.js` | `e86ac7465cc3d6670bbde164f9bf9089864361f448ce5e7ff0685ffff9e8d11c` |
| `services/project-service/src/server.js` | `fb4b0c1b28ab8e8ea284defc41414d1bb5817b51a915670d04dac642136ef099` |
| `services/project-service/src/operational-work.js` | `2533d4f355cb5623e67824663271351e2743b8c8d3cdb28498acc325cf4fb0e2` |
| `docs/api-contracts/project-service.openapi.yaml` | `c0eb17e7615e5a5148b64ef16d1fdb903571aeb8575a952df8a92b917d14de46` |

# Hướng Dẫn Sử Dụng Chi Tiết Các Tab Trong Dự Án

| Thuộc tính | Nội dung |
| --- | --- |
| Phiên bản | 1.0 |
| Ngày cập nhật | 17/07/2026 |
| Đối tượng | BLĐ, Admin dự án, PM, Leader, Support và người mới sử dụng QLDA |
| Phạm vi | Các tab bên trong một dự án trên web QLDA |
| Định dạng ngày | `dd/mm/yyyy` |
| Múi giờ | `Asia/Ho_Chi_Minh` |

## 1. Mục Đích Của Tài Liệu

Tài liệu này hướng dẫn một người chưa biết hệ thống có thể:

1. Mở đúng dự án và tìm đúng tab cần thao tác.
2. Hiểu mỗi trường dữ liệu dùng để làm gì.
3. Nhập dữ liệu theo đúng thứ tự, không làm sai tiến độ hoặc chi phí.
4. Biết ai được tạo, sửa, xác nhận hoặc duyệt dữ liệu.
5. Tự kiểm tra kết quả sau mỗi thao tác.
6. Xử lý các lỗi thường gặp trước khi liên hệ Admin.

Hướng dẫn mô tả 13 tab:

1. `Tổng quan`.
2. `Công việc/WBS`.
3. `Sản lượng`.
4. `Kế hoạch tiến độ`.
5. `Rủi ro` (sổ RAID; yêu cầu thay đổi là mục phụ).
6. `Hợp đồng`.
7. `Nghiệm thu`.
8. `Nhân sự`.
9. `Chấm công`.
10. `Thiết bị`.
11. `Chi phí`.
12. `Cấu hình`.
13. `Nhật ký`.

## 2. Những Điều Phải Hiểu Trước Khi Sử Dụng

### 2.1 WBS, sản lượng và chấm công là ba dữ liệu khác nhau

| Dữ liệu | Trả lời câu hỏi | Có làm thay đổi tiến độ dự án không? |
| --- | --- | --- |
| Công việc/WBS | Dự án phải làm những việc gì, ai phụ trách, kế hoạch bao nhiêu? | Có, thông qua tỉ trọng và khối lượng kế hoạch |
| Sản lượng | Thực tế đã hoàn thành bao nhiêu khối lượng? | Chỉ dòng `Đã xác nhận` mới được tính |
| Chấm công | Ai đi làm, làm bao nhiêu giờ, có OT hay không? | Không trực tiếp làm thay đổi tiến độ |

Không nhập số giờ làm vào tab Sản lượng. Không dùng chấm công thay cho khối lượng hoàn thành.

### 2.2 Tiến độ dự án được tính như thế nào

Tiến độ mỗi WBS được tính từ:

```text
Khối lượng sản lượng đã xác nhận / Khối lượng kế hoạch của WBS
```

Tiến độ toàn dự án được tổng hợp theo tỉ trọng WBS. Vì vậy:

- Tổng tỉ trọng các WBS chính nên bằng `100%`.
- Hệ thống không cho lưu nếu tổng tỉ trọng vượt `100%`.
- WBS làm lại do nghiệm thu không đạt có tỉ trọng `0%`, tránh cộng tiến độ hai lần.
- Sản lượng ở trạng thái `Nháp` không được tính vào tiến độ.
- Nghiệm thu không tự sửa lịch sử sản lượng đã sản xuất.

### 2.3 Quy tắc quyền

Quyền cuối cùng do máy chủ kiểm tra. Nếu một nút không xuất hiện hoặc bị vô hiệu hóa, người dùng không nên tìm cách đi vòng mà cần chuyển đúng người có quyền xử lý.

| Tab | BLĐ/Admin | PM phụ trách | Leader phụ trách | Support/nhân sự dự án |
| --- | --- | --- | --- | --- |
| Tổng quan | Xem toàn bộ | Xem dự án phụ trách | Xem dự án phụ trách | Xem dự án tham gia/được giao |
| Công việc/WBS | Tạo, sửa, chuyển trạng thái | Tạo, sửa, chuyển trạng thái | Tạo, sửa, chuyển trạng thái | Chỉ cập nhật WBS giao cho mình theo hành động được cấp |
| Sản lượng | Nhập và xác nhận | Nhập và xác nhận | Nhập và xác nhận | Nhập theo quyền dự án; không tự xác nhận nếu không có hành động xác nhận |
| Kế hoạch tiến độ | Xem và thao tác | Xem và thao tác dự án phụ trách | Không phải màn thao tác chính | Không phải màn thao tác chính |
| Rủi ro | Xem và thao tác | Xem và thao tác dự án phụ trách | Xem thông tin liên quan qua Tổng quan | Xem thông tin liên quan qua Tổng quan |
| Hợp đồng | Xem và thao tác | Xem và thao tác dự án phụ trách | Không có quyền chỉnh sửa | Không có quyền chỉnh sửa |
| Nghiệm thu | Tạo và xử lý | Tạo và xử lý | Xem, theo dõi việc làm lại | Xem theo phạm vi được giao |
| Nhân sự | Tạo, sửa, khóa | Tạo, sửa dự án phụ trách | Xem | Xem |
| Chấm công | Nhập, đối soát, duyệt cuối | Nhập, đối soát, duyệt PM | Nhập dữ liệu công | Nhập dữ liệu công theo phạm vi dự án |
| Thiết bị | Phân bổ, điều chuyển, duyệt và quản lý | Nhận thiết bị, báo hỏng, khai báo thuê/mượn | Nhận thiết bị, báo hỏng theo quyền | Xem, quét QR và thao tác được cấp |
| Chi phí | Xem và xử lý đầy đủ | Xem và xử lý dự án phụ trách | Chỉ phạm vi chi phí được cấp | Chỉ phạm vi chi phí được cấp |
| Cấu hình | Sửa; khóa/mở khóa Leader | Sửa dự án phụ trách | Không có quyền cấu hình | Không có quyền cấu hình |
| Nhật ký | Xem | Xem dự án phụ trách | Xem dự án phụ trách | Xem theo phạm vi dự án |

### 2.4 Các quy ước giao diện

- Bấm vào một dòng hoặc thẻ để mở chi tiết.
- Cột thao tác chỉ hiện hành động chính và nút `⋯`.
- Bấm `⋯` để xem các hành động còn lại như Sửa, Xóa, Duyệt hoặc Trả lại.
- Hành động xóa, hủy, từ chối, tạm dừng, mở lại hoặc duyệt ngoại lệ có thể yêu cầu nhập lý do.
- Không bấm nút Lưu nhiều lần. Khi nút đang hiển thị trạng thái tải, chờ hệ thống trả kết quả.
- Form có dữ liệu chưa lưu sẽ cảnh báo khi đóng. Khi mở lại trong cùng phiên, hệ thống có thể khôi phục bản nhập dở.
- Nếu dữ liệu hiển thị `Chưa xác định`, ghi lại màn hình và báo Admin vì hệ thống đã nhận một giá trị chưa có trong danh mục giao diện.

### 2.5 Thuật ngữ dùng trong hệ thống

| Thuật ngữ | Cách hiểu ngắn gọn |
| --- | --- |
| BLĐ | Ban lãnh đạo bộ phận/phòng |
| PM | Người quản lý dự án |
| Leader | Người trực tiếp điều phối nhóm thực hiện dự án |
| Support | Nhân sự hỗ trợ hoặc người thực hiện công việc được giao |
| WBS | Cấu trúc công việc: một hạng mục có người phụ trách, khối lượng, thời gian và tỉ trọng |
| Milestone | Mốc quan trọng phải đạt trong lịch dự án |
| Kế hoạch đang áp dụng | Phiên bản kế hoạch thi công đã được duyệt, dùng làm chuẩn so sánh |
| Dự báo (Forecast) | Thời điểm hoặc tiến độ ước tính theo dữ liệu thực tế hiện tại |
| RAID | Sổ theo dõi Rủi ro, Giả định, Vấn đề và Quyết định |
| CR | Yêu cầu thay đổi phạm vi, lịch hoặc chi phí cần được duyệt |
| SLA | Cam kết về thời gian hoặc chất lượng dịch vụ |
| CĐT | Chủ đầu tư |
| OT | Thời gian làm thêm ngoài giờ làm việc thông thường |
| QR | Mã dùng camera để nhận dạng nhanh thiết bị hoặc dữ liệu chấm công |
| Profile lương | Bộ quy tắc tính lương áp dụng cho một người/nhóm trong một giai đoạn |
| Deadline | Hạn cuối phải hoàn thành hoặc nộp kết quả |

## 3. Cách Mở Dự Án Và Chuyển Tab

### 3.1 Trên máy tính

1. Đăng nhập hệ thống.
2. Chọn `Quản lý dự án` ở thanh menu trái.
3. Dùng ô `Tìm dự án` để tìm theo tên dự án, PM hoặc chủ đầu tư.
4. Bấm dự án cần làm việc.
5. Chọn một trong bốn nhóm `Tổng quan`, `Thực hiện`, `Nguồn lực`, `Quản trị`.
6. Chọn tab con cần mở.

### 3.2 Trên điện thoại

1. Chọn `Dự án` ở thanh điều hướng dưới.
2. Tìm và mở dự án.
3. Chọn nhóm nội dung ở đầu trang.
4. Chọn màn hình con. Danh sách chỉ hiện các tab vai trò hiện tại được phép sử dụng.

### 3.3 Bốn nhóm nội dung

| Nhóm | Tab bên trong |
| --- | --- |
| Tổng quan | Tổng quan |
| Thực hiện | Công việc/WBS, Sản lượng, Kế hoạch tiến độ, Rủi ro, Nghiệm thu |
| Nguồn lực | Nhân sự, Chấm công, Thiết bị |
| Quản trị | Hợp đồng, Chi phí, Cấu hình, Nhật ký |

## 4. Thứ Tự Thiết Lập Một Dự Án Mới

Người mới nên thực hiện đúng thứ tự sau:

1. Vào `Cấu hình`, kiểm tra mã dự án, PM, Leader, chủ đầu tư, ngày bắt đầu và ngày kết thúc.
2. Vào `Nhân sự`, thêm danh sách người tham gia và kiểm tra mã nhân viên.
3. Vào `Công việc/WBS`, tạo các WBS, khối lượng kế hoạch, đơn vị, tỉ trọng và thời gian.
4. Kiểm tra tổng tỉ trọng WBS bằng `100%`.
5. Vào `Kế hoạch tiến độ`, hoàn thành hồ sơ khởi tạo và lập kế hoạch thi công V1, gửi duyệt.
6. Vào `Thiết bị`, xác nhận thiết bị công ty hoặc khai báo thiết bị thuê/mượn.
7. Khi vận hành hằng ngày, nhập `Chấm công` và `Sản lượng` ở hai tab riêng.
8. Ghi rủi ro/vấn đề tại `Rủi ro` ngay khi phát sinh.
9. Khi gửi sản phẩm cho khách hàng, ghi tại `Nghiệm thu`.
10. Theo dõi `Chi phí` theo tháng và kiểm tra `Nhật ký` khi cần đối chiếu.

Không tạo sản lượng hoặc chấm công trước khi có Nhân sự và WBS, vì dữ liệu sẽ không ghép được đúng người hoặc đúng công việc.

## 5. Tab Tổng Quan

### 5.1 Mục đích

Tab Tổng quan là màn hình đầu tiên để biết dự án đang ổn hay cần xử lý. Người dùng nên mở tab này trước khi đi vào từng phân hệ.

### 5.2 Nội dung hiển thị

| Khu vực | Ý nghĩa |
| --- | --- |
| Tiến độ chung | Tiến độ tổng hợp từ WBS và sản lượng đã xác nhận |
| Nhân sự dự án | Tổng số và tình trạng nhân sự tham gia |
| Chi phí dự án | Hiển thị theo quyền; Leader/Support không thấy số tài chính ngoài phạm vi |
| Công việc cần chú ý | WBS chậm, tạm dừng, quá hạn hoặc có dữ liệu thiếu |
| Tình trạng dữ liệu và khuyến nghị | Các cảnh báo tự động và hành động nên thực hiện |
| Checklist khởi tạo | Các dữ liệu dự án còn thiếu |
| WBS/Milestone | Tình trạng các mốc triển khai |
| Hộp việc dự án | Việc điều hành đến hạn, quá hạn, đang vướng hoặc chờ duyệt |
| Tài liệu theo giai đoạn | Biểu mẫu và quy trình được gợi ý theo mốc dự án |

### 5.3 Cách rà soát dự án hằng ngày

1. Mở tab `Tổng quan`.
2. So sánh phần trăm tiến độ với thời gian đã sử dụng của dự án.
3. Kiểm tra `Công việc cần chú ý`.
4. Bấm `Rà soát dự án` để lấy cảnh báo mới nhất.
5. Đọc từng khuyến nghị và bấm vào mục liên quan để mở đúng tab xử lý.
6. Kiểm tra Hộp việc dự án, ưu tiên việc quá hạn và chờ duyệt.
7. Kiểm tra milestone sắp đến hạn.

### 5.4 Kết quả đúng

- Không còn cảnh báo dữ liệu khởi tạo quan trọng.
- WBS quá hạn hoặc tạm dừng đều có người xử lý.
- Hộp việc quá hạn đã được tiếp nhận hoặc báo vướng.
- Tiến độ có số liệu phù hợp với sản lượng đã xác nhận.

### 5.5 Lỗi thường gặp

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
| --- | --- | --- |
| Tiến độ bằng 0 dù đã chấm công | Chấm công không phải nguồn tính tiến độ | Nhập và xác nhận tại tab Sản lượng |
| Chi phí không hiển thị | Vai trò không có quyền tài chính | Chuyển PM/Admin kiểm tra |
| Cảnh báo chưa mất sau khi sửa | Dữ liệu chưa tải lại | Bấm `Rà soát dự án` hoặc làm mới tab |
| Không mở được mục khuyến nghị | Không có quyền tab đích | Chuyển đúng người có quyền xử lý |

## 6. Tab Công Việc/WBS

### 6.1 Mục đích

Tab Công việc/WBS quản lý kế hoạch công việc cốt lõi của dự án. Mỗi WBS phải trả lời được: làm gì, ai chịu trách nhiệm, kế hoạch bao nhiêu, chiếm bao nhiêu phần trăm và phải xong khi nào.

### 6.2 Ý nghĩa các trường

| Trường | Cách nhập đúng |
| --- | --- |
| Người được phân công | Chọn PM hoặc Leader đang phụ trách dự án; Support chỉ cập nhật WBS đã giao cho mình |
| Loại công việc | Tên ngắn, thống nhất như `Scan A4`, `Nhập liệu`, `Kiểm tra hồ sơ` |
| Năng suất chuẩn | Số lượng chuẩn cho một ngày 8 giờ; nhập `0` nếu công việc chỉ theo giờ |
| Tỉ trọng trong dự án | Phần đóng góp của WBS vào tiến độ chung; tổng WBS chính nên bằng 100% |
| Khối lượng công việc | Khối lượng kế hoạch phải hoàn thành |
| Đơn vị khối lượng | Dùng một đơn vị thống nhất như `trang`, `hồ sơ`, `file` |
| Milestone/WBS | Mốc mà công việc thuộc về |
| Bắt đầu/Kết thúc | Nằm trong thời gian dự án và thời gian tham gia của Leader |
| Ghi chú | Tiêu chuẩn bàn giao, yêu cầu phối hợp hoặc điều kiện thực hiện |

### 6.3 Tạo một WBS mới

1. Mở `Thực hiện` → `Công việc/WBS`.
2. Bấm `+ Công việc`.
3. Chọn người được phân công.
4. Nhập loại công việc rõ ràng, không đặt tên chung chung như `Làm hồ sơ`.
5. Nhập năng suất chuẩn. Ví dụ năng suất Scan A4 là `4000 trang/ngày` thì nhập `4000`.
6. Nhập khối lượng kế hoạch và đơn vị.
7. Nhập tỉ trọng. Kiểm tra tổng tỉ trọng sau khi thêm không vượt 100%.
8. Chọn milestone.
9. Nhập ngày bắt đầu và kết thúc.
10. Nhập ghi chú nếu có tiêu chuẩn đầu ra.
11. Bấm `Lưu công việc`.

### 6.4 Chuyển trạng thái WBS

Không đổi trạng thái bằng ô chọn. Sử dụng đúng hành động hệ thống cung cấp:

| Trạng thái hiện tại | Hành động thường dùng | Kết quả |
| --- | --- | --- |
| Đã lập kế hoạch/Sẵn sàng | Bắt đầu | Chuyển sang Đang thực hiện |
| Đang thực hiện | Tạm dừng | Chuyển sang Tạm dừng; bắt buộc nêu lý do |
| Tạm dừng | Tiếp tục | Quay lại Đang thực hiện |
| Đang thực hiện | Hoàn thành | Chuyển sang Hoàn thành sản xuất |
| Hoàn thành/Đã nghiệm thu | Mở lại | Quay lại xử lý; có thể yêu cầu lý do |
| Chưa hoàn thành | Hủy công việc | Dừng WBS; bắt buộc nêu lý do |

Sản lượng đã xác nhận cũng có thể tự đưa WBS sang `Đang thực hiện` hoặc `Hoàn thành` theo khối lượng kế hoạch.

### 6.5 Nhập WBS bằng Excel

1. Mở menu `Excel & dữ liệu`.
2. Chọn `Tải mẫu Excel`.
3. Nhập dữ liệu vào đúng cột của mẫu; không đổi tên cột.
4. Giữ định dạng ngày theo mẫu.
5. Trở lại hệ thống và chọn `Nhập từ Excel`.
6. Chọn tệp `.xlsx`.
7. Đọc thông báo lỗi từng dòng nếu có.
8. Sửa tệp và nhập lại; không nhập nhiều lần cùng một bộ dữ liệu nếu lần trước đã thành công.

### 6.6 Kiểm tra sau khi lưu

- WBS xuất hiện đúng người phụ trách.
- Khối lượng và đơn vị đúng với hợp đồng/kế hoạch.
- Tỉ trọng toàn dự án không vượt 100% và nên đủ 100%.
- Ngày WBS nằm trong thời gian dự án.
- WBS có năng suất hiển thị nhãn `NS`; WBS theo giờ hiển thị `CC`.

### 6.7 Lỗi thường gặp

| Thông báo | Cách xử lý |
| --- | --- |
| Tổng tỉ trọng vượt 100% | Giảm tỉ trọng WBS mới hoặc rà lại WBS đã có |
| Thời gian nằm ngoài khoảng tham gia của Leader | Sửa ngày WBS hoặc sửa thời gian Leader ở Cấu hình |
| Leader đã bị khóa | Admin/BLĐ mở khóa hoặc giao cho người còn hiệu lực |
| Milestone không tồn tại | Chọn mốc có sẵn, không tự gõ mã kỹ thuật |
| Support không sửa được deadline/người nhận | Đây là giới hạn đúng; chuyển PM/Leader xử lý |

## 7. Tab Sản Lượng

### 7.1 Mục đích

Tab Sản lượng ghi khối lượng thực tế hoàn thành theo ngày và theo WBS. Đây là nguồn chính thức để tính tiến độ.

### 7.2 Ý nghĩa các trường

| Trường | Cách sử dụng |
| --- | --- |
| WBS | Chọn đúng công việc tạo ra sản lượng |
| Ngày | Ngày thực tế phát sinh sản lượng |
| Ca | Mặc định `HC`; có thể nhập mã ca đang áp dụng |
| Người/Nhóm | Tên cá nhân hoặc nhóm thực hiện |
| Số lượng | Phải lớn hơn 0 |
| Đơn vị | Phải thống nhất với đơn vị của WBS |
| Trạng thái Nháp | Dữ liệu đang chờ kiểm tra, chưa tính tiến độ |
| Trạng thái Xác nhận | Dữ liệu chính thức, được tính tiến độ |
| Ghi chú | Nguồn đối chiếu, phạm vi sản lượng hoặc ngoại lệ |

### 7.3 Nhập sản lượng hằng ngày

1. Mở `Thực hiện` → `Sản lượng`.
2. Chọn WBS.
3. Nhập ngày làm việc.
4. Nhập người hoặc nhóm thực hiện.
5. Nhập số lượng và kiểm tra đúng đơn vị.
6. Chọn `Nháp` nếu chưa đối chiếu.
7. Chọn `Xác nhận` chỉ khi Leader/PM đã kiểm tra số liệu.
8. Nhập ghi chú khi số liệu lấy từ biên bản, báo cáo ca hoặc nguồn đặc biệt.
9. Bấm `Lưu sản lượng`.

### 7.4 Quy trình xác nhận khuyến nghị

1. Support hoặc người nhập tạo dòng Nháp.
2. Leader đối chiếu báo cáo ngày, dữ liệu bàn giao hoặc file nguồn.
3. Leader/PM xác nhận dòng đúng.
4. Mở Tổng quan để kiểm tra tiến độ đã cập nhật.

### 7.5 Cách kiểm tra số liệu đúng

- Tổng sản lượng đã xác nhận không bị nhập trùng ngày/người/WBS.
- Đơn vị giống WBS.
- Lũy kế trên WBS tăng đúng số lượng vừa xác nhận.
- Nếu lũy kế đạt khối lượng kế hoạch, WBS chuyển Hoàn thành.
- Dòng Nháp không làm thay đổi tiến độ.

### 7.6 Lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| Không chọn được WBS | Tạo WBS trước hoặc tải lại tab |
| Lưu nhưng tiến độ không đổi | Kiểm tra dòng còn ở Nháp hay chưa |
| Tiến độ tăng quá nhanh | Kiểm tra nhập trùng hoặc sai đơn vị |
| Số lượng không hợp lệ | Số lượng phải lớn hơn 0 |
| Support không xác nhận được | Chuyển Leader/PM xác nhận |

## 8. Tab Kế Hoạch Tiến Độ

### 8.1 Mục đích

Tab này quản lý hồ sơ khởi tạo, bảng kế hoạch thi công theo phiên bản và dự báo hoàn thành dự án.

### 8.2 Hồ sơ khởi tạo dự án

| Trường | Nội dung cần nhập |
| --- | --- |
| Mục tiêu | Kết quả dự án phải đạt, viết có thể kiểm tra được |
| Giá trị hợp đồng | Giá trị dùng cho theo dõi quản trị |
| SLA | Cam kết thời gian/chất lượng chính |
| Đầu mối CĐT | Họ tên và thông tin đầu mối chủ đầu tư |
| Phạm vi trong dự án | Những nội dung dự án chịu trách nhiệm |
| Ngoài phạm vi | Những nội dung không thuộc trách nhiệm dự án |

### 8.3 Lưu hồ sơ khởi tạo

1. Mở `Thực hiện` → `Kế hoạch tiến độ`.
2. Nhập đủ sáu nhóm thông tin trên.
3. Rà lại phạm vi trong/ngoài để tránh tạo CR không cần thiết sau này.
4. Bấm `Lưu Charter`; đây là nút lưu Hồ sơ khởi tạo dự án trên giao diện hiện tại.

### 8.4 Mốc chuẩn của dự án là phiên bản kế hoạch đang áp dụng

Hệ thống không còn khái niệm "kế hoạch gốc" tách riêng. **Bản kế hoạch thi công đang áp dụng (V1, V2, V3...) chính là mốc chuẩn** để đo tiến độ, và nó đã có sẵn quy trình phiên bản:

1. Lập hoặc import bảng kế hoạch, bấm `Lưu bản nháp`.
2. Bấm `Gửi duyệt`.
3. Người có quyền chọn `Duyệt áp dụng` hoặc `Từ chối`; khi từ chối phải nhập lý do rõ nội dung cần sửa.
4. Muốn đổi bản đang áp dụng thì bấm `Tạo điều chỉnh`, nhập lý do, sửa rồi gửi duyệt lại. Bản cũ tự chuyển sang `Hết hiệu lực` và vẫn tra lại được trong ô chọn phiên bản.

Không sửa dữ liệu lịch sử để che chênh lệch. Mọi lần sửa bản đang áp dụng đều bắt buộc nhập lý do và được ghi vào nhật ký thao tác.

### 8.5 Đọc biểu đồ và KPI

| Chỉ số | Cách hiểu |
| --- | --- |
| Theo kế hoạch | Tiến độ dự kiến tại thời điểm hiện tại, tính từ ngày kế hoạch của đầu việc |
| Thực tế | Tiến độ từ sản lượng đã xác nhận |
| Lệch tiến độ | Khoảng chênh giữa thực tế và kế hoạch |
| Dự báo | Ngày hoàn thành ước tính theo tốc độ hiện tại |
| Khối lượng chờ nghiệm thu | Đã sản xuất nhưng chưa được chấp nhận |

Có thể đổi thang hiển thị `Ngày`, `Tuần` hoặc `Tháng`. Trên mobile nên dùng thang Tuần và kéo ngang biểu đồ khi cần.

### 8.6 Cảnh báo "kế hoạch không đảm bảo" và cách điều chỉnh

Ngay trên đầu bảng kế hoạch có khối kết luận, chỉ đọc số từ bảng kế hoạch và danh mục đầu việc/WBS:

| Màu | Nghĩa | Việc phải làm |
| --- | --- | --- |
| Xanh | Các dòng gắn WBS đều dự báo xong trước hạn | Không cần làm gì |
| Vàng | Sát nút, chậm không quá 5 ngày và chưa quá hạn | Theo dõi, dồn người cho dòng chậm |
| Đỏ | Có dòng đã quá hạn hoặc chậm trên 5 ngày | Điều chỉnh kế hoạch |

Cách điều chỉnh:

1. Đọc bảng bên dưới khối cảnh báo: dòng nào, hạn kế hoạch, WBS dự báo xong ngày nào, chậm mấy ngày.
2. Bấm `Tạo bản điều chỉnh kế hoạch` và nhập lý do; hệ thống mở bản nháp mới và nhảy tới dòng chậm nhất.
3. Sửa ngày từng dòng, hoặc bấm `Đặt hạn theo dự báo WBS` để điền sẵn ngày dự báo cho mọi dòng trễ.
4. Bấm `Lưu bản nháp` rồi `Gửi duyệt`.
5. Bản điều chỉnh được duyệt là mốc chuẩn mới — không cần thao tác chốt nào thêm.

Không cần lập Yêu cầu thay đổi (CR) chỉ để sửa ngày trong kế hoạch. CR chỉ dùng khi thay đổi vượt phạm vi đã ký với chủ đầu tư.

### 8.7 Lỗi thường gặp

- Không có biểu đồ: kiểm tra WBS đã có ngày bắt đầu/kết thúc chưa.
- Thực tế bằng 0: kiểm tra Sản lượng đã xác nhận.
- Dự báo không hợp lý: kiểm tra sản lượng nhập trùng, khối lượng kế hoạch và ngày WBS.
- Không thấy nút lưu/gửi duyệt kế hoạch: vai trò không có quyền hoặc không phụ trách dự án.

## 9. Tab Rủi Ro

### 9.1 Mục đích

RAID dùng để quản lý những yếu tố có thể hoặc đang ảnh hưởng dự án. Mục `Yêu cầu thay đổi` nằm gấp lại ở cuối tab, chỉ mở ra khi thay đổi vượt phạm vi đã ký (khối lượng, chi phí, thời hạn hợp đồng).

Sửa ngày hoặc điều chỉnh bảng kế hoạch thì làm thẳng ở tab `Kế hoạch`, không cần đi qua tab này.

### 9.2 Phân biệt bốn loại RAID

| Loại | Khi nào sử dụng | Ví dụ |
| --- | --- | --- |
| Rủi ro | Có thể xảy ra trong tương lai | Chủ đầu tư có thể chậm cấp mặt bằng |
| Giả định | Điều đang được tạm coi là đúng | Dự kiến nhận đủ 10 máy scan ngày 20/07 |
| Vấn đề | Đã xảy ra và cần xử lý | Máy scan A3 đang hỏng |
| Quyết định | Quyết định quản trị cần lưu dấu | Chuyển 2 nhân sự sang ca tối |

### 9.3 Tạo một mục RAID

1. Chọn loại.
2. Chọn ưu tiên `Cao`, `Trung bình` hoặc `Thấp`.
3. Nhập hạn xử lý.
4. Nhập tiêu đề ngắn, thể hiện đúng vấn đề.
5. Nhập mô tả gồm nguyên nhân, ảnh hưởng, phương án và người xử lý.
6. Bấm `Lưu RAID`.
7. Khi cần sửa, chọn mục trong danh sách, cập nhật và lưu lại.

### 9.4 Tạo Yêu cầu thay đổi (CR)

Chỉ tạo CR khi thay đổi vượt phạm vi đã ký với chủ đầu tư: đổi khối lượng hợp đồng, đổi chi phí, hoặc dời thời hạn cam kết. Điều chỉnh ngày trong nội bộ kế hoạch thi công thì sửa ở tab `Kế hoạch` và gửi duyệt bản điều chỉnh, không lập CR.

1. Nhập tiêu đề thay đổi.
2. Nhập số ngày tác động. Số dương là kéo dài, số âm là rút ngắn.
3. Nhập tác động chi phí bằng VNĐ.
4. Mô tả lý do, nội dung thay đổi và căn cứ.
5. Bấm `Lưu CR` để tạo bản nháp.
6. Chọn `Gửi duyệt`.
7. Người có quyền chọn `Duyệt` hoặc `Từ chối` và nhập lý do.
8. Sau khi CR được duyệt, sang tab `Kế hoạch` tạo bản điều chỉnh cho khớp và gửi duyệt.

### 9.5 Nguyên tắc kiểm soát

- Không dùng RAID thay cho Hộp việc. RAID quản lý rủi ro/vấn đề; Hộp việc quản lý người thực hiện và deadline cụ thể.
- Không thay deadline WBS để che một thay đổi lớn. Điều chỉnh kế hoạch ở tab `Kế hoạch` (có lý do và người duyệt), và lập CR nếu vượt phạm vi đã ký.
- Mục RAID quá hạn phải có cập nhật hoặc hành động xử lý.
- Nội dung CR phải đủ để người duyệt hiểu tác động trước và sau thay đổi.

## 10. Tab Hợp Đồng

### 10.1 Mục đích

Tab Hợp đồng quản lý thông tin hợp đồng, hạng mục khối lượng, phụ lục và rà soát khối lượng theo tuần. Dữ liệu hợp đồng là căn cứ đối chiếu bàn giao, nghiệm thu và giá trị tài chính; không được dùng để ghi đè sản lượng hoặc tiến độ WBS.

### 10.2 Trình tự sử dụng

1. PM/Admin nhập thông tin hợp đồng và các hạng mục khối lượng.
2. Ánh xạ từng hạng mục hợp đồng với WBS tương ứng.
3. Khi phát sinh thay đổi phạm vi, lập CR và chỉ cập nhật phụ lục sau khi CR được duyệt.
4. Hằng tuần, PM rà soát khối lượng hợp đồng với sản lượng WBS đã xác nhận.
5. Khi đủ điều kiện bàn giao, chuyển sang tab Nghiệm thu; không tự coi khối lượng sản xuất là đã được khách hàng chấp nhận.

### 10.3 Quyền và kiểm soát

- Ban lãnh đạo, Admin và PM phụ trách được tạo hoặc sửa hợp đồng/phụ lục.
- Leader và Support chỉ nhận thông tin cần thiết qua WBS, nghiệm thu và việc được giao.
- Thay đổi giá trị, thời hạn hoặc khối lượng hợp đồng phải có lý do và được ghi Nhật ký.

## 11. Tab Nghiệm Thu

### 11.1 Mục đích

Tab Nghiệm thu quản lý sản phẩm gửi khách hàng, khối lượng được chấp nhận, khối lượng không đạt và WBS làm lại.

### 11.2 Tạo hạng mục bàn giao

1. Nhập mã hạng mục, ví dụ `BG-01`.
2. Nhập tên hạng mục bàn giao.
3. Nhập khối lượng yêu cầu.
4. Nhập đơn vị giống WBS/sản lượng.
5. Bấm `Lưu hạng mục bàn giao`.

### 11.3 Ghi một đợt nghiệm thu

1. Nhập mã đợt và tên đợt nghiệm thu.
2. Chọn WBS liên quan.
3. Nhập `Khối lượng gửi`.
4. Nhập `Được chấp nhận`.
5. Nhập `Không đạt`.
6. Nhập phản hồi của khách hàng hoặc bộ phận nghiệm thu.
7. Kiểm tra tổng `Được chấp nhận + Không đạt` không vượt `Khối lượng gửi`.
8. Bấm `Lưu nghiệm thu`.

### 11.4 Tạo việc làm lại

Khi có khối lượng không đạt:

1. Mở đợt nghiệm thu có số lượng không đạt.
2. Bấm `Tạo việc làm lại`.
3. Kiểm tra WBS làm lại được tạo với đúng khối lượng không đạt.
4. Phân công và đặt deadline xử lý.
5. WBS làm lại có tỉ trọng 0%, không làm tăng tiến độ dự án hai lần.
6. Nhập sản lượng làm lại và ghi đợt nghiệm thu mới khi hoàn thành.

### 11.5 Nguyên tắc quan trọng

- Khối lượng sản xuất và khối lượng nghiệm thu là hai số độc lập.
- Không xóa sản lượng cũ khi khách hàng từ chối.
- Không sửa khối lượng đã đạt thành 0 để phản ánh lỗi.
- Luôn tạo WBS làm lại cho khối lượng không đạt chưa được xử lý.

## 12. Tab Nhân Sự

### 12.1 Mục đích

Tab Nhân sự xác định ai đang tham gia dự án và là nguồn ghép dữ liệu cho chấm công, năng suất, báo cáo và lương.

### 12.2 Ý nghĩa các trường

| Trường | Cách nhập đúng |
| --- | --- |
| Mã nhân viên | Phải trùng mã dùng trong API/Excel chấm công |
| Họ và tên | Nhập đầy đủ, đúng chính tả |
| Loại nhân sự | Ví dụ FSI, CTV, thời vụ |
| Vai trò | Nhân sự, Scan, Nhập liệu hoặc QC |
| Lương cơ bản/ngày | Thông tin HCNS cơ bản; không phải profile lương dự án |
| Từ ngày/Đến ngày | Khoảng thời gian tham gia dự án |
| Trạng thái | Đang tham gia hoặc Đã khóa |
| Ghi chú | Thông tin ca làm, đơn vị, điều động hoặc ngoại lệ |

Profile lương dự án được quản lý tại tab Chi phí. Không nhập lại lương dự án hoặc hệ số OT trong hồ sơ nhân sự.

### 12.3 Thêm nhân sự thủ công

1. Mở `Nguồn lực` → `Nhân sự`.
2. Bấm `+ Nhân sự`.
3. Nhập mã nhân viên và họ tên.
4. Chọn loại nhân sự và vai trò.
5. Nhập thời gian tham gia.
6. Đặt trạng thái `Đang tham gia`.
7. Bấm `Lưu nhân sự`.
8. Kiểm tra thẻ tổng hợp `Đã có hồ sơ` và `Cần bổ sung`.

### 12.4 Nhập bằng Excel

1. Chọn `Tải mẫu Excel`.
2. Điền đúng cột, đặc biệt mã nhân viên và ngày.
3. Chọn `Tải lên Excel`.
4. Kiểm tra tổng số nhân sự và các dòng cần bổ sung.
5. Không nhập lại cùng tệp nếu hệ thống đã báo thành công.

### 12.5 Khóa nhân sự

Chuyển trạng thái sang `Đã khóa` khi người đó không còn tham gia. Không xóa hồ sơ nếu đã có chấm công hoặc dữ liệu lịch sử.

### 12.6 Lỗi thường gặp

- Chấm công không ghép được người: mã nhân viên hoặc họ tên không trùng.
- Không thấy người trong báo cáo hiện tại: kiểm tra trạng thái và thời gian tham gia.
- Trùng nhân sự: tìm theo mã trước khi thêm mới.
- Không có nút thêm/sửa: Leader/Support chỉ có quyền xem; chuyển PM/Admin.

## 13. Tab Chấm Công

### 13.1 Mục đích

Tab Chấm công quản lý giờ làm, loại công, OT, khối lượng theo người và đối soát API/Excel. Chấm công phục vụ công, lương và chi phí; không phải nguồn tính tiến độ dự án.

### 13.2 Điều kiện trước khi nhập

- Nhân sự đã có trong tab Nhân sự.
- WBS đã có trong tab Công việc/WBS.
- Mã nhân viên trên hệ thống trùng dữ liệu API/Excel.
- Công việc năng suất đã có năng suất chuẩn và đơn vị.

### 13.3 Nhập chấm công ngày từ API/Excel

1. Mở `Nguồn lực` → `Chấm công`.
2. Bấm `+ Chấm công ngày`.
3. Chọn hoặc kiểm tra ngày công.
4. Bấm `Tải API trước khi dán Excel`.
5. Chờ trạng thái API báo số dòng đã tải.
6. Sao chép bảng chấm công từ Excel và dán vào ô `Dữ liệu Excel`.
7. Bấm `Rà soát API/Excel`.
8. Đọc từng dòng so sánh: thiếu API, lệch giờ, sai người, sai công việc hoặc thiếu khối lượng.
9. Bổ sung lý do cho các dòng lệch hợp lệ.
10. Sửa dữ liệu sai trước khi xác nhận nhập.
11. Xác nhận nhập dữ liệu sau khi danh sách không còn lỗi bắt buộc.

### 13.4 Quy tắc loại công

| Mã | Ý nghĩa | Yêu cầu |
| --- | --- | --- |
| `CC` | Chấm công theo giờ | Có số giờ hợp lệ |
| `NS` | Công việc năng suất | Bắt buộc có WBS năng suất và khối lượng |
| `CC.OT` | OT theo giờ | Chỉ tính sau khi đủ 8 giờ thường |
| `NS.OT` | OT theo năng suất | Có WBS năng suất, khối lượng và đủ điều kiện OT |

Tổng giờ của một người trong một ngày, tính trên mọi dự án, không được vượt 12 giờ.
Vượt mức này hệ thống chặn và không lưu được, cả trên giao diện lẫn ở máy chủ; mỗi
dòng chấm công cũng chỉ nhận tối đa 12 giờ. OT ngày thường chỉ được nhập sau khi
người đó đã đủ 8 giờ công thường trong ngày, trừ Chủ nhật và dự án `FTHUDN2026`
(ca tối làm OT ngay, không cần đủ 8 giờ thường).

Khi bị chặn, xử lý theo thứ tự:

1. Giảm số giờ của dòng đang nhập cho về đúng thực tế.
2. Kiểm tra dòng trùng trong bảng hoặc giờ đã nhập ở dự án khác cùng ngày.
3. Tách phần vượt sang dòng OT riêng nếu người đó thực sự làm thêm giờ.

Trong cửa sổ rà soát, nút `Đồng ý nhập công` bị khóa khi còn dòng lỗi. Ngay trên nút
có dòng thông báo nêu số dòng cần sửa, họ tên/mã nhân viên của dòng lỗi đầu tiên và
lỗi đầu tiên của dòng đó; nút `Tới dòng lỗi đầu` cuộn tới dòng lỗi và đặt con trỏ
vào ô nhập đầu tiên để sửa ngay. Sửa hết lỗi thì thông báo biến mất và nút mở lại.

### 13.5 Sử dụng QR

1. Chọn `Tạo QR giấy từ dữ liệu` nếu cần phát QR cho nhóm.
2. Trên điện thoại chọn `Quét QR bằng điện thoại`.
3. Cho phép quyền camera.
4. Đưa QR vào giữa khung và chờ hệ thống báo đã quét.
5. Nếu camera không hoạt động, đóng cửa sổ và nhập dữ liệu thủ công/Excel.
6. Mở `Phiên QR đã quét` để kiểm tra các phần dữ liệu đã nhận.

### 13.6 Xem công tháng

1. Chọn tháng chấm công.
2. Bấm `Xem công` hoặc `Bảng theo dõi công tháng`.
3. Tìm theo họ tên/mã nhân viên.
4. Kiểm tra ngày công, giờ thường, OT, WBS và khối lượng.
5. Chỉ Admin/BLĐ được sửa trực tiếp từ bảng theo dõi công theo quyền hiện tại.

### 13.7 PM/Admin duyệt đối soát theo ngày

1. Chọn tháng để xem danh sách ngày công.
2. PM hoặc Admin kiểm tra số dòng, tổng giờ, thiếu API, lệch giờ, miễn API và OT của ngày.
3. Chọn nút dấu tích ở cột `PM duyệt / HCNS` và nhập lý do xác nhận.
4. Nếu còn lỗi chưa có lý do, hệ thống yêu cầu bổ sung hoặc xác nhận duyệt ngoại lệ.
5. Ngày đã duyệt hiển thị `Đã chia sẻ HCNS · Đã khóa`.
6. HCNS nhận ngay các dòng đã duyệt qua API.
7. Leader và Support không thể thêm, sửa hoặc xóa dữ liệu của ngày đã khóa.

### 13.8 Yêu cầu PBP mở sửa sau duyệt

1. Leader chọn `Yêu cầu PBP mở sửa` tại ngày đã khóa.
2. Leader bắt buộc nhập lý do cần điều chỉnh.
3. PBP/Ban lãnh đạo nhận thông báo và xem yêu cầu ngay tại tab Chấm công.
4. PBP chọn dấu tích để mở sửa hoặc chọn từ chối; cả hai hành động đều bắt buộc lý do.
5. Khi PBP duyệt, ngày hiển thị `PBP đã mở sửa`; Leader được chỉnh dữ liệu.
6. Dòng bị chỉnh trở về trạng thái chờ duyệt và không còn được API HCNS chia sẻ.
7. Sau khi Leader sửa xong, PM/Admin chọn dấu tích duyệt lại. Hệ thống chuyển
   dữ liệu mới sang HCNS, đóng quyền mở sửa và khóa ngày công trở lại.

Mọi yêu cầu, lý do, người duyệt và thời điểm xử lý đều được lưu audit. Không còn
bước tạo kỳ đối soát tháng riêng.

## 14. Tab Thiết Bị

### 14.1 Mục đích

Tab Thiết bị quản lý hai nguồn:

1. Tài sản công ty có QR được Admin cấp cho dự án.
2. Thiết bị thuê, mượn hoặc do đơn vị khác cấp.

### 14.2 Bốn bộ lọc

| Bộ lọc | Nội dung |
| --- | --- |
| Tổng quan thiết bị | Biểu đồ nguồn, trạng thái, loại thiết bị và chi phí |
| Cần xử lý | Phiếu chờ nhận, thiết bị hư hỏng, sắp trả hoặc quá hạn |
| Tài sản công ty | Thiết bị có QR được cấp cho dự án |
| Thuê/Mượn | Thiết bị không thuộc tài sản công ty |

### 14.3 Nhận tài sản công ty

1. Mở `Cần xử lý` hoặc khu vực `Phiếu chờ nhận từ Admin`.
2. Mở phiếu chuyển.
3. Kiểm tra nguồn chuyển, mã phiếu và danh sách thiết bị.
4. Quét QR thiết bị thực nhận.
5. Nếu không quét được, dùng ô tìm kiếm/nhập thủ công theo QR, mã, tên hoặc serial.
6. Chỉ cần một trong hai cách: QR hoặc tìm/chọn thủ công.
7. Xác nhận số thiết bị thực nhận.
8. Nếu thiếu thiết bị, nhận một phần và ghi chú phần còn thiếu.

### 14.4 Báo hỏng thiết bị công ty

1. Mở `Tài sản công ty`.
2. Tìm thiết bị bằng QR, mã hoặc tên.
3. Mở menu `⋯`.
4. Chọn hành động báo hỏng/bảo trì nếu được cấp.
5. Nhập tình trạng, vị trí và ghi chú rõ lỗi.
6. Admin xác nhận đã xử lý sau khi sửa xong.

### 14.5 Khai báo lô thiết bị thuê/mượn

Chỉ PM/Admin phụ trách nên thực hiện thao tác này.

1. Mở bộ lọc `Thuê/Mượn`.
2. Bấm `+ Lô thiết bị thuê/mượn`.
3. Chọn dự án sử dụng.
4. Nhập tên lô.
5. Thêm từng dòng thiết bị, số lượng và chi phí/ngày.
6. Chụp/chọn ảnh hợp đồng hoặc biên bản nếu có.
7. Chọn nguồn và tình trạng khi nhận.
8. Nhập đơn vị cung cấp và liên kết hồ sơ.
9. Nhập ngày bắt đầu, ngày bắt đầu tính tiền và ngày dự kiến trả.
10. Bấm `Lưu lô thiết bị`.

Chi phí thuê được tính từ ngày bắt đầu tính tiền, loại trừ Chủ nhật và ngày nghỉ đã cấu hình.

### 14.6 Trả thiết bị thuê/mượn

1. Mở dòng thiết bị cần trả.
2. Kiểm tra số lượng, tình trạng và chi phí lũy kế.
3. Chọn hành động trả thiết bị.
4. Nhập ngày trả thực tế và tình trạng khi trả.
5. Lưu và kiểm tra trạng thái chuyển sang `Đã trả`.

### 14.7 Kiểm tra chi phí thiết bị

- Thiết bị phải có chi phí/ngày lớn hơn 0.
- Phải có ngày bắt đầu tính tiền.
- Chi phí lũy kế xuất hiện tại tab Thiết bị và đồng bộ sang tab Chi phí.
- Chi phí thuê đã phát sinh được tính vào chi phí đã dùng ngay cả khi đang chờ duyệt; trạng thái hiển thị `Đã phát sinh · Chờ duyệt`.

## 15. Tab Chi Phí

### 15.1 Mục đích

Tab Chi phí tổng hợp lương, thuê thiết bị, công tác phí, thanh toán và dự toán. Luôn chọn đúng tháng trước khi kiểm tra hoặc thao tác.

### 15.2 Quyền hiển thị

- BLĐ/Admin và PM phụ trách xem đầy đủ năm nhóm chi phí.
- Leader/Support chỉ thấy nhóm được cấp, chủ yếu Công tác phí và khoản liên quan tới mình.
- Nếu cần tạo hoặc duyệt nhưng nút không xuất hiện, chuyển PM/Admin xử lý.

### 15.3 Thẻ tổng hợp

| Chỉ số | Nguồn dữ liệu |
| --- | --- |
| Lương | Kỳ chấm công được duyệt và profile lương dự án |
| Thuê thiết bị | Lô thiết bị thuê/mượn đã phát sinh chi phí |
| Công tác phí | Phiếu đã được duyệt cuối |
| Thanh toán | Khoản thanh toán đã được duyệt cuối |
| Tổng chi phí đã dùng | Tổng cộng các nguồn chi phí được ghi nhận |
| Số tiền còn lại (dự kiến) | Tổng dự toán toàn dự án trừ chi phí đã ghi nhận; số âm nghĩa là đã vượt dự toán |

`Số tiền còn lại (dự kiến)` là số toàn dự án nên không đổi khi chọn tháng. Các thẻ Lương, Thuê thiết bị, Công tác phí và Thanh toán phía trước vẫn thay đổi theo tháng đang chọn.

### 15.4 Nhóm Lương

1. Chọn tháng.
2. Kiểm tra các ngày công cần tính đã được PM duyệt.
3. Mở `Profile lương` để kiểm tra profile áp dụng theo giai đoạn.
4. Kiểm tra ngày hiệu lực và đối tượng áp dụng.
5. Chọn `Xem lương` để xem chi tiết.
6. Chọn `Xuất bảng lương` khi cần đối chiếu.

Không nhập lương dự án hoặc hệ số OT tại hồ sơ Nhân sự/Cấu hình. Nguồn áp dụng là profile lương dự án.

### 15.5 Nhóm Chi phí thuê thiết bị

1. Chọn đúng tháng bắt đầu tính tiền.
2. Kiểm tra tên lô, số lượng, đơn giá/ngày và số ngày tính tiền.
3. Đối chiếu với tab Thiết bị và hợp đồng/biên bản.
4. Kiểm tra thành tiền.
5. PM/Admin duyệt nếu hành động duyệt được hiển thị.

Nếu chưa có chi phí, kiểm tra lại `Chi phí/ngày` và `Ngày bắt đầu tính tiền` trong tab Thiết bị.

### 15.6 Nhóm Công tác phí

Luồng chuẩn:

```text
Bản nháp → Chờ PM duyệt → Chờ Admin duyệt → Đã duyệt
```

1. Chọn tháng chi phí.
2. Tạo yêu cầu nếu vai trò được cấp nút.
3. Nhập Leader, khoảng ngày, mức áp dụng và ghi chú.
4. Gửi PM duyệt.
5. PM kiểm tra và chuyển Admin.
6. Admin duyệt cuối và gắn dòng dự toán phù hợp.
7. Nếu bị từ chối, đọc lý do, sửa rồi gửi lại.

### 15.7 Nhóm Thanh toán

1. Bấm `+ Tạo thanh toán`.
2. Nhập diễn giải chi tiết.
3. Nhập số lượng, đơn giá và kiểm tra thành tiền.
4. Đính kèm ảnh/PDF chứng từ nếu có (không bắt buộc).
5. Ghi chú người nhận, kỳ hoặc căn cứ nếu cần.
6. Lưu bản nháp và gửi duyệt.
7. PM duyệt từng dòng trước khi chuyển Admin.
8. Admin duyệt cuối hoặc trả lại kèm lý do.

Chứng từ đính kèm không bắt buộc: thiếu chứng từ không chặn tạo, gửi duyệt hay duyệt khoản thanh toán. PM/Admin vẫn kiểm tra nội dung, dự toán và ngân sách trước khi duyệt.

### 15.8 Nhóm Dự toán

1. Nhập dự toán trước khi phát sinh nhiều chi phí.
2. Mỗi dòng phải có nội dung, đơn vị, số lượng, đơn giá và thời gian nếu áp dụng.
3. Nếu dùng dòng nhóm như `I`, `2`, `3`, có thể nhập tổng tiền ngay tại dòng nhóm; nếu dòng nhóm để 0, hệ thống tự cộng các dòng con như `1.1`, `2.1` bên dưới.
4. Sau khi dán Excel, kiểm tra màn xem trước: số La Mã/số nguyên phải có nhãn `Nhóm`; mã có dấu chấm phải có nhãn `Chi tiết cấp 2` hoặc cấp sâu hơn.
5. Nếu phân cấp chưa đúng, sửa trực tiếp STT ở màn xem trước; hệ thống cập nhật nhãn ngay khi nhập.
6. Kiểm tra `Thành tiền`, `Đã chi` và `Còn lại`.
7. Gắn chi phí thực tế vào đúng dòng dự toán khi duyệt.
8. Nếu `Còn lại` âm, rà soát vượt dự toán và tạo CR nếu thay đổi ngân sách.

### 15.9 Đối chiếu cuối tháng

1. Chọn tháng.
2. Đối chiếu lương với kỳ chấm công đã duyệt.
3. Đối chiếu thiết bị với lô thuê/mượn.
4. Kiểm tra công tác phí và thanh toán chỉ tính bản đã duyệt theo quy tắc từng nhóm.
5. Kiểm tra tổng đã dùng và dự toán còn lại.
6. Xuất Excel lưu hồ sơ nếu cần.

## 16. Tab Cấu Hình

### 16.1 Mục đích

Tab Cấu hình quản lý thông tin nền của dự án. Dữ liệu sai ở đây có thể làm sai phạm vi quyền, deadline và việc phân công.

### 16.2 Nội dung cần kiểm tra

- Mã dự án.
- Tên dự án.
- PM phụ trách.
- Leader phụ trách.
- Thời gian Leader tham gia.
- Chủ đầu tư.
- Ngày bắt đầu và kết thúc dự án.
- Trạng thái vận hành.
- Trạng thái khóa Leader.

### 16.3 Sửa thông tin dự án

1. Mở `Quản trị` → `Cấu hình`.
2. Bấm `Sửa thông tin dự án`.
3. Sửa đúng trường cần thay đổi.
4. Kiểm tra ngày kết thúc không trước ngày bắt đầu.
5. Kiểm tra thời gian Leader nằm trong thời gian dự án.
6. Bấm `Lưu dự án`.

PM chỉ sửa dự án mình phụ trách. Admin/BLĐ có quyền sửa toàn bộ.

### 16.4 Khóa hoặc mở khóa Leader

Chỉ Admin/BLĐ thực hiện:

1. Kiểm tra Leader đã hoàn tất nhiệm vụ hoặc ngừng tham gia.
2. Bấm biểu tượng khóa.
3. Nhập lý do nếu hệ thống yêu cầu.
4. Sau khi khóa, hệ thống không cho giao WBS mới cho Leader đó.
5. Mở khóa khi Leader quay lại và thời gian tham gia còn hiệu lực.

Không khóa Leader khi còn WBS đang thực hiện mà chưa có người tiếp nhận thay thế.

## 17. Tab Nhật Ký

### 17.1 Mục đích

Nhật ký dùng để trả lời: ai đã làm gì, lúc nào, dữ liệu nào thay đổi và lý do là gì.

### 17.2 Các thao tác thường được ghi

- Tạo, sửa hoặc xóa dữ liệu dự án.
- Nhập Excel.
- Chuyển trạng thái WBS.
- Thay đổi deadline hoặc người nhận.
- Duyệt, từ chối, hủy hoặc mở lại.
- Nhập/xác nhận sản lượng.
- Duyệt chấm công và đẩy chi phí.
- Thao tác thiết bị và điều chuyển.
- Duyệt chi phí, CR và phiên bản kế hoạch thi công.

### 17.3 Cách tra cứu

1. Mở `Quản trị` → `Nhật ký`.
2. Bấm `Làm mới` để lấy dữ liệu mới nhất.
3. Tìm theo thời gian xảy ra sự việc.
4. Kiểm tra người thao tác, hành động, đối tượng và nội dung trước/sau.
5. Đối chiếu lý do nếu là hành động nhạy cảm.
6. Không sửa nhật ký; đây là dữ liệu kiểm soát.

### 17.4 Khi nào cần dùng Nhật ký

- Tiến độ hoặc trạng thái thay đổi nhưng không rõ nguyên nhân.
- Một dòng dữ liệu bị sửa/xóa.
- Deadline hoặc người nhận bị đổi.
- Cần xác định ai đã duyệt/từ chối.
- Số chi phí thay đổi sau một kỳ chấm công hoặc thiết bị.
- Cần lập biên bản xử lý sai dữ liệu.

## 18. Quy Trình Vận Hành Theo Chu Kỳ

### 18.1 Hằng ngày - Leader/Support

1. Mở Tổng quan và Hộp việc.
2. Tiếp nhận việc mới, báo vướng nếu có.
3. Kiểm tra nhân sự đi làm.
4. Nhập chấm công ngày.
5. Nhập sản lượng Nháp.
6. Leader đối chiếu và xác nhận sản lượng.
7. Báo hỏng/nhận thiết bị nếu phát sinh.
8. Cập nhật RAID cho vấn đề ảnh hưởng tiến độ.

### 18.2 Hằng ngày - PM

1. Kiểm tra cảnh báo Tổng quan.
2. Duyệt Hộp việc và sản lượng chờ xác nhận.
3. Rà WBS chậm, tạm dừng hoặc quá hạn.
4. Kiểm tra chấm công lệch API/Excel.
5. Kiểm tra RAID, CR và nghiệm thu tồn.
6. Kiểm tra phiếu thiết bị chờ nhận và chi phí mới.

### 18.3 Hằng tuần

1. So sánh tiến độ theo kế hoạch với tiến độ thực tế.
2. Rà forecast và milestone 14/7/3 ngày.
3. Kiểm tra tổng tỉ trọng WBS và khối lượng còn lại.
4. Rà RAID quá hạn và CR chờ duyệt.
5. Rà khối lượng đã sản xuất nhưng chưa nghiệm thu.
6. Kiểm tra thiết bị sắp trả/hết bảo hành.
7. Kiểm tra chi phí đã dùng so với dự toán.

### 18.4 Cuối tháng

1. Hoàn tất chấm công.
2. PM hoàn tất duyệt các ngày công còn chờ.
3. HCNS lấy phần công đã được PM duyệt qua API.
4. Đối chiếu profile lương.
5. Đối chiếu chi phí thuê thiết bị.
6. Duyệt công tác phí và thanh toán.
7. Kiểm tra dự toán còn lại.
8. Xuất báo cáo/Excel cần lưu.

## 19. Tình Huống Mẫu: Vận Hành Dự Án Scan A4

Giả sử dự án có WBS `Scan A4`, kế hoạch `50.000 trang`, năng suất chuẩn `4.000 trang/ngày`, tỉ trọng `30%`.

1. PM vào Công việc/WBS, tạo WBS và giao Leader.
2. Leader bấm `Bắt đầu` khi triển khai.
3. Nhân sự làm ngày 17/07 được nhập tại tab Chấm công với mã `NS`, số giờ và khối lượng cá nhân.
4. Tổng khối lượng cả nhóm được nhập tại tab Sản lượng. Ban đầu chọn Nháp.
5. Leader đối chiếu báo cáo ngày và chuyển sản lượng sang Xác nhận.
6. Nếu sản lượng xác nhận là 10.000 trang, WBS đạt 20% khối lượng; đóng góp vào tiến độ dự án là khoảng 6% do WBS có tỉ trọng 30%.
7. Nếu máy scan hỏng, Leader báo tại tab Thiết bị và tạo mục Vấn đề trong Sổ RAID.
8. Nếu dự báo trễ deadline, PM xem Kế hoạch tiến độ và lập phương án/CR khi cần thay đổi lịch.
9. Khi gửi 10.000 trang cho khách hàng, PM tạo đợt Nghiệm thu.
10. Nếu 9.500 trang đạt và 500 trang không đạt, hệ thống ghi riêng hai số và tạo WBS làm lại 500 trang với tỉ trọng 0%.

## 20. Danh Sách Kiểm Tra Trước Khi Báo Lỗi

Trước khi báo Admin, thực hiện lần lượt:

1. Kiểm tra đã mở đúng dự án và đúng tháng chưa.
2. Kiểm tra vai trò có quyền thao tác không.
3. Kiểm tra nút có nằm trong menu `⋯` không.
4. Kiểm tra trường bắt buộc và định dạng ngày.
5. Kiểm tra Nhân sự và WBS nguồn đã tồn tại.
6. Kiểm tra trạng thái dữ liệu: Nháp, Chờ duyệt hay Đã duyệt.
7. Bấm Làm mới hoặc mở lại tab.
8. Mở Nhật ký để xem thao tác gần nhất.
9. Chụp toàn màn hình gồm tên dự án, tab, thông báo lỗi và thời điểm xảy ra.
10. Không gửi mật khẩu, token hoặc tệp `.env` trong nội dung báo lỗi.

## 21. Thông Tin Cần Gửi Khi Nhờ Hỗ Trợ

Một yêu cầu hỗ trợ đầy đủ phải có:

- Tên và mã dự án.
- Tab đang sử dụng.
- Vai trò và tài khoản người gặp lỗi.
- Các bước đã thực hiện.
- Kết quả mong muốn.
- Kết quả thực tế/thông báo lỗi.
- Thời điểm xảy ra.
- Ảnh chụp màn hình đã che dữ liệu nhạy cảm.
- Mã WBS, mã phiếu, mã nhân viên hoặc mã dòng liên quan nếu có.

Không cung cấp mật khẩu quản trị, mật khẩu PostgreSQL, session token hoặc nội dung file bí mật qua kênh hỗ trợ thông thường.
# Cập nhật giao diện Kế hoạch tiến độ

Từ phiên bản `006_construction_plans`, mục `Kế hoạch tiến độ` có hai tab con:

- `Kế hoạch`: bảng kế hoạch thi công độc lập WBS, quản lý V1 và các phiên bản điều chỉnh, Gantt và PDF.
- `Tiến độ`: load chấm công/dữ liệu thực tế theo ngày, PM xác nhận và tính phần trăm hoàn toàn theo WBS.

Tab `Sản lượng` riêng đã được bỏ khỏi điều hướng. Các phần bên dưới còn nhắc đến tab này chỉ mô tả dữ liệu lịch sử; thao tác mới thực hiện tại `Kế hoạch tiến độ → Tiến độ`.

# Thiết kế trang Hôm nay — bản thử 40080

Người đọc: người duyệt giao diện, Dev / AI agent. Trạng thái: đã áp dụng và nghiệm thu chức năng trên 40080; chờ người dùng chốt, chưa production.

## Phạm vi và phê duyệt

- Người dùng yêu cầu dùng skill đã cài để thiết kế rõ ràng, chi tiết hơn và phá cách; sau khi xem phác thảo desktop/mobile đã xác nhận: “duyệt áp dụng lên 40080”.
- Tiếp tục worktree `giao-dien-huong-dan`, base `296c9331a015bb630e5ee341054983956c03dbb5`. Chỉ thay trình bày Hôm nay của UI mới; menu/shell hiện có, classic, dữ liệu, công thức và quyền giữ nguyên. Chưa cho phép push, PR hoặc production.
- Bốn tính năng thông báo/giao việc/lặp/điều hành vẫn tạm ngưng. Không đưa lại sáu KPI cũ; không coi dự án, cảnh báo hoặc câu hướng dẫn là số đầu việc được giao.

## Direction contract

**THESIS:** “Bản tin cá nhân + sổ dự án”: người xem nhận diện dự án bằng mã/tên, đối chiếu phụ trách, hạn và tiến độ, rồi mở đúng dự án. Không xếp thêm các hộp tổng hợp lặp số liệu.

**OWN-WORLD:** kế thừa hệ thống QLDA, font hiện có, màu `--primary` (bản sáng hiện tại `#0a7fa0`), chữ `--ink` (`#142033`), nền `--panel` và đường `--line`. Bề mặt phẳng, đường phân nhóm mảnh; mã dự án dùng monospace vì là mã định danh. Màu đỏ chỉ nhấn tình trạng chậm; thanh tiến độ teal, không lặp cảnh báo bằng nhiều mảng đỏ.

**STORY:** lời chào theo tài khoản → chọn bộ lọc có số lượng và đơn vị dự án → quét hàng có nhãn → mở gợi ý đối chiếu tại chỗ hoặc mở chi tiết. Không biến nhận định thành lệnh điều hành hay tạo việc mới.

**FIRST VIEWPORT:** lời chào ở trái, ngày và cấu hình cách xưng hô ở phải; dưới là sổ dự án với năm vùng đồng hàng: mã/tên, PM/chủ đầu tư, hạn/tình trạng, tiến độ, mở chi tiết. Gợi ý mặc định thu gọn. Mobile xếp lại theo nhóm, không ép bảng desktop nhỏ lại; ngày dùng Asia/Ho_Chi_Minh. Giữ lối tắt Leader/Support theo quyền.

**FORM:** scope bolder/layout trong visual world hiện có, không thay nhận diện toàn ứng dụng. Áp dụng Impeccable (Operate/craft-floor), Taste app-screens (Editorial greeting, seed `1384359300`) và khảo sát Popular Web Designs. Phác thảo đã duyệt: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/today-redesign/proposal-1440.png` và `proposal-390.png`. Các mẫu KPI tiles, sell-out-strip, sidebar mới hoặc cột cố định 1100px từ thư viện bị loại vì sai dữ liệu/phạm vi/ràng buộc HD–4K của QLDA; không có concept-seed mới vì đây không phải thay visual world.

**FINISH:** kiểm bản thực desktop/tablet/mobile và dark; mở/đóng gợi ý, cấu hình xưng hô, biểu đồ; lọc/phân trang/CTA/quyền; review độc lập và ghi bằng chứng. Không tuyên bố review pixel khi công cụ không đọc được ảnh. Chưa có nghiệm thu production.

## Interface giữ nguyên

`QldaToday.build`, `getProjectSignal`, `getProgress`, `getPriorityScore`, `isCompletedProject`, `projectDetailHash`; một dự án một dòng, bỏ hoàn thành, priority tăng dần. Giữ `#todayProjectsSection`, `#todayProjectList`, `#todayProjectsPager`, `data-today-project-filter`, session/preference theo ID tài khoản và bộ phân trang 10/20/50. Scope CSS chỉ `html.v3 #summaryView.today-organized`, không ghi đè `.is-hidden` khi chuyển trang.

## Thanh tiến độ dự án — đường ray tỷ lệ

- Phê duyệt: người dùng yêu cầu “triển khai ngay” thanh tiến độ sáng tạo hơn bằng skill đã cài. Chỉ thay vùng tiến độ của từng dòng Hôm nay, không đổi công thức hoặc trạng thái dự án.
- Giữ nguyên `Math.round(clampProgressPercent(item?.progress ?? getProgress(project)))` hiện có. Một giá trị cấp cho text, `--today-progress`, chiều rộng fill và ARIA; không có số đếm chạy từ0 để giả quá trình tải.
- Thiết kế: nhãn % capsule, rail12px, ba vạch25/50/75, con trỏ nằm trong hai đầu và thang0%/100%. Zero trung tính (kể cả dark), fill0 thực sự bằng0;100 chỉ là tỷ lệ, không gắn huy hiệu duyệt/nghiệm thu.
- Scope `.today-project-meter` dưới `html.v3 #summaryView.today-organized`; không đổi các thanh tiến độ ở tab khác/classic. Không dependency mới, gradient, shimmer/pulse hoặc animation vô hạn; hỗ trợ reduced motion và role `progressbar`.
- Code được kiểm `adf799a28ee8217173c4bd94d5d4a570f3f0c51a`; dữ liệu thật/fixture/ARIA/tỷ lệ/contrast được kiểm ở14 cấu hình. Bằng chứng ở scratch `qlda-uat-ui/today-progress/`. UAT phophong/support401 nên chưa nghiệm thu hai tài khoản này ở lượt hiện tại.

## Bằng chứng

- Mã được kiểm: `3b45d4132737088e015b3f256f9c0796722e0bfa`. Architect review và tích hợp W1 markup (`c9bc2b4` → `ba10b41`) và W2 CSS (`86cbaaf` → `e142af9`), rồi sửa gọn mobile/tương phản/fallback-interface và tăng cache version.
- Kiểm thực tế: `verify-live.cjs` 147 checks/11 cấu hình; `finish-check.cjs` 105 checks/7 cấu hình; `detail-check.cjs` ghi hình học, trạng thái mở và tương phản chữ lấy mẫu light/dark. `npm run check`, `git diff --check`, `safety-check.cjs` và `regression-ui.cjs` đạt. Regression UI đổi locator nút header đã bỏ sang link danh mục hiện có, không bỏ assertion.
- Review độc lập `sa-0-9ce89269` không nêu blocker trong code/evidence. Pixel review unknown vì reviewer không có công cụ đọc ảnh; không coi DOM geometry là so sánh pixel. Hàng pager riêng và cascade responsive là điểm bảo trì/khác biệt nhỏ được ghi nhận, không lỗi dữ liệu hay tràn ngang.
- Giữ markup CTA cũ có chủ đích cho đường fallback khi helper lỗi; chỉ ẩn lối tắt trùng ở chế độ organized. `todayProjectDateIso` và `formatDate` đều dùng cùng `parseDate`, không chuyển ngày theo hai parser khác nhau.
- Impeccable detector exit 2 do ba cảnh báo Arial ở mã xuất/báo cáo ngoài scope; không có finding CSS. Không tuyên bố detector toàn ứng dụng pass, không sửa phần khác để làm sạch cảnh báo.

- Phác thảo dùng ba dòng lấy từ UI stack thử, không bịa số liệu: `source-snapshot.json` trong thư mục scratch nói trên.
- Script, ảnh và kiểm thử bản thực sẽ lưu cùng thư mục `today-redesign/`, không đưa ảnh/test tạm vào repo.

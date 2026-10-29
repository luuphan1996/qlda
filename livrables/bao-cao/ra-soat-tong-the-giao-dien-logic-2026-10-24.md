Người đọc: chủ dự án QLDA (người dùng Claude Code), Phó bộ phận. Cập nhật: 2026-10-24.

# Rà soát tổng thể giao diện, UX và logic QLDA

## Cách rà

- Dựng stack thử từ bản sao code và bản dump DB prod ngày 24/10. Không ghi gì vào prod; stack thử đã xoá sau khi rà.
- Chụp màn hình bằng Playwright theo 4 vai trò: BLĐ (phophong), PM (longnd), Leader (linhntt), Admin. Rà cả máy tính (1440px) và điện thoại (390px). Script chặn mọi request ghi.
- Đọc mã: `project-startup.js`, `product-intelligence.js`, `permission-matrix.js`, `app.js`, `styles.css`. Đối chiếu với `audit_logs` và `attendance_entries`.
- **Chưa sửa mã nào.** Mọi đề xuất bên dưới đều chờ người dùng chốt.

## P0: đang chặn vận hành trên prod

### 1. Gate "Thiết lập dự án bắt buộc" khoá 10/12 dự án đang chạy

- Lúc 14:08 ngày 23/10, `project-startup.js` lên prod (Codex). Từ đó project-service trả **403 `PROJECT_SETUP_REQUIRED`** cho mọi thao tác khi dự án chưa đủ 4 bước (`server.js` khoảng dòng 17981).
- Mười dự án đang chạy đang bị chặn:
  - FTC2026 ở bước "Kế hoạch → công việc".
  - 9 dự án còn lại ở bước "Profile lương".
- Leader không có quyền thiết lập, nên **không chấm công, không gửi đề nghị chi phí được**. Khi mở dự án, Leader bị đẩy về danh sách.
- PM cũng không duyệt được chấm công, vì bước "wbs" chỉ cho ghi vào `construction-plans`, `milestones` và `wbs`.
- Bằng chứng:
  - Trước gate, FTC2026 có khoảng 16 dòng công mỗi ngày (22/10 và 23/10 lúc 08:08).
  - Sau gate, Leader Linh đăng nhập lúc 14:55 ngày 23/10 và 15:06 ngày 24/10, nhưng **không có dòng nào**.
- Ngày 23/10 đã chốt rằng luồng mới chỉ áp dụng cho dự án trống. Gate hiện tại đi ngược quyết định này.

## P1: logic và số liệu sai, gây hiểu nhầm

| # | Vấn đề | Bằng chứng |
|---|---|---|
| L1 | **Cảnh báo "quá hạn" giả.** Dự án tự tạo từ HCNS lấy ngày bắt đầu = ngày kết thúc = 29/09 và không có PM, nên bị báo "Chậm 25 ngày". | BLĐ thấy 9 dự án quá hạn; ít nhất 6 trong số đó là ngày giữ chỗ |
| L2 | **Dự án đã hoàn thành vẫn nhận chấm công và vẫn sinh việc chờ.** | 24/10, Leader Xuân nhập và xoá công trên FCLVPUBND_DNI (`completed`). Hàng đợi BLĐ còn "139 dòng chờ PM duyệt" ở FB03_LĐ (`completed`) và "8 dòng chờ 101 ngày" ở FTA-DNG2026 (`completed`) |
| L3 | **Ba con số tiến độ khác nhau** trên cùng dự án FTUVL. | Đầu trang ghi 4,2%. Lũy kế 531.642/5.313.739 là 10%. Scan A4 ghi 31,2%. FTUVL chạy 7 tuần, có sản lượng nhưng **0 dòng chấm công** |
| L4 | **Dự báo hoàn thành vô lý.** Tổng `requiredFte` các công đoạn bị kẹp ở 500, nên ra "500 FTE hiệu dụng, còn 1 ngày làm việc, xong 26/10, trong hạn". Kịch bản "Bổ sung nguồn lực" vẫn là 500, trùng với kịch bản hiện tại. | `product-intelligence.js:144-160`. Cùng màn hình lại ghi "Điểm dữ liệu 18/100 · E · Chặn phát hành báo cáo" |
| L5 | KPI "Đang thực hiện" = dự án đang chạy **trừ** dự án quá hạn. Ngay dưới, danh sách "đang hoạt động" lại có 12 dự án. | BLĐ: "Đang thực hiện 3"; Leader FTC2026: "Đang thực hiện 0" dù đang làm dự án |
| L6 | Dữ liệu thử còn trong prod: "Dự án chậm cần lãnh đạo xử lý" (không có mã), TNPM, TNOT, tài khoản `test09`, `openclaw-review`. FSIHCM (văn phòng) và KHO_PHOQUANG đang được tính là dự án. | Bảng `projects`, `identity_users` |
| L7 | FTHUDN2026 có PM và Leader là cùng một người (NV041), tài khoản vai trò Leader. 275 dòng công chờ "PM duyệt" chưa rõ ai duyệt. | Hàng đợi BLĐ |

## P2: giao diện và UX

| # | Vấn đề | Đề xuất hướng (chờ chốt) |
|---|---|---|
| U1 | **Quá tải tín hiệu.** BLĐ có 179 việc trong hàng đợi, trong đó 139 việc "cần theo dõi", và chuông báo 99+. Một dự án có 30 "vấn đề dữ liệu". | Gom theo dự án, mặc định chỉ hiện Gấp và Chờ duyệt, ẩn mục bị dữ liệu giả gây ra |
| U2 | **Bốn chỗ thông báo trùng nhau:** Trung tâm điều phối (Hôm nay), Hộp việc (0 việc, gần như không dùng), chuông, nút "Tập trung điều hành". | Gộp còn 1 hộp việc + chuông |
| U3 | Trang Hôm nay **lặp KPI**: 3 thẻ trên cùng và khối tối bên dưới cùng hiện "Đang thực hiện" và "Tiến độ TB". Leader cũng thấy màn "cần lãnh đạo chú ý". | Mỗi vai trò có trang Hôm nay riêng; Leader mở thẳng vào "Chấm công hôm nay" |
| U4 | Đầu trang chi tiết dự án ghi "KẾ HOẠCH CÔNG VIỆC" ở mọi tab. Chữ "Mục dự án: Điều hành" lặp 3 lần. Điều hướng hai tầng (4 nhóm × tab con). | Breadcrumb đúng tab; điều hướng 1 tầng |
| U5 | **Điện thoại:** phần đầu dự án chiếm khoảng 45% màn hình trước khi tới nội dung. Hàng tab bị cắt ("Nguồn…", "Th…"). Nút "+ Chấm công ngày" nằm thấp. | Thu gọn header khi cuộn; chấm công là nút chính |
| U6 | Thẻ người dùng của PM ghi "Leader · Quản lý dự án" kèm huy hiệu "Cấp 4 · Cao thủ khảo sát", gây rối vai trò. | Chỉ hiện vai trò hệ thống; huy hiệu đặt trong hồ sơ |
| U7 | CSS không nhất quán: `styles.css` 19 nghìn dòng, 326 mã màu, 142 cỡ chữ, 181 `!important`. `app.js` nặng 1,5 MB trong một file. | Lập bộ token màu và cỡ chữ; làm dần theo từng màn hình, không viết lại một lần |
| U8 | SPEC ghi "13 tab", thực tế là 4 nhóm với 14 tab con. Lỗi 404 ảnh đại diện lặp lại trên mọi trang. | Sửa SPEC; bỏ lỗi 404 |

## Câu hỏi cần người dùng chốt

Xem phần trả lời trong phiên. Các điểm P0 và L1–L3 phải chốt trước, vì đó là hành vi nghiệp vụ, không chỉ là giao diện.

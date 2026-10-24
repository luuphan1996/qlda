# Yêu cầu hệ thống QLDA

Người đọc: Dev / AI agent, Phó bộ phận. Cập nhật: 2026-10-24.
Tài liệu này tóm tắt **cái hệ thống phải làm**. Chi tiết nghiệp vụ nằm trong các BRD được dẫn ở từng mục. Khi BRD và SPEC khác nhau thì BRD mới hơn là chuẩn; khi đó sửa SPEC cho khớp.

## 1. Mục đích

QLDA quản lý các dự án **số hóa và chỉnh lý tài liệu lưu trữ** của phòng TKDA: kế hoạch, công việc (WBS), sản lượng, chấm công, nhân sự, thiết bị, chi phí, nghiệm thu. Ba mục tiêu:
- BLĐ nhìn thấy tiến độ và rủi ro thật.
- PM và Leader vận hành hằng ngày trên một nơi duy nhất.
- Chi phí và lương khớp với HCNS.

## 2. Người dùng và vai trò

| Vai trò (mã) | Việc chính |
|---|---|
| Ban lãnh đạo / Phó bộ phận (`department-leadership`) | Duyệt kế hoạch, xem điều hành, duyệt chi phí |
| Quản trị (`project-admin`) | Cấu hình, tài khoản, tài sản, sao lưu |
| PM (`project-manager`) | Lập kế hoạch, quản lý dự án, duyệt đề nghị chi phí |
| Leader (`project-leader`) | Chấm công hằng ngày, đề nghị thanh toán / công tác phí |
| Support (`project-support`) | Hỗ trợ, chủ yếu xem |

Ma trận quyền: `services/web-admin/src/permission-matrix.js`. Server kiểm tra lại quyền: `access-scope.js`, `project-membership.js`.

## 3. Chức năng

| Phân hệ | Route | Yêu cầu chính | Nguồn chi tiết |
|---|---|---|---|
| Dự án | `#/qlda` | Gồm 13 tab: Tổng quan, Công việc/WBS, Sản lượng, Kế hoạch, Rủi ro, Hợp đồng, Nghiệm thu, Nhân sự, Chấm công, Thiết bị, Chi phí, Cấu hình, Nhật ký. Dự án mới phải đi qua "Thiết lập dự án" theo thứ tự các bước | `docs/huong-dan-su-dung-cac-tab-du-an.md` |
| Lập kế hoạch | tab Kế hoạch, `#/plan-builder` (ẩn khỏi menu) | Từ khối lượng, định mức và địa điểm, sinh ra timeline, số người, số máy, dự toán (mẫu BM-TKDA-01-05) và Gantt. Luồng duyệt: Nháp → Chờ duyệt → Đã duyệt. Mỗi dự án chỉ có một kế hoạch hiệu lực | `docs/brd-lap-ke-hoach-du-an-2026-10-23.md`, `docs/phuong-an-lap-ke-hoach-du-an-so-hoa-2026-10-14.md` |
| WBS từ kế hoạch | tab Công việc | Đầu việc sản xuất **chỉ sinh ra** khi kế hoạch được duyệt; ghép theo mã công đoạn và địa điểm, không ghép theo tên | `docs/brd-tao-lap-cong-viec-ke-hoach-2026-10-23.md` |
| Chấm công, sản lượng | tab Chấm công / Sản lượng | Leader nhập hằng ngày. Tiến độ suy ra từ chấm công là số liệu chuẩn | hướng dẫn tab, mục 7 và 13 |
| Chi phí | tab Chi phí, `#/summary` | Đề nghị thanh toán và công tác phí đi qua bước PM/Admin duyệt; bảng chi phí; lương lấy theo HCNS | `docs/huong-dan-lay-du-lieu-luong-cong-hcns.md` |
| Điều hành | `#/summary`, `#/work-items` | Tổng quan danh mục dự án, cảnh báo, hộp việc | `docs/phuong-an-quan-tri-tien-do-du-an-so-hoa.md` |
| Sổ tay, mẫu báo cáo | `#/handbook`, `#/report-templates` | Tài liệu nội bộ, khảo sát hồ sơ, mẫu báo cáo | — |
| Tài sản, người dùng, cấu hình | `#/assets`, `#/users`, `#/settings` | Thiết bị, tài khoản, sao lưu / khôi phục (có xác thực lại) | — |

## 4. Tích hợp

| Hệ thống | Chiều | Mục đích | Cấu hình (tên biến trong `.env.server`) |
|---|---|---|---|
| HCNS / check-in API | vào | Danh mục nhân sự, chấm công, yêu cầu dự án; tự tạo dự án lúc 00:00 hằng ngày | `CHECKIN_API_URL`, `CHECKIN_API_KEY`, `HCNS_PROJECT_REQUEST_API_*` |
| Xuất dữ liệu lương | ra | HCNS lấy dữ liệu lương / công | `HR_PAYROLL_API_KEY`, `HR_PAYROLL_REQUIRE_HTTPS` |
| Email khôi phục mật khẩu | ra | identity-service gửi thư | `.native/email-recovery.credentials.json` |
| Cloudflare Tunnel | vào | Public `https://ql-tkda.cloud` → 127.0.0.1:18080 | `~/.cloudflared/config.yml` |

## 5. Yêu cầu phi chức năng

- **Bảo mật**:
  - Secret chỉ nằm trong `.env.server` và `.native/`, không bao giờ có trong code hay tài liệu.
  - Đăng nhập có giới hạn số lần thử. Phiên tối đa 1 ngày. Mật khẩu phổ biến bị chặn (`identity-service`).
  - Restore phải xác thực lại mật khẩu và thu hồi mọi phiên đăng nhập.
- **Dữ liệu**:
  - Backup tự động lúc 21:00 hằng ngày. Giữ 7 bản trên NAS và 3 bản trên máy.
  - Không đổi đường dẫn NAS, vì `file_attachments` lưu đường dẫn tuyệt đối.
- **Sẵn sàng**:
  - Một máy chủ (`192.168.1.14`), dịch vụ `qlda.service` chờ NAS sẵn sàng rồi mới khởi động.
  - Health tại `/health`; trạng thái `degraded` khi có file đính kèm bị thiếu.
- **Ngôn ngữ**: giao diện và thông báo bằng tiếng Việt có dấu.
- **Thiết bị**: dùng được trên máy tính và điện thoại (Leader chấm công trên điện thoại).

## 6. Ràng buộc kỹ thuật

- Node.js, không framework. `server.js` của project-service là router chính (khoảng 1 MB). PostgreSQL 16 bản native (`.native/pg-root`).
- Web-admin là JS thuần, phục vụ thẳng từ `src`, không cần build.
- Migration tự áp khi project-service khởi động; chỉ được thêm, không sửa migration cũ.
- Repo **không có bộ test** (theo quyết định 24/10/2026); kiểm chứng trên stack thử.

## 7. Ngoài phạm vi

Theo quyết định 01/10/2026: chấm công QR giấy / offline, link tracklist công khai, Báo cáo nhanh.

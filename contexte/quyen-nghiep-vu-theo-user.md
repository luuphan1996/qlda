# Quyền nghiệp vụ bổ sung theo nhân sự

Người đọc: BLĐ, Admin dự án, người kiểm duyệt và kỹ thuật.
Phạm vi người dùng đã duyệt: bản thử 40280; chưa push/PR/production.

## Cách dùng

Vào **Quản trị tài khoản và phân quyền → Phân quyền theo nhân sự** bằng tài khoản BLĐ hoặc Admin dự án.
1. Tìm/chọn nhân sự theo tên, mã hoặc username; không dùng họ tên để tự xác định tài khoản.
2. Chọn vai nghiệp vụ nếu cần. Đổi vai cần xác nhận rõ vì áp dụng toàn bộ quyền mặc định của vai mới; bổ nhiệm Admin dự án có quyền rộng hơn một quyền duyệt riêng.
3. Chọn dự án, chọn quyền bổ sung, xem tổng hợp mọi dự án và quyền nền (chỉ đọc).
4. Nhập lý do, Lưu. Gỡ quyền bổ sung chỉ gỡ custom, không thu quyền mặc định của role.

Chỉ bốn vai nhận: Admin dự án, PM, Leader, Support. Không tự cấp cho mình; không bổ nhiệm BLĐ/Admin hệ thống qua tab này; không có checkbox mật khẩu, tài khoản kỹ thuật, backup/restore. Quyền cấp vai nghiệp vụ được BLĐ và Admin dự án sử dụng theo quyết định người dùng.

## Sáu quyền hiện có

- `cost.payment.pm_review`: kiểm tra đề nghị thanh toán bước PM.
- `cost.payment.final_review`: duyệt cuối đề nghị thanh toán.
- `cost.travel.pm_review`: kiểm tra công tác phí bước PM.
- `cost.travel.final_review`: duyệt cuối công tác phí.
- `attendance.update`: cập nhật chấm công theo phạm vi dự án, không bỏ khóa ngày/hạn sửa.
- `attendance.review_day`: duyệt công theo ngày, không nối sang duyệt kỳ lương/chi phí lương.

Tất cả custom gắn với đúng UUID dự án. Grant không tự tạo quyền xem dự án: backend vẫn kiểm quyền truy cập hiện có. Một số thao tác (đặc biệt cập nhật công) đã có theo quyền thành viên; thu hồi custom không lấy đi quyền nền đó. Không sửa các predicate toàn quyền Admin hoặc mở lương bằng một grant.

Người duyệt custom thấy hồ sơ đã gửi đúng loại trong dự án, không thấy bản nháp của người khác. Không tự duyệt hồ sơ mình lập bằng custom. PM và duyệt cuối là hai quyền độc lập. Sau thu hồi, yêu cầu API tiếp theo bằng token cũ bị chặn; UI cập nhật `/me` khi mở dự án và trước thao tác duyệt. Không cần cấp token mới.

## Hai đường đổi vai khác nhau

- **Tab cấp quyền nghiệp vụ:** đổi vai có xác nhận, giữ/gỡ grant theo lựa chọn đang hiển thị, tăng version và audit trong transaction.
- **Quản trị tài khoản kỹ thuật (generic PUT user):** đổi vai thật sự tự thu hồi mọi grant đang active, tăng version kể cả grant rỗng, ghi audit `business_access_revoke_on_role_change` trong cùng transaction. Vai được đưa trở lại cũng không làm quyền cũ sống lại. Chỉ sửa hồ sơ/email không thu hồi custom. Cả hai đường dùng chung advisory lock và chặn ghi đè version cũ.

Audit thất bại ở đường đổi vai kỹ thuật thì rollback cả role/grants/version. Các guard tự đổi vai, quản trị Admin kỹ thuật cuối cùng và quyền PM cấp dưới vẫn giữ.

## Mã và dữ liệu

- Migration `025_user_business_permissions.sql`: chỉ thêm bảng version và lịch sử grants; không đổi user/role/dữ liệu cũ. Đã thử khởi tạo đồng thời/idempotent trên DB thử.
- `platforms/shared-libraries/node/business-user-permissions.js`: catalog/predicate chung.
- `services/identity-service/src/business-user-access.js`: API catalog, xem/cấp quyền; transaction, version, audit. Quyền bổ sung tách khỏi mảng role mặc định.
- `services/project-service/src/server.js`: đọc grant tươi mỗi request, kiểm cùng predicate tại route và helper; không mở payroll/salary.
- `services/web-admin/src/business-user-access.js`: tab riêng; `app.js`: nút duyệt và phiên quyền mới.
- `GET /projects/:id/cost-review-budget?costType=leader|payments&excludeId=...`: chỉ người có quyền duyệt cuối đúng loại/dự án; trả tổng đã dùng theo mục và tiền chưa phân bổ, không trả dữ liệu lương cá nhân. UI custom dùng tổng này thay vì tự cộng từ kho đã bị redaction. Dữ liệu legacy chưa gán mục được theo dõi là unallocated, không coi là đã phân bổ.

## Kiểm thử thực tế

Trên mã tích hợp `1dc52bd`:
- `BROWSER=1 IAM_TEST=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/custom-verify.cjs`: **132 checks, exit 0**. Có cấp/thu hồi/đổi role qua browser, giữ grant dự án khác, reason-only không lưu no-op, focus, scope/type/stage, salary deny, token cũ sau thu hồi, duyệt ngày không sinh lương, mở modal và bấm Duyệt dòng → server approved, IAM role-change không tái kích hoạt grant, version, ghi đồng thời, audit lỗi rollback.
- `BROWSER=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/verify.cjs`: **82 checks, exit 0**, hồi quy hai nhóm Admin và guard cuối cùng với UUID viết hoa.
- Typecheck/cú pháp web và cú pháp hai service đã kiểm; kiểm lại ở trạng thái chốt. Bằng chứng/ảnh trong cùng thư mục scratch; không lưu token vào báo cáo.
- Các actor/hồ sơ/chứng từ là fixture được tạo thật trên stack thử, không phải kết quả API giả. Xóa fixture sau kiểm tra, không ghi lên production.

## Giới hạn

Không phải hệ thống deny/override quyền mặc định, không phải mở tất cả domain trong ma trận. Chưa thêm thời hạn grant/ủy quyền tạm; chưa thay quy định tự duyệt của Admin theo role cũ. Các đường chi phí cũ ngoài scope vẫn cần rà riêng. Không chạy phục hồi backup thật trên UAT; stack có health degraded nền (DB/storage ok). Kỹ thuật có quyền IAM vẫn là vai tin cậy, không coi tách giao diện là chống người vận hành cố ý lạm dụng.

Production cần duyệt riêng, migration và restart đúng hai service, đối chiếu tài khoản kỹ thuật/nghiệp vụ theo tài liệu tách nhóm. Rollback code không tự thu hồi grant đã cấp: phải có kế hoạch dữ liệu/vai và kiểm tra quyền sau rollback, không DROP bảng lịch sử.

# Phê duyệt thay đổi và phối hợp

Áp dụng mọi phiên, kể cả agent phụ và worktree. Đây là lựa chọn trực tiếp của người dùng ngày 2026-10-24; nếu quy trình cũ cho phép sửa rồi mới duyệt triển khai, áp dụng yêu cầu chặt hơn dưới đây.

## Phạm vi và người dùng

- QLDA phục vụ nội bộ Ban giám đốc, PM, Leader và nhân viên. Chỉ chủ dự án dùng Claude Code.
- Đầu ra: mã nguồn, kiểm thử, tài liệu, báo cáo đánh giá và hỗ trợ vận hành; tài liệu và kết quả lưu theo MAP.md trong livrables/.

## Duyệt trước khi sửa mã nguồn

1. Tự đọc tài liệu, kiểm tra hiện trạng không làm thay đổi dữ liệu, chẩn đoán và lập kế hoạch ngắn.
2. Trước mọi thay đổi mã nguồn, trình mục tiêu, file/phạm vi dự kiến, cách kiểm chứng và ảnh hưởng; chờ người dùng duyệt rõ ràng. Áp dụng cả staging, worktree, script, hook và mã kiểm thử. Không coi việc duyệt triển khai là duyệt sửa mã.
3. Sau khi được duyệt, tự thực hiện và kiểm chứng trong đúng phạm vi. Không hỏi lại cho từng file đã được duyệt; mở rộng phạm vi phải xin duyệt bổ sung.
4. Duyệt sửa mã không đồng nghĩa duyệt triển khai production, xóa dữ liệu hay đẩy mã lên GitHub. Các bước này phải được người dùng cho phép riêng, trừ khi đã cho phép rõ trong cùng nhiệm vụ.
5. Cập nhật tài liệu Harness theo yêu cầu được phép trong phạm vi yêu cầu đó. Không sửa mã nguồn để hoàn thiện Harness khi chưa được duyệt.

## Nghiệp vụ và dữ liệu

- Phân quyền và lương phải theo đúng dự án. Đối chiếu mã dự án và mã nhân viên; không ghép theo tên, tự gán PM hoặc ghi đè PM hiện có.
- Không thay thế thành viên đã xác nhận hoặc giờ công lịch sử bằng dữ liệu đồng bộ HCNS.
- Bảng lương sinh từ chấm công luôn giữ trạng thái nháp, không tự phê duyệt.
- Không kiểm thử thao tác ghi trên production. Báo rõ kiểm tra đã chạy, kết quả, giới hạn và lỗi nền; không tuyên bố toàn bộ hệ thống đạt nếu chưa kiểm chứng.
- Không đọc/in/commit secrets; tuân thủ bao-mat.md và giữ nguyên dữ liệu hiện có.

## Song song

- Có thể dùng agent phụ khi phù hợp; giao rõ nhiệm vụ, đầu vào, đầu ra và phạm vi. Agent phụ chịu cùng yêu cầu phê duyệt.
- Agent chỉ đọc có thể rà soát độc lập. Phiên sửa mã phải có worktree, branch, .phien và phạm vi đã duyệt; tránh cùng sửa một file.
- Khi chưa có Git, chỉ song song công việc chỉ đọc; chưa chạy các phiên sửa mã chung trên cây production.
- Review, kiểm chứng và giải quyết xung đột trước khi merge; worktree không bảo đảm hết xung đột. Không giao agent quyền tự duyệt, merge hay triển khai.

Đây là quy tắc làm việc bằng hướng dẫn, không phải một cơ chế hook tự xác minh sự phê duyệt. Hook hiện có là lớp bổ sung, không bảo đảm chặn mọi cách gọi công cụ.

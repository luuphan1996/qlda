# Kiểm chứng giao diện v3 và Nhật ký — 31/10/2026

Người đọc: chủ dự án, người review PR và người triển khai QLDA.

## Phạm vi và bản gốc

- Workspace: `/home/fsi/QLDA/.claude/worktrees/giao-dien-v3-bo-cuc`.
- Branch: `feature/giao-dien-v3-bo-cuc`; base production/main: `9bab309`.
- Các commit trước phần Nhật ký: `6cf4619`, `20d8fad`, `a5941cd`.
- Người dùng đã duyệt giao diện và yêu cầu triển khai; quy trình dự án vẫn yêu cầu người dùng merge PR và chạy `scripts/deploy-git.sh`.
- Không sửa/restart production. Không thay schema, dependency manifest hay lockfile.

## Nội dung

1. Icon mới, ẩn dải thống kê ở UI mới, thu gọn cột dự án, menu dự án căn giữa, bố cục HD–4K.
2. Chuẩn hóa khung nội dung các tab; tạm bỏ Hợp đồng, Rủi ro, Nghiệm thu khỏi menu, giữ dữ liệu.
3. Nhật ký: actor, thời điểm, tên đối tượng, bảng trước/sau; bộ lọc và phân trang server-side; thiếu dữ liệu lịch sử phải phân biệt với giá trị rỗng. IP/mã nội bộ trong mục Chi tiết kỹ thuật thu gọn.
4. Bổ sung snapshot nhân sự và chi phí; thống nhất quyền hai endpoint Nhật ký chỉ Admin dự án/Ban lãnh đạo phòng.
5. Sửa kẹt tải do thiếu AUDIT_PAGE_SIZE, cập nhật UI sau abort, timeout 15 giây có nút thử lại, AbortController thay các API AbortSignal static mới để tăng tương thích.
6. Tiến độ hiện tại: nhãn + số lớn + thanh, nút Cập nhật tiến độ riêng; không sửa công thức hay quyền.

## Kiểm tra do Architect thực hiện

- `npm ci --ignore-scripts --no-audit --no-fund` trong web-admin worktree: exit 0, cài 23 package; manifest/lockfile không đổi.
- `npm run check` trong web-admin worktree: exit 0, gồm `tsc --noEmit` và `node --check src/app.js`. Người dùng cũng chạy lại và không có lỗi.
- `node --check services/project-service/src/server.js`: exit 0.
- `git diff --check`: exit 0.
- `audit-upgrade/helper-check.js`: 20/20, exit 0. Filter ngày/SQL bind, snapshot whitelist, phân trang. Giữ default limit 200 và max 500 như client cũ.
- `PROJECT_ID=c62ac6cb-79ac-44bd-a4f6-308c2abb8b87 node audit-upgrade/live-api.js`: 10/10, exit 0 trên DB thử. Gồm envelope/count, phân trang không trùng mẫu, mảng tương thích, ngày lỗi 400, quyền từ chối, ngày Việt Nam và các filter; thực sự cập nhật ghi chú nhân sự, đọc log actor/before/after, gửi khôi phục giá trị ban đầu.
- Browser Nhật ký: request thật 200, dự án mẫu hiện 3/3; chặn API để thử lỗi 503 và treo request để thử timeout 15 giây đều kết thúc busy và hiện retry. Không coi response mô phỏng lỗi là dữ liệu nghiệp vụ thật.
- Tiến độ: 14 cấu hình viewport/theme (390/620/932/1366/1920/2560/3840, sáng/tối); không overflow/pageerror; classic giữ nhãn cũ. Fixture layout 42,3% cho tỷ lệ thanh 42,2987%; không ghi dữ liệu thật. Tương phản chữ/nền đo được 16,35:1 sáng, 15,36:1 tối.
- Các đợt trước: 91 trường hợp tab/view/theme; rail 23/23; ẩn ba tab kiểm desktop/mobile. Đây là bằng chứng theo từng giai đoạn, không khẳng định đã chạy lại mọi phép kiểm trên revision cuối.

## Rà soát Worker và xử lý

- Backend: `audit-backend/attempt1`, `sa-0-135a5714`: bàn giao code, Architect review diff và chạy API thật.
- Frontend: attempt1 không có code; attempt2 `sa-0-78594861`: bàn giao code, Architect bổ sung sửa loading, giá trị thiếu và thông tin kỹ thuật.
- Tiến độ: `progress-header-ui/attempt1`, `sa-0-eaecc6b6`: bàn giao hai file; Architect xác minh app.js không đổi so snapshot và chạy browser.
- Review trước PR: `predeploy-audit-review/attempt1`, `sa-0-8cd4962c`: tìm blocker snapshot nhân sự dùng sai khóa. Architect sửa lookup khớp chính xác `(project_id, employee_code)` của upsert và chỉ dùng before khi ID trùng; sửa thêm AbortController và pager lúc loading. Đã chạy lại API nhân sự và UI success/timeout sau sửa.
- Worker model theo completion: deepseek-v4.1-flash. Usage/chi phí chi tiết: unknown.

## Giới hạn và rủi ro

- Chưa xác nhận end-to-end toàn bộ thao tác chi phí create/update/delete, toàn bộ 121 caller audit hoặc mọi vai trò.
- logAudit còn fire-and-forget: ghi nghiệp vụ thành công vẫn có thể thiếu log nếu INSERT audit lỗi; không có đảm bảo transaction chung.
- Snapshot staff không chứa lương/email/phone/hrProfile; không dựng lại before/after cho lịch sử cũ thiếu dữ liệu.
- Stack thử health degraded do thiếu 17 file đính kèm trong bản sao thử; database/storage vẫn OK. Không suy ra production lỗi từ trạng thái này.
- Ảnh và số đo không thay thế đánh giá thẩm mỹ; người dùng đã xác nhận giao diện ổn.

## Artifact tại máy

Dưới `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/`:
- `v3-bo-cuc/{truoc,sau,dong-nhat-v2}/`: ảnh, metrics và script tab/khung.
- `audit-upgrade/`: helper-check.js, live-api.js, api-results.json, predeploy-ui-success.json, predeploy-ui-timeout.json, technical-details-check.js.
- `progress-header/`: snapshot trước sửa, check.js, results.json, ảnh sáng/tối.

Artifact scratch có thể bị dọn theo chính sách cache; báo cáo này không chứa token, thông tin đăng nhập hay dữ liệu cá nhân của mẫu thử.

## Triển khai và hoàn tác

Sau khi PR được review, CI đạt và người dùng merge:

```bash
cd /home/fsi/QLDA
bash scripts/deploy-git.sh --kiem-tra
bash scripts/deploy-git.sh
```

Cần restart project-service; không có migration/dependency/gateway thay đổi. Script triển khai chịu trách nhiệm fast-forward, restart và health/hoàn tác nếu restart lỗi. Sau đó kiểm đăng nhập, mở dự án, tiến độ, Nhật ký và quyền. Nếu cần hoàn tác, người dùng chạy `bash scripts/deploy-git.sh --hoan-tac` và mở PR revert; không tự ghi đè dữ liệu nghiệp vụ.

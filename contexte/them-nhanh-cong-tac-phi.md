# Thêm nhanh ngày công tác phí từ chấm công

Người đọc: người kiểm duyệt, Dev/AI agent. Base `8d39bae722156605e8ce8a3b4e98e7cf85097ad3`.

## Phạm vi đã duyệt và đã triển khai
- Người dùng duyệt phương án chọn người/tháng/mức, lấy ngày có check-in đúng dự án từ DB, tick/bỏ chọn, thêm vào form mà không tự lưu hoặc gửi duyệt.
- API GET `/projects/:id/travel-cost-requests/suggest?leaderId&from&to[&excludeId]`: tối đa31 ngày, chỉ mã NV trực tiếp hoặc mã trong ngoặc cuối, không ghép theo tên. PM phụ trách/Admin dự án/BLĐ chọn nhân sự trong dự án; người lập thông thường chỉ xem công chính mình. Không trả địa chỉ/email/phone.
- Gộp nhiều lượt cùng ngày thành một gợi ý, giữ cảnh báo thiếu check-out. Phiếu nháp/chờ duyệt/đã duyệt cùng người, cùng dự án tạo cảnh báo trùng; không tính phiếu rejected hoặc phiếu đang sửa.
- UI inline trong form Tạo/Sửa công tác phí; chọn mức day/stay/deputy100k/150k/200k trước khi thêm. Ngày5,6,8 thành hai dòng05–06 và08–08, không tính ngày7; ngày đã có trong form không thêm lần nữa. Giữ nhập tay và luồng duyệt trước đây.
- Không migration, không đổi dependency. Khi deploy cần restart project-service và nạp cache mới `20261104-travel-days-v1`.

## Worker và Architect
- `deleg_0fbe194a`: API attempt1 hết lượt ở bước đọc, chưa có code; UI attempt1 có code nhưng chưa commit. Architect đối soát artifact trước khi giao phần thiếu.
- `deleg_20517ee0`: API attempt2 `485d552` → tích hợp `103c89c`; UI checkpoint `0715d9a` → tích hợp `372d6a3`. Worker runtime deepseek-v4.1-flash, usage unknown.
- Architect review toàn diff API và phần chọn/ghép ngày UI; sửa quyền PM phụ trách và bỏ cảnh báo phiếu đã từ chối. Worker completed không thay nghiệm thu cuối.

## Bằng chứng kiểm tra và giới hạn
- Stack40280 được cập nhật, frontend HTTP200 và byte của app.js/index.html/styles.css cùng backend trên disk khớp worktree; không thay production.
- `BROWSER=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/travel-days/api-verify.cjs`: 84 assertion API/browser đạt trước bước finally. Các ca: phân quyền, mã NV trong ngoặc, ngày không hợp lệ, ngày vắng không gợi ý, trùng phiếu/thiếu check-out, bốn cấu hình Admin/new1280, người lập/new390, PM/classic1280, BLĐ/new1280; ghép05–06+08 đúng3 ngày/450000đ; không thêm trùng và không POST/PATCH travel-cost-requests khi chỉ thêm vào form.
- **Lệnh tổng thể vẫn exit1**: đối soát fingerprint dự án/WBS/phiếu sau cleanup fixture không khớp. Đã quan sát PUT cost-store do loadCostStore → persistCostStoreToServer trong code có sẵn lúc tải tab Chi phí. Chưa đối chiếu đầy đủ trường nào thay đổi hoặc kết luận quan hệ nhân quả; không tuyên bố dữ liệu không đổi. Thử bỏ riêng updated_at khỏi fingerprint vẫn không khớp. Không reset/khôi phục DB thử để che lỗi.
- Mini-DOM của Worker exit1 (harness thiếu focus và fixture), không dùng làm bằng chứng đạt.
- Architect tự chạy `node --check` app.js/server.js, `npm run check` web-admin (typecheck), `git diff --check`: exit0 sau tích hợp.
- Người dùng test trực tiếp40280, xác nhận “ổn rồi push nhé”. Đây là chấp nhận trải nghiệm trên preview, không tự thay thế điểm đối soát chưa hoàn tất.
- Artifact kiểm: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/travel-days/` (script, browser-results.json, ảnh, backup mã preview cũ). Scratch có thể tự dọn; không lưu token trong tài liệu/artifact.

## Trạng thái xuất bản
User cho phép push và mở PR. Mở PR **nháp** để giữ rõ điểm đối soát chưa hoàn tất trước khi merge/deploy. Không tự merge, không triển khai production. Production vẫn `8d39bae` tại lần xác minh gần nhất.

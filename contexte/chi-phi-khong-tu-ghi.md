# Chi phí chỉ đọc khi mở — biên bản vá và nghiệm thu 04/11/2026

Dành cho chủ dự án và người vận hành. Phạm vi đã được người dùng trả lời **“duyệt”** sau phương án ba điểm; không sửa công thức tiền, quyền hoặc quy trình duyệt.

## Kết quả trên 40280

- Mở Chi phí/lấy ngày/thêm ngày vào form: không phát sinh request ghi API; form chưa lưu không tạo phiếu.
- Cấu hình lương giống giá trị hiệu lực hiện tại: không UPDATE cấu hình và không làm mới lương nháp. Thay đổi thật vẫn làm mới lương nháp như trước.
- Lưu chi phí: upsert dòng còn tồn tại, giữ `created_at/created_by`, chỉ xóa dòng mutable thực sự vắng khỏi danh sách. Lưu payload không đổi giữ `updated_at` của dòng chi phí.
- ID chi phí thuộc dự án/loại khác bị chặn 409. Cập nhật cấu hình, xóa lương nháp và ghi chi phí chạy trong cùng transaction; test cố tình gây lỗi xác nhận rollback cả ba.
- Cache cũ không được hợp nhất/tự ghi lên server. Bản recovery cũ không bị xóa, nhưng chưa bổ sung giao diện khôi phục; không coi cache là nguồn chuẩn.

## Revision, phân công và review

Base chung: `10829e2a9de1e5b6eec2e32d8d7bde9bb6f8f45c` (`main` đã có PR #29). Worktree tích hợp: `/home/fsi/QLDA/.claude/worktrees/cost-read-no-write`, branch `fix/cost-read-no-write`.

| Task/attempt | Worker/session | Kết quả | Tích hợp |
|---|---|---|---|
| cost-read-ui-W1/1 | batch `deleg_82bdefbe`, task-0; subagent ID không ghi nhận | `8d5fa1981ddece9b707acc15ff40b1a0bf54d4f8`, app.js/index.html | `11dc436`; Architect đã review diff và kiểm trình duyệt |
| cost-write-safe-W2/1 | `sa-1-7e783693`, batch `deleg_82bdefbe` | `b78795bedf7ccfb502acc30ba812347d2e4da1b5`, server.js | `9ad82e796036e3eed9372695d110b84bfaba4a78`; Architect đã review SQL và kiểm PostgreSQL thật |
| cost-safe-review-R1/1 | `sa-0-ef78e5ae`, batch `deleg_1829f1f4` | Review chỉ đọc snapshot `9ad82e7` | Architect đã đối chiếu: không có blocker trong ba điểm; finding JSONB nháp cũ được tái hiện exit1 rồi vá 6 dòng tại `9625f4d`, test đọc lại exit0. Các giới hạn concurrency/GET mặc định được ghi bên dưới |

Worker model được runtime báo `deepseek-v4.1-flash`; usage token **unknown**. Architect `gpt-6.1-sol` tự review/tích hợp và chạy tất cả lệnh nghiệm thu dưới đây. Fake-pool unit của Worker không được cộng vào tổng kiểm thật.

## Lệnh kiểm chứng do Architect chạy

Tất cả trên stack thử 40280/DB37632 hiện hữu; không reset/nạp đè DB. Test ghi dùng dự án UAT riêng, dọn trong `finally`; regression phiếu dùng marker và dọn fixture. Không kiểm ghi trên production.

| Lệnh | Exit | Kết quả |
|---|---|---|
| `node --check services/project-service/src/server.js` | 0 | Cú pháp server |
| `node --check services/web-admin/src/app.js` | 0 | Cú pháp frontend |
| `npm --prefix /home/fsi/.hermes/cache/scratch/qlda-stack-tach-admin/code/services/project-service run check` | 0 | Cú pháp bản đang chạy |
| `npm --prefix /home/fsi/.hermes/cache/scratch/qlda-stack-tach-admin/code/services/web-admin run check` | 0 | `tsc --noEmit` và cú pháp app |
| `node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/travel-days/cost-write-verify.cjs` | 0 | 23 kiểm ghi/idempotency/metadata/rollback/đọc lại lương nháp trên PostgreSQL thật |
| `BROWSER=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/travel-days/api-verify.cjs` | 0 | 85 kiểm API/UI và đối soát sau cleanup; chạy lại sau hồi quy vẫn đạt |
| `node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/attendance-export/config-regression.cjs` | 0 | 55 hồi quy Cấu hình/Nạp tiến độ/lối dẫn cũ |
| `node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/travel-edit/api-verify.cjs` | 0 | 24 hồi quy sửa công tác phí bị từ chối |
| `node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/travel-edit/ui-verify.cjs` | 0 | 53 kiểm UI lưu/gửi lại phiếu, 0 pageerror, 4 cấu hình vai/UI/viewport |
| `git diff --check` | 0 | Không lỗi whitespace |

Tổng 5 suite trên source cuối `9625f4dd5db75fe523e1160997004d8cc4798915`: **240 assertion**, không cộng các lần chạy lại. Bộ 85 đối soát toàn row, **không bỏ `updated_at` hay metadata**, trên `projects`, `project_tasks`, `project_cost_records`, `project_cost_state`, `project_salary_settings`, `salary_periods`; kết quả diff `[]`. Bộ trình duyệt bắt mọi method ghi dưới `/api/`, không chỉ route công tác phí.

Một lệnh `npm run check` ban đầu chạy nhầm root không có package.json, exit254; đã sửa thành manifest service thực tế ở các lệnh trên. Không bỏ qua lỗi để báo đạt.

Bằng chứng bền vững: `contexte/chi-phi-khong-tu-ghi-evidence/`. Harness/ảnh thử giữ ngoài repo ở `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/travel-days/`.

## Giới hạn và rollout

- Hiện chỉ nghiệm thu phạm vi ba điểm và các ca đã liệt kê; chưa kiểm tải đồng thời/quy trình lương toàn hệ thống. Không thay mô hình lưu cache payroll sinh tự động hoặc dọn helper không còn dùng.
- GET cost-store có helper tạo dòng cấu hình lương mặc định nếu chưa tồn tại; đó là khởi tạo cấu hình cũ, không phải tạo/hủy phiếu hoặc bảng lương. Việc xem/lấy ngày trong các ca đã đo không đổi sáu bảng. Không tuyên bố mọi GET của hệ thống đều không ghi DB.
- Không migration/dependency mới. Cache frontend `app.js?v=20261104-cost-read-safe-v1`.
- Production kiểm lại vẫn sạch ở `8d39bae722156605e8ce8a3b4e98e7cf85097ad3`, **chưa deploy PR #29 hoặc bản vá này**.
- Giới hạn concurrency còn tồn tại: bulk PUT toàn state vẫn last-writer-wins; khe đua ID giữa pre-check và INSERT được guard SQL chặn ghi chéo nhưng có thể trở thành no-op thay vì409. Không tuyên bố đã kiểm tải đồng thời hoặc chữa các vấn đề này.
- Architect **accepted_for_40280** cả W1/W2 sau review diff và lệnh kiểm thật; R1 được đối chiếu, finding JSONB được vá/tái kiểm như ghi trên. Xuất bản PR vá theo phương án đã duyệt; người dùng merge trước khi deploy main, không tự merge. Chốt production phải do người dùng mở và còn hiệu lực; không tự gia hạn.
- Backup tự động đã có lỗi nền từ các phiên trước; phải có backup thủ công được kiểm trước deploy. Không sửa hệ thống backup trong bản vá này.

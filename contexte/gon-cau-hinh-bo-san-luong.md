# Gọn Cấu hình và bỏ tab Sản lượng — nghiệm thu40280

Người đọc: người kiểm duyệt và Dev/AI agent. Ngày02/11/2026. Trạng thái: **accepted_for_preview, đã cập nhật port40280**, chưa push/PR/production.

## Phạm vi và quyết định

- User muốn hiểu/bỏ Sản lượng, rồi chỉ rõ gỡ “Checklist sức khỏe & khuyến nghị chi tiết”, “Thiếu dữ liệu gì?” và nút khóa trong Cấu hình, triển khai port thử40280.
- Khảo sát và Architect đọc trực tiếp xác minh: progress WBS = confirmedProducedQuantity / baselineVolume. Vì vậy chỉ gỡ tab/panel/lối dẫn, không xóa sổ/API sản lượng, công thức, S-curve/báo cáo hoặc form Nạp tiến độ ở Công việc.
- Nút khóa là khóa Leader lưu trong project.leader_locked. Đã gỡ nút khỏi Cấu hình; không tự mở khóa dữ liệu hoặc bỏ quyền/guard backend. Quick-fix khóa/mở khóa ở nơi khác không thuộc phạm vi gỡ.
- Chỉ xóa hai khối checklist/khuyến nghị trong Cấu hình; dữ liệu health/checklist vẫn phục vụ Tổng quan/triage. Đây không phải tắt health hệ thống.

## Workspace và mã

- Base `c9ed0dcb94ae94a0672478a8452601ac6280c791`.
- Workspace `/home/fsi/QLDA/.claude/worktrees/gon-cau-hinh-bo-san-luong`, branch `fix/gon-cau-hinh-bo-san-luong`.
- Source tích hợp nghiệm thu `c49976adb8914a6782e2ba35ba70a6baf1029321`.
- Thay đổi5 file frontend: app.js, index.html, ui-catalog.js, conversation-ui.js, operations-cockpit.js; không đổi backend/platform/migration/script nguồn.
- Xóa DOM panel Sản lượng và hai khối/nút khóa Cấu hình, dọn listener và dereference không còn host. Không chỉ dùng CSS để che. Giữ renderer dữ liệu dùng chung/null-safe.
- Alias production→tasks đưa bookmark cũ về Công việc; cập nhật lối dẫn phụ. Role không có quyền Nạp tiến độ chỉ thấy nhãn “Xem công việc”, không hứa mở quyền mới.
- Giữ loadProjectTasks mặc định includeProgress=true; getTaskQuantityMap đọc confirmedProducedQuantity từ tasks, không phụ thuộc panel Sản lượng đã bỏ. API sản lượng/read model còn để tương thích.
- Cache4 script đổi thành `20261102-compact-config-v1`.

## Worker và review

| Task/attempt | Handle/base | Kết quả | Architect nghiệm thu |
|---|---|---|---|
| compact-config-core-W1/1 | `deleg_4e8f6810`, `sa-0-6b6540a7`, basec9ed | Hết iterations,3 file chưa commit | Đối soát working tree/diff đầy đủ, không tích hợp bản dở; giao đúng phần thiếu |
| compact-config-core-W1/2 | `deleg_667638c8`, `sa-0-965fb3d1`, basec9ed + checkpoint dirty đã review | `5ef4e74` → `0abd794`,3 file | Review diff/lời dẫn, kiểm browser/dữ liệu, accepted trong source cuối |
| compact-config-actions-W2/1 | `deleg_4e8f6810`, `sa-1-de290092`, basec9ed | `b7e9976` → `e70f173`,2 file | Đọc toàn diff, kiểm điều hướng trên source tích hợp, accepted |

Worker runtime completion xác nhận `deepseek-v4.1-flash`, usage unknown. Parent giữ interface/phạm vi, tích hợp/cache và tự chạy nghiệm thu. Khảo sát ban đầu chỉ đọc: `deleg_a39e8dae` (frontend/backend) và `deleg_73c21da4` (Cấu hình); không dùng brief thay kiểm chứng an toàn quan trọng.

## Triển khai preview, không reset DB

- Xác minh3 tiến trình40280 đều cwd dưới `/home/fsi/.hermes/cache/scratch/qlda-stack-tach-admin/code`, không phải production.
- Backup6 file code cũ và fingerprint DB trước thay đổi ở artifact, không tạo lại stack/restore/dump đè DB.
- Cập nhật5 file frontend; đồng bộ backend preview vốn cũ lên đúng baseline productionc9ed (không sửa backend trong nhánh), restart riêng project-service thử bằng QLDA_ROOT trỏ stack/code. Không restart service production.
- Đối chiếu5 frontend assets HTTP200 và hash/byte khớp source c49976a, không chỉ dựa vào lệnh copy thành công.

## Kiểm thử Architect tự chạy — exit0

```bash
node /home/fsi/.hermes/cache/scratch/qlda-compact-config-verify.cjs
# services/web-admin (node_modules symlink tạm đã gỡ):
npm run check
node --check src/app.js
node --check src/ui-catalog.js
node --check src/conversation-ui.js
node --check src/operations-cockpit.js
# root worktree:
git diff --check
git diff --exit-code c9ed0dcb94ae94a0672478a8452601ac6280c791 -- services/project-service services/identity-service platforms scripts
```

**173 assertions / 10 cấu hình PASS**, không có JS pageerror hoặc API ghi từ browser:
- Admin dự án1280/390, new/classic:4 cấu hình.
- BLĐ, PM, Leader1280/390 new:6 cấu hình.
- Config và F5 không dựng lại DOM checklist/khuyến nghị/nút khóa, giữ nút sửa thông tin.
- Bookmark tab=production hiển thị Công việc; catalog/nav không còn tab production; API production vẫn200/trả dữ liệu.
- Admin/BLĐ vẫn mở Nạp tiến độ; mọi input so với lũy kế đã xác nhận từ tasks theo công thức hiện hữu, không reset về0.
- Chỉ tạo/xóa session thử trên DB37632 trong finally; không ghi nội dung dự án/tiến độ. Các role test được chọn từ tài khoản có dự án thật được phép truy cập, không tự cấp membership/quyền.
- Baseline trước sửa FAIL đúng vì nút khóa còn trong DOM. Lượt173 cuối là bằng chứng accepted, không dùng kiểm cú pháp Worker làm thay browser.

### Dữ liệu trước/sau

| Bảng | Số dòng trước/sau | Fingerprint trước/sau |
|---|---:|---|
| projects | 28/28 | giống nhau |
| project_tasks | 71/71 | giống nhau |
| task_production_entries | 477/477 | giống nhau |
| project_cost_records | 167/167 | giống nhau |

Fingerprint tính trên toàn row, bao gồm trạng thái khóa Leader trong projects, không chỉ đếm số dòng. Không reset DB hoặc thay dữ liệu để làm test pass.

## Artifact và giới hạn

- `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/compact-config/`: before.json, before-code, baseline-results.json, results.json, acceptance.json; ảnh config1280/390 và các ca tasks.
- Source/hash/cases/data-before-after/production revision được ghi trong acceptance.json. Không ghi bearer token/session vào artifact.
- Chromium viewport1280/390; classic chỉ kiểm Admin dự án. Không khẳng định mọi trình duyệt/thiết bị, không pixel-review toàn bộ, không submit Nạp tiến độ vào dữ liệu hiện có.
- Legacy helper nhập Sản lượng còn trong app.js nhưng không còn DOM/lối vào; API/data dùng chung giữ tương thích, không coi là đã xóa toàn bộ nghiệp vụ. Quyền Nạp tiến độ giữ Admin dự án/BLĐ; PM/Leader xem Công việc theo quyền cũ.
- Production vẫn sạch ở `c9ed0dc`, không sửa trong lượt này. Preview40280 giữ chạy theo yêu cầu kiểm duyệt, cần dừng bằng stack-thu down sau khi kết thúc kiểm thử; không tự xóa DB.

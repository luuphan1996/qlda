# Kế hoạch

Người đọc: Dev / AI agent, Phó bộ phận. Cập nhật: 2026-10-24.
Trạng thái: ⬜ chưa làm · 🔄 đang làm · ⏸ chờ quyết định · ✅ xong. Làm xong việc nào thì sửa trạng thái việc đó ngay. Quyết định phát sinh thì ghi vào `contexte/quyet-dinh.md`.

## A. Bảo mật và vận hành (ưu tiên cao)

| # | Việc | Trạng thái | Ghi chú |
|---|---|---|---|
| A1 | Bỏ mật khẩu mặc định `"123456"` ghi cứng trong `services/project-service/src/hcns-accounts.js:11` (tài khoản tự tạo từ HCNS): chuyển thành biến môi trường, buộc đổi mật khẩu khi đăng nhập lần đầu | ⏸ | Cần người dùng chốt chính sách mật khẩu ban đầu; làm qua stack thử |
| A2 | Xử lý `.native/admin-temporary-password` và `pending-user-temporary-credentials.tsv` (mật khẩu tạm dạng văn bản từ 18/09) | ⏸ | Xác nhận các tài khoản đã đổi mật khẩu rồi mới xoá |
| A3 | 17 file đính kèm `missing` (tháng 7–8) khiến health báo `degraded` | ⬜ | Tìm bản gốc trên NAS hoặc đánh dấu `lost` (cần người dùng cho phép ghi DB) |
| A4 | `~/setup-qlda-autostart.sh` còn trỏ NAS cũ `192.168.1.34` | ⏸ | Xoá hoặc sửa sang `192.168.1.21` |
| A5 | `start-native.sh`, `scripts/backup-daily.sh`, `scripts/ensure-services.sh` có giá trị mặc định `DATA_ROOT=/home/tkdahcm/...` của máy cũ. Hiện giá trị này bị ghi đè bởi `QLDA_DATA_ROOT` trong `.env.server` và crontab | ⬜ | Sửa mặc định thành `/mnt/nas/QLDA_TKDA`, đóng gói như thay đổi thường |

## B. Lập kế hoạch và WBS từ kế hoạch

| # | Việc | Trạng thái | Ghi chú |
|---|---|---|---|
| B1 | Trình hướng dẫn lập kế hoạch theo giai đoạn (`plan-phase-wizard.js`, `plan-task-create.js`) | ✅ | Codex, có trên prod 23–24/10 |
| B2 | Mục W1–W10 trong BRD 23/10: `task_catalog`, `stage_code` / `site_id`, `project_type`, `construction_plan_changes` | ⬜ | Rà ngày 24/10: **chưa có bảng hoặc cột nào trên prod**. Gói của Claude đã bị bỏ, nên phải làm lại trên nền code của Codex |
| B3 | Chốt các điểm mở M1–M14 (BRD lập kế hoạch) và N1–N7 (BRD WBS) | ⏸ | BLĐ / Phó bộ phận; hệ thống đang dùng giá trị mặc định tạm |
| B4 | Bảng đơn giá / danh mục giá (GĐ2) | ⏸ | Chờ M10, M11, M14 (file BM-TKDA-01-05 thật) |
| B5 | `requiredHeadcount` của WBS đang tính cả Chủ nhật | ⬜ | |
| B6 | Lỗi dự toán đang hiệu lực của dự án Đà Nẵng | ⬜ | |
| B7 | Nút "Đồng bộ tiến độ" làm tụt tiến độ FTC2026 và FTHUDN2026 vì sản lượng lưu lệch với chấm công | ⬜ | Phát hiện 23/10; lỗi có sẵn từ trước |
| B8 | Hiện lại menu "Lập kế hoạch" (`PLAN_BUILDER_IN_MENU`) | ⏸ | Khi người dùng muốn mở rộng |

## C. Chuyển sang Workspace (song song)

| # | Việc | Trạng thái | Ghi chú |
|---|---|---|---|
| C1 | Đánh giá lại `workspace/` so với prod hiện tại (pilot dừng từ 04/10, prod đã thay đổi nhiều) | ⬜ | Ra danh sách tab nào còn dùng được |
| C2 | Đánh số lại migration Workspace (024–038 trùng với prod) và nối `backend/` vào `server.js` trên stack thử | ⬜ | |
| C3 | Chuyển từng tab theo mức dùng thật: chi phí và duyệt → chấm công → nhân sự, thiết bị → WBS, kế hoạch → bảng chi phí, lương | ⬜ | Mỗi tab chỉ đổi trạng thái trong `module-rollout.json` khi đạt đủ tính năng như bản cũ |

## D. Hệ thống làm việc (harness)

| # | Việc | Trạng thái |
|---|---|---|
| D1 | CLAUDE.md, MAP.md, contexte/, livrables/ | ✅ 24/10 |
| D2 | Rules, hook bảo vệ, skill `stack-thu` và `dong-goi-trien-khai`, agent `ra-soat-trien-khai`, SPEC, PLAN | ✅ 24/10 |
| D3 | Git + gh, GitHub Private luuphan0806-bot/qlda, push main hoàn tất; branch protection chưa bật được (GitHub HTTP 403 yêu cầu Pro) | ✅ / ⏸ |
| D5 | Hooks và worktree đã kiểm chứng; tạo phiên docs/git-setup bằng phien.sh thành công; CI được kích hoạt. deploy-git.sh chưa chạy production | ✅ 24/10 |
| D6 | Khi luồng PR chạy ổn: bỏ dần quy trình gói `livrables/trien-khai/` | ⬜ |
| D7 | Cho Codex làm việc trong worktree riêng, không sửa thẳng prod | ⏸ |
| D4 | Chuyển 6 tài liệu trong `docs/` sang `livrables/` | ⏸ |

## E. Lựa chọn Harness được chốt trong phiên hiện tại

| Việc | Trạng thái | Bằng chứng / giới hạn |
|---|---|---|
| Ghi nhận đối tượng, đầu ra, cách làm và yêu cầu duyệt trước sửa mã | ✅ 24/10 | CLAUDE.md, rule phe-duyet-va-phoi-hop.md, contexte/quyet-dinh.md |
| Rà hiện trạng Git/GitHub | ✅ | Git 2.53.0, gh 2.46.0; main theo dõi origin/main; repo Private luuphan0806-bot/qlda; stage/lịch sử quét sạch theo bộ quét hiện có. GitHub protection bị giới hạn gói tài khoản. |
| Triển khai production | — | Không thuộc thay đổi tài liệu Harness lần này |

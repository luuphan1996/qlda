# Workspace (chưa chạy)

Mã nguồn app Workspace React lấy từ bản pilot cũ (dừng từ 04/10/2026). Bản production hiện **không** chứa phần này.

- `apps/workspace-web`, `apps/workspace-desktop`: giao diện. Chạy `npm ci` trước khi build.
- `workspace-worker/`: worker riêng của Workspace.
- `backend/`: các module project-service của pilot (`workspace-pilot.js`, `workspace-ops-bots.js`, `workspace-progress-bot.js`, `progress-report-parser.js`). Để dùng, chép vào `services/project-service/src` rồi nối vào `server.js`: `createWorkspacePilot(...)`, route `/workspace`, `scanOpsBots`, `notifyShipment`.
- `migrations/`: các migration 024–038 của pilot. Số 024 **trùng** với `024_plan_builder_settings.sql` của production, nên phải đánh số lại trước khi áp.
- `module-rollout.json`, `docs/`: trạng thái chuyển từng tab và phương án thay thế QLDA ngày 01/10.

Bản đầy đủ của pilot trước khi xóa: `/mnt/nas/QLDA_TKDA/archive-truoc-hop-nhat-20261024/qlda-folders-code-docs.tar.gz`.

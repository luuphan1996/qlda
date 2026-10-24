# Checklist chuyển Workspace sang backend production (Đợt 0)

Mục tiêu: Workspace và web QLDA dùng chung project-service, identity-service và CSDL `tkda`. Pilot (`QLDA_WORKSPACE_PILOT`, cổng 28080) giữ lại làm staging.

Thời gian dự kiến: khoảng 60 phút ngoài giờ. Không chọn khung 21h–23h, vì đó là lúc Leader nhập chấm công.

## A. Chuẩn bị (làm trước, không ảnh hưởng production)

- [ ] Cài git: `sudo apt-get install -y git`.
- [ ] Đưa production vào quản lý phiên bản. Chạy trong `/home/fsi/QLDA`:
  ```bash
  git init && git add -A && git commit -m "baseline: production trước khi hợp nhất Workspace"
  ```
  Kiểm tra `.gitignore` đã loại `.env*`, `access/gateway/certs/*.key`, `logs/`, `run/`, `backups/`, `storage/`, `.native/` trước khi commit.
- [ ] **Hợp nhất lấy production làm gốc.** Tạo nhánh `workspace` trên repo production, rồi chép các file chỉ có ở pilot hoặc là phần cộng thêm của Workspace:

  | Nhóm | File |
  |---|---|
  | Mới | `services/project-service/src/workspace-pilot.js`, `workspace-ops-bots.js`; `services/workspace-worker/`; `apps/workspace-web/` (kể cả `dist/` đã build); `platforms/migrations/024`–`037`; `services/project-service/test/workspace-*.test.js`; `scripts/browser-workspace-*.cjs`, `scripts/lib/ui-dialogs.cjs` |
  | Dùng chung QLDA + Workspace | `services/web-admin/src/attendance-import.js` (+ `.d.ts`, `attendance-personnel.d.ts`), dòng `<script>` nạp nó trong `index.html`, các hàm nhập công trong `app.js` gọi qua `QldaAttendanceImport`; `scripts/regression-check.js` và `test/leader-payment-attendance-regression.test.js` đã trỏ sang module |
  | Dùng chung (khai báo) | `services/web-admin/src/project-scurve.d.ts`, `operations-cockpit.d.ts`, `permission-matrix.d.ts` (chỉ cho TypeScript của Workspace; QLDA không đổi) |
| Dùng chung (thêm) | `services/web-admin/src/plan-cpm.js` (xuất thêm `module.exports`, giữ `window.PlanCpm`) + `plan-cpm.d.ts`; số phiên bản script trong `index.html` |
  | Dùng chung (chi phí) | `services/web-admin/src/cost-model.js` (`QldaCostModel`: tổng hợp, kỳ lương, dự toán, nhập/đối chiếu/gộp dự toán, dựng file xuất bảng lương) + dòng `<script>` trước `app.js` trong `index.html`; các hàm chi phí/dự toán/xuất bảng lương trong `app.js` gọi qua `CostModel`; số phiên bản script/CSS `20261005-salary-export` |
  | Sửa lỗi QLDA | `server.js`: `reconcileAssetShipments` không ghi đè trạng thái hỏng/bảo trì, chỉ xét phiếu mới nhất |
  | Sửa lỗi QLDA | `server.js`: duyệt lương (`reviewSalaryCostRecord`) cập nhật cả bản sao JSON cost-store (`replaceCostStateItem`); `hydrateCostStateFromTables` lấy trạng thái cuối của bảng khi JSON còn chưa duyệt. Trước đây lượt PUT cost-store kế tiếp (QLDA tự PUT khi mở xem) làm lần duyệt lương biến mất. Production 02/10: chưa có lần duyệt lương nào, không có bản ghi lệch |
  | Chạy song song | `services/web-admin/src/module-rollout.json` (trạng thái từng phân hệ: `qlda`/`partial`/`both`/`workspace`, kèm `workspaceCan`, `qldaOnly`, `noChipRoles`), `services/web-admin/src/workspace-bridge.js` và một dòng `<script>` trong `services/web-admin/src/index.html` |
  | Sửa có chủ đích | `services/project-service/src/server.js` (hook Workspace, SSE hiện diện, `listOperationsToday({limit})`, bot trong lượt quét, `auditClient`); `services/project-service/src/operational-work.js` (`subscribe`/`emit`); `scripts/native-gateway.js` (route `/workspace`, `/workspace-api`, kể cả `/workspace-api/notify` cho chuông thông báo); `services/identity-service/src/recovery.js` (tôn trọng `OUTBOUND_WRITES_DISABLED`) |
  | **Không chép** | `scripts/start-pilot.sh`, `stop-pilot.sh`, `prepare-pilot.sh`, `.env.pilot*`, `apps/workspace-desktop/release/` |

  Đối chiếu bằng `git diff`. Mọi dòng production bị **xóa** phải giải thích được; hiện tại chỉ có 2 dòng (xem `docs/patches/qlda-permission-scope-2026-10-01.md`).
- [ ] Áp `docs/cutover/production-start-stop.diff`: thêm `workspace-worker` (`WORKSPACE_AI_ENABLED=false`) và `WORKSPACE_OPS_BOTS_MODE=silent` cho project-service.
- [ ] Patch nhận phiếu thiết bị `docs/patches/qlda-shipment-actor-2026-10-01.diff` là tùy chọn: phát hành riêng, sau smoke.
- [ ] Chạy test trên nhánh `workspace`: project-service, workspace-worker, `apps/workspace-web`. Tất cả phải đạt.
- [ ] Tạo tài khoản UAT riêng cho smoke test, không dùng `admin`.

## B. Diễn tập (đã làm 01/10, làm lại ngay trước khi chuyển)

1. `pg_dump -Fc` production → restore vào CSDL tạm trên cụm pilot (25432).
2. Chạy project-service của nhánh `workspace` trỏ vào CSDL tạm, ở cổng riêng, với `OUTBOUND_WRITES_DISABLED=true`.
3. Kiểm tra:
   - Migration 024–037 đạt.
   - `/workspace/bootstrap`, `/workspace/today`, `/workspace/approvals` trả 200.
   - Lượt quét ở chế độ `silent` không đăng thẻ nào nhưng có ghi khóa.
   - `audit_logs.details.client` ghi đúng `workspace`/`qlda`.
4. Dừng tiến trình và xóa CSDL tạm.

Kết quả diễn tập 01/10:

| Hạng mục | Kết quả |
|---|---|
| Migration | 25 migration có sẵn + 14 migration Workspace (024–037): đạt |
| bootstrap | 40 ms |
| today | Admin 1,5 s, Leader 0,3 s |
| Quét `silent` | 0 thẻ, 24 khóa |
| Nhãn client | đúng |

Phát hiện phụ: tạo sản lượng trùng (`idx_production_dedupe`) trả 500 thay vì 409. Đây là lỗi có sẵn của QLDA, không chặn việc chuyển nền.

## C. Chuyển nền

- [ ] Thông báo cho phòng và chọn giờ. Đóng băng thao tác ghi trên pilot.
- [ ] Sao lưu: `scripts/backup-postgres.sh`, rồi kiểm tra file dump mở được bằng `pg_restore --list`.
- [ ] `systemctl --user stop qlda`.
- [ ] Merge nhánh `workspace` vào `main` của `/home/fsi/QLDA`, rồi `cd services/project-service && npm ci` nếu `package-lock` thay đổi.
- [ ] `systemctl --user start qlda`. Migration tự chạy. Kiểm tra:
  - `logs/project-service.log` không có lỗi;
  - `curl -fsS http://127.0.0.1:18080/health`;
  - `curl -fsS http://127.0.0.1:18080/workspace/` trả HTML.
- [ ] Sửa `~/.cloudflared/config.yml`: hai luật `/workspace…` đổi `service` từ `28080` sang `18080`. Sau đó `systemctl --user restart cloudflared-tkda`.
- [ ] Smoke bằng tài khoản UAT trên `https://ql-tkda.cloud/workspace/`:
  - đăng nhập;
  - Hôm nay;
  - mở một dự án → Chấm công (xem);
  - Thiết bị (xem);
  - chuyển sang QLDA không phải đăng nhập lại.
- [ ] Ngày hôm sau: kiểm tra số khóa trong `workspace_ops_bot_posts`, rồi đặt `WORKSPACE_OPS_BOTS_MODE=on` trong `.env.server` và khởi động lại `qlda`. Bot nhắc báo cáo nhanh vẫn tắt cho tới khi PM bật theo dự án.

## D. Khôi phục khi lỗi

| Mức | Làm gì |
|---|---|
| Lỗi giao diện Workspace | Trả `/workspace…` trong cloudflared về `28080` (pilot). QLDA không ảnh hưởng |
| Lỗi project-service | `git checkout <baseline>` trong `QLDA_TKDA`, rồi `systemctl --user restart qlda`. Các bảng `workspace_*` mới không được QLDA cũ đọc nên giữ nguyên được |
| Hỏng dữ liệu | Dừng `qlda`, restore bản dump ở bước C.2 |

## E. Sau khi chuyển (2 tuần đầu)

- Hằng tuần đo tỉ lệ ghi theo giao diện:
  ```sql
  SELECT entity_type, details->>'client' AS client, count(*)
    FROM audit_logs
   WHERE created_at > NOW() - interval '7 days'
   GROUP BY 1, 2
   ORDER BY 1, 3 DESC;
  ```
- Theo dõi `logs/project-service.log` (dòng `slow-api`) và log của `workspace-worker`.
- Bắt đầu Đợt A (Phê duyệt hợp nhất) trên nhánh `workspace`. Mọi thay đổi chạy qua pilot/staging trước.

# Bản đồ dự án QLDA

## Quy trình Claude – Codex — 11/12/2026
- `AGENTS.md` (gốc): luật cho Codex. `contexte/giao-viec/MAU.md`: mẫu phiếu giao việc; phiếu thật `contexte/giao-viec/<tên>.md` nằm trong worktree của Codex.
- `.claude/agents/kiem-duyet-codex.md`: kiểm duyệt diff của Codex theo phiếu. Quy trình 6 bước: `.claude/rules/phe-duyet-va-phoi-hop.md`, mục "Phân vai Claude – Codex".

## Chi phí chỉ đọc khi mở — 04/11/2026
- `app.js` `loadCostStore`: đọc server, không hợp nhất/tự ghi cache; lưu thủ công không đổi.
- `server.js` `readProjectSalarySettings/updateProjectSalarySettings`, `syncCostStateTables`, `invalidateAllAttendanceDraftPayroll`: no-op cấu hình, giữ metadata/upsert và rollback nguyên tử.
- Biên bản/ledger/giới hạn: `contexte/chi-phi-khong-tu-ghi.md`; kết quả JSON thật: `contexte/chi-phi-khong-tu-ghi-evidence/`.

## Thêm nhanh công tác phí theo chấm công
- `server.js`: GET `/projects/:id/travel-cost-requests/suggest`, mã NV và quyền theo dự án, gợi ý ngày có check-in + cảnh báo phiếu trùng.
- `app.js`/`index.html`/`styles.css`: panel `#leaderAttendancePanel`, chọn ngày/mức, thêm vào form hiện hữu; biên bản và điểm đối soát chưa chốt tại `contexte/them-nhanh-cong-tac-phi.md`.

## Lưu chấm công hằng ngày
- `platforms/migrations/026_attendance_checkin_daily.sql`; `services/project-service/src/checkin-attendance-store.js` (đồng bộ/kho/lịch); `server.js` route `/projects/exports/attendance-checkin[/sync-status|/sync]` + khởi động; UI `#attendanceSyncStatus/#attendanceSyncBtn`; nghiệm thu `contexte/luu-cham-cong-hang-ngay.md`.

## Xuất chấm công TKDA
- `server.js` `sendAttendanceCheckinExport`/`fetchCheckinAttendanceRange`, route `GET /projects/exports/attendance-checkin`; `app.js` `bootstrapAttendanceExportUi`/`submitAttendanceExport`, route `#/attendance-export`; nghiệm thu `contexte/xuat-cham-cong-admin.md`.

## Gọn Cấu hình/bỏ tab Sản lượng — preview40280
- `contexte/gon-cau-hinh-bo-san-luong.md`: quyết định UI-only, ledger Worker/Architect,173checks và fingerprint DB không đổi.
- `app.js`/`index.html`/`ui-catalog.js`: gỡ panel/tab Sản lượng và hai khối/nút khóa Cấu hình; giữ dữ liệu/API/Nạp tiến độ, alias production→tasks. `conversation-ui.js`/`operations-cockpit.js`: lối dẫn phụ về Công việc. Cache `20261102-compact-config-v1`.

## Chứng từ thanh toán tùy chọn
- `contexte/thanh-toan-file-tuy-chon.md`: phạm vi user duyệt, ledger Worker/Architect, kiểm thử331 checks và giới hạn rollout.
- `services/project-service/src/server.js`: guard action thanh toán xác minh metadata/dự án nhưng không bắt buộc file hoặc tồn tại vật lý; sync giữ missing/lost. `index.html` và `docs/huong-dan-su-dung-cac-tab-du-an.md`: nhãn/hướng dẫn chứng từ không bắt buộc.

## Khởi tạo UI và ổn định trang tài khoản — 40280
- `services/web-admin/src/ui-startup.js`: bootstrap theme trong head, trạng thái kiểm tra phiên trung tính; không xác thực hoặc cấp quyền. `app.js` vẫn xác minh phiên, chọn đúng route trước reveal và phân biệt loading/error/empty.
- `services/web-admin/src/ui-startup.css`: khung tải và viewport bảng/ma trận ổn định trong giao diện mới; không che toàn body, dữ liệu đầy đủ qua vùng cuộn. `index.html` nạp sớm script/CSS và cache version.
- `business-user-access.js`: lifecycle tab khôi phục, editor cập nhật cục bộ; `shell-v3.js`/`ui-v3.css`: một chuyển cảnh/route, không animate lại hàng bảng async. Trạng thái nghiệm thu ở PLAN.md; biên bản/ledger/lệnh kiểm chứng và giới hạn `contexte/ux-on-dinh.md`.

## Quyền nghiệp vụ theo nhân sự — 40280
- `contexte/quyen-nghiep-vu-theo-user.md`: sử dụng, phạm vi mặc định/custom, hai đường đổi vai và kiểm thử.
- `platforms/migrations/025_user_business_permissions.sql`, `platforms/shared-libraries/node/business-user-permissions.js`: version/lịch sử grant và catalog/predicate chung.
- `services/identity-service/src/business-user-access.js`: API cấp quyền có version/transaction/audit; `server.js` tích hợp session tươi và IAM role-change thu hồi custom.
- `services/web-admin/src/business-user-access.js`: tab cấp quyền cho BLĐ/Admin dự án; `app.js` thực thi nút duyệt theo loại/bước, cache mới trong `index.html`.
- `project-service/src/server.js`: guard sáu quyền và API tổng đã dùng theo mục dự toán (không dữ liệu lương cá nhân).

## Tách nhóm Admin — bản thử 40280
- `contexte/tach-nhom-admin.md`: ranh giới kỹ thuật/nghiệp vụ, tài khoản đã đối chiếu trong DB thử, chuyển đổi có kiểm soát và giới hạn còn lại.
- `scripts/tach-nhom-admin.cjs`: chuyển đúng hai UUID/username; mặc định dry-run, `--apply` mới ghi; không tự thay đổi tài khoản cũ khi khởi động.
- `services/identity-service/src/server.js`: vai `system-admin`, IAM và bảo vệ Admin cuối. `services/project-service/src/server.js`: chốt quyền nghiệp vụ/backup. `services/web-admin/src/permission-matrix.js`, `app.js`: phân biệt hai nhóm và bước duyệt.
- `services/web-admin/src/system-admin-audit.js`: khối nhật ký toàn cục chỉ đọc trong trang cấu hình kỹ thuật, dùng API audit hiện có, chỉ tải khi mở và đúng vai/route, có phân trang; không phụ thuộc quyền dự án.

Cập nhật lần cuối: 2026-10-24. Sửa file này mỗi khi cấu trúc thay đổi (xem [CLAUDE.md](CLAUDE.md)).

## Utility Dock — header giao diện mới (01/11/2026)

- `services/web-admin/src/shell-v3.js`: đồng hồ giờ/ngày có cấu trúc riêng, giữ cập nhật30s/local/ISO; khôi phục node theme đúng dock khi app nhận diện lại thiết bị.
- `services/web-admin/src/ui-v3.css`: kiểu dáng cục bộ clock/theme/user-chip, token viền sáng/tối; `ui-v3-mobile.css` thu gọn tài khoản. Giữ photo/fullName và menu thật; không tạo chấm online hay suy vai trò từ tên. `index.html`: cache header assets `20261101-utility-dock-v2`.
- Phạm vi mới được người dùng duyệt riêng sau ảnh phác thảo; không sửa menu chính/rail, quyền/công thức hoặc Hôm nay. Bằng chứng và ảnh thật: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/header-utility/`. Chỉ preview40080, chưa push/PR/production.

## Trang Hôm nay — bản thử giao diện mới 01/11/2026

- Thanh tiến độ đường ray: markup `.today-project-meter` trong `app.js`, CSS cùng scope trong `today-layout.css`, không đổi module tính dữ liệu. Rail/cursor/capsule/ARIA chung một giá trị. Bằng chứng kiểm thử và ảnh số liệu thật ở `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/today-progress/`; giới hạn hai tài khoản UAT401 được ghi trong PLAN.
- `contexte/hom-nay-design.md`: hợp đồng thiết kế cục bộ “Bản tin cá nhân + sổ dự án”, phác thảo đã được người dùng duyệt để áp dụng lên 40080; giữ nhận diện/menu toàn hệ thống. Markup ở `app.js`, trình bày ở `today-layout.css`, tài sản/cache-version ở `index.html`.
- Bản editorial bổ sung ngày Việt Nam, mã dự án luôn hiện, nhãn năm cột và gợi ý mở tại chỗ; bằng chứng render thật ở `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/today-redesign/`. Chưa push/PR/production.
- `services/web-admin/src/today-model.js`: model thuần dùng lại hàm tín hiệu/tiến độ/ưu tiên hiện có; một dự án một dòng, hai tập cần chú ý và chưa hoàn thành, không đổi quyền hay công thức.
- `services/web-admin/src/today-layout.css`: bố cục chỉ UI mới, lời chào trước danh sách, hướng dẫn trong dòng dự án, phân tích thu gọn; giữ `.is-hidden` khi chuyển trang.
- `services/web-admin/src/app.js`: tích hợp `renderOrganizedToday`, bộ lọc/pager và chuyển ba biểu đồ cũ vào `#todayAnalysis`; `index.html` nạp helper/CSS trước app.
- Chỉ đang xem thử ở `http://127.0.0.1:40080/?ui=new#/summary`, chờ người dùng chốt; không tự push/deploy. Bằng chứng ở `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/today-organized/`.

## Vận hành tạm khi NAS tắt — 2026-10-29

Kho tệp mới: `/home/fsi/QLDA-local-data`; DB vẫn `.native/pgdata`. Unit override `~/.config/systemd/user/qlda.service.d/zz-local-storage.conf` dùng launcher cục bộ; cron 21:00 sao lưu cục bộ. Chi tiết và quy trình trở lại NAS: `/home/fsi/QLDA-local-data/operations/HUONG-DAN.md`. Chưa đồng bộ lại NAS.

## Môi trường

| Thành phần | Giá trị |
|---|---|
| Mã chạy | `/home/fsi/QLDA` |
| Dữ liệu (đính kèm, events, exports, backup) | NAS `/mnt/nas/QLDA_TKDA` |
| Web | 18080 (HTTP), 18443 (HTTPS), public `https://ql-tkda.cloud` |
| project-service / identity-service | 127.0.0.1:13000 / 127.0.0.1:13001 |
| PostgreSQL 16 | 127.0.0.1:15432, DB `tkda`, dữ liệu ở `.native/pgdata` |
| Khởi động / dừng | `systemctl --user start|stop qlda.service` (gọi `start-native.sh`, `stop-native.sh`) |
| Backup | cron 21:00 chạy `scripts/backup-daily.sh`, ghi lên NAS `backups/` |

## Cấu trúc

```
QLDA/
├── CLAUDE.md              Hướng dẫn cốt lõi (đọc đầu tiên)
├── AGENTS.md              Luật cho Codex: chỉ làm theo phiếu giao việc, trong worktree, đúng phạm vi
├── MAP.md                 Bản đồ này
├── SPEC.md                Yêu cầu hệ thống: vai trò, phân hệ, tích hợp, phi chức năng
├── PLAN.md                Kế hoạch và trạng thái việc (A bảo mật · B kế hoạch/WBS · C Workspace · D harness)
├── VAN-HANH-FSI.md        Sổ tay vận hành: khởi động, backup, log
├── .claude/
│   ├── settings.json      Bật hook bảo vệ; chặn đọc file secret (permissions.deny)
│   ├── hooks/bao-ve.py    Chặn secret, xoá dữ liệu, pkill -f, ghi hay restart prod (mở khoá 2 giờ bằng file cho-phep-sua-prod)
│   ├── rules/             bao-mat · git-worktree (luôn nạp) · trien-khai-prod · co-so-du-lieu · tai-lieu (nạp theo đường dẫn)
│   ├── worktrees/<tên>/   Worktree của từng phiên song song (không commit); mỗi cái có .phien
│   ├── skills/
│   │   ├── stack-thu/              Dựng stack thử tách biệt prod
│   │   └── dong-goi-trien-khai/    Quy trình đóng gói + mau-deploy.sh
│   └── agents/            ra-soat-trien-khai.md (rà gói triển khai) · kiem-duyet-codex.md (kiểm duyệt việc Codex theo phiếu); đều chỉ đọc
├── .githooks/             pre-commit (quét secret, chặn commit main ở prod) · pre-push (quét secret, chặn push main)
├── .github/               workflows/kiem-tra.yml (CI cho PR) · pull_request_template.md
├── .env.server            Secret (KHÔNG đọc hay in). Mẫu đủ tên biến: .env.server.example
├── .gitignore             Loại trừ secret, .native/, run/, logs/, storage/, file mở khoá
├── contexte/              Kiến thức và quyết định
│   ├── quyet-dinh.md      Nhật ký quyết định (mới nhất ở trên)
│   └── giao-viec/         Phiếu giao việc cho Codex (MAU.md là mẫu)
├── livrables/             Sản phẩm đầu ra (BRD, hướng dẫn, gói triển khai, báo cáo)
│   ├── brd-phuong-an/brd-bang-dieu-hanh-canh-bao-som-2026-10-24.md   Gói 1: bảng điều hành, 4 đèn, cảnh báo, Telegram
│   ├── huong-dan/git-github-worktree-2026-10-24.md   Cài git, GitHub Private, phiên song song, PR, deploy
│   └── bao-cao/ra-soat-tong-the-giao-dien-logic-2026-10-24.md   Rà soát UX/UI + logic: P0 gate thiết lập, L1–L7, U1–U8
├── docs/                  Tài liệu có từ trước khi lập cấu trúc này
│   ├── brd-lap-ke-hoach-du-an-2026-10-23.md
│   ├── brd-tao-lap-cong-viec-ke-hoach-2026-10-23.md
│   ├── phuong-an-lap-ke-hoach-du-an-so-hoa-2026-10-14.md   (định mức, K1–K6)
│   ├── phuong-an-quan-tri-tien-do-du-an-so-hoa.md
│   ├── huong-dan-su-dung-cac-tab-du-an.md
│   ├── huong-dan-lay-du-lieu-luong-cong-hcns.md
│   ├── system-architecture.md
│   ├── api-contracts/     OpenAPI của identity-service, project-service
│   └── integration-flows/ Luồng sự kiện dự án
├── services/
│   ├── project-service/   API nghiệp vụ; src/server.js (~1 MB) là router chính
│   │   └── src/           plan-builder*.js (lập kế hoạch), plan-task-create.js, project-startup.js,
│   │                      hcns-*.js (đồng bộ HCNS), hr-payroll-export.js, delivery-metrics.js, …
│   ├── identity-service/  Đăng nhập, tài khoản, khôi phục mật khẩu
│   ├── notification-worker/ Đọc sự kiện, sinh cảnh báo
│   └── web-admin/src/     Giao diện LIVE: app.js, index.html, plan-phase-wizard.js,
│                          plan-wizard-model.js, plan-builder-ui.js, permission-matrix.js,
│                          icons-v3.js (icon), project-hub-v3.js (menu dự án), …
│                          (dist/ là bản build, gateway KHÔNG phục vụ thư mục này)
├── platforms/
│   ├── migrations/        001 → 024 (mới nhất: 024_plan_builder_settings.sql)
│   ├── database-init/     Schema khởi tạo
│   └── shared-libraries/
├── access/gateway/        nginx.conf, chứng chỉ HTTPS nội bộ (certs/)
├── scripts/               native-gateway.js (gateway thật), run-service.sh, ensure-services.sh,
│                          backup-*.sh, restore-*.sh, rotate-*-password(s).js,
│                          stack-thu.sh (stack thử; QLDA_SRC / STACK_OFFSET cho phiên song song),
│                          phien.sh (worktree), deploy-git.sh (deploy từ main), restart-service.sh,
│                          kiem-tra-secret.py (quét secret), prod-sang-branch.sh
├── workspace/             App Workspace React và backend pilot. CHƯA nối vào prod (xem README trong đó)
├── storage/               Dữ liệu cục bộ cũ; dữ liệu thật nằm trên NAS
├── .native/               Postgres (pg-root, pgdata), backup cục bộ, bí mật. KHÔNG đọc hay in file bí mật
└── run/  logs/            pid và log của các service
```

## Quy tắc phê duyệt hiện hành

`.claude/rules/phe-duyet-va-phoi-hop.md`: duyệt trước mọi thay đổi mã nguồn; phối hợp agent/worktree, phạm vi nghiệp vụ và giới hạn kiểm chứng. Được tham chiếu trực tiếp từ CLAUDE.md.

## Tra nhanh

| Cần làm | Xem ở |
|---|---|
| Bắt đầu một việc sửa code | `bash scripts/phien.sh moi <tên> <loại> "<nhiệm vụ>" '<phạm vi>'`, rồi `cd .claude/worktrees/<tên> && claude` |
| Đưa thay đổi lên prod | PR → người dùng merge → `bash scripts/deploy-git.sh` (khi chưa có git: gói `livrables/trien-khai/`) |
| Tìm route API | `services/project-service/src/server.js` (tìm theo `url.pathname`) |
| Thêm bảng hoặc cột | `platforms/migrations/025_*.sql` (chỉ thêm, không sửa migration cũ) |
| Giao việc cho Codex | `phien.sh moi` → phiếu `contexte/giao-viec/<tên>.md` trong worktree → Codex làm → agent `kiem-duyet-codex` → PR |
| Đóng gói deploy | skill `dong-goi-trien-khai` → `livrables/trien-khai/<tên>-<yyyymmdd>/` → agent `ra-soat-trien-khai` |
| Hệ thống phải làm gì | `SPEC.md`, rồi đến BRD trong `docs/` |
| Việc tiếp theo | `PLAN.md` |
| Quyết định đã chốt | `contexte/quyet-dinh.md` |

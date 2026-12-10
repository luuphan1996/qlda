# Kế hoạch

## Sửa chọn bước duyệt công tác phí — 09/12/2026
- Phiếu Chờ PM mở hộp duyệt theo bước PM, kể cả với Admin dự án/BLĐ; phiếu Chờ Admin vẫn phải gán dự toán khi duyệt cuối. Không đổi quyền, backend, dữ liệu hoặc luồng đề nghị thanh toán.
- Nhánh `fix/duyet-cong-tac-phi-dung-buoc`, base `22a38ee`: gateway thử 41980 phục vụ đúng phiên bản JS; 13 ca kiểm handler thực với API mô phỏng đạt. Chờ merge và chạy triển khai theo quy trình.

## Sửa theo rà soát tổng thể — Đợt 1–3 (22/11/2026)
- Nhánh `fix/ra-soat-dot-123` từ `442f6c7`; người dùng yêu cầu “Thực hiện ngay các đợt 1-2-3”. Đã tích hợp và nghiệm thu trên stack thử 41280: API 18/18, UI 37/37, chỉ số 13/13. Chưa push (GitHub CLI mất đăng nhập), chưa deploy. Chi tiết `contexte/ra-soat-dot-123.md`.
- Chờ người dùng chốt: lương/tiến độ chỉ tính công đã duyệt, chặn tự duyệt Admin/BLĐ, chính sách mật khẩu, sao lưu/khôi phục.

## OT ca tối dự án FTHUDN2026 — 05/11/2026
- Nhánh `fix/ot-ca-toi-thudn` từ `7bd0861`: `app.js` miễn chốt OT-sau-8h cho mã `FTHUDN2026`, giữ 12h/ngày; cache `app.js?v=20261105-ot-ca-toi-v1`.
- Kiểm: node --check, diff-check, 11/11 ca trên hàm thật (FTHUDN2026 đạt, FTUDN/dự án khác vẫn chặn, 12h vẫn chặn); stack thử 41180 phục vụ đúng file (hash khớp). Chưa kiểm click trình duyệt có đăng nhập. Chưa push/deploy.

## Vá Chi phí tự ghi khi mở — 04/11/2026
- Người dùng duyệt ba điểm: mở chỉ đọc server; cấu hình thật sự đổi mới làm mới lương nháp; upsert giữ ngày/người tạo và chỉ xóa dòng thực sự bị bỏ.
- Đã tích hợp frontend/backend vào `fix/cost-read-no-write` từ main PR #29 (`10829e2`), source cuối `9625f4d`. Architect chạy lại240 assertion thật trên40280:23ghi/85thêmngày/55Cấu hình/24API+53UIphiếu bị từ chối; toàn row/metadata sáu bảng không đổi trong ca chỉ xem/thêm vào form. Cú pháp/typecheck/diff-check đạt.
- Review độc lập không có blocker trong ba điểm. Architect tái hiện/vá thêm nháp lương hiển thị lại từ JSONB cũ, đúng phạm vi làm mới lương nháp; ca đọc lại đã đạt. Accepted cho40280; đang xuất bản PR vá, chờ người dùng merge, chưa deploy. Production vẫn sạch ở `8d39bae`. Biên bản `contexte/chi-phi-khong-tu-ghi.md`.

## Thêm nhanh công tác phí theo chấm công
- Người dùng duyệt phương án, đã test40280 và xác nhận “ổn rồi push nhé”. API suggest theo mã NV/dự án + UI chọn tháng/mức/ngày, ghép khoảng liên tục, cảnh báo trùng/thiếu giờ ra; không tự tạo phiếu hoặc gửi duyệt.
- Trước bản vá:84 assertion API/browser đạt trước finally nhưng lệnh exit1 do fingerprint sau cleanup khác; đã khoanh luồng loadCostStore tự PUT. Sau vá `9ad82e7`:85 kiểm đầy đủ exit0, sáu bảng cả metadata không đổi; biên bản `contexte/chi-phi-khong-tu-ghi.md`.
- PR #29 đã merge main `10829e2`, chưa deploy production. Bản vá nền trên nhánh riêng `fix/cost-read-no-write`, đang chờ review/xuất bản PR bổ sung.

## Sửa công tác phí bị từ chối — 04/11/2026
- Người dùng: phiếu công tác phí bị từ chối chỉ có nút Xóa. Chốt: người lập, PM dự án, Admin dự án/BLĐ được Sửa; sửa xong gửi lại từ bước PM. Admin/BLĐ vẫn giữ Xóa.
- Backend `saveCostRequest`: sửa phiếu `leader` đang rejected → xóa lý do + mọi dấu duyệt (cấp phiếu và dòng, kể cả cờ giả gửi lên), lưu `previousRejectReason/Stage`, đặt `editedAfterReject`; `submit` phiếu có cờ này luôn về `pending_pm` (kể cả PM/Admin gửi). Thanh toán không đổi.
- UI: nút ✎ (trong menu ⋯, trên Xóa), form Sửa điền sẵn + lý do từ chối (textContent), nút Lưu / Lưu & gửi duyệt, nhãn “Đã sửa, chờ gửi lại”.
- Kiểm 40280: API 24/24, UI 53/53 (Admin dự án/Leader người lập/BLĐ/PM; mới+classic; 1280/390), 0 lỗi JS, dọn phiếu thử. Production hiện có 8 phiếu bị từ chối, đều có Leader.

## Loại tài khoản không thuộc TKDA khỏi file xuất chấm công — 04/11/2026
- Người dùng chỉ ra 6 tài khoản HCNS ghi phòng TKDA nhưng không thuộc phòng: NV098 Chị Thu Test Ot, CTV465 Testy, NV074 Thử Test, CTV229 Đặng Hùng Kiệt Ctv, NV073 Đặng Hùng Kiệt Phó Phòng Triển Khai, CTV001 Đặng Văn Kiệt. Loại theo mã NV ở bước xuất (`ATTENDANCE_EXPORT_EXCLUDED_EMPLOYEE_CODES`, bổ sung tạm bằng env `ATTENDANCE_EXPORT_EXCLUDE_CODES`); vẫn lưu trong DB. Đồng thời chỉ xuất lượt có giờ vào: API trả cả dòng ABSENT/ON_LEAVE (không giờ vào) nhưng vẫn gắn dự án được phân công → trông như chấm công sai dự án (người dùng báo 24–26/10). DB vẫn lưu đủ. Kiểm 40280 10/10.

## Lưu chấm công hằng ngày vào DB — 04/11/2026
- ✅ accepted_for_preview 40280, nhánh `feature/luu-cham-cong-hang-ngay`, chưa push/production. Lý do: xuất trực tiếp từ API ngoài bị Cloudflare 524. Migration 026, job 12:00/23:30 + bù khi khởi động (từ 01/10/2026), xuất đọc DB (221 ms/31 ngày), nút Đồng bộ lại. Kiểm 48 API + 130 UI + 55 hồi quy + 12 đơn vị. Chi tiết `contexte/luu-cham-cong-hang-ngay.md`.

## Xuất Excel chấm công TKDA cho Admin dự án/BLĐ — 04/11/2026
- ✅ Đã deploy production `fca2dc7` (PR #24) ngày 04/11/2026 qua `deploy-git.sh`, chỉ restart project-service, không migration; health/HTTPS/asset hash/401 đã kiểm. Chưa thử xuất với API chấm công thật. Nguồn giờ/địa điểm in-out là API chấm công ngoài (không có trong DB). Kiểm 31 API + 110 UI + 55 hồi quy Cấu hình gọn trên preview gộp `ca0d2bf`. Chi tiết `contexte/xuat-cham-cong-admin.md`.

## Gọn Cấu hình và bỏ tab Sản lượng — bản thử40280 (02/11/2026)
- ✅ accepted_for_preview 40280; người dùng xác nhận "Cấu hình ổn" và yêu cầu push. Rebase lên `fca2dc7`: mã nguồn trùng preview gộp `ca0d2bf` (55 hồi quy Cấu hình + 110 UI Xuất chấm công), chỉ đổi cache `app.js?v=20261104-compact-config-v2`. Chưa deploy.
- Base `c9ed0dc`, worktree `gon-cau-hinh-bo-san-luong`. Khảo sát xác minh sổ sản lượng là nguồn tiến độ WBS/báo cáo, nên chỉ gỡ tab/lối vào và giữ data/API/Nạp tiến độ. Nút khóa là khóa Leader; chỉ bỏ khỏi Cấu hình, không tự mở khóa hoặc bỏ guard quyền.
- Worker core attempt1 hết lượt chưa commit: Architect đối soát diff rồi giao phần thiếu attempt2 `5ef4e74` → `0abd794`; Worker phụ `b7e9976` → `e70f173`. Architect review/tích hợp/cache, xác minh Nạp tiến độ đọc confirmedProducedQuantity từ tasks (không phụ thuộc panel đã gỡ).
- Architect tự chạy173 checks/10 cấu hình: Admin dự án/BLĐ/PM/Leader,1280/390, new và classic (Admin),0pageerror/0APIghi. Config/F5 không dựng lại khối đã gỡ, production bookmark về tasks, Nạp tiến độ giữ lũy kế. Typecheck/cú pháp/diff-check exit0,5assets HTTP200 khớp source.
- Backup code + fingerprint toàn row DB trước/sau khớp:28 projects,71 WBS,477 dòng sản lượng,167 hồ sơ chi phí; không reset/nạp đè DB40280. Production vẫn sạch ởc9ed0dc. Biên bản/ledger `contexte/gon-cau-hinh-bo-san-luong.md`; artifact `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/compact-config/`.

## Chứng từ thanh toán không bắt buộc — 02/11/2026
- ✅ Accepted trên stack40480/DB37832, base `ea8c432`; user đã duyệt phạm vi và yêu cầu push nhánh `fix/thanh-toan-file-tuy-chon`, chưa duyệt deploy.
- Worker backend `58eee8e` → `48f7dbd`, UI/hướng dẫn `88dfe7c` → `5295c86`; Architect review/tích hợp, sửa thêm bảo toàn lifecycle missing/lost sau khi tái hiện FAIL ở luồng sync cũ.
- Architect tự chạy117 checks file/API/browser1280/390,132 custom/IAM,82 Admin — tổng331 đạt, backend npm check và diff-check exit0. UI tạo/gửi/PM/BLĐ duyệt không file đã được click và DB readback approved; không sửa app.js để làm test pass.
- Giữ guard quyền/trạng thái/dự toán/ngân sách, UUID/metadata/dự án, upload/tải và liên kết. Không đổi travel/schema/package/health, không xóa file production. Biên bản `contexte/thanh-toan-file-tuy-chon.md`.
- Production đã deploy PR21/22 ở `ea8c432` và được kiểm sạch trước đợt push này; chưa deploy tính năng file tùy chọn. Các mục lịch sử bên dưới phản ánh snapshot nghiệm thu trước đây, không thay trạng thái production hiện tại.

## Ổn định UX trang tài khoản/phân quyền — bản thử 40280 (01/11/2026)
- ✅ accepted_for_preview theo yêu cầu “Sửa ngay cho tôi nhé”; base `4b34e82`, source cuối `d497f81`. Chỉ giao diện/khởi tạo, không đổi quyền/API/backend, không push/deploy.
- Đã tích hợp shell Worker `5acaf55` → `76c7118`, module nhân sự `0ce2b88` → `e0eb731`. Architect sửa theme sớm, trạng thái kiểm tra phiên trung tính, chọn đúng view trước reveal, loại animation chồng, loading/error/retry và viewport bảng/ma trận ổn định.
- Architect chạy lại source tích hợp cuối: UX125 checks/11 cấu hình + lỗi/route bổ sung, lifecycle10 checks bằng PUT thật, custom/IAM132 + Admin82; tổng349 assertions đạt, cùng typecheck/cú pháp/diff-check exit0. Không frame sai màn/login/theme sai/empty giả trong trace cuối; min/max chiều cao khung không đổi ở các cấu hình đã đo. Không suy ra zero CLS toàn app hoặc pixel review.
- Review module R1 tìm hai medium PUT/cache; Architect tái hiện medium PUT. Worker attempt2 `b0b416d` → `3eb7ca6` có token khóa/cache viewer; Architect review toàn diff và kiểm lại chuyển tab khi giữ PUT thật, chỉ một PUT, GET mới/readback version và catalog theo viewer. Accepted trong source tích hợp. Architect sửa thêm shell chỉ animate sau `qlda:routechange` vì `hashchange` xảy ra trước applyRoute. Smoke11 Worker có cảnh báo ghi scratch thất bại, không dùng làm bằng chứng.
- Biên bản/ledger `contexte/ux-on-dinh.md`; trace/JSON/screenshot `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/ux-stable/`. HTTP7 assets khớp source. Production vẫn sạch ở `27d6d18`, PR21 chưa deploy/migration/chuyển nhóm production. Giới hạn Chromium1280/390 và phạm vi ca đã kiểm.
- Người dùng sau đó cho phép “tiến hành Pull nhé”: xuất bản qua nhánh riêng `fix/on-dinh-ux-tai-khoan` trên main đã merge PR21; source giữ nguyên snapshot nghiệm thu. Chỉ push/mở PR, không merge/deploy. Bằng chứng source trước rebase và phạm vi nghiệm thu giữ trong biên bản.

## Quyền nghiệp vụ theo nhân sự — bản thử 40280
- ✅ Triển khai theo duyệt của người dùng: BLĐ và Admin dự án cấp bốn vai nghiệp vụ và sáu quyền bổ sung theo user/dự án. Base đợt này `f25939a`; mã tích hợp kiểm thử `1dc52bd`. Chưa push/PR/production.
- Catalog/shared và migration `025` (`f016ba7`); identity API (`82a8d71` → `89a8735`), backend (`4307768` → `81ac936`), module UI (`bbaec24` → `f301b1a`), Architect tích hợp app/cache, sửa target TDZ (`1a6c7c8`); API tổng dự toán Worker/P2 chưa commit được Architect review/commit `2802164` → `9d930c7`; IAM role-change revoke/version/audit Worker `c5a8d3a` → `1dc52bd`.
- Architect chạy `BROWSER=1 IAM_TEST=1 node .../custom-verify.cjs`: **132 checks exit0**, API/browser/click duyệt thật/DB readback, budget summary không lộ lương, IAM rollback audit và concurrency; hồi quy `BROWSER=1 node .../verify.cjs`: **82 checks exit0**; công cụ chuyển nhóm, typecheck/cú pháp và diff-check đạt. Fixtures chỉ DB37632, không production.
- Hai blocker đã sửa: modal `target` và IAM role change không cho grant tự sống lại, có version/audit nguyên tử. Business-access role-change có xác nhận giữ grant đã chọn là chủ đích. Review cuối R3 (`sa-0-cefa1460`) PASS hai bản sửa; Architect đã đối chiếu diff, chạy HTTP/browser và DB readback, accepted trong phạm vi bản thử. Chi tiết/giới hạn `contexte/quyen-nghiep-vu-theo-user.md`.

## Tách Admin hệ thống và Admin dự án — bản thử 40280
- ✅ Hoàn tất trên bản thử: base `27d6d18`, mã nền `4129419` + module nhật ký `515c8e5` và tích hợp cuối. Đã kiểm 82 API/browser checks (1280/390), gồm PUT/DELETE đồng thời với UUID viết hoa, quyền hai nhóm, không gọi API nghiệp vụ từ kỹ thuật, nhật ký thật/tổng số dòng/phân trang; công cụ chuyển nhóm kiểm riêng đạt. Review R1 attempt2 PASS: finding cao resolved; Architect review diff và tự chạy lại HTTP/DB readback, accepted trong phạm vi bản thử. Chưa push/PR/production.
- Worker W1 identity (max_iterations, parent kiểm/commit `6530ec8`), W2 backend `d16ddef`, W3 matrix `1364d0b` + app `55a5e4c`; Architect review/tích hợp và sửa guard BLĐ/backup, truy vấn nền, nhãn nghiệp vụ. Review R1: finding cao UUID đã xử lý, các giới hạn ghi `contexte/tach-nhom-admin.md`.
- Đã chuyển và đọc lại hai tài khoản CHỈ trên DB thử 37632: `admin` → `system-admin`; `hanhnth` (Nguyễn Thị Hồng Hạnh) giữ `project-admin`, không đổi mật khẩu. Production không thay đổi.
- Bằng chứng `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/`; stack `http://127.0.0.1:40280/`. Worker W4 `e996b61` thêm `system-admin-audit.js` trong trang cấu hình, Architect review, tích hợp script/cache và kiểm browser. Chỉ GET, mở khối mới tải, không hiển thị raw details/IP. Các Worker runtime deepseek-v4.1-flash; usage unknown.

Người đọc: Dev / AI agent, Phó bộ phận. Cập nhật: 2026-10-24.
Trạng thái: ⬜ chưa làm · 🔄 đang làm · ⏸ chờ quyết định · ✅ xong. Làm xong việc nào thì sửa trạng thái việc đó ngay. Quyết định phát sinh thì ghi vào `contexte/quyet-dinh.md`.

## Kế hoạch gọn — tab Kế hoạch giao diện mới 40080 (01/11/2026)

- ✅ Người dùng duyệt phác thảo `plan-compact/proposal-1280.png` và chọn tiếp tục phiên `gon-tab-ke-hoach` (kế thừa JS gom node chưa commit của phiên trước, Architect review rồi lưu `2c47df0`). Mã đã kiểm `a5282ec`; chưa push/PR/production.
- Chỉ di chuyển node cũ (giữ ID/listener/quyền/confirm xóa): tiêu đề + chọn phiên bản + Tải PDF + “Thao tác khác” (Xóa); thanh thao tác sửa/thêm dòng/menu Excel bên trái, Lưu/Gửi duyệt (và Duyệt/Từ chối/Điều chỉnh theo trạng thái) bên phải; điều kiện gửi duyệt và lỗi 422 thành dải dưới thanh; hướng dẫn xuống dưới bảng. CSS scope `html.ui-new .project-plan-page.plan-compact` trong `ui-v3-projects.css`.
- Worker CSS `plan-compact-css-W1` (`sa-0-751762b6`, deepseek-v4.1-flash, usage unknown) `9e15e34` → `88be47c`; Architect sửa menu tràn mobile và vị trí lỗi gửi duyệt. Review `plan-compact-review-W2` (`sa-0-ae6fdc74`): PASS, ghi chú vị trí blockers đã xử lý.
- `verify.cjs` 291 checks/15 cấu hình (1024–1920, 768/390/320, tối, Admin/PM/Leader, nháp/chờ duyệt/nháp khác, classic), tập nút trùng classic, 0 lỗi JS/0 API ghi; bảng bắt đầu 372→228px (1280), 743→540px (390). `npm run check`, `git diff --check` exit0. UAT phophong/support vẫn 401, chưa kiểm hai vai trò này. Bằng chứng: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/plan-compact/`.

## Utility Dock — header giao diện mới 40080 (01/11/2026)

- ✅ Người dùng duyệt mẫu sáng/tối cho cụm giờ/ngày, theme và tài khoản. Base `c085f1e0924e5372acb6a6c2346c2f3bddc59d5b`; scope `shell-v3.js`, `ui-v3.css`, `ui-v3-mobile.css`, cache assets `index.html`. Đã nghiệm thu preview; người dùng cho phép push/mở PR ở lượt tiếp theo, chưa production.
- Clock giữ giờ local và chu kỳ30s/ISO datetime; chỉ tách các span giờ/ngày để tạo hình thức mới. Giữ node/listener theme và user-menu, avatar và tên động từ tài khoản thật, không suy vai trò/tạo chấm online.
- Worker `utility-dock-css-W1`, attempt1 (`sa-0-ec4697e1`, model runtime `deepseek-v4.1-flash`, usage unknown) chỉ CSS trong worktree riêng, commit `6efed4d4e2e96bc87fda21c38fe6a3e1d31fdc99` → `732c273`. Architect review toàn diff, tự tích hợp đồng hồ/cache (`25c6cbb`) và sửa font shorthand, ẩn badge như cũ, tăng tương phản viền, loại transform off-canvas kế thừa làm header ngoài viewport ở desktop hẹp. Mã đã kiểm `4835c7530e6b4dc1ec97d30a236236452f6a06fe`, cache `20261101-utility-dock-v2`.
- Architect tự chạy `node verify.cjs`: 332 checks/17 cấu hình (320–3840, sáng/tối, admin/PM/Leader, classic), menu/tên dài/theme click+T/Enter/click-outside/desktop-mobile-desktop/tick61s/SAME-node-order; 0 lỗi JS/0 API ghi. Harness clock ban đầu cài mock timer sau khi app đã đăng ký interval nên fail; chuyển cài trước navigation, rồi chạy lại. Không thay app để làm test timer pass.
- `node contrast.cjs`: chữ/nhãn thấp nhất5.45:1; viền theme trên nền thật3.10:1 sáng và3.44:1 tối; caption đúng11px. `meter-check.cjs`:212 checks/14 cases; `regression-valid-sessions.cjs`:122 checks/9 cases; `npm run check`, `node --check shell-v3.js`, `git diff --check`: exit0. Không suy ra role chưa kiểm hoặc vision/pixel approval.
- Review chỉ đọc `utility-dock-review-W2` attempt1 (`sa-0-26b12b39`, runtime `deepseek-v4.1-flash`, usage unknown) trên mã4835c75: đạt, không có lỗi material. Architect accepted W1 sau review diff, các sửa tích hợp và kiểm thử trên mã cuối; không suy ra pixel review. Người dùng sau đó cho phép push nhánh và mở PR vào main; chưa cho phép merge/deploy production. Phác thảo, harness và ảnh ứng dụng thật (`actual-dock-light/dark.png`, `actual-desktop.png`, `actual-mobile.png`): `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/header-utility/`. Không coi phác thảo là render ứng dụng thật.

## Thanh tiến độ đường ray — Hôm nay 40080 (01/11/2026)

- ✅ Người dùng yêu cầu triển khai ngay thanh tiến độ sáng tạo hơn bằng skill đã cài; chỉ danh sách dự án trên Hôm nay UI mới. Đã áp dụng, review và nghiệm thu kỹ thuật trên preview với giới hạn xác thực nêu dưới; chưa push/PR/production.
- Trước khi sửa, đối soát ba file đang đổi của đợt bo góc/biểu đồ, lưu nguyên trạng bằng checkpoint `1aee322abcf3091c0308f0d593081a7ee8b6b4cc`; không bỏ thay đổi trước. Kết quả code hiện tại `adf799a28ee8217173c4bd94d5d4a570f3f0c51a`.
- Áp dụng Impeccable delight/animate/craft-floor và Taste app-screens: rail12px, nhãn phần trăm dạng capsule, con trỏ vị trí, vạch25/50/75 và thang0–100. Các vạch chỉ là tỷ lệ, không phải mốc khởi động/nghiệm thu. Không lặp animation, không fill giả ở0, không kết luận nghiệm thu khi100.
- Worker CSS `progress-meter-css-W1`, attempt1, `sa-0-5c7a1778`, commit `2b7dcbf04d39e6316a4ecf8a4da2873a000ea2c0` → tích hợp `9ac7d63`. Runtime xác nhận model `deepseek-v4.1-flash`, usage token unknown. Architect review diff, tự sửa markup `todayProjectRow`, thêm ARIA và CSS variable từ đúng giá trị clamp/round hiện có; chỉnh dark-zero và reduced-motion/cursor, tăng cache-version `today-progress-v6`. Không đổi model/công thức/quyền.
- Review1 `progress-meter-review-W2` (`sa-0-31b46fce`) tìm đúng lỗi con trỏ clamp trùng vị trí0/1 và99/100. Architect sửa sang hành trình tuyến tính có biên5px tại `adf799a`, chạy lại toàn bộ212/197/122 checks đều đạt; `cursor-check.cjs` xác nhận bốn cấu hình1280/390/320/dark390, vị trí tách biệt và không tràn. Nghi vấn dark-zero được đối chiếu số đo thật11.45:1 và border1px còn nguyên, không phải mất viền do cascade. Verdict pass attempt2 (`sa-0-424fe941`) xác nhận resolved cả hai finding, không còn material trong phạm vi chấm lại. W1 accepted cho preview sau tích hợp, sửa và các lệnh kiểm thực tế của Architect; không suy ra nghiệm thu toàn app/pixel.
- Architect tự chạy `meter-check.cjs`: 212 checks/14 cấu hình đạt (1280/1920/3840/768/390/320 × sáng/tối, reduced-motion390, classic1366). Kiểm số thật, clamp,0/1/42/99/100, chiều rộng fill, con trỏ/nhãn không tràn, ARIA, tương phản nhãn thấp nhất7.64:1, không loop, không API ghi. Harness ban đầu lỗi ngoặc, đã sửa và `node --check` trước chạy; lần đầu còn1 lỗi giảm chuyển động (cursor kế thừa0.001s), đã sửa rồi chạy lại0 lỗi.
- `layout-valid-sessions.cjs`: 197 checks/11 cấu hình đạt; `regression-valid-sessions.cjs`: 122 checks/9 cấu hình đạt; `npm run check` và `git diff --check`: exit0. Giữ biểu đồ phía trên, hệ bo24/16/12, lọc/pager, prefs/draft/fallback/CTA và classic trong phạm vi đã kiểm.
- Giới hạn xác thực: UAT `phophong`/`support` trả401, kể cả sau một lượt khôi phục có kiểm soát bằng helper chỉ DB stack thử; dừng hai route, không sửa tài khoản/xác thực/backend. Hai tài khoản này chưa được nghiệm thu ở đợt progress; không dùng kết quả cũ thay thế. Chỉ các session thực admin/PM/Leader/classic được xác nhận trong hồi quy lần này.
- Impeccable detector exit2 do3 cảnh báo Arial có sẵn ở các hàm xuất/báo cáo ngoài vùng sửa (app.js21862/25023/27671); không finding CSS. Không sửa phần khác để silence.
- Bằng chứng: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/today-progress/` (`meter-results.json`, scripts, ảnh số liệu thật `real-meter-1920.png`/390, ảnh fixture có nhãn mẫu kiểm thử, detector). Không coi fixture là dữ liệu thật hoặc kiểm DOM là review pixel.

## Hôm nay editorial — áp dụng phác thảo được duyệt lên 40080 (01/11/2026)

- 🔄 Người dùng xem phác thảo và duyệt “duyệt áp dụng lên 40080”. Đã áp dụng và nghiệm thu chức năng preview; chờ người dùng chốt, chưa production/push/PR. Base `296c9331a015bb630e5ee341054983956c03dbb5`, mã đã tích hợp `3b45d4132737088e015b3f256f9c0796722e0bfa`. W1/W2 accepted cho preview sau review diff và kiểm thử trực tiếp của Architect; review W3 (`sa-0-9ce89269`) không nêu blocker trong code/evidence. Pixel/vision review unknown; lưu ý pager một hàng riêng và cascade responsive chỉ là điểm bảo trì, không lỗi tràn/dữ liệu. Giữ CTA cũ cho fallback; hai formatter ngày đều dùng cùng `parseDate` (Architect xác minh code).
- Dùng Impeccable (Operate/craft-floor), Taste app-screens/Editorial greeting (seed `1384359300`) và khảo sát Popular Web Designs. Hợp đồng thiết kế cục bộ: `contexte/hom-nay-design.md`; không thay visual world/menu toàn hệ thống.
- W1 markup (`sa-0-f88987c3`, attempt 1) trả `c9bc2b4b1091aaa7a51e1a6a243ec5c6e1e52907` → `ba10b41`; W2 CSS (`sa-1-e6cee332`, attempt 1) trả `86cbaaf2cf911a0628c0ce702c2c197e2cbb8a07` → `e142af9`. Architect đọc diff app và toàn bộ CSS, tích hợp và sửa scope mobile/dark tại `3b45d41`. Model thực thi được runtime xác nhận `deepseek-v4.1-flash`; usage token unknown.
- Giao diện: lời chào cá nhân + ngày Việt Nam ở bên phải; bỏ lối tắt danh mục trùng trong header, giữ link danh mục ở footer; năm vùng cột mã/tên, PM/chủ đầu tư, hạn/tình trạng, tiến độ, mở chi tiết. Hướng dẫn mặc định đóng, mở ngay tại dòng. Không thêm số KPI/đầu việc, không đổi model/công thức/quyền/pausing/classic.
- Kiểm round 1: đạt chức năng nhưng header mobile cao 242px và chữ chậm dark chỉ 3.58:1. Architect sửa một batch: header admin mobile còn 149px (Leader 178px), hai lối tác nghiệp nằm chung hàng, guidance/CTA chung hàng; màu cảnh báo dark sáng hơn. Đây là số đo trong tài khoản/viewport đã kiểm, không phải cam kết cho mọi tên dài.
- Architect tự chạy trên mã tích hợp: `node verify-live.cjs` exit 0 (147 checks / 11 cấu hình gồm tablet768, HD/FHD/QHD/4K, mobile390, BLĐ/PM/Leader/Support và classic); `node finish-check.cjs` exit 0 (105 checks / 7 cấu hình, thêm320, cột thẳng, mã thật, ngày Việt Nam/mốc UTC, keyboard, draft, pager10/20/50, sampled contrast >=4.5, không clipping/API ghi). `node detail-check.cjs` exit 0, ghi kích thước/contrast/state light/dark.
- `npm run check`, `git diff --check`: exit 0. Hồi quy `safety-check.cjs` đạt; harness UI cũ từng timeout vì click nút header đã bỏ có chủ đích. Bản copy `regression-ui.cjs` đổi đúng một locator sang link danh mục đang hiển thị, giữ mọi assertion, chạy đủ5 cấu hình đạt (prefs/draft/lưu tải lại/quyền CTA Dự toán/triage/classic/pause), 0 JS errors/0 blocked writes.
- Impeccable detector chạy một lần trên app/CSS, exit 2: 3 cảnh báo `overused-font` cho Arial ở hàm xuất/báo cáo app.js:21832/24993/27641 ngoài vùng thay đổi; CSS không có finding. Không sửa chức năng khác để xóa cảnh báo; không tuyên bố detector toàn file đạt.
- Bằng chứng: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/today-redesign/` (prototype đã duyệt, `desktop.png`, `mobile.png`, ảnh các viewport/state, scripts/results/detector). Các bản phác thảo không thay thế ảnh render thật. Không tuyên bố review pixel nếu reviewer không có công cụ vision.

## Hôm nay gọn — bản thử 40080 (01/11/2026)

- 🔄 Người dùng yêu cầu chỉnh trên bản 40080 trước khi chốt; tiếp tục branch `feature/giao-dien-huong-dan`, base `269d31ebd54a6b2d2d330dcb637f837ee4762f85`. Chưa push, mở PR hay triển khai production.
- Một danh sách “Dự án đang theo dõi”, lọc “Cần chú ý / Chưa hoàn thành”; mỗi dự án một dòng, đúng số đếm dự án và pager 10/20/50. Không đưa dự án bình thường vào danh sách ưu tiên khi không có cảnh báo.
- Thứ tự cố định trên desktop/mobile: lời chào → lối tắt theo vai trò (nếu có) → dự án và hướng dẫn trong từng dòng → “Phân tích danh mục” thu gọn. Không hiện lại dải 6 thống kê hoặc thông báo/giao việc đang tạm ngưng. Classic giữ bố cục cũ.
- Model `today-model.js` dùng lại `getProjectSignal`, `getProgress`, `getPriorityScore`, `isCompletedProject`; ưu tiên điểm tăng dần đúng mã cũ. CSS `today-layout.css` chỉ scope UI mới. Architect sửa thêm fallback không hiện đôi danh sách và `.is-hidden` khi rời Hôm nay.
- Worker W1 attempt 1 hết lượt, chưa commit, fixture sai kỳ vọng callback; đã đối soát rồi giao attempt 2 (`sa-0-1c3d8c57`), kết quả `e84870639780ad3f080d25cbe74085045f7a10c9` → tích hợp `46ecf95`. W2 (`sa-1-9729561d`) trả commit `149dce5a9393874fd2d253b97b7a54c8bb60c9b2` → tích hợp `2480464`. Hai summary bị truncated: Architect đã đọc diff/file thực tế và tự kiểm thử, không coi summary là nghiệm thu. Model được runtime xác nhận: `deepseek-v4.1-flash`; usage chi tiết: unknown.
- Mã tích hợp đã kiểm: `467c4e8bbaae35ed81edad3b6bbf32b8434054a1`. Architect chạy `node verify.cjs`: 134 kiểm tra / 10 cấu hình đạt (new 1280/1920/2560/3840/390, BLĐ/PM/Leader/Support, classic1366); không lỗi JS, không tràn ngang và không có API ghi được gửi. Kiểm số đếm/thứ tự ưu tiên, phân trang fixture 33 → 20+13, empty state, escape tên HTML, fallback, CTA mở đúng dự án và ẩn Hôm nay khi điều hướng, biểu đồ mở đủ 3 chart, dark.
- Hồi quy `safety-check.cjs && ui-check.cjs`: đạt, giữ preference riêng tài khoản, xử lý storage bị chặn, nhãn duyệt và quyền CTA Dự toán; `npm run check`, `node --check` app/model và `git diff --check`: exit 0.
- Nghiệm thu mã preview: W1 attempt 2 và W2 accepted sau review diff, tích hợp và kiểm thử trực tiếp của Architect; 26/26 fixture model chạy lại trên module trong worktree tích hợp, bộ chọn 10/20/50 kiểm thực tế đạt. Review độc lập W3 (`sa-0-e372cb99`, revision `467c4e8`) không nêu blocker; lưu ý về hàng đợi PM không áp dụng ở trạng thái hiện tại vì cả 4 runtime flag vẫn false (Architect đọc lại trên 40080). Không mở lại chức năng đang tạm ngưng.
- W3 có hành vi ngoài contract chỉ đọc: thử ghi `results.json` bị công cụ từ chối; không chấp nhận thao tác đó. Architect đã đối soát Git (chỉ 3 tài liệu đang đổi), chạy lại toàn bộ `verify.cjs` đạt 134/134 và tự tạo lại bằng chứng tin cậy. Không dựa vào tuyên bố “chỉ đọc” hoặc artifact tự báo của Worker.
- Ảnh trước/sau và script/kết quả: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/today-organized/`. Đây là kiểm thử giao diện trên stack thử, không phải kiểm thử ghi nghiệp vụ hay xác nhận mọi dữ liệu production.

## Vận hành tạm — 2026-10-29

- ✅ Theo duyệt của người dùng: chuyển chứng từ/tệp xuất/events mới sang `/home/fsi/QLDA-local-data`, giữ PostgreSQL hiện tại, backup local 21:00.
- ⬜ Khi NAS mở lại: đối chiếu và sao chép dữ liệu local lên NAS, xác minh backup rồi mới chuyển về; hướng dẫn tại `/home/fsi/QLDA-local-data/operations/HUONG-DAN.md`.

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
| D3 | Git + gh đã cài cho fsi, Git cục bộ đã khởi tạo; tiếp tục đăng nhập GitHub → tạo repo **Private** và push sau xác nhận → bật branch protection | 🔄 |
| D5 | Đã chuẩn bị (chưa chạy được vì chưa có git): hook git và worktree, `.githooks`, CI, mẫu PR, `phien.sh`, `deploy-git.sh` | ✅ 24/10 |
| D6 | Khi luồng PR chạy ổn: bỏ dần quy trình gói `livrables/trien-khai/` | ⬜ |
| D7 | Cho Codex làm việc trong worktree riêng, không sửa thẳng prod | 🔄 11/12: dựng quy trình Claude phân tích → Codex thực hiện → Claude kiểm duyệt (`AGENTS.md`, phiếu `contexte/giao-viec/`, agent `kiem-duyet-codex`), branch `chore/quy-trinh-codex`; chờ PR/merge rồi chạy thử với phiếu đầu tiên |
| D8 | 11/12: xóa toàn bộ hướng dẫn Claude/Codex (CLAUDE.md, AGENTS.md, rules, agents, skills, hook bảo vệ, settings, `.githooks`, CI/mẫu PR, mẫu phiếu giao việc) để người dùng set lại từ đầu. Branch `chore/xoa-huong-dan-ai`. Các mục D1, D2, D5, D7 ở trên không còn hiệu lực | 🔄 |
| D4 | Chuyển 6 tài liệu trong `docs/` sang `livrables/` | ⏸ |

## F. Chức năng mới: gói 1, Bảng điều hành và cảnh báo sớm

BRD: `livrables/brd-phuong-an/brd-bang-dieu-hanh-canh-bao-som-2026-10-24.md`

| # | Việc | Trạng thái | Ghi chú |
|---|---|---|---|
| F0 | Duyệt BRD và chốt các điểm D1–D6 | ⏸ | Người dùng |
| F1 | Đợt 1: `portfolio-health.js`, chi phí thực, API đọc, bảng danh mục và chi tiết đèn | ⬜ | Khoảng 4 ngày công |
| F2 | Đợt 2: ngưỡng cấu hình được, ảnh chụp hằng ngày, xu hướng, cảnh báo trong hệ thống | ⬜ | Khoảng 2 ngày công |
| F3 | Đợt 3: Telegram (liên kết tài khoản, tóm tắt 08:00, tin đỏ ngay, nhắc Leader 16:30) | ⬜ | Khoảng 2 ngày công |
| F4 | Gói 2–4: kế hoạch so với thực tế, giảm thao tác, báo cáo tự sinh, Zalo OA | ⬜ | Sau gói 1 |

## G. Rà soát tổng thể giao diện và logic (24/10)

Báo cáo: `livrables/bao-cao/ra-soat-tong-the-giao-dien-logic-2026-10-24.md`

| # | Việc | Trạng thái | Ghi chú |
|---|---|---|---|
| G0 | P0: gate "Thiết lập dự án bắt buộc" chặn chấm công / chi phí ở 10/12 dự án đang chạy từ 23/10 14:08 | ⏸ | Chờ người dùng chọn cách xử lý |
| G1 | L1–L7: quá hạn giả, dự án hoàn thành vẫn nhận công, 3 số tiến độ, dự báo 500 FTE, KPI "Đang thực hiện", dữ liệu thử, PM trùng Leader | ⏸ | Chờ chốt nghiệp vụ |
| G2 | U1–U8: quá tải tín hiệu, 4 chỗ thông báo, Hôm nay theo vai trò, header/tab, điện thoại, CSS | ⏸ | Sau G0–G1 |
| G3 | UAT giao diện thực tế 29/10 (bộ skill RampStack) và phương án tối ưu 4 đợt | ✅ 29/10 | `livrables/bao-cao/phuong-an-toi-uu-giao-dien-uat-2026-10-29.md`. Gate vẫn chặn 10/13 dự án trên prod |
| G4 | Đợt 0: merge và deploy `fix/toi-uu-dot-1` (tắt gate), sau đó UAT vòng 2 các form chấm công và chi phí | ⏸ | Chờ người dùng duyệt |
| G5 | Đợt 1–3: Hôm nay theo vai trò, điều hướng và điện thoại, design token | ⏸ | Chờ chốt 5 câu hỏi ở mục 6 của báo cáo |
| G6 | Giao diện v3 bố cục (30/10): icon Lucide (chỉ UI mới), ẩn dải thống kê, thu gọn cột dự án (phím `[`), menu dự án căn giữa có animation, co giãn HD→4K | 🔄 30/10 | Branch `feature/giao-dien-v3-bo-cuc`; đã kiểm trên stack thử 7 độ phân giải. Người dùng đã duyệt triển khai; chuẩn bị PR, người dùng merge/deploy theo quy trình. Nhật ký + tiến độ đã kiểm bổ sung; báo cáo `livrables/bao-cao/giao-dien-v3-nhat-ky-2026-10-31.md`. Bổ sung đồng bộ nội dung 13 tab đã kiểm 91 trường hợp (HD/FHD/2K/4K/mobile/dark/classic), không tràn ngang hay pageerror; heading desktop 16px, card pad20/radius8 |
| G7 | Hôm nay bỏ dự án đã hoàn thành (giữ tạm dừng); nhắc hồ sơ chờ duyệt còn treo ở dự án đã hoàn thành | 🔄 31/10 | Branch `fix/an-du-an-hoan-thanh`. Stack thử: tổng việc 186→124, 0 mục của dự án hoàn thành (admin/phó phòng/Leader), nhắc 6 hồ sơ ở 4 dự án. Chờ người dùng merge/deploy |
| G8 | Phân trang dùng chung 10/20/50 dòng (mặc định 20, nhớ theo bảng/máy) — đợt 1: Tài khoản, Kiểm kê, Phiếu chuyển, Nhật ký, Dự án, Việc & duyệt, Tài liệu, Biểu mẫu, Công việc, Nhân sự, Thiết bị | 🔄 31/10 | Branch `fix/phan-trang`. Đợt 2 (chưa làm): Sản lượng, ma trận Chấm công, Lương, Thanh toán/Dự toán. Lỗi có sẵn ghi nhận: từ Biểu mẫu báo cáo chuyển sang chi tiết dự án, màn Biểu mẫu không ẩn |
| G9 | Phân trang đợt 2: Sản lượng (bảng xem), bảng công tháng + bảng công trong popup Lương (theo nhân sự), Thanh toán, Dự toán; Excel bảng công xuất đủ nhân sự | 🔄 31/10 | Branch `fix/phan-trang-dot-2`. Cố ý không chia trang: bảng nhập sản lượng ngày, bảng sửa dự toán (Lưu đọc toàn bộ dòng). Ghi nhận có sẵn: mở tab Chi phí tự gửi PUT cost-store |

### Bổ sung phân trang tổng hợp khối lượng theo ngày

- Branch `fix/phan-trang-cham-cong-ngay`, base `26f9650`: bổ sung bảng bị bỏ sót ở đợt 2. Bảng tổng hợp theo ngày khác với bảng công tháng phân trang theo nhân sự.
- Bảng ngày dùng bộ chọn 10/20/50, mặc định 20; đổi dự án/tháng về trang 1. Khi chuyển sang bảng công tháng thì ẩn pager ngày, quay lại khôi phục pager.
- Đã review diff; `npm run check` và kiểm thử trình duyệt đạt. Dữ liệu thử 12 ngày: chọn 10 → trang 2 còn 2 ngày; mở chi tiết ngày đúng, không gửi request ghi. Giao diện mới 1366/2560/390 và classic 1366 đạt ở lượt kiểm trước; đã chạy lại new 1366 trên trạng thái cuối. Không sửa backend/công thức/quyền, chưa triển khai production.
- Bằng chứng: `~/.hermes/cache/scratch/qlda-uat-ui/phan-trang-cham-cong-ngay/` (script, ảnh và log kiểm thử).

### Menu chính nổi bật (UI mới)

- Phiên `menu-chinh-noi-bat`, base `1dc6d805b2da0e7e840ac825a450619e9dc67d19`, branch `fix/menu-chinh-noi-bat`; người dùng đã duyệt phương án viền/nền active.
- Worker task `nav-pill-W1`, attempt 1, session `sa-0-d071f7a4`: sửa `ui-v3.css`. Worker hết budget; Architect đối soát diff thực tế, review và kiểm thử độc lập → accepted phần CSS. Model thực thi/usage không tự kiểm chứng: unknown.
- Tab thường viền xám bo góc; tab chọn nền/viền/chữ/icon cyan theo theme, bóng nhẹ, focus rõ; hover giữ màu active; Quản trị nhận trạng thái theo mục con. Không đổi route/quyền/backend. Tăng `?v=` trong `index.html`.
- Architect tự chạy `npm run check` exit 0; `git diff --check` exit 0; Playwright `check.cjs` exit 0 (1280/1366/1920/2560/3840 và mobile390 × light/dark, không tràn ngang/lỗi JS). Kiểm tương tác cả 5 mục không đổi kích thước, focus2px, reduced-motion0s, badge đỏ/trắng. So sánh computed style menu classic/mobile với CSS baseline không đổi.
- Script, ảnh, kết quả: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/menu-chinh-noi-bat/`. Stack thử39580; chặn request ghi. Chưa push hoặc triển khai production.

### Khôi phục menu chính giãn đều sau PR #14

- Phiên `menu-chinh-dan-deu`, branch `fix/menu-chinh-dan-deu`, base `0ba2951446918d5be4a90ee71476e3baecd6f6a4`; người dùng đã duyệt giữ màu/viền nhưng khôi phục bố cục trải đều.
- Khảo sát chỉ đọc `nav-fill-survey`, attempt1, session `sa-0-cc139b48`; Architect xác minh diff PR14: `flex:0 0 auto` làm tab co cụm về trái. Bản vá nhỏ do Architect sửa một rule: `flex:1 1 0`, `min-width:0`, căn giữa nhãn; không đổi màu, route/quyền hoặc CSS mobile/classic. Tăng cache CSS trong index.html.
- Architect tự kiểm `npm run check` exit0; Playwright `menu-chinh-dan-deu/check.cjs` exit0: 933/1040/1280/1366/1920/2560/3840 × sáng/tối, các tab rộng bằng nhau, đầu/cuối bám mép nav (gap0), nội dung nằm trong tab, không tràn ngang/lỗi JS. Mobile390 không đổi. Kiểm tương tác lại cả 5 mục, active màu đúng và kích thước ổn định; classic/mobile computed styles so với baseline không đổi.
- Bằng chứng: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/menu-chinh-dan-deu/` và `menu-chinh-noi-bat/interaction-results.json`. Stack thử39580, chặn request ghi. Chưa push/triển khai production.

### Gọn Công việc và Kế hoạch

- Phiên `gon-cong-viec-ke-hoach`, base `43fba359bcbd8ca9692337ab6e756b983d732361`, branch `fix/gon-cong-viec-ke-hoach`; đã duyệt phạm vi chỉ UI mới, không đổi dữ liệu/API/quyền.
- Worker `tasks-plan-W1` attempt1 session `sa-0-3dc8eebf` sửa CSS. Architect review diff, giới hạn selector tiêu đề trong #detailTasksPanel, tăng ?v= CSS và tự kiểm thử tích hợp → accepted. Model/usage tự xác minh: unknown.
- Ẩn #syncPlanDatesBtn, #deliveryOutputConfigBtn và #constructionCommentBtn; giữ DOM/logic/modal. Ẩn eyebrow trùng của Công việc, giữ heading, bộ lọc, Excel và +Công việc. Giữ bố cục bảng/Gantt vì chưa thấy lỗi cần đổi lớn.
- Architect: `npm run check` exit0; `git diff --check` exit0; Playwright check.cjs exit0 (1280/1366/1920/2560/3840/390 × sáng/tối: 3nút ẩn, heading còn, pager tồn tại, toolbar không chồng, trang không tràn/lỗi JS); classic computed display 3nút so baseline không đổi. Mẫu dự án 30dòng kế hoạch, Gantt cuộn ngang được tại HD; bật cột chi tiết bảng1720px/cuộn80px trong vùng909px, trang không tràn. Thử phân trang Công việc với fixture trong bộ nhớ18việc: trang2 11–18, 2nút vẫn ẩn sau render; không request ghi.
- Bằng chứng script/log/ảnh: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/gon-cong-viec-ke-hoach/`. Stack thử39780. Chưa push/triển khai production. Không kiểm thao tác lưu/duyệt vì chỉ thay CSS.

### Tạm ngưng thông báo và đầu việc điều hành

- Phiên `tam-ngung-thong-bao`, base `474430de170c02ddaac1878297754d9e9cdf9634`, branch `fix/tam-ngung-thong-bao`; người dùng đồng ý tạm ngưng thông báo + Việc & duyệt + việc báo cáo tự sinh, giữ Công việc thực thi và duyệt nghiệp vụ.
- Worker backend `pause-backend-W1`: attempt1 `sa-0-3da42fb1` dở dang, attempt2 `sa-0-1de1e544` kết quả `d0f4d0e` → tích hợp `c5dcf8d`. Worker UI `pause-frontend-W2`: attempt1 `sa-1-5c762bf1` dở dang/TDZ, attempt2 `sa-1-ec8950f8` kết quả `8e2e49a` → tích hợp `1c892df`. Architect review diff thực, sửa các lối tắt còn sót, giữ Nhật ký mobile, bỏ gate quá rộng đối với cấu hình biểu mẫu dùng chung; accepted sau kiểm thử tích hợp bên dưới. Usage chưa xác minh: unknown.
- Backend: `operational-feature-policy.js` đọc `OPERATIONAL_CENTER_PAUSED` lúc khởi động; mặc định pause, chỉ `0` bật lại. Endpoint authenticated runtime-features trả4boolean. Dừng phát notification ở cửa ghi, đọc notification rỗng/unread0, chặn API work-items và ghi lịch tự sinh423; scan định kỳ không sinh việc/nhắc. Không migration/xóa dữ liệu/mark-read hàng loạt.
- UI: fail-closed khi chưa tải được flags; ẩn chuông/soạn tin/navwork/badge/khối điều hành và lối tắt; chặn route trực tiếp; không poll notification. Giữ SSE, toast, nhật ký, biểu mẫu dùng chung, tab Công việc dự án và duyệt chuyên môn. Cache JS/CSS đã tăng.
- Architect tự chạy: `node api-check.cjs` exit0 (22/22); `node ui-check.cjs` exit0 (admin new1366, phophong new2560, longnd mobile390, admin classic1366; không lộ lối vào/không request endpoint bịtắt/lỗiJS, direct route chuyển về summary, Công việc/Chấm công còn, SSE vẫn kết nối); `node policy-check.cjs` exit0 (pause scan+mutation+createNotification0query; env0 bỏ guard, mockDB được gọi); `npm run check` web và project-service, node --check3file backend + git diff --check exit0.
- DB THỬ37232 SELECT count trước/sau API/UI: notifications3267, notification_recipients25515, operational_work_items0, operational_work_templates0, project_tasks71 — số bản ghi không đổi. Chưa kiểm đầy đủ bảng có workitem/lịch cũ vì bản sao không có; scan/mutation được probe mock0query. Không thực thi duyệt hoặc ghi nghiệp vụ thực.
- Bằng chứng: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/tam-ngung-thong-bao/` (scripts, results, ảnh, db-before/db-final). Stack39880. Lỗi pg do worktree thiếu dependency đã khắc phục bằng npmci trước kiểm live.
- Deploy cần restart project-service và người dùng tải lại trang (không restart identity/notification-worker). Muốn bật lại: cấu hình process env `OPERATIONAL_CENTER_PAUSED=0`, restart project-service, tải lại trang; test bật lại hiện ở mức policy/mock, chưa UAT backend bật lại với dữ liệu thật. Báo cáo ngày/tuần bỏ qua khi pause không tự backfill toàn bộ, cần chốt khi bật lại. Chưa push/triển khai production.

### URL chi tiết dự án theo mã

- Phiên `url-du-an-theo-ma`, branch `feature/url-du-an-theo-ma`, base `5e9dfa7f4e4dcf29deceb5f83168330c223f317a`; người dùng duyệt URL `/qlda/<mã>` và yêu cầu GIỮ cơ chế pass bảng công đang dùng mã dự án. Đã thông báo rủi ro mã công khai trên URL, không sửa backend/schema/pass.
- Worker gateway `code-url-gateway-W2` attempt1/session `sa-1-4933c55f`: `2584dad` → tích hợp `1a3cfa1`; shell `code-url-shell-W3` attempt1/session `sa-2-8e71457a`: `764515a` → `78324bb`; router `code-url-ui-W1` attempt1/session `sa-0-cbb16e64` và attempt2/session `sa-0-7758a6fc` hết lượt, chưa commit. Architect review checkpoint và commit `bc94d42` → tích hợp `12f6957`, rồi sửa các lỗi boot/F5/Back, selector projectCode và module parsing trước kiểm thử. Accepted trên trạng thái tích hợp đã chạy kiểm bên dưới; usage unknown.
- Giữ UUID trong API/dữ liệu; mã tra trong danh sách đã phân quyền, so không phân biệt hoa-thường. Link UUID cũ canonical sang mã, giữ query tab/action/fix/ui; mã trống/trùng trong tập nhìn thấy/không an toàn dùng hash UUID dự phòng. Không sửa mã hiện có, không tạo alias khi đổi mã.
- Gateway SPA fallback giới hạn GET/HEAD /qlda và /qlda/<segment>; không catch-all/API. Thêm basehref gốc và module project-route.js trước app, tăng cache tất cả JS đổi. Shell/rail theo route event, không chỉ hashchange.
- Architect: `node ui-check.cjs` exit0 (36/36, new1366/classic1366/mobile390: direct/F5/tab/P1P2/BackForward/rời dự án và Back/legacyhash+pathnameUUID/missing/noJSasseterror). `node edge-check.cjs` exit0 (23 assert module,14 HTTP gateway). `node access-check.cjs` exit0 (7/7: chưa có phiên hiện login, giữ đích qua form login mô phỏng bằng phiên UAT hợp lệ; backend thực trả403 cho longnd với dự án ngoài quyền, cả code/UUID không mở). Không kiểm mật khẩu thật; POSTlogin được mock, các APIghi khác bịchặn.
- `npm run check` web-admin, node--check router/app/shell/nav/hub/board/gateway và gitdiffcheck exit0. Dữ liệu thử xác nhận UUID59459cf2-ea02-4ea3-8c60-bae3ab7a2c81 có mãFTHUDN2026. Script/kết quả/ảnh: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/url-du-an-theo-ma/`. Không ghi nghiệp vụ/không đổi production.
- Deploy cần restart gateway. `deploy-git.sh` chỉ cảnh báo gateway, KHÔNG restart tự động; theo script cần người dùng `systemctl --user restart qlda.service` sau deploy. Chưa kiểm HTTPS/edge ngoài repo. Giới hạn: đổi mã làm link mã cũ không còn resolve, trùng mã chưa có unique DB và chưa được dọn tự động; API/phân quyền gốc không đổi.

### Giao diện hướng dẫn thân thiện — đợt 1

- Phiên `giao-dien-huong-dan`, branch `feature/giao-dien-huong-dan`, base `0ff6f00d5ac10ee8347649b8e82a4c79d0faf2be`; người dùng đã duyệt lời chào/cách xưng hô, thẻ hướng dẫn dự án và lời dẫn duyệt. Chỉ UI mới; không AI/API/backend mới, không thay công thức/diagnosis/quyền, không bật phần đã pause.
- Worker content `conversation-content-W1` attempt1/session `sa-0-345f58a2`: `eb0923b` → `5af5d86`; Architect review phát hiện nhóm schedule/source/money bị đổi nghĩa nên attempt2/session `sa-0-7a861dc0` sửa `82b6581` → `adde30a`. Worker app `conversation-app-W2` attempt1/session `sa-1-4272ee37` hếtbudget chưa commit; Architect đối soát diff, commit checkpoint `c646d1c` → `8a2e6e7`, rồi bổ sung feedback lưu/draft, CTA dự toán và CSS nút có nhãn. Accepted sau kiểm tích hợp bên dưới, usage unknown.
- `conversation-ui.js` thuần: giờ Asia/Ho_Chi_Minh, không suy danh xưng từ tên; preference localStorage `tkda.conversation.<user.id>` do người dùng chọn tên và anh/chị/em, không ghi hồ sơ server; đêm dùng lời chào trung tính. Thẻ Hôm nay ngoài các vùng pause. Khi storage lỗi báo chưa lưu; không ghi đè draft đang nhập.
- Triage giữ tiêu đề/căn cứ/owner/severity/count cũ, thay văn phong, CTA theo tab thực và quyền. Vượt công có đối chiếu chấm công/sản lượng rồi chốt công còn lại; Xem dự toán yêu cầu full-cost access và mở đúng subtabestimate. Lời dẫn và nhãn duyệt phí Leader giữ toàn bộ guard/data-cost-action/confirmation cũ; không tự duyệt.
- Architect tự chạy `node ui-check.cjs` exit0: new1280/1920/3840/390, classic1366; lưu/xem lại, refresh giờ theo render, draft không mất, CTA projects/attendance/estimate đúng; real triage20vấnđề trong DB thử; không JSerror/tràn ngang; UI cũ không greeting/triage mới, pause vẫngiữ, không request ghi. Ảnh sáng/tối ở `greeting-<width>-<theme>.png`.
- `node safety-check.cjs` exit0: 18assert giờVN/neutral/xưnghô/semantics, 6case browser tách 2tài khoản (mô phỏng đổi session trong bộ nhớ), XSStext, storageblockedfeedback, fixture pending_admin theo quyền admin/leader, nút dự toán theo fullcost, không JSerror. Fixtures vượt công/hồ sơ duyệt chỉ trong bộ nhớ, không xem là dữ liệu thật; không bấm duyệt/lưu nghiệp vụ.
- `npm ci --ignore-scripts --no-audit --no-fund && npm run check`, node--checkhelper và gitdiffcheck exit0. Bằng chứng: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/giao-dien-huong-dan/`; stack40080. Chưa push/triển khai production. Chỉfrontend, không migration/restart, không đồng bộ preference qua máy/trình duyệt khác.

## E. Lựa chọn Harness được chốt trong phiên hiện tại

| Việc | Trạng thái | Bằng chứng / giới hạn |
|---|---|---|
| Ghi nhận đối tượng, đầu ra, cách làm và yêu cầu duyệt trước sửa mã | ✅ 24/10 | CLAUDE.md, rule phe-duyet-va-phoi-hop.md, contexte/quyet-dinh.md |
| Rà hiện trạng Git/GitHub | 🔄 | Đã cài Git 2.53.0 và gh 2.46.0 cho fsi; khởi tạo main, bật hooks, cấu hình danh tính và quét stage sạch. Đang chờ xác thực GitHub; chưa tạo repo Private hoặc push. |
| Triển khai production | — | Không thuộc thay đổi tài liệu Harness lần này |

## Chấm công mọi dự án — đã kiểm thử cô lập, chưa nghiệm thu staging

- Worktree `cham-cong-toan-du-an`, base `0f0ad1f`: giữ giải trình khi sửa giờ và tải lại, kiểm tra dữ liệu dán, bảo vệ công đã khóa/công nhập tay khi đồng bộ, thống nhất quy tắc OT và lưu nhiều dòng nguyên tử.
- Đã kiểm 28/28 ca lưu nhiều dòng trên PostgreSQL 16 tổng hợp (hoàn tác sau DELETE, lưu trùng và trần 12h khi lưu song song), 11/11 ca đồng bộ mô phỏng. Chromium/Playwright với dữ liệu giả 75 dòng: sửa giờ giữ giải trình của cả hai nhân sự, chỉ người thay đổi cần xác nhận lại; tải lại khôi phục 75 dòng, đúng phạm vi tài khoản/dự án. Mẫu Chromium kiểm các hàm giao diện được trích từ `app.js`, không phải toàn bộ ứng dụng đăng nhập. Chưa nghiệm thu toàn luồng với tài khoản người dùng trên staging.
- Chỉ sửa và kiểm tra trên worktree với dữ liệu giả; chưa triển khai production.

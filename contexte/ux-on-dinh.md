# Nghiệm thu ổn định UX tài khoản và phân quyền — bản thử 40280

Người đọc: người kiểm duyệt, Dev/AI agent. Ngày: 01/11/2026.

## Trạng thái và phạm vi

**accepted_for_preview**, không phải duyệt push/deploy production.

- Người dùng duyệt: “Sửa ngay cho tôi nhé”, sau phương án sửa theme/khởi tạo đúng màn, chuyển cảnh một lần, loading thật, restore tab và checkbox cập nhật cục bộ.
- Workspace `/home/fsi/QLDA/.claude/worktrees/tach-admin`, branch `feature/tach-admin`.
- Base `4b34e82abaa41148b440cbd0c4f7f12a4959b7a6`; source tích hợp đã kiểm `d497f8156b2f5b89be6b722cf39fe4acae6d8c7e`.
- Bản thử `http://127.0.0.1:40280/?ui=new#/users`, DB fixture37632. Không đổi backend/API/migration/quyền/công thức trong đợt UX.
- Production vẫn `27d6d181b0996951517b0824e4af87ccf5864076`, cây sạch khi đối chiếu cuối. Không push/deploy, không chuyển tài khoản production. PR21/migration025/chuyển nhóm production vẫn cần xác nhận riêng.

## Sửa thực tế

- `ui-startup.js` chạy trong head để áp theme trước CSS và chọn loading trung tính khi có dấu hiệu phiên. Dấu hiệu đó KHÔNG xác thực/cấp quyền: `app.js` vẫn đọc `/me`, cờ vận hành, guard và route trước reveal. Lỗi app.js có thông báo/Tải lại; không dùng timeout để trì hoãn reveal.
- `app.js` chọn đúng view khi shell còn ẩn; bỏ role tạm một cột, phân biệt loading/error/empty, nút thử lại dữ liệu tài khoản. Thêm sự kiện `qlda:user-admin-tabchange` trên window sau khi app cập nhật tab/panel.
- `shell-v3.js` chuyển cảnh theo route, không khởi động lại vì hai sự kiện. Architect sửa thêm: `hashchange` chỉ đồng bộ rail; chỉ `qlda:routechange` sau `applyRoute` mới animate. First paint và reduced-motion không animate. `ui-v3.css` bỏ animation hàng bảng async, tắt transition lưới riêng lúc áp shell.
- `ui-startup.css` bỏ animation view/root chồng trong UI mới; giữ viewport bảng/ma trận, vùng số liệu và phân trang ổn định. Nội dung đầy đủ trong vùng cuộn, ma trận có focus bàn phím; không cắt bớt quyền để giảm chiều cao. Classic giữ đường fallback.
- `business-user-access.js` mount/restore theo lifecycle và tự tải khi tab hợp lệ; catalog một lần mỗi viewer. Checkbox cập nhật cục bộ, giữ node/focus/details/lý do. PUT có token sở hữu khóa; đổi tab không mở Lưu sớm, GET mới trước khi sửa tiếp; callback cũ không phá danh tính/nhân sự khác. Cache theo UUID viewer + role.
- `index.html` markup trạng thái chờ, empty-state mặc định ẩn, cache assets `20261102-stable-v2`.

## Worker và review/tích hợp

| Task/attempt | Handle và base | Kết quả, diff đã review | Trạng thái |
|---|---|---|---|
| stable-shell-W1 / 1 | `deleg_d87d9651`, base `4b34e82`; subagent ID unknown | Worker `5acaf55` → `76c7118`; Architect review hai file, sửa mốc event sau bằng `d497f81`, tự chạy route/reduced-motion/browser và hồi quy | accepted trong source tích hợp, không nghiệm thu chỉ từ báo cáo Worker |
| stable-business-W2 / 1 | `deleg_d87d9651`, base `4b34e82`; subagent ID unknown | Worker `0ce2b88` → `e0eb731`; browser ban đầu đạt nhưng review R1 tìm hai medium | superseded, không accepted riêng |
| ux-business-review-R1 / 1 | `deleg_0fddfa32`, `sa-0-2cf012d0`, source `0ce2b88` | Chỉ đọc; scoped static PASS không có mức cao nhưng hai medium về PUT/cache; Architect tái hiện medium PUT bằng response thật bị giữ | findings đã xử lý ở attempt2, không dùng chữ PASS để bỏ findings |
| stable-business-W2 / 2 | `deleg_10b3fa17`, `sa-0-644211ee`, base `0ce2b88` | Worker `b0b416d` → `3eb7ca6`; Architect đọc toàn diff151 dòng, chạy lifecycle thật và toàn bộ hồi quy trên source cuối | accepted_for_preview |

Runtime completion xác nhận Worker `deepseek-v4.1-flash`; usage unknown. Báo cáo smoke11 của attempt2 có cảnh báo ghi file scratch thất bại: không dùng làm bằng chứng nghiệm thu. Bằng chứng dưới đây do Architect tự chạy.

## Kiểm thử trên trạng thái tích hợp cuối

Tất cả lệnh dưới đây exit0, không dùng dữ liệu thành công giả:

```bash
node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/ux-stable-verify.cjs
node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/ux-lifecycle-verify.cjs
BROWSER=1 IAM_TEST=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/custom-verify.cjs
BROWSER=1 node /home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/verify.cjs
# Trong services/web-admin; dependency symlink tạm đã gỡ sau lệnh:
npm run check
node --check src/ui-startup.js
node --check src/shell-v3.js
node --check src/business-user-access.js
# Tại root worktree:
git diff --check
```

| Suite | Kết quả |
|---|---:|
| UX, 11 cấu hình khởi tạo + F5/route/error bổ sung | 125 checks |
| Lifecycle PUT thật và đổi viewer | 10 checks |
| Custom/IAM API, browser, concurrency/rollback | 132 checks |
| Hồi quy hai nhóm Admin | 82 checks |
| Tổng assertion bốn suite | **349, không có assertion fail trong lượt cuối** |

UX đo Chromium ở1280/390, sáng/tối, API GET cộng250ms, hai nhóm Admin, một cấu hình classic. Không có pageerror, frame ló sai màn/login/theme sai/empty-state giả trong11 trace cuối. Kiểm checkbox bằng Space giữ cùng node/focus, textarea/lý do và details; F5 tự tải tab. Kiểm route chỉ animate incoming view một lần, sự kiện route trùng không chạy lại, reduced-motion không animate.

Fault injection được ghi rõ: mô phỏng `/me`401, danh sách503 rồi thử lại về backend thật, và chặn app.js để kiểm lỗi/Tải lại. Đây không phải phản hồi dữ liệu thành công giả.

Lifecycle tạo đúng fixture riêng; giữ response PUT THẬT sau khi backend đã trả200, đổi tab/nhấn Lưu lại, xác nhận chỉ một PUT và có GET mới, đọc lại role/version thật. Đổi viewer cùng role rồi sang BLĐ bắt buộc catalog mới đúng một lần và không giữ editor cũ. Fixtures/sessions được dọn sau kiểm thử.

### Chiều cao khung trong thời gian tải (px, cùng viewport cao900)

| Ca | Min → Max trong trace cuối |
|---|---:|
| Danh sách1280 sáng/tối | 931.078125 → 931.078125 |
| Danh sách390 sáng/tối | 1298.859375 → 1298.859375 |
| Nhân sự1280 sáng/tối | 828 → 828 |
| Nhân sự390 sáng/tối | 811.546875 → 811.546875 |
| Ma trận quyền1280 tối | 874.390625 → 874.390625 |
| Ma trận quyền390 tối | 1010.078125 → 1010.078125 |

Trước sửa đã có flash sai màn243–340ms khi cộng250ms GET và danh sách có ca828→2348px. Không suy ra zero CLS toàn ứng dụng từ số đo chiều cao này. Ma trận được kiểm cuộn tới dòng cuối và có tabindex0.

## Artifact và giới hạn

- Bằng chứng máy: `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/admin-split/ux-stable/`.
- `results.json`, `lifecycle-results.json`, `final-evidence.json` và trace từng cấu hình. JSON cuối ghi SHA256/đối chiếu HTTP của7 assets: tất cả khớp source; production revision/status đối chiếu đúng.
- Screenshot ứng dụng thật `desktop-light.png`, `mobile-dark.png`; không coi ảnh lưu là pixel review toàn bộ.
- Chỉ nghiệm thu phạm vi nêu trên bằng Chromium và viewport giả lập, chưa khẳng định Safari/Firefox/điện thoại thật, mọi role/mọi route hoặc hành vi với mọi cỡ chữ/dữ liệu.
- Không có production write. Một lần harness race ban đầu timeout vì chưa nhận dialog xác nhận đổi role; đã đối soát process, dọn5 fixture còn lại và sửa harness. Lượt tái hiện cũ FAIL đúng medium; lượt cuối PASS sau source sửa. Không dùng kết quả lỗi/timeout làm thành công.

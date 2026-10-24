# Phương án thay thế dần web QLDA bằng Workspace TKDA

Ngày lập: 01/10/2026. Căn cứ: rà soát pilot sau khi triển khai P0–P3 và số liệu `audit_logs` 30 ngày của production (truy vấn chỉ đọc).

Quyết định đã chốt:
- Chuyển Workspace sang chạy chung backend và CSDL production ngay đợt tới; pilot giữ làm staging.
- Thay thế toàn bộ web QLDA, kể cả bảng chi phí, lương, tài sản và hợp đồng, rồi dừng `services/web-admin`.

Checklist vận hành: [cutover/checklist-chuyen-nen.md](cutover/checklist-chuyen-nen.md).

## 1. Kết quả rà soát (đo trên hệ thống, chỉ đọc)

### Pilot sau khi triển khai

- Đủ 5 tiến trình đang chạy; migration 034–037 đã áp; log chưa có lỗi.
- Bot nghiệp vụ chạy: lượt quét đầu đăng **28 thẻ cảnh báo vào 14 kênh cùng lúc**. Lý do là chưa có khóa chống lặp nào. Lên production mà vẫn như vậy sẽ bị coi là spam.
- Mức dùng: 16 tin nhắn từ 3 người; 0 báo cáo nhanh, 0 cuộc họp, 0 tin nhắn trực tiếp.
- Đã có 2 Leader thật vào thử lúc 22h (`nguyenpk`, `dangbh`), đúng giờ họ chấm công.
- **Dữ liệu pilot đã cũ hơn production 1 ngày và tiếp tục lệch.** Mọi thao tác ghi trên pilot không vào QLDA thật. Đây là điểm nghẽn chính.
- `admin` có 93 phiên/24 giờ, do smoke test và các lần gọi API bằng tài khoản Admin thật. Cần tài khoản UAT riêng (đã ghi ở R6).

### Production: phân hệ nào thật sự được dùng (audit_logs 30 ngày)

| Luồng | Lượt ghi | Người | Ghi chú |
|---|---|---|---|
| Bảng chi phí dự án (`project_cost_state`) | 7.004 | 6 (Admin, BLĐ, PM) | Tự lưu, làm trên máy tính |
| **Nhập chấm công** (`attendance_entry`) | 2.166 | **8 Leader**, 25/30 ngày | Cao điểm **22h** (664 lượt); nhập hàng loạt từ Excel + đối soát check-in |
| Đồng bộ lương HCNS | 589 | hệ thống | |
| **Đề nghị thanh toán / công tác phí** | 216 | 7 Leader tạo/nộp, 2 PM duyệt, 2 Admin duyệt | Kèm chứng từ (51 lượt tải tệp của Leader) |
| Nhân sự dự án (sync) | 59 | 10 | |
| **PM duyệt chấm công ngày** | 41 | 3 | |
| Phiếu thiết bị | 28 | 4 | Admin tạo/chuyển, Leader nhận |
| Sản lượng | 6 | 1 | Gần như không dùng |
| Hộp việc | 0 | — | Không dùng |
| RAID/CR, WBS | 6 / 14 | 1–2 | Rất ít |

Có khoảng 29 tài khoản và 9 người hoạt động mỗi tuần; chỉ có 1 tài khoản Support. **Người dùng hằng ngày chính là Leader.**

### Kết luận rà soát

P1–P2 đặt trọng tâm vào Hộp việc, báo cáo nhanh và chat, trong khi thực tế các luồng này chưa ai dùng. P3 đã làm Sản lượng, nhưng đây là phân hệ ít dùng nhất. **Vòng việc thật của phòng** là:

> Leader nhập công (tối) → PM duyệt ngày → Leader lập đề nghị thanh toán/công tác phí kèm chứng từ → PM duyệt → Admin duyệt → Admin/PM cập nhật bảng chi phí → lương HCNS.

Lộ trình thay thế phải đi theo vòng này.

## 2. Đợt 0: Chuyển nền sang production (bắt buộc trước mọi đợt khác)

**Mục tiêu:** Workspace và QLDA dùng chung một backend và một CSDL. Đăng nhập một lần, mọi thao tác ghi là dữ liệu thật.

1. **Quản lý phiên bản:** cài `git`, đưa `/home/fsi/QLDA` vào git (commit trạng thái hiện tại làm mốc khôi phục). Hợp nhất nhánh `feature/tkda-workspace-pilot`. Code lệch ít: `workspace-pilot.js`, `workspace-ops-bots.js`, `workspace-worker`, các hook trong `server.js`, route trong `native-gateway.js`, `apps/`.
2. **Patch QLDA phát hành riêng**, sau khi chạy smoke 5 vai trò: `docs/patches/qlda-shipment-actor-2026-10-01.diff`. Patch phân quyền trước đây **đã rút**, vì nó gỡ bỏ hotfix production ngày 30/09 (xem `docs/patches/qlda-permission-scope-2026-10-01.md`). Pilot đã nhận lại hotfix.
3. **Bot khởi động im lặng** (cần sửa code trước khi chuyển):
   - Thêm `WORKSPACE_OPS_BOTS_MODE=silent|on` vào `workspace-ops-bots.js`. Ở chế độ `silent`, `claim()` vẫn ghi khóa chống lặp nhưng không đăng.
   - Chạy `silent` 1 ngày cho các cảnh báo đang tồn tại, sau đó chuyển `on`. Cảnh báo mới mới được đăng.
   - Mặc định tắt bot "Nhắc báo cáo nhanh", vì báo cáo nhanh chưa ai dùng.
4. **CSDL production:**
   - Sao lưu bằng `scripts/backup-postgres.sh`.
   - Migration 024–037 tự chạy khi project-service khởi động (`runMigrations`). Đã chạy thử 034–037 trên schema pilot, cần chạy thử thêm cả 024–037 trên bản restore production.
5. **Dịch vụ production** (`start-native.sh`):
   - Thêm `workspace-worker` với `WORKSPACE_AI_ENABLED=false`.
   - Gateway 18080 phục vụ `/workspace/` và `/workspace-api/`.
   - `notification-worker` đã có sẵn trên production (quét 60 giây).
6. **Định tuyến:** sửa `~/.cloudflared/config.yml` để `/workspace*` trỏ về 18080. Pilot 28080 chỉ còn truy cập qua LAN và dùng làm staging, dữ liệu làm mới bằng `prepare-pilot.sh`.
7. **Frontend:** bỏ nhãn "PILOT", bỏ cảnh báo tách dữ liệu trong `openInQlda` (`apps/workspace-web/src/api.ts`). Deep-link sang QLDA mở cùng tab.
8. **Phiên đăng nhập:** chuyển từ `sessionStorage` sang `localStorage` có hạn theo `expires_at` (hoặc cookie httpOnly), dùng chung khóa `tkda-session`. Mở tab mới không phải đăng nhập lại.
9. **Đo mức dùng:** Workspace gửi header `x-qlda-client: workspace`; `logAudit` ghi `details.client`. Từ đó đo được tỉ lệ Workspace/QLDA theo từng luồng.
10. **Khôi phục khi lỗi:** cloudflared trả `/workspace*` về pilot; `git revert`; restore bản sao lưu. Các bảng `workspace_*` độc lập nên không ảnh hưởng dữ liệu QLDA.

## 3. Lộ trình thay thế, xếp theo mức dùng thật

| Đợt | Nội dung (native trên Workspace) | Đối tượng | Thời gian | Thay cho QLDA |
|---|---|---|---|---|
| **A** | **Phê duyệt hợp nhất:** PM/Admin duyệt đề nghị thanh toán và công tác phí (`pm-review`, `admin-review`, kể cả duyệt từng dòng); PM duyệt chấm công ngày; BLĐ duyệt mở sửa công. Thêm các mục này vào `/workspace/approvals`. Hôm nay hiển thị các hàng chờ thật | PM, Admin, BLĐ | 2 tuần | Bước duyệt trong tab Chi phí, Chấm công |
| **B** | **Đề nghị thanh toán / công tác phí cho Leader:** tạo, sửa nháp, nộp, chụp chứng từ bằng điện thoại, theo dõi trạng thái, sửa bản bị trả lại | Leader | 2–3 tuần | Tab Chi phí (phần đề nghị) |
| **C** | **Nhập chấm công đầy đủ:** dán từ Excel, xem trước, đối soát check-in, nhập lý do chênh, ghi đè ngày; sửa/xóa dòng; tối ưu cho máy tính lúc 22h | Leader | 3–4 tuần | Tab Chấm công |
| **D** | Nhân sự dự án (đồng bộ HCNS, thành viên), tài liệu dự án và Sổ tay, Thiết bị đầy đủ (giao/chuyển phiếu, thuê/mượn, trả) | Leader, Admin | 3 tuần | Nhân sự, Thiết bị, Tài liệu |
| **E** | Công cụ PM: WBS/công việc, Kế hoạch và S-Curve, Rủi ro và CR, Nghiệm thu, Hợp đồng, Cấu hình dự án, Nhật ký | PM | 5–6 tuần | 7 tab còn lại của hub |
| **F** | Back-office: bảng chi phí dự án (`project_cost_state`), kỳ lương và tích hợp HCNS, quản trị tài sản, quản trị tài khoản, sao lưu, biểu mẫu báo cáo | Admin, BLĐ | 6–8 tuần | Phần còn lại |
| **G** | Chuyển các route `/#/…` của QLDA sang Workspace, đóng băng rồi dừng `web-admin` | Tất cả | 2 tuần | Toàn bộ |

Sản lượng, Thiết bị nhận, Chấm công xem/duyệt (đã làm ở P3) chạy song song từ Đợt 0.

**Đợt C dùng chung code đối soát:** tách logic đối soát check-in (`compareAttendanceWithCheckin`, `validateAttendancePreviewRows`, `attendanceCompareIssueMeta` trong `services/web-admin/src/app.js`) thành module UMD dùng chung `services/web-admin/src/attendance-compare.js`, giống cách `permission-matrix.js` đang làm. QLDA và Workspace cùng import, nên không thể có hai bản tính khác nhau.

**Đợt F:** `project_cost_state` là bảng tính tự lưu. Trước khi viết lại cần rà kỹ cấu trúc JSON và luồng tự lưu (7.004 lượt/30 ngày). Làm cuối cùng, chạy song song lâu nhất.

## 4. Cơ chế thay thế từng phân hệ

- **Bảng chuyển đổi một nguồn:** mỗi phân hệ có trạng thái `qlda`, `both` hoặc `workspace`. Lưu trong bảng cấu hình hoặc file chung, và cả `projects/sections.ts` lẫn `ui-catalog.js` cùng đọc.
  - `both`: hai nơi cùng dùng được.
  - `workspace`: QLDA ẩn tab và chuyển hướng sang Workspace.
- **Tiêu chí chuyển `both → workspace`:**
  - Đủ thao tác như bản cũ (có checklist từng phân hệ).
  - Test quyền 5 vai trò đạt.
  - 2 tuần không có lỗi P0/P1.
  - Hơn 80% lượt ghi của luồng đó đến từ Workspace, đo bằng `details.client` ở mục 2.9.
- **Không viết lại logic nghiệp vụ:** Workspace chỉ gọi API `/projects/*` hiện có. Logic dùng chung giữa hai giao diện thì tách thành module chung như Đợt C.
- Những gì đã làm nhưng chưa ai dùng (Hộp việc, báo cáo nhanh, họp, chat) **giữ nguyên, không mở rộng thêm** cho đến khi chỉ số cho thấy có người dùng.

## 5. Sửa ngay trước khi chuyển nền (từ rà soát)

1. Chế độ `silent` cho bot (mục 2.3), và mặc định tắt bot nhắc báo cáo.
2. Smoke test dùng tài khoản UAT riêng; dọn các phiên `admin` thừa trên pilot.
3. Gom phiên theo mục 2.8 để giảm số phiên tạo mới.
4. Kiểm tra cảnh báo `health_digest` có dẫn đúng màn đã chạy trong Workspace (sản lượng, chấm công, thiết bị).

## 6. Chỉ số theo dõi (hằng tuần)

- Số người dùng Workspace mỗi tuần, theo vai trò; mục tiêu: cả 8 Leader đang hoạt động.
- Tỉ lệ lượt ghi Workspace/QLDA theo từng luồng (từ `audit_logs.details.client`).
- Thời gian từ lúc Leader nộp đề nghị thanh toán đến lúc Admin duyệt; thời gian từ nhập công đến lúc PM duyệt ngày.
- Số lỗi P0/P1 và số lượt mở sang QLDA bằng deep-link (cần giảm dần).

## 7. Đã làm ngày 01/10 (trên pilot/staging, chưa đụng production)

| Việc | Kết quả |
|---|---|
| Chế độ bot | Thêm `WORKSPACE_OPS_BOTS_MODE`. Mặc định `silent`: giữ khóa, không đăng. Pilot đặt `on` |
| Bot nhắc báo cáo nhanh | Mặc định tắt, phải bật theo từng kênh |
| Đo mức dùng | `logAudit` ghi `details.client = workspace/qlda` theo header `x-qlda-client` mà Workspace gửi kèm |
| Phiên đăng nhập | Workspace ghi nhớ phiên qua tab mới (`localStorage`); hết hạn thì xóa và hiện màn đăng nhập. Đọc được phiên QLDA của cùng tab |
| Môi trường | Nhãn "PILOT" và cảnh báo tách dữ liệu chỉ hiện khi `QLDA_ENVIRONMENT=pilot` |
| Hợp nhất code | Pilot đã nhận lại hotfix production 30/09 (PM tham gia làm Leader qua HCNS). Rút patch phân quyền sai |
| Diễn tập chuyển nền | Bản sao production + project-service mới: migration 024–037 đạt; bootstrap 40 ms; quét `silent` 0 thẻ / 24 khóa; nhãn client đúng. Đã dọn CSDL tạm |
| Script production | `cutover/production-start-stop.diff`: thêm `workspace-worker` (AI tắt), `WORKSPACE_OPS_BOTS_MODE=silent`. Đã chạy thử `patch --dry-run` đạt; **chưa áp** |

Test: project-service 99/99, workspace-worker 4/4, frontend 45/45.

## 8. Thay đổi 01/10 (chiều): bỏ Báo cáo nhanh, thêm bot "Nhập tiến độ"

Quyết định: Leader báo cáo tiến độ bằng **text trong phòng chat của dự án**. Người có quyền ghi sản lượng bấm nút **📈 Nhập tiến độ** trên tin đó, và bot cộng sản lượng vào tiến độ.

- **Đã bỏ Báo cáo nhanh:** menu, form, tab duyệt trong Phê duyệt, thẻ trên Hôm nay, các API `/workspace/quick-reports*`. Bảng `workspace_quick_reports` vẫn giữ để còn dữ liệu cũ.
- **Bộ đọc báo cáo** (`progress-report-parser.js`):
  - Không dùng AI, chạy trên server.
  - Tách từng dòng "việc + số + đơn vị"; hiểu số dạng 1.200 / 1,5k, ngày ghi trong tin hoặc "hôm qua", và các từ đồng nghĩa (kiểm tra/QC = check, quét = scan, gỡ/nhổ ghim).
  - Ghép với công việc WBS có kiểm tra đơn vị và khổ giấy. Từ "check" phải khớp hai chiều.
  - Không chắc thì hỏi người bấm, không đoán. Với công việc của 7 dự án thật: 25/42 dòng mẫu tự ghép, 0 dòng ghép nghi sai.
- **Ghi dữ liệu** (`workspace-progress-bot.js`):
  - Ghi qua `createProductionEntry`/`updateProductionEntry` của QLDA: `source=chat_report`, mỗi (ngày, công việc) một dòng, cộng dồn nhiều báo cáo.
  - **Số từ chấm công là số chính thức:** ngày/công việc đã có sản lượng tự sinh từ chấm công thì bot bỏ qua và báo lại. Khi Leader nhập công sau đó, QLDA tự thay số báo cáo bằng số chấm công; Hoàn tác sẽ không trừ vào số đó.
  - Sổ ghi nhận `workspace_progress_imports` (migration 038) cho phép Hoàn tác đúng phần đã cộng, chống bấm hai lần, và tự điều chỉnh khi tin bị sửa (nhập lại) hoặc thu hồi (hoàn tác).
  - Có audit (`details.source = workspace-chat-report`).
- **Bot nhắc báo cáo** đổi thành "Nhắc báo cáo tiến độ": dựa trên sổ ghi nhận, mặc định tắt.

### Cập nhật theo mẫu báo cáo thật (TUDNI 30/09/2026)

Mẫu báo cáo thật có cấu trúc khác mẫu thử ban đầu. Bộ đọc đã được viết lại; mẫu này giờ là test cố định (`test/fixtures/bao-cao-tudni-2026-09-30.txt`):

- Chỉ đọc mục Tiến độ; bỏ các mục Nhân sự, Thiết bị, Kế hoạch, Khó khăn, Đề xuất.
- Chỉ cộng số **hôm nay/trong ngày**. Dòng "tổng / tổng cộng / lũy kế" không bao giờ được cộng.
- Bỏ các dòng chi tiết sau "trong đó" (theo phông/đơn vị) để không đếm hai lần.
- Với cụm "50 hộp/50.996 trang/18.000.000": giữ các số khác đơn vị (hộp, trang); số sau "/" cùng đơn vị hoặc không đơn vị là tổng/chỉ tiêu. Số được lấy theo đơn vị của công việc (Scan A4 → 50.996 trang).
- **Ghi nhớ lựa chọn theo dự án** (`workspace_progress_aliases`): lần đầu chọn "Scan tài liệu" = Scan A4, các báo cáo sau tự nhập.

Kết quả với mẫu TUDNI: tự nhập Check Scan tài liệu 8.373 trang; hỏi một lần cho Scan tài liệu 50.996 trang; dòng gỡ ghim 40 hộp "chưa nhận ra" vì WBS dự án không có công việc gỡ ghim; 4 dòng lũy kế và 4 dòng chi tiết không cộng.

## 9. Giao diện thống nhất và cơ chế chạy song song (01/10)

Rà soát bằng ảnh chụp thật (desktop 1440 và điện thoại 390, 21 màn) cho thấy Workspace và QLDA trông như hai sản phẩm khác nhau: Workspace nền xanh đen, QLDA nền sáng cyan.

**Giao diện:**
- Toàn bộ CSS của Workspace (khoảng 5.900 dòng) chuyển sang token `--ws-*` trong `apps/workspace-web/src/theme.css`, giá trị theo bộ màu QLDA. Workspace dùng chung font Inter, logo và favicon với QLDA.
- Khung app: thanh bên sáng giống QLDA; vai trò hiển thị tiếng Việt; menu tài khoản có Mở web QLDA và Đăng xuất (trước đây chưa có đăng xuất); tiêu đề tab trình duyệt theo từng màn.
- Hôm nay: cảnh báo cùng loại ở nhiều dự án gom thành một dòng mở rộng được; sửa lỗi lời chào ("Chào án").
- Điện thoại: hub dự án chọn phân hệ bằng ô thả xuống. Chấm công có dải 14 ngày tô màu theo trạng thái (chờ duyệt / lệch check-in / đã duyệt / trả lại); mở lần đầu tự chọn ngày gần nhất còn chờ duyệt.

**Chạy song song** (`services/web-admin/src/module-rollout.json`, một file cho cả hai bên):
- Mỗi phân hệ ở trạng thái `qlda`, `both` hoặc `workspace`.
- **Workspace** đọc file này lúc build: tab nào của hub chạy ngay trong Workspace; các phân hệ còn ở QLDA hiện thành nhóm menu "Trên QLDA ↗", lọc theo vai trò.
- **QLDA** đọc lúc chạy qua `workspace-bridge.js`, không sửa `app.js`: thêm mục "Workspace TKDA" vào menu; màn ở trạng thái `both` hiện thẻ "Màn này đã có trên Workspace — Mở" (ẩn được trong phiên); màn ở trạng thái `workspace` thì tự chuyển sang Workspace (`?qlda=1` để ở lại). Đăng nhập được giữ nguyên.
- Chuyển một phân hệ = sửa một dòng trong file này, không phải sửa code hai bên.

**Rà soát sau triển khai (01/10, chiều):**
- `workspace-bridge.js`: QLDA đổi tab chi tiết dự án bằng `history.replaceState` (không phát `hashchange`), nên thẻ gợi ý không đổi theo tab. Đã bọc `pushState`/`replaceState` và nghe thêm `popstate`; nút "Mở trên Workspace" tính lại đích theo URL lúc bấm. Đã kiểm thử: Tổng quan (có thẻ) → Chi phí (ẩn) → Nhân sự (hiện lại, mở đúng tab Nhân sự).
- Nhân sự trên hub: Workspace đếm 81, QLDA đếm 80. Workspace đã đếm giống QLDA: bỏ người `projectMembership = excluded` và tính "đang tham gia" theo `status` của QLDA (`isActive` từ API chấm công không phản ánh việc khóa). Ô tick "Hiện cả…" bị giãn 260px do CSS áp cho mọi `input`, đã sửa.
- Quét tự động 13 màn × desktop/điện thoại: không có checkbox giãn, font Inter tải đủ, không tràn ngang, không lỗi console.

## 10. Đối chiếu chức năng và giai đoạn chạy song song (01/10, tối)

Kiểm kê từng thao tác của hai giao diện (đọc code, có kiểm chứng trên trình duyệt). Workspace mới phủ khoảng 15–20% thao tác ghi của QLDA, và **chưa phủ 2 luồng dùng nhiều nhất**: Leader nhập chấm công và đề nghị thanh toán / công tác phí. Màn Phê duyệt của Workspace mới chỉ là danh sách, chưa có nút duyệt.

| Phân hệ QLDA | Workspace hiện có | Còn thiếu (chính) | Mức dùng |
|---|---|---|---|
| Tài khoản | Đăng nhập/đăng xuất, đổi mật khẩu (kể cả bắt buộc), hồ sơ, quên mật khẩu | Avatar | mọi người |
| Thông báo | Chuông dùng chung (đọc, đánh dấu đã đọc) | Soạn/gửi thông báo | cao |
| Phê duyệt | Danh sách hàng chờ | Duyệt đề nghị thanh toán/công tác phí; duyệt ngày công tại chỗ; mở sửa công | cao |
| Chấm công | Xem 14 ngày, PM duyệt/trả lại, xin/duyệt mở sửa, xóa dòng | **Nhập công (dán Excel, đối soát check-in)**, sửa từng người, QR giấy, tracklist, xuất Excel | **rất cao** |
| Chi phí | — | **Đề nghị thanh toán + chứng từ, công tác phí**, lương, dự toán, `cost-store` | **rất cao** |
| Nhân sự | Xem, tìm | Đồng bộ HCNS, thêm/sửa/xóa, hồ sơ HCNS, xuất Excel | trung bình |
| Thiết bị | Nhận phiếu QR | Báo hỏng, thuê/mượn, trả, lịch sử | thấp |
| Sản lượng | Gần đủ (+ bot nhập từ chat) | Nhập file | thấp |
| Hộp việc | Gần đủ | Sửa nội dung việc | ~0 |
| Danh sách dự án | Xem, lọc | Tạo/xóa, xuất Excel | thấp |
| WBS, Kế hoạch, Rủi ro/CR, Nghiệm thu, Hợp đồng, Cấu hình, Nhật ký; Tài liệu, Biểu mẫu, Tài sản, Cấu hình hệ thống, Tài khoản | Link sang QLDA | Toàn bộ | thấp |

### Giai đoạn S: chạy song song đúng nghĩa (đã làm S1–S3 trên pilot)

- **S1. Trạng thái `partial`** trong `module-rollout.json`. Trước đây staff/attendance/equipment để `both`, nên QLDA báo "Màn này đã có trên Workspace" dù Workspace chỉ xem được; Leader bấm sang để nhập công sẽ không làm được.
  - Nay mỗi tab có `workspaceCan` (việc Workspace làm được), `qldaOnly` (việc vẫn làm trên QLDA), `noChipRoles` (vai trò không hiện gợi ý; tab Chấm công: Leader, Support).
  - QLDA chỉ ghi "đã có trên Workspace" khi tab ở trạng thái `both`. Tab `partial` thì ghi rõ "Trên Workspace đã làm được: …".
  - Workspace hiện thanh "Còn làm trên QLDA: …" kèm nút mở đúng tab. Thanh này thay cho các nút viết cứng trong từng màn.
  - Trạng thái hiện tại: overview, staff, attendance, equipment, danh sách dự án = `partial`; production, Hộp việc, Hôm nay = `both`.
- **S2. Tài khoản.** Server vốn đã chặn người phải đổi mật khẩu (identity-service và `server.js` trả 403), nên không có lỗ hổng. Nhưng trước đây Workspace hiện trang lỗi, người dùng bị kẹt.
  - Nay có màn "Đổi mật khẩu" bắt buộc, mục "Tài khoản của tôi" (hồ sơ + đổi mật khẩu) trong menu trên máy tính và trong "Thêm" trên điện thoại, và link "Quên mật khẩu?" ở màn đăng nhập.
- **S3. Chuông thông báo dùng chung với QLDA.** Gateway thêm route `/workspace-api/notify`.
  - Đọc thông báo ở bên nào thì bên kia cũng thấy đã đọc.
  - Link trong thông báo mở tại chỗ nếu Workspace có màn tương ứng (kể cả `#/work-items` và `#/summary`), còn lại mở đúng tab QLDA.
- **Sửa thêm:** dòng cảnh báo trên Tổng quan tràn ngang trên điện thoại khi nút xử lý dài ("Xác nhận nhận thiết bị →").
- **Kiểm thử:**
  - frontend 50/50 test;
  - quét 13 màn × máy tính/điện thoại: không tràn, không lỗi console;
  - luồng bắt đổi mật khẩu với tài khoản UAT mới `uat.leader` (pilot);
  - thẻ gợi ý QLDA đúng theo vai trò;
  - chuông: tạo thông báo ở QLDA → thấy và đọc trên Workspace → QLDA hết chưa đọc.

**Còn lại của giai đoạn S:**
- **S4:** chuyển nền sang production theo checklist. Cần cài `git` và chọn giờ. Đưa pilot vào systemd (hiện chạy tay).
- **S5:** nhóm dùng thử 2 Leader + 1 PM + 1 Admin trong 1 tuần. Đo số lượt mở sang QLDA theo tab để chọn đợt kế tiếp.

**Sau giai đoạn S:**
- Giữ thứ tự đợt A (Phê duyệt có nút thao tác, thêm loại cảnh báo `PAYMENT_PENDING`/`TRAVEL_PENDING`) → B (Leader lập đề nghị thanh toán) → C (nhập chấm công, tách module đối soát dùng chung) → D → E → F → G.
- Một tab chỉ lên `both` khi đủ thao tác theo bảng trên.

## 11. Quyết định: viết lại native toàn bộ QLDA trong Workspace (01/10, tối)

Mục tiêu: Workspace chạy độc lập, không còn nút "Mở trên QLDA ↗". Không nhúng (iframe) QLDA cũ. Thứ tự viết lại theo mức dùng thật:

1. **Chi phí, phần đề nghị** (đề nghị thanh toán, công tác phí) + Phê duyệt — **đã làm**, xem dưới.
2. Nhập chấm công đầy đủ (dán Excel, đối soát check-in, sửa từng người, QR giấy, tracklist, xuất Excel). Trước hết tách logic đối soát ra module dùng chung với QLDA.
3. Nhân sự (đồng bộ HCNS, thêm/sửa/xóa, hồ sơ HCNS), Thiết bị đầy đủ (báo hỏng, thuê/mượn, trả, lịch sử).
4. WBS/Công việc, Kế hoạch thi công (Gantt, phiên bản, duyệt), Rủi ro/CR, Nghiệm thu, Hợp đồng, Cấu hình dự án, Nhật ký; tạo/xóa dự án.
5. Chi phí còn lại (bảng lương, chi phí thiết bị, dự toán, xuất ZIP), Tài sản, Tài khoản, Cấu hình hệ thống/sao lưu, Tài liệu phòng, Biểu mẫu báo cáo, soạn thông báo.
6. Đổi mọi tab sang `workspace`, đóng băng rồi dừng `web-admin`.

Một tab chỉ được đổi trạng thái `partial → both` khi đủ thao tác so với bảng kiểm kê ở mục 10.

### Đợt 1: Đề nghị thanh toán / công tác phí (đã làm trên pilot)

- **Tab Chi phí của hub dự án** (`apps/workspace-web/src/cost/`):
  - Danh sách theo tháng và loại hồ sơ.
  - Lập/sửa đề nghị thanh toán: nhiều dòng, mỗi dòng có chứng từ chụp từ điện thoại hoặc chọn tệp, tối đa 10MB/tệp, tải lên tuần tự như QLDA.
  - Lập/sửa công tác phí: chọn người đi (PM, Leader, nhân sự chính thức), nhiều đợt; mức 150.000đ/ngày ở lại, 100.000đ/ngày không ở lại; tính số ngày cả hai đầu.
  - Lưu nháp, gửi duyệt, xem chi tiết, xem chứng từ ngay trong app.
- **Duyệt:**
  - PM duyệt từng dòng hoặc toàn bộ, trả lại kèm lý do.
  - Admin/BLĐ duyệt bước cuối.
  - Admin xóa hồ sơ bị trả lại (bắt buộc lý do).
  - Quyền hiển thị nút giữ đúng `app.js` (`cost/requests.ts`, có test). Server vẫn kiểm quyền như cũ, vì Workspace gọi đúng API QLDA `/projects/:id/{payment|travel-cost}-requests`.
- **Màn Phê duyệt:**
  - Thêm hàng chờ hồ sơ chi phí trên mọi dự án, lọc đúng người duyệt: PM phụ trách thấy bước PM (kể cả hồ sơ Admin trả lại), Admin/BLĐ thấy bước Admin.
  - Duyệt ngay trong màn. Màn Hôm nay đếm cả số hồ sơ này.
  - Backend: `pendingCostRequests` trong `workspace-pilot.js`. Lỗi đọc hồ sơ chi phí không làm hỏng cả hàng chờ (`costRequestsAvailable`).
- **`module-rollout.json`:** tab Chi phí chuyển `qlda → partial`. Còn trên QLDA: bảng lương, chi phí thuê thiết bị, dự toán, xuất Excel/ZIP.
- **Kiểm thử:**
  - frontend 56/56;
  - backend 117/117, gồm các test cần CSDL chạy trong schema tạm. Có test mới cho hàng chờ chi phí theo vai trò.
  - Luồng thật trên pilot với dự án thử `UATWS` và tài khoản `uat.leader`, `uat.pm`: Leader (điện thoại) lập đề nghị thanh toán có chứng từ và gửi → lập công tác phí nháp rồi gửi → PM duyệt dòng thanh toán, trả lại công tác phí → Leader thấy lý do, sửa, gửi lại → Admin duyệt cuối. QLDA đọc đúng bản ghi: đã duyệt, có chứng từ, đủ tên người duyệt hai bước.

### Đợt 2: Nhập chấm công (đã làm trên pilot)

- **Module dùng chung `services/web-admin/src/attendance-import.js`:**
  - Chứa toàn bộ logic đọc bảng dán, khớp nhân sự/đầu việc, kiểm lỗi và đối soát API check-in, chuyển nguyên văn từ `app.js`.
  - Kiểm lỗi: tổng giờ ≤ 12h; OT chỉ sau đủ 8h thường, trừ Chủ nhật; NS và đầu việc có năng suất bắt buộc khối lượng; dòng trùng.
  - Đối soát check-in: khớp / lệch nhẹ / sai giờ / thiếu API / API vắng / thiếu Excel / miễn API cho Leader dự án.
  - QLDA (`app.js`) giờ gọi vào module này qua `QldaAttendanceImport`; Workspace dùng chính file đó. **Hai giao diện không thể tính khác nhau.**
  - `scripts/regression-check.js` đã trỏ các phép kiểm sang module mới và thêm kiểm tra QLDA có gọi module. Kết quả trước và sau khi tách giống nhau; 7 lỗi cũ còn lại không liên quan.
- **Workspace, tab Chấm công:**
  - **Nhập công từ Excel:** dán bảng → rà soát từng người (sửa giờ, loại công, đầu việc, khối lượng; chọn hoặc thêm nhanh nhân sự, chỉ Admin/BLĐ/PM vì server chặn Leader) → đối soát API kèm "Lấy giờ API" (một người hoặc tất cả) → bắt buộc lý do với các trường hợp thiếu/lệch → xác nhận ghi đè nếu ngày đã có công → ghi từng dòng.
  - **Sửa công từng người / thêm công 1 người:** dòng cũ gửi PUT, dòng mới gửi POST, dòng bỏ thì xóa kèm lý do. Có cảnh báo theo cùng quy tắc.
  - **Tracklist tháng:** bảng nhân sự × ngày, mỗi ngày 4 cột, lọc nhân sự, bấm ngày để mở ngày công đó.
  - **Xuất Excel tháng:** cùng mẫu với QLDA. So từng ô với file QLDA xuất: 2.097/2.097 ô giống nhau, cùng tên file.
- **Kiểm thử:**
  - frontend 62/62, gồm test của module dùng chung (đọc bảng, lỗi, đối soát, chia giờ API, bản ghi lưu) và test tracklist.
  - Trên pilot (dự án `UATWS`): PM nhập 5 dòng có thêm nhanh nhân sự; Leader trên điện thoại dán lại và ghi đè; Leader sửa công một người; QLDA nhập **cùng bảng** cho ra bản ghi **giống hệt** bản Workspace.
  - Pilot không có `CHECKIN_API_KEY` nên API check-in trả lỗi. Màn mới chuyển đúng sang "Thiếu API" và bắt lý do. Trên production có key nên đối soát được thật.
- **Quyết định 01/10: bỏ hẳn** QR giấy (chấm công offline, 0 phiên từng dùng) và link tracklist công khai. Không viết lại; hai chức năng này mất khi tắt QLDA. Tab Chấm công chuyển `both` (Workspace đủ thao tác).

### Đợt 3: Nhân sự và Thiết bị (đã làm trên pilot)

- **Nhân sự** (`apps/workspace-web/src/projects/StaffSection.tsx`, `staff.ts`):
  - Thẻ tổng hợp giống QLDA: đang tham gia / tổng / đã có hồ sơ / cần bổ sung.
  - Tìm kiếm; hiện cả người đã khóa hoặc không thuộc dự án.
  - Thêm/sửa nhân sự (POST upsert như QLDA); hồ sơ HCNS đủ 6 nhóm trường; xóa có lý do; "Cập nhật danh sách" từ check-in/HCNS 30 ngày; xuất Excel cùng cột với QLDA.
  - Ghi chỉ dành cho Admin/BLĐ/PM phụ trách. Leader xem được, hồ sơ HCNS chỉ đọc.
- **Thiết bị** (`apps/workspace-web/src/field/EquipmentHub.tsx`, `equipment.ts`):
  - 7 chỉ số; các nhóm Tất cả / Tài sản công ty / Thuê-mượn / Chờ nhận / Cần xử lý.
  - Báo hỏng (Admin hoặc PM/Leader); xác nhận bảo trì xong (Admin tài sản); lịch sử tài sản.
  - Thuê/mượn: khai báo lô nhiều thiết bị, ảnh hợp đồng chụp bằng điện thoại và nén như QLDA; sửa; trả; chuyển thành tài sản (Admin).
  - Nhận phiếu bằng QR; in biên bản bàn giao; xuất Excel cùng cột với QLDA.
- **Lỗi backend tìm ra khi kiểm thử (có từ trước, production có cùng đoạn mã):**
  - `reconcileAssetShipments` chạy mỗi lần đọc trạng thái thiết bị, và đặt lại trạng thái mọi tài sản của phiếu chuyển đã nhận. Báo hỏng vừa ghi `BROKEN` thì sau ~45ms bị đổi về `IN_USE`, kể cả trên web QLDA.
  - Đã sửa: không ghi đè trạng thái hỏng/bảo trì/ngừng dùng; chỉ xét phiếu mới nhất của tài sản.
  - Thêm 2 mục vào `scripts/regression-check.js`.
  - Production chưa có lần báo hỏng nào nên chưa có dữ liệu thật bị sai.
- `module-rollout.json`: Nhân sự, Thiết bị, Chấm công đều ở trạng thái `both`, không còn việc nào phải làm trên QLDA.
- **Kiểm thử:**
  - frontend 67/67; backend 117/117 (test `leader-payment-attendance-regression` trỏ sang module nhập công dùng chung).
  - Trên pilot (`UATWS`):
    - PM nhận phiếu bằng QR, báo hỏng (giữ "Hư hỏng" sau khi tải lại), Admin xác nhận bảo trì, xem lịch sử.
    - Khai báo lô thuê/mượn 2 thiết bị có ảnh HĐ, sửa đơn giá, trả, xuất Excel.
    - Thêm, sửa, hồ sơ HCNS, xóa nhân sự, xuất Excel.
    - Leader không thấy nút quản lý.
  - Quét 14 màn × 2 cỡ: đạt.

### Đợt 4: Công cụ PM (xong trên pilot — mọi tab của hub dự án chạy trong Workspace)

Mọi màn gọi đúng API của QLDA và giữ quyền như server. Nhãn và quy tắc chuyển từ `app.js`/`ui-catalog.js`, có test.

| Tab | Workspace làm được | Trạng thái |
|---|---|---|
| Danh sách dự án | Tạo dự án (form dùng chung, lấy dữ liệu từ dự án HCNS đã duyệt), xuất Excel danh sách (cột "Tín hiệu" như QLDA) | `both` |
| Cấu hình | Thông tin dự án, sửa (Admin/BLĐ/PM), khóa/mở khóa Leader (Admin/BLĐ), rà soát sức khỏe, checklist "Thiếu dữ liệu gì?", xóa dự án (Admin/BLĐ) | `both` |
| Nhật ký | 200 nhật ký gần nhất; lọc người/thao tác/đối tượng/từ khóa; hiện lý do, tiến độ trước/sau, trường thay đổi. Bảng nhãn trích tự động từ `app.js` | `both` |
| Công việc (WBS) | 2 luồng WBS/việc ngoài; chỉ số lũy kế, tiến độ theo tỉ trọng, tổng 100%; lọc/sắp xếp; thêm/sửa/xóa; chuyển trạng thái theo `allowedActions` (có lý do); xóa nhiều; mẫu/nhập/xuất Excel; đồng bộ ngày theo kế hoạch; hệ số sản lượng bàn giao | `both` |
| Rủi ro/CR | Ghi nhận/sửa/đóng/mở lại rủi ro, vấn đề; lập, gửi, duyệt/từ chối CR; phân tích tác động | `both` |
| Nghiệm thu | Hạng mục bàn giao; đợt nghiệm thu (trạng thái tự suy từ kết quả); tạo việc làm lại cho khối lượng không đạt | `both` |
| Hợp đồng | Thông tin HĐ, hạng mục (kể cả quy đổi Scan A4 + A3×2), tạo mẫu từ WBS, phụ lục, thông tin phạm vi (charter), rà soát khối lượng tuần của PM | `both` |
| Kế hoạch thi công | Phiên bản (nháp → gửi → duyệt/từ chối → tạo điều chỉnh, xóa); bảng nhiều cấp có sửa từng dòng (mốc kế thừa từ dòng cha, tiền nhiệm FS/SS/FF/SF, lag tự tính, WBS tham chiếu); điều kiện gửi duyệt và danh sách lỗi server trả về; dán từ Excel có xem trước + Gantt; nhập file (tự đề nghị tạo bản điều chỉnh khi kế hoạch đang áp dụng); mẫu, PDF; Gantt có đường găng, dư địa, mũi tên quan hệ, vạch hôm nay; đối chiếu dự báo WBS (khả thi/sát nút/không đảm bảo, đặt hạn theo dự báo); "thông số cần sửa"; cập nhật ngày đầu việc theo kế hoạch. Tab Rủi ro có thẻ cảnh báo dẫn về Kế hoạch | `both` |

**Kiểm thử:**
- Frontend 78/78 test.
- Trên pilot (`UATWS`): thêm/sửa/xóa công việc, xóa nhiều, Excel; CR từ lập đến duyệt; nghiệm thu một phần → việc làm lại; hợp đồng + phụ lục + rà soát tuần; tạo/sửa/khóa Leader/xóa dự án nháp.
- Quét 20 màn × 2 cỡ: đạt.

Khi test, form tạo dự án thiếu kiểm "Chủ đầu tư" (server bắt buộc); đã thêm. Tab Rủi ro, Hợp đồng, Cấu hình chỉ cho Admin/BLĐ/PM (Leader không thấy), giữ đúng `ui-catalog.js`.

**Kế hoạch thi công (02/10):**
- `services/web-admin/src/plan-cpm.js` (thuật toán đường găng) xuất được cả `window.PlanCpm` (QLDA, không đổi hành vi) lẫn `module.exports`. Workspace dùng chung file này.
- Kiểm thử: frontend 83/83 test (thêm test quy tắc kế hoạch).
- Trên pilot (`UATWS`): dán 8 dòng → V1 nháp → gửi → Admin duyệt → PM tạo điều chỉnh V2 → sửa dòng → lưu → tải PDF.
  - Gantt Workspace và QLDA cho cùng 4 dòng găng.
  - Leader chỉ xem.
  - QLDA vẫn vẽ Gantt bình thường.
- `regression-check.js` cho kết quả như trước. Quét 21 màn × 2 cỡ: đạt.

### Đợt 5: Back-office — phần Chi phí (đang làm trên pilot)

- `services/web-admin/src/cost-model.js` (`QldaCostModel`): tách quy tắc chi phí của QLDA (tổng hợp tháng, ghép kỳ lương/thiết bị thuê, dự toán theo phiên bản, đã chi/còn lại, cửa sổ duyệt 01–05) thành module dùng chung. QLDA gọi module này, không đổi hành vi; so khớp trên dữ liệu thật pilot: 25/25 dự án-tháng, 15/15 dự án.
- Tab Chi phí của Workspace có 4 tab con:
  - Thanh toán & công tác phí.
  - Lương: tính lương tròn tháng, profile lương CTV theo giai đoạn (chặn trùng ngày), quy tắc chuyên cần, xem bảng lương chi tiết.
  - Thuê thiết bị.
  - Dự toán: xem theo phiên bản, đã chi/còn lại từng mục.
- Thẻ tổng hợp tháng giống QLDA. Admin/BLĐ duyệt lương và thiết bị thuê qua API chuyên dụng, có gán mục dự toán và giải trình khi âm ngân sách.
- Quy tắc chuyên cần chỉ gửi `{salaryConfig}`: server hợp nhất và giữ nguyên các nhóm khác. QLDA thì gửi lại cả cost-store.
- **Lệch đã giải thích:** QLDA chỉ tải thiết bị thuê khi mở tab con "Thiết bị", nên trước đó số "Đã chi" của QLDA thấp hơn. Ví dụ dự án Thanh tra 6fad…: 29.442.072 đ so với 37.922.072 đ. Mở tab đó xong thì QLDA cũng ra 37.922.072 đ. Workspace luôn tải đủ nên ra đúng số này ngay.
- Kiểm thử: frontend 86/86 test.
  - Trên pilot (`UATWS`): thêm profile → lưu chuyên cần → tính lương tháng 9 (4 nhân sự, 7.200.000 đ).
  - PM không có nút duyệt. Admin bị chặn khi chưa chọn mục dự toán.
  - Điện thoại 390px không tràn ngang. `regression-check.js` như trước (6 lỗi có sẵn).

**Dự toán (02/10):**
- Tab Dự toán của Workspace:
  - Quản lý dự toán, mở khóa bằng mật khẩu đăng nhập như QLDA.
  - Dán bảng Excel → xem trước, sửa từng dòng, báo dòng lỗi và báo khi phải tự đánh số STT.
  - Bản V đối chiếu với bản V trước, chọn gộp hoặc tạo bản mới.
  - Đặt áp dụng, đổi tên, xoá phiên bản; đối chiếu hai bản V; xuất Excel đúng bản đang xem.
- Quy tắc nhập/gộp/đối chiếu/đặt tên chuyển vào `cost-model.js`. So với hàm gốc QLDA trên dữ liệu pilot: khớp 66/66. QLDA đã gọi module này.
- Workspace chỉ gửi phần dự toán của cost-store, không gửi cả store.
- Khi test tìm thêm 2 lỗi, đã sửa:
  - Tên gợi ý không tăng sau mỗi lượt nhập (sinh hai bản "V1"). QLDA cũng mắc lỗi này nếu nhập hai lần mà không đóng hộp thoại.
  - Hộp quản lý tự khóa lại sau khi lưu bản đầu tiên.
- **Lỗi server có sẵn:** duyệt lương xong, lượt PUT cost-store kế tiếp làm mất lần duyệt. Chỉ cần mở QLDA xem là đủ gây lỗi, vì QLDA tự PUT. Đã sửa (xem checklist chuyển nền).
  - Kiểm lại: duyệt trên Workspace → QLDA mở xem → PUT một phần → vẫn "Đã duyệt"; QLDA hiện 7.200.000 đ.
  - Production chưa bị ảnh hưởng: chưa có lần duyệt lương nào.
- Kiểm thử: frontend 90/90; project-service 113 test (0 lỗi); `regression-check.js` như trước.
  - UAT: Pilot → V1 (thiếu STT) → V2 đối chiếu V1 → đặt áp dụng/đổi tên/xoá → xuất Excel.
  - QLDA đọc cùng tổng 52.000.000 đ và cùng bản áp dụng.
  - Admin duyệt lương tháng 9 có gán mục dự toán. Điện thoại 390px không tràn.

**Xuất file của tab Chi phí (02/10) — tab Chi phí chuyển `partial → both`:**
- Tách khỏi `app.js` vào `cost-model.js`: `salaryExportRows` (bảng lương CTV: LCB, LDA năng suất/chấm công, OT theo profile của ngày công, chuyên cần), `salarySheetRows`, `tracklistSheetRows`, `workbookColumnWidths`, `salaryWorkbook`. Các hàm `buildProjectSalaryExportRows`, `buildSalarySheetRows`, `buildTracklistSheetRows`, `getWorkbookColumnWidths` của QLDA gọi module.
- So với hàm gốc QLDA trên dữ liệu pilot: khớp 62/62 dự án-kỳ (2 kỳ lương thật + mọi dự án × tháng 6–9), 945 dòng nhân sự, cả hai sheet và độ rộng cột.
- Workspace:
  - Tab Lương: nút **Xuất bảng lương** cho tháng đang chọn (cần tính lương trước).
  - Thanh toán & công tác phí: **Excel thanh toán** (giống `exportPaymentsExcel`: sheet tổng + chi tiết, mọi tháng) và **ZIP toàn kỳ** (cùng API `payment-export-zip` của QLDA).
  - Lỗi tải tệp hiện đúng thông điệp của server thay vì chuỗi JSON.
- Kiểm thử:
  - Frontend 93/93; project-service 113 test (0 lỗi); `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot (`UATWS`, tháng 9): file bảng lương tải từ Workspace và từ QLDA giống nhau từng ô (Lương 10 dòng, Bảng theo dõi công 19 dòng); Excel thanh toán và ZIP tải được; điện thoại 390px không tràn; không lỗi console.

**Tổng quan dự án (02/10) — tab chuyển `partial → both`; mọi tab của hub dự án đều `both`, không còn việc nào phải làm trên QLDA:**
- Không viết lại logic: dùng chung `operations-cockpit.js` (`QldaOperations`: việc cần xử lý) và `project-scurve.js` (`QldaSCurve`: đường S), thêm khai báo `.d.ts`. Dữ liệu từ `control-room` và `intelligence` như QLDA.
- Workspace thêm vào tab Tổng quan:
  - Việc cần xử lý: lọc Dữ liệu / Tiến độ / Chi phí, các bước xử lý, mở nơi xử lý. Checklist khởi tạo còn thiếu nằm trong nhóm Dữ liệu, như QLDA.
  - Năng suất, giá thành và quỹ ngày công: 5 thẻ chỉ số; đường S tiến độ/chi phí (lọc hạng mục, phiên bản dự toán, ngày đối chiếu, sửa phân kỳ ngân sách, xuất CSV, danh sách chứng từ); quỹ ngày công kèm **Lấy công Leader** / **Xuất công Leader**; cân đối dây chuyền; dự báo về đích theo công đoạn.
  - Phân tích dự án: điểm dữ liệu, dự báo, chi phí dự kiến, kịch bản hoàn thành, việc cần làm sạch dữ liệu.
- Lưu phân kỳ ngân sách chỉ gửi nhóm `estimateRows` (server hợp nhất), không PUT cả cost-store.
- Kiểm thử:
  - Frontend 99/99; `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot, dự án Thanh tra Đăk Lăk: số đếm Việc cần xử lý (19 · 14/3/2), 5 thẻ chỉ số, tóm tắt đường S tiến độ và chi phí giống QLDA; CSV và file công Leader tải được; 390px không tràn; không lỗi console. Script: `scripts/browser-workspace-overview-smoke.cjs`.
  - Lưu phân kỳ trên `UATWS`: ghi đúng 1 dòng, không đụng nhóm khác; đã hoàn nguyên.
  - Chưa bấm thử **Lấy công Leader** trên pilot (thao tác ghi, gọi API chấm công thật).

**Quản lý tài sản (02/10) — phân hệ chuyển `qlda → both`:**
- Chọn làm trước trong nhóm back-office vì dùng nhiều nhất (production 60 ngày: 51 lần sửa tài sản, 34 thao tác phiếu chuyển; Tài liệu phòng 10, Tài khoản ~11, Sao lưu 6).
- Màn mới `#/assets` (menu "Quản lý tài sản", chỉ hiện khi có quyền `asset:manage` = Admin, khớp `isAssetAdmin` của server). Không sửa backend: gọi đúng các API `/api/projects/assets/*` QLDA đang dùng. `#/assets` từ thông báo/liên kết mở thẳng trong Workspace.
- 4 tab như QLDA:
  - Tổng quan: lọc nhanh (loại máy, trạng thái, tình trạng phân bổ, dự án), 8 thẻ chỉ số, thanh phân bổ, top dự án, cảnh báo nhanh, 4 biểu đồ (thanh CSS thay Chart.js, cùng số liệu).
  - Kho tài sản: lọc theo cột và phân trang ở server (cùng tham số `loadAssetRoomData`); thêm/sửa (đổi trạng thái/nơi giữ phải nhập lý do), tạo/xem trước/in tem QR (4 tem/A4, `vendor/qrcode.js`, offline), lịch sử, báo hỏng, xác nhận bảo trì, xuất Excel theo bộ lọc.
  - Phiếu chuyển: tìm, lọc trạng thái, phân trang, xem thiết bị, in biên bản, hủy phiếu.
  - Thuê/mượn toàn phòng: tìm, lọc, xem ảnh HĐ, thêm lô (chọn dự án; dùng chung form với tab Thiết bị).
- Hộp thoại Xuất ngoài (sửa chữa/bảo hành/cho mượn; tên chuyến và ghi chú `XUAT-NGOAI-…` giống QLDA, đánh số chuyến cùng khóa localStorage) và Điều chuyển (kho/dự án → dự án, quét QR hoặc tìm và tích chọn, người nhận PM/Leader). Nút "Quét QR tra cứu" mở Kho đúng thiết bị.
- Kiểm thử:
  - Frontend 116/116 (thêm `assets/model.test.ts`); `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot (`scripts/browser-workspace-assets-smoke.cjs`): 8/8 thẻ chỉ số giống màn Tài sản của QLDA; tài sản thử `QR-UATWS-*` qua thêm → sửa → in QR → điều chuyển tới UATWS → in biên bản → hủy phiếu → xuất ngoài → xác nhận bảo trì → báo hỏng → xác nhận → ngừng sử dụng, kiểm từng bước qua API; lịch sử 7 log; Excel tải được; thuê/mượn 21/21 dòng; 390px không tràn ở 4 tab và hộp Điều chuyển; không lỗi console. Tài sản thử đã để ở trạng thái Ngừng sử dụng.
- Workspace không có nút sửa/trả/chuyển tài sản ngay trong tab thuê/mượn toàn phòng — QLDA cũng không có; các thao tác đó nằm ở tab Thiết bị của dự án.

**Quản trị tài khoản (02/10) — phân hệ chuyển `qlda → both`:**
- Màn mới `#/users` ("Quản trị tài khoản"), hiện theo quyền identity-service (`capabilities.permissions`): Admin `user:manage` quản trị mọi vai; PM `user:manage:subordinate` chỉ xem và quản trị Leader/Support; BLĐ `user:read` chỉ xem. Không sửa backend.
- Danh sách: 3 thẻ (tổng, đang hoạt động, đã khóa) và số đang hoạt động theo vai; tìm, lọc vai/trạng thái (kể cả "Cần xử lý"), phân trang server 25 dòng như QLDA; tạo/sửa (đặt lại mật khẩu, đổi vai trong phạm vi được cấp), khóa/mở, xóa — đều có lý do như QLDA. Khác QLDA: ẩn Khóa/Xóa trên chính tài khoản đang đăng nhập. Bỏ cột HCNS (phép/HĐ) vì API chưa trả dữ liệu, QLDA luôn hiện "--/Chưa cập nhật".
- Tab "Quyền theo vai trò" vẽ từ `permission-matrix.js` dùng chung (thêm `permission-matrix.d.ts`).
- Kiểm thử:
  - Frontend 122/122 (thêm `users/model.test.ts`).
  - E2E pilot (`scripts/browser-workspace-users-smoke.cjs`): tổng/hoạt động/khóa giống QLDA (31/31/0); Admin tạo Leader (tên đăng nhập về chữ thường, phải đổi mật khẩu lần đầu) → sửa SĐT → khóa → mở → đổi sang Support kèm khóa → xóa; PM thử chỉ thấy và chỉ cấp được Leader/Support, gọi thẳng API cấp Admin bị 403; bảng quyền 34 dòng; 390px không tràn; không lỗi console. Tài khoản thử đã xóa.

**Tài liệu phòng TKDA (03/10) — phân hệ chuyển `qlda → both`:**
- Màn mới `#/handbook` ("Tài liệu phòng"), mọi vai đều thấy; server lọc dữ liệu theo phân vùng như QLDA (Tài liệu Phòng chỉ trả cho Admin/BLĐ; tài liệu dự án chỉ của dự án được xem). Không sửa backend: gọi đúng `/api/projects/handbook*`, `/files`, `/identity/reauth`.
- Sổ tay triển khai (Biểu mẫu, Quy trình, Quy định, Công cụ): thêm/sửa/xóa chỉ Admin/BLĐ; thứ tự thẻ và nhãn hiệu lực như QLDA.
- Tài liệu công việc:
  - Tài liệu Phòng: chỉ Admin/BLĐ; nhập lại mật khẩu để mở, tự khóa sau 15 phút, có nút Khóa lại.
  - Báo cáo khảo sát: nhân sự → tháng → tệp, tìm/lọc, danh hiệu "Ông trùm khảo sát", cấp bậc và thang cấp; PM/Leader thêm được báo cáo không gắn dự án.
  - Tài liệu dự án: chọn dự án (ẩn dự án đã xong trừ khi tích chọn) → danh sách theo danh mục; quyền ghi theo `access.manage` của dự án (đúng điều kiện server).
- Tệp nội bộ mở bằng trình xem tệp có sẵn của Workspace (PDF/ảnh/Word/Excel/văn bản), không mở tab mới như QLDA; liên kết ngoài mở tab mới.
- Liên kết QLDA `#/handbook/...` (kể cả thông báo "Ông trùm khảo sát"/thăng cấp và bookmark cũ `#/handbook/rules`) mở đúng người/tháng/dự án trong Workspace. `workspace-bridge.js` cũng chuyển đúng đường dẫn con khi bấm "Mở trên Workspace".
- Khác QLDA, có chủ ý:
  - Milestone của Sổ tay chọn từ 5 mốc mặc định của server. QLDA lấy mốc của dự án đang mở, dự phòng `TRIEN_KHAI` — mã này server từ chối.
  - Khi sửa tài liệu và chọn tệp mới, liên kết đang trỏ tệp nội bộ cũ được thay bằng tệp mới. QLDA giữ URL cũ nên tệp vừa tải lên không bao giờ được mở.
  - Ngày hiệu lực/ngày báo cáo dùng ô chọn ngày (như các form Workspace khác).
- Chưa làm: bảng xếp hạng khảo sát ở trang tổng hợp và huy hiệu cấp bậc cạnh tên người dùng của QLDA (thuộc trang Hôm nay/khung tài khoản, không thuộc màn này).
- Kiểm thử:
  - Frontend 129/129 (thêm `handbook/model.test.ts`, cập nhật `nav-catalog.test.ts`); build đạt; `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot (`scripts/browser-workspace-handbook-smoke.cjs`): thẻ nhân sự khảo sát khớp API (3 người, 32 tài liệu); mở tệp Excel khảo sát trong trình xem; Admin thêm Sổ tay kèm tệp và milestone → sửa + thay tệp (mở ra thấy nội dung mới) → xóa; Tài liệu Phòng sai mật khẩu bị chặn, đúng thì mở, thêm → xóa; Leader thử không thấy Tài liệu Phòng/nút thêm Sổ tay, thêm báo cáo khảo sát của mình (đặt ngày 01/2025 để không kích hoạt thông báo "Ông trùm khảo sát" toàn phòng) → thấy thẻ/tháng → xóa; gọi thẳng API ghi Sổ tay bằng Leader bị 403; 390px không tràn; không lỗi console. Đã dọn hết tài liệu và tài khoản thử.

**Cấu hình hệ thống / sao lưu (03/10) — phân hệ chuyển `qlda → both`:**
- Màn mới `#/settings` ("Cấu hình hệ thống"), hiện theo miền quyền `system:backup` của ma trận dùng chung (Admin/BLĐ); PM/Leader/Support không thấy menu, mở thẳng thì báo không dùng màn này (server cũng trả 403). Không sửa backend: gọi đúng `/api/projects/system/backup` (GET, POST), `/verify`, `/restore`.
- Giống QLDA: banner trạng thái (đang hoạt động / quá 26 giờ / thất bại / chưa có / đang chạy / đang khôi phục / đang quay lại), 4 thẻ chỉ số, lịch tự động và vị trí lưu, cảnh báo quyền NAS, lịch sử snapshot (dung lượng, checksum, kiểu lưu, "Mới nhất"). Đang chạy backup hoặc khôi phục thì tự hỏi lại mỗi 2 giây và khóa các nút.
- Chạy ngay (bắt nhập lý do), Kiểm tra (mới nhất hoặc từng snapshot). Khôi phục chỉ Admin: kiểm tra snapshot trước → xác nhận → nhập mật khẩu (xác thực lại thật), lý do và gõ đúng `KHOI PHUC <snapshot>`.
- Kiểm thử:
  - Frontend 132/132 (thêm `settings/model.test.ts`, cập nhật `nav-catalog.test.ts`); build đạt; `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot (`scripts/browser-workspace-settings-smoke.cjs`):
    - Dữ liệu thật: 4 thẻ chỉ số, vị trí lưu và banner giống hệt màn #/settings của QLDA (pilot chưa có snapshot).
    - Thao tác ghi chạy trên dữ liệu giả lập trong trình duyệt (chặn mọi request `/system/backup`), không chạy backup/khôi phục thật: Chạy ngay gửi đúng lý do, banner chạy rồi tự cập nhật xong; Kiểm tra gửi đúng snapshot; Khôi phục chặn khi sai chuỗi xác nhận hoặc sai mật khẩu, đúng thì gửi đủ snapshot/lý do/xác nhận và khóa nút khi đang khôi phục.
    - BLĐ thử: xem và chạy được, không có nút Khôi phục. PM thử: không có menu, API 403. 390px không tràn; không lỗi console. Nhật ký `system_backup` trên pilot không có dòng nào trong lúc chạy (xác nhận không lệnh nào tới server). Tài khoản thử đã xóa.
- Chưa kiểm được trên máy thật: chạy backup, kiểm tra và khôi phục với snapshot thật. Pilot không có NAS (script backup yêu cầu thư mục dữ liệu nằm trên ổ mạng) và khôi phục gọi `restore-production.sh`. Cần thử "Kiểm tra" trên production sau khi chuyển nền.

**Biểu mẫu báo cáo (03/10) — phân hệ chuyển `qlda → both`:**
- Màn mới `#/report-templates` ("Biểu mẫu báo cáo"). Menu hiện cho Admin/BLĐ/PM (miền `project:create`) và cho Leader đang là PM của ít nhất một dự án (giống `canCreateRoot` của server; Workspace dò qua `access.role` của danh sách dự án). Không sửa backend: gọi đúng `/api/projects/report-field-templates*` và `/work-item-templates*`.
- Biểu mẫu ngày/tuần: tên, loại, phạm vi (mặc định hoặc một dự án), bật/tắt; đầu mục Nhóm, Số liệu (đơn vị, luỹ kế; nguồn nhập tay, chấm công fulltime/part time/đi làm với ngưỡng giờ, thiết bị theo mẫu device_type, sản lượng theo dòng WBS × hệ số), Tiến độ (dòng WBS, kế hoạch lấy từ khối lượng hoặc nhập tay), Khó khăn/Đề xuất, Ghi chú; đổi thứ tự, xoá. Key tự sinh và không trùng như `rptSlug`. Gán mẫu mặc định cho một dự án thì hỏi rồi lưu thành bản sao như QLDA.
- Lịch tạo & giao báo cáo: dự án, loại, giờ tạo & nhắc, giờ hạn, hạn trong ngày/sáng hôm sau, ngày trong tuần, bật/tắt, bắt buộc minh chứng. Admin/BLĐ chọn mọi dự án; PM/Leader chỉ thấy dự án mình là PM trong ô chọn (server kiểm lại).
- Khác QLDA, có chủ ý:
  - Thêm lịch cho dự án đã có lịch cùng loại thì hỏi trước. Server ghi đè lịch cũ không báo (`ON CONFLICT (project_id, code)`), QLDA cũng không cảnh báo.
  - Ô chọn dự án của lịch chỉ liệt kê dự án được phép (QLDA liệt kê mọi dự án rồi để server báo lỗi).
- Phát hiện (chưa sửa, cần quyết định): server cho mọi PM xem, sửa, xoá cả mẫu mặc định lẫn mẫu của dự án người khác (`upsertReportFieldTemplate` bỏ qua kiểm tra dự án với `ROOT_CREATOR_ROLES`, gồm cả PM). QLDA và Workspace cùng theo server.
- Kiểm thử:
  - Frontend 137/137 (thêm `report-templates/model.test.ts`, cập nhật `nav-catalog.test.ts`); build đạt; `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot (`scripts/browser-workspace-report-templates-smoke.cjs`, pilot chưa có biểu mẫu/lịch nào): biểu mẫu thử đủ 6 loại đầu mục và các nguồn lưu đúng từng trường (key tự sinh, nguồn chấm công part time ngưỡng 4 giờ, sản lượng 2 dòng có hệ số, tiến độ kế hoạch tay 500); đổi thứ tự giữ đúng nhãn; sửa mở lại đủ đầu mục/nguồn; mẫu mặc định gán dự án → hỏi → thành 2 bản; lịch thử (để tắt) lưu đúng giờ/hạn/ngày/minh chứng, thêm trùng thì cảnh báo ghi đè và huỷ giữ nguyên, sửa ngày; PM thử không phụ trách dự án nào không chọn được dự án cho lịch; Leader thử không có menu, API 403; 390px không tràn cả trang lẫn trong hộp thoại; không lỗi console. Đã xoá hết qua giao diện; không có báo cáo tự tạo nào trong lúc thử.
  - Chưa thử trên trình duyệt trường hợp Leader đang là PM dự án (cần sửa PM của một dự án pilot); đã có test đơn vị cho quy tắc menu.

**Soạn & gửi thông báo (03/10):**
- Nút "✎ Soạn" trong khung chuông thông báo của Workspace, hiện cho Admin/BLĐ/PM như `canSendNotifications` của QLDA, thêm Leader đang là PM dự án (server cho phép). Không sửa backend: gọi `POST /api/notify` như QLDA; không có mục riêng trong `module-rollout.json` vì QLDA đặt chức năng này trong menu tài khoản, không phải một phân hệ.
- Giống QLDA: phạm vi Toàn phòng / Theo dự án / Theo vai trò / Cá nhân (Admin/BLĐ), người khác chỉ "Theo dự án"; mức độ Thường/Quan trọng/Khẩn; hết hạn 1/3/7/30 ngày hoặc không; dòng xem trước "Sẽ gửi đến…"; thông báo dự án gắn link `#/qlda/<id>` (Workspace mở thẳng hub dự án).
- Khác QLDA, có chủ ý:
  - Ô dự án chỉ liệt kê dự án được phép theo `access.role` của server (QLDA so tên PM, không khớp thì liệt kê mọi dự án rồi để server từ chối).
  - Chọn người nhận bằng danh sách có ô tìm và ô tích (QLDA dùng `<select multiple>`, khó dùng trên điện thoại). Danh bạ lấy từ `/api/identity/directory`, chỉ người đang hoạt động.
- Sửa lỗi phát hiện khi thử: hộp thoại vẽ bên trong thanh đầu trang (sticky, `z-index: 20`) nên trên điện thoại bị thanh điều hướng dưới đè lên nút. Hộp soạn giờ vẽ ra `document.body`.
- Kiểm thử:
  - Frontend 140/140 (thêm `notify/compose.test.ts`); build đạt; `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot (`scripts/browser-workspace-compose-smoke.cjs`): gửi thật phạm vi Cá nhân tới Leader thử (tìm, tích chọn, Quan trọng, hết hạn 1 ngày) → người nhận thấy trong API và trong chuông, không có nút Soạn; Toàn phòng / Theo vai trò / Theo dự án chặn trong trình duyệt và kiểm payload (không gửi tới người dùng pilot; CSDL xác nhận 0 thông báo giả lập lọt ra); thiếu người nhận bị chặn ở form; PM thử chưa phụ trách dự án chỉ có "Theo dự án", không gửi được, gọi thẳng API Toàn phòng bị 403; 390px không tràn, nút không bị che; không lỗi console. Script tự dọn thông báo thử trong CSDL pilot (không có API xoá) và xoá tài khoản thử.

**Trang tổng hợp — danh mục dự án (04/10):**
- Màn Hôm nay có thêm tab "Danh mục dự án" (`#/today?tab=portfolio`), thay phần biểu đồ/danh mục của trang `#/summary` QLDA. Không sửa backend: tính từ `/api/projects` (server lọc dự án theo quyền như QLDA). `module-rollout.json`: mục Hôm nay trỏ sang tab này và có `workspaceCan`.
- Lớp logic `today/portfolio.ts` chép đúng `getProjectSignal`, `getPriorityScore`, `getProgress`, `renderStats`, `renderStatusBreakdown`, `renderDeadlineChart`, `renderPmChart`, `renderDashboard`, `renderRecommendations`, `renderProjectHealthList`. `projectSignal` (file Excel danh sách dự án) dùng chung hàm này, sửa luôn chỗ lệch cũ: dự án thiếu ngày kết thúc từng hiện "Còn 0 ngày", nay như QLDA ("Đang thực hiện"/"Chưa chạy").
- Nội dung: 6 thẻ (Tổng, Đang thực hiện, Sắp đến hạn, Quá hạn, Hoàn thành, Tiến độ trung bình — QLDA có tính "Quá hạn" nhưng không hiện thẻ); Phân bổ danh mục (thanh theo trạng thái, có nhãn và số); Dự án đến hạn theo tháng (cột chồng Quá hạn + 6 tháng, Cần chú ý/Còn thời gian); Khối lượng theo PM (top 8, phần quá hạn/sắp hạn/tạm dừng trong tổng); Dự án ưu tiên xử lý; Hành động tiếp theo; Toàn bộ dự án (bấm mở hub dự án).
- Biểu đồ vẽ bằng HTML/CSS theo hướng dẫn dataviz, không dùng Chart.js: một trục, cột/thanh mảnh có khe 2px, chú giải cho mọi biểu đồ hai chuỗi, rê chuột/focus hiện số liệu, mỗi biểu đồ có "Bảng số liệu". Hai cặp màu (đỏ/xanh, cam/xanh trên nền trắng) đã chạy `validate_palette.js`: đạt cả 5 kiểm tra. QLDA vẽ trạng thái bằng cả donut lẫn thanh trùng nội dung; Workspace chỉ giữ thanh.
- Thứ tự dự án thiếu ngày kết thúc: QLDA để `sort()` gặp NaN nên thứ tự không xác định; Workspace xếp chúng cuối cùng mức.
- Tab "Việc hôm nay" có thêm thẻ "Ông trùm khảo sát" (5 người đầu tháng, huy chương, cấp bậc, 🏆; bấm mở đúng người/tháng ở Tài liệu phòng), thay bảng xếp hạng ở trang chủ QLDA. Huy hiệu cấp bậc cạnh tên người dùng của QLDA chưa làm.
- Kiểm thử:
  - Frontend 145/145 (thêm `today/portfolio.test.ts`); build đạt; `regression-check.js` như trước (6 lỗi có sẵn).
  - E2E pilot (`scripts/browser-workspace-portfolio-smoke.cjs`, chỉ đọc): 5 thẻ, 6 dòng phân bổ, số dự án ưu tiên và các khuyến nghị giống hệt `#/summary` của QLDA (15 dự án: 13 đang thực hiện, 7 quá hạn, 2 hoàn thành, tiến độ TB 21%); danh sách và thứ tự dự án ưu tiên/toàn bộ dự án giống QLDA; tổng cột đến hạn = 13 = số dự án chưa xong có hạn trong 6 tháng/quá hạn; bấm dự án mở hub; bảng xếp hạng (tháng 10 chưa ai nộp nên ẩn; kiểm thêm bằng dữ liệu giả lập: 5 dòng, bỏ người chưa xác định, 🏆 + cấp bậc, mở đúng người/tháng); thẻ gợi ý QLDA hiện; 390px không tràn; không lỗi console.

**Rà soát giao diện tổng thể (04/10) — Workspace khác QLDA, đơn giản, phản hồi tốt:**
- Chụp và đo toàn bộ 25 màn ở 1440px và 390px (`scripts/browser-workspace-ui-review.cjs`): không màn nào tràn ngang hay lỗi JS.
- Hộp thoại: bỏ hết 29 chỗ `window.prompt/confirm` (giao diện kiểu QLDA, khác nhau từng máy, khó dùng trên điện thoại). Thay bằng hộp chung `ui/dialogs.tsx` (`confirmAction`, `askText`, `askFields`):
  - Cùng kiểu với Workspace; nút đồng ý ghi đúng hành động ("Xóa", "Khóa", "Hủy"…) và tô đỏ khi khó hoàn tác.
  - Lý do bắt buộc không cho gửi trống; Enter để đồng ý, Esc để hủy; lý do gợi ý điền sẵn như trước.
  - Điện thoại: hộp dạt sát đáy, nút cao 44px.
  - Trả thiết bị thuê và chuyển thành tài sản giờ là một hộp nhiều ô thay vì 2–3 câu hỏi liên tiếp.
- Không còn đường sang QLDA trên giao diện: bỏ "Mở web QLDA" (menu tài khoản), nhóm "Trên QLDA" (sidebar và menu "Thêm"), nút "Mở trên QLDA" ở hub dự án và nhãn "(QLDA ↗)" trong ô chọn phân hệ. Chỉ còn ghi chú "Chưa có trên Workspace: nhập file" ở Sản lượng kèm nút "Làm trên web cũ". Link thông báo trỏ tới màn Workspace chưa có vẫn tự mở QLDA (không có nút).
- Câu chữ: sửa các câu còn nói "QLDA" hoặc đã sai thực tế (đăng nhập, Tài khoản, Phê duyệt, chấm công trống, sản lượng trống, xuất bảng lương); bỏ tiêu đề lặp ở Cấu hình bot.
- Phản hồi thao tác: thông báo kết quả cấp trang thành dải dính ngay dưới thanh đầu trang (xanh ✓ khi thành công, tự mờ sau 6 giây; đỏ ! khi lỗi, giữ lại), nên vẫn thấy khi đang ở cuối danh sách dài. Nút bấm có hiệu ứng nhấn, nút tắt hiện con trỏ cấm, viền focus rõ khi dùng bàn phím.
- Dễ bấm trên điện thoại/màn cảm ứng: nút trong hàng (Sửa/Khóa/Xóa…), link "Mở nơi xử lý", nút nhỏ, ô tích tối thiểu 36px/20px. Số nút dưới 28px ở 390px: Tài khoản 77 → 0, Tổng quan dự án 24 → 4, Kế hoạch 24 → 0, Cấu hình dự án 22 → 0. Còn lại chủ yếu ô tích trong bảng Cấu hình bot và danh sách phòng chat.
- Kiểm thử: frontend 145/145, build đạt, `regression-check.js` như trước (6 lỗi có sẵn). Smoke trình duyệt đạt: tài khoản, tài liệu phòng, cấu hình hệ thống, biểu mẫu báo cáo, tài sản, soạn thông báo, danh mục, dự án, trao đổi, việc, tổng quan, xuất chi phí.
  - Smoke giờ dùng `scripts/lib/ui-dialogs.cjs` để bấm hộp thoại mới.
  - Hai smoke cũ được cập nhật: dự án (WBS đã chạy trong Workspace) và trao đổi (điện thoại dùng thanh dưới).
  - Smoke tệp còn 1 kiểm tra chưa đạt: chờ sự kiện "presence" trên SSE trong 1,5 giây, mà backend chỉ phát khi có người khác vào/ra. Phụ thuộc thời điểm, không liên quan giao diện.

**Trạng thái sau Đợt 5:** mọi phân hệ và tab dự án của QLDA trong `module-rollout.json` đều đã `both`; menu "Trên QLDA" của Workspace trống. Việc tiếp theo để tắt QLDA:
- Đợt 0 — chuyển Workspace sang backend và CSDL production (checklist `docs/cutover/checklist-chuyen-nen.md`), rồi cho người dùng thật dùng song song.
- Theo dõi lượt mở QLDA theo phân hệ; phân hệ nào không còn ai mở thì chuyển `both → workspace` (QLDA tự chuyển hướng), cuối cùng tắt web-admin.
- Hai thao tác còn ghi `qldaOnly`: "sửa nội dung việc đã giao" (Hộp việc) và "nhập file" (Sản lượng). Phải làm xong trước khi chuyển hai phân hệ này sang `workspace`.
- Các mục còn ghi "chưa làm/chưa thử" ở từng phần trên (vd. huy hiệu cấp bậc cạnh tên, thử Kiểm tra backup với snapshot thật trên production).

Người đọc: chủ dự án QLDA, Phó bộ phận. Cập nhật: 2026-10-29. Tiếp nối [rà soát 24/10](ra-soat-tong-the-giao-dien-logic-2026-10-24.md).

# UAT giao diện thực tế và phương án tối ưu giao diện QLDA

## 1. Kết luận

1. **Việc cần làm ngay không phải là giao diện, mà là gate "Thiết lập dự án bắt buộc".** Ngày 24/10 đã chốt tắt tạm thời, nhưng bản đang chạy vẫn chặn: chỉ **3 trong 13** dự án đang chạy vào được màn dự án bình thường. Leader không chấm công được, PM bị ép vào trình hướng dẫn "Bước 3/4". Bản sửa đã có ở nhánh `fix/toi-uu-dot-1` (commit `e5d549f`), **chưa merge, chưa deploy**.
2. **Leader không có đường tới chấm công.** Trang Hôm nay của Leader là "Trung tâm điều phối". Nút chấm công gần nhất nằm ở 2,2 màn hình cuộn. Lối tắt "Tác vụ → Chấm công" dẫn vào gate và báo lỗi.
3. **BLĐ bị quá tải tín hiệu.** Có 184 việc cảnh báo, chuông báo 99+, và 4 chỗ thông báo trùng nhau. Danh sách "dự án ưu tiên" nằm sau 2,6 màn hình.
4. **Số liệu tự mâu thuẫn trên giao diện.** Hôm nay báo 34 việc nhưng Hộp việc báo 0. Trong chi tiết dự án có nhiều con số tiến độ khác nhau.
5. **Nền tảng kỹ thuật ở mức chấp nhận được, nhưng thiếu một bộ quy chuẩn giao diện chung.** Không tràn ngang, có viền focus, vùng chạm trên điện thoại đạt yêu cầu. Còn thiếu: màu chữ phụ chưa đủ tương phản, tab chưa khai báo vai trò cho trình đọc màn hình, `styles.css` có khoảng 735 giá trị màu viết cứng và 213 `!important`.

Phương án gồm 4 đợt (mục 5): **Đợt 0 mở gate → Đợt 1 trang Hôm nay theo vai trò → Đợt 2 điều hướng và trên điện thoại → Đợt 3 bộ quy chuẩn giao diện chung, làm dần theo từng màn.** Báo cáo này **chưa sửa mã nào**; mỗi đợt cần người dùng duyệt trước khi làm.

## 2. Cách UAT

- **Môi trường:** stack thử (`scripts/stack-thu.sh`, cổng 38780), dùng bản sao code prod `e07c29f` và bản dump DB prod ngày 29/10. Không ghi gì vào prod. Mọi request ghi trong trình duyệt đều bị chặn.
- **Vai trò:** BLĐ (`phophong`), Admin, PM (`longnd`), Leader (`linhntt`, FTC2026), Hỗ trợ (`support`). Mỗi vai trò dùng phiên UAT tạo riêng trong DB thử.
- **Thiết bị:** máy tính 1440×900 và điện thoại 390×844. Chạy Playwright headless Chromium.
- **Skill áp dụng (bộ RampStack trong `.claude/skills/`):**

  | Khía cạnh | Skill |
  |---|---|
  | Kịch bản nhiệm vụ, mức độ nghiêm trọng | `usability-testing` |
  | Hành trình BLĐ, PM, Leader | `journey-mapping` |
  | Cây điều hướng | `information-architecture` |
  | Đánh giá form | `form-strategy`, `multi-step-form-design` |
  | Khả năng tiếp cận, đối chiếu WCAG 2.2 AA | `accessibility-audit` |
  | Hiệu năng tải | `performance-optimization` |
  | Bộ quy chuẩn giao diện chung | `design-system` |
  | Lỗi kỹ thuật | `qa-testing` |

- **Người làm:**
  - 3 agent phụ (DeepSeek) chạy song song theo nhóm: điều hành, hiện trường, chất lượng.
  - Claude (Architect) tự kiểm lại các điểm quyết định: số dự án bị gate, logic gate trong mã, điều hướng của dự án đã sẵn sàng, chiều cao phần đầu trang trên điện thoại, tỉ lệ tương phản.
  - Điểm nào chỉ do agent phụ đo thì ghi "(agent đo)".
- **Bằng chứng:** ảnh chụp và số đo thô chứa dữ liệu thật, nên chỉ để ngoài repo (`~/.hermes/cache/scratch/qlda-uat-ui/`), không đưa vào `livrables/`.

## 3. Phát hiện

### P0: chặn vận hành

| # | Phát hiện | Bằng chứng |
|---|---|---|
| G1 | **Gate vẫn đang bật.** 10/13 dự án đang chạy có `startup.ready=false`. Leader (`canSetup=false`) bị đẩy về danh sách kèm thông báo "Dự án chưa hoàn tất thiết lập…". PM bị ép vào trình hướng dẫn, mọi tab dự án đều ẩn. Server trả 403 `PROJECT_SETUP_REQUIRED` cho các thao tác. | `app.js:4050-4056`, `desktop-layout.css:89-93`, `project-service/src/server.js:17987`. Đã kiểm lại qua API `/startup` của 13 dự án |
| G2 | Lỗi do gate bị hiển thị thành lỗi khác: 403 ở `/leaders` (Leader), 403 ở `payment-requests` và `travel-cost-requests` (BLĐ). Toast chỉ ghi "Lỗi", còn console ghi "Cần hoàn tất bước: Lập kế hoạch…". | Agent đo. Nội dung 403 khớp với `server.js:17987` |

### P1: hành trình chính không hoàn thành được

| # | Vai trò, màn | Phát hiện | Số đo |
|---|---|---|---|
| H1 | Leader, điện thoại, Hôm nay | Không có mục "Chấm công hôm nay". Màn đầu là "Trung tâm điều phối · 3 tín hiệu cần điều hành". "Chấm công: 2" chỉ là chip lọc, bấm không chuyển màn. | Nút chấm công gần nhất ở y=1859 (2,2 màn). Thẻ "Chờ duyệt chấm công" ở y=2936 (3,5 màn). (agent đo) |
| H2 | Leader, Tác vụ → Chấm công | 2 lần chạm nhưng không ra kết quả: lối tắt trỏ vào tab dự án nên dính gate. | `getMobileQuickActions()` `app.js:2721-2735` |
| H3 | BLĐ, máy tính, Hôm nay | Quá tải và trùng lặp. Bảng điều phối có 184 việc, chuông 99+ (40 chưa xem), "Việc ưu tiên 10", Hộp việc 0. Số "quá hạn" hiện 10 / 10 / 16 tùy chỗ. | Danh sách dự án ưu tiên bắt đầu ở y=2336 (2,6 màn). Trang cao 3 màn. (agent đo) |
| H4 | PM, Leader, Hộp việc | Mâu thuẫn số liệu: Hôm nay ghi "Việc hôm nay 34", Hộp việc ghi "Tổng việc 0". | Hai nguồn đếm khác nhau. (agent đo) |
| H5 | PM, máy tính | Chip "Chờ duyệt 4" chỉ lọc tại chỗ, không mở hàng đợi duyệt. Ở các màn mở được không thấy duyệt hàng loạt. | Agent đo. Màn duyệt chấm công nằm sau gate nên **chưa kết luận** |
| H6 | Support | Bấm Chấm công thì báo "Chưa có dự án trong phạm vi được giao". Dashboard lại gợi ý "Tạo dự án", một việc vai trò này không có quyền làm. | Agent đo |

### P2: giao diện và trải nghiệm

| # | Phát hiện | Số đo |
|---|---|---|
| U-a | **Điện thoại, chi tiết dự án:** phần đầu trang và hub nhóm chiếm 54% màn hình trước khi tới nội dung. Hub 4 nhóm rộng khoảng 512px trên màn 390px, nên nhóm cuối bị khuất. | Nội dung bắt đầu ở y=456/844 (kiểm lại trên 3 dự án đã sẵn sàng). Máy tính: y=348/900 |
| U-b | Điều hướng dự án có 2 tầng (4 nhóm × 13 mục). Nhóm "Điều hành" có mục con cũng tên "Điều hành". Bộ 8 tab cũ vẫn nằm trong DOM. | Đã kiểm lại hub |
| U-c | Nhiều con số tiến độ trên cùng một dự án, dù đã chốt chỉ hiển thị một số. Chip tiến độ ở đầu trang giữ nguyên 42,3% khi chuyển qua 6 dự án liên tiếp, tức là số cũ không được làm mới. | Agent đo: 27 chuỗi % khác nhau trong tab tổng quan |
| U-d | Thẻ người dùng: PM hiện "Leader · Quản lý dự án" kèm huy hiệu "Cấp 4 · Cao thủ khảo sát". Admin lặp vai trò 3 lần. Nhãn bị cắt chữ. | Agent đo |
| U-e | Form "Giao việc" trên điện thoại: 13 trường (8 bắt buộc). Bấm lưu khi để trống thì **không có thông báo lỗi nào** (không `aria-invalid`, không toast). | Agent đo |
| U-f | Admin: nhãn vai trò không thống nhất ("Ban lãnh đạo bộ phận", "Phó phòng", "Trưởng phòng"). Muốn biết quyền của một người phải đổi tab. "Cấu hình hệ thống" chỉ có mục Sao lưu. | Agent đo |

### P2: khả năng tiếp cận, hiệu năng, bộ quy chuẩn giao diện

| # | Phát hiện | Số đo | WCAG |
|---|---|---|---|
| A-1 | Chữ phụ thiếu tương phản | `#0891b2` trên nền trắng 3,68:1. `#64748b` trên `#f6f8fb` 4,47:1 ở cỡ chữ 10px. Agent đếm: trang Hôm nay có 62/158 nút chữ không đạt (đã loại nền gradient). | 1.4.3 |
| A-2 | Tab dự án chưa có `role="tab"`, `aria-selected`, `aria-controls`. Phím mũi tên không chuyển tab. | Agent đo: 13 `[data-detail-tab]` | 4.1.2, 2.1.1 |
| A-3 | **Đạt:** viền focus (15/15), `lang="vi"`, thứ tự heading, alt ảnh, không tràn ngang, vùng chạm trên điện thoại (1/39 phần tử nhỏ hơn 44px). | Agent đo | — |
| P-1 | Hiệu năng **không phải nút thắt**. Tải trang khoảng 0,46s trên máy cục bộ, có nén `br`, không có polling lặp, CLS = 0. | JS 419 KB truyền / 1,86 MB giải nén (`app.js` 1,49 MB). 4 long task, tổng 414 ms. 5.519 nút DOM. 8 file font (≈376 KB). API `/today` 1,1s. (agent đo) | — |
| D-1 | Chưa có bộ quy chuẩn giao diện chung. Sau 5 ngày, số `!important` tăng từ 181 lên 213. | 328 mã hex + 407 `rgba` riêng biệt. 65 cỡ chữ (có cả các bậc lẻ nửa px). 49 `z-index`. 60 bo góc. Khoảng 25 breakpoint. (agent đo) | — |

## 4. Trạng thái các điểm của ngày 24/10

| Điểm | 29/10 |
|---|---|
| P0 gate | **Còn trên prod.** Đã có bản sửa ở `fix/toi-uu-dot-1`, chưa merge |
| U1 quá tải tín hiệu | Còn: 184 việc (24/10: 179), chuông 99+ |
| U2 bốn chỗ thông báo | Còn. Hộp việc vẫn bằng 0 |
| U3 Hôm nay lặp KPI, không theo vai trò | Còn. Leader vẫn thấy màn điều phối |
| U4 tiêu đề sai tab, điều hướng 2 tầng | Một phần: tiêu đề trên đầu trang đã đổi thành "Dự án", điều hướng vẫn 2 tầng |
| U5 điện thoại | Nặng hơn: phần đầu trang chiếm 54% (24/10: khoảng 45%), nhóm cuối bị khuất |
| U6 thẻ người dùng | Còn, thêm lỗi cắt chữ |
| U7 CSS | Nặng hơn: `!important` từ 181 lên 213 |
| U8 lỗi 404 ảnh đại diện | Không tái hiện ở các màn đã đo |

## 5. Phương án tối ưu

Nguyên tắc:

- Theo hành trình của từng vai trò.
- Làm theo từng màn, không viết lại toàn bộ.
- Không đụng các file đang được phiên khác sửa khi phiên đó chưa merge (`chore/lam-gon-code` sửa `app.js` và `index.html`; `fix/toi-uu-dot-1` sửa `server.js`).

Mỗi đợt có chỉ tiêu đo lại được bằng cùng bộ script UAT.

### Đợt 0: mở gate (ưu tiên tuyệt đối, khoảng 0,5 ngày)

- **Việc:**
  - Review rồi merge và deploy `fix/toi-uu-dot-1`, đúng quyết định 24/10.
  - Thêm ở phía frontend: dự án chưa thiết lập không chặn ai. Chỉ hiện dải nhắc "Chưa lập kế hoạch" cho PM.
- **File:**
  - `project-service/src/server.js:17987`
  - `web-admin/src/app.js:4050-4056`
  - `desktop-layout.css:89-93`
- **Chỉ tiêu:**
  - 13/13 dự án đang chạy mở được tab.
  - Leader `linhntt` mở được form chấm công FTC2026.
  - Không còn 403 `PROJECT_SETUP_REQUIRED` khi đọc dữ liệu.
- **Sau đó:** chạy **UAT vòng 2** cho các form chưa đo được: chấm công ngày, đề nghị chi phí, công tác phí, duyệt hàng loạt, cập nhật sản lượng WBS.

### Đợt 1: trang Hôm nay theo vai trò (khoảng 3 ngày; khớp gói F1 "Bảng điều hành và cảnh báo sớm")

| Vai trò | Màn đầu tiên | Chỉ tiêu |
|---|---|---|
| Leader | "Chấm công hôm nay" của dự án mặc định: danh sách nhân sự kèm nút chính "Chấm công". Bên dưới là việc của tôi | Tới form chấm công ≤ 1 lần chạm, nút chính nằm trong màn đầu (y < 844) |
| PM | "Chờ tôi duyệt" (chấm công, chi phí, sản lượng) có chọn nhiều dòng để duyệt hàng loạt, sau đó là dự án của tôi theo đèn | Mở hàng đợi duyệt ≤ 1 lần nhấp |
| BLĐ | Bảng danh mục dự án theo đèn (đèn tổng = đèn xấu nhất) đặt **trên cùng**, tiếp theo là "Cần BLĐ duyệt". Biểu đồ chuyển xuống dưới hoặc sang tab Phân tích | Dự án đỏ nằm trong màn đầu (y < 900) |
| Support | Chỉ hiện những công cụ có quyền dùng, bỏ gợi ý "Tạo dự án" | 0 nút dẫn tới thông báo lỗi |

Việc đi kèm:

- **Gộp thông báo:** chỉ giữ một hộp "Việc & duyệt" và chuông. Bỏ "Tập trung điều hành" và phần trùng trong Hộp việc.
- **Chuông chỉ đếm việc của tôi** (Gấp và Chờ duyệt). Cảnh báo dữ liệu gom theo dự án.
- **Một nguồn đếm duy nhất** cho Hôm nay, Hộp việc và chuông (sửa H4). Mỗi loại KPI chỉ hiện một lần.
- **File liên quan:** khối `#summaryView` (`index.html:322-331`), control room `app.js:9192`, `operations-cockpit.js`.

### Đợt 2: điều hướng, chi tiết dự án, điện thoại, form (khoảng 3 ngày)

- **Cây điều hướng cấp 1:** còn 5 mục theo nhiệm vụ: **Hôm nay · Dự án · Việc & duyệt · Tài liệu · Quản trị** (gộp Cấu hình hệ thống, Biểu mẫu, Tài khoản).
- **Chi tiết dự án:**
  - Gom còn 3 nhóm: **Tổng quan · Thực hiện · Nguồn lực & chi phí**. Đổi mục "Điều hành" trùng tên thành "Tổng quan".
  - Gỡ bộ 8 tab cũ khỏi DOM.
  - Tiêu đề theo đúng tab đang mở.
- **Một số tiến độ:** sản lượng theo trọng số WBS (đã chốt 24/10). Các số khác chỉ nằm trong phần "Chi tiết". Chip tiến độ ở đầu trang làm mới theo từng dự án.
- **Điện thoại:**
  - Phần đầu dự án thu gọn khi cuộn, tối đa 25% màn hình.
  - Thanh nhóm cuộn ngang có dấu hiệu còn mục, hoặc dùng select.
  - Nút "+ Chấm công ngày" cố định ở đáy màn hình.
- **Form:** lỗi hiện ngay tại trường, kèm `aria-invalid`, tự cuộn tới trường lỗi đầu tiên. Dấu `*` cho trường bắt buộc. `inputmode="decimal"` cho ô số. Form "Giao việc" tách 2 bước (Nội dung → Nguồn & đính kèm).
- **Thẻ người dùng:** chỉ hiện một nhãn vai trò hệ thống, không cắt chữ. Huy hiệu chuyển vào trang hồ sơ. Thống nhất từ điển nhãn vai trò dùng chung cho cả trang Admin.
- **Khả năng tiếp cận:** thêm `role="tablist"/"tab"`, `aria-selected`, `aria-controls` cho tab dự án, chuyển tab bằng phím mũi tên. Thông báo 403 ghi đúng là thiếu quyền.
- **Chỉ tiêu:**
  - Trên điện thoại, nội dung dự án bắt đầu ở y ≤ 300.
  - Mọi form khi lưu trống đều hiện lỗi.
  - 0 tab thiếu `role`.

### Đợt 3: bộ quy chuẩn giao diện chung (design token), làm dần theo màn

- **Token tối thiểu:**

  | Loại | Giá trị |
  |---|---|
  | Màu | 12 màu theo ngữ nghĩa (`--bg`, `--panel`, `--ink`, `--ink-2`, `--muted`, `--line`, `--primary`, `--primary-ink`, `--success`, `--warn`, `--danger`, `--focus`) |
  | Cỡ chữ | 7 bậc: 11, 12, 13, 14, 16, 20, 28 |
  | Khoảng cách | 4, 8, 12, 16, 24, 32 |
  | Bo góc | 3 bậc: 6, 10, 999 |
  | z-index | 5 bậc |
  | Breakpoint | 3 mốc: 640, 932, 1280 |

- **Làm nhanh:** đổi `#0891b2` → `#0e7490` (5,36:1) và `#64748b` → `#475569` (7,12:1) cho chữ phụ. Tăng cỡ chữ nhỏ nhất lên 11px.
- **Áp token theo thứ tự màn:** Hôm nay → Danh sách dự án → Chi tiết dự án → Hộp việc → Quản trị. Màn nào đã chuyển thì ngừng thêm `!important`. CI cảnh báo khi số mã màu hoặc `!important` tăng lên.
- **Hiệu năng (ưu tiên thấp):**
  - Chỉ nạp mã của các route phụ khi cần (`plan-*`, `work-items`).
  - Font: chỉ giữ 3 độ đậm, dùng `unicode-range`.
  - `logo.png` 76 KB đổi sang SVG hoặc WebP.
  - Thời điểm làm: sau khi `chore/lam-gon-code` đã merge.
- **Chỉ tiêu cuối Đợt 3:** < 120 mã màu, ≤ 7 cỡ chữ, ≤ 5 `z-index`, số `!important` giảm dần sau mỗi màn.

## 6. Cần người dùng chốt

1. **Đợt 0:** duyệt review và merge `fix/toi-uu-dot-1`, sau đó deploy (người dùng chạy `deploy-git.sh`).
2. **Màn đầu tiên theo vai trò (Đợt 1):** Leader vào thẳng "Chấm công hôm nay", PM vào "Chờ tôi duyệt", BLĐ vào bảng danh mục theo đèn. Đồng ý không?
3. **Gộp thông báo:** bỏ "Tập trung điều hành" và gộp Hộp việc vào "Việc & duyệt". Đồng ý không?
4. **Điều hướng:** 5 mục cấp 1, và gom chi tiết dự án còn 3 nhóm. Đồng ý không?
5. **Thứ tự làm:** Đợt 1 làm cùng gói F1 hay làm trước F1?

## 7. Chưa kiểm tra

- Các form chấm công ngày, đề nghị chi phí, công tác phí; duyệt hàng loạt; cập nhật sản lượng WBS. Tất cả nằm sau gate, sẽ đo ở UAT vòng 2.
- Máy tính bảng, zoom 200–400%, trình đọc màn hình thật, chế độ giảm chuyển động, mạng có độ trễ (LCP/INP).
- Các tab Thiết bị, Nhật ký, Sổ tay; xuất Excel/CSV.
- Biểu mẫu báo cáo: trong DB hiện có 0 mẫu nên chưa đánh giá được.
- Các số "(agent đo)" chưa được Architect đo lại từng con số. Nếu dùng để ra quyết định, cần đo lại trong UAT vòng 2.

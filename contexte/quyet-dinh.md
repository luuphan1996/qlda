# Nhật ký quyết định

## 2026-12-11: Claude tự gọi Codex bằng `codex exec`
- **Người quyết:** người dùng: "Cho tự gọi", sau khi Codex CLI 0.175.0 được cài vào `~/.local/bin` (đã đăng nhập ChatGPT).
- **Nội dung:** ở bước 4, Claude chạy `codex exec -C <worktree> -s workspace-write` với phiếu giao việc, thay cho việc người dùng chuyển phiếu bằng tay. Codex không có mạng, chỉ ghi trong worktree; không dùng chế độ bỏ sandbox. Sandbox để `.git` chỉ đọc nên Codex không commit; Claude commit thay (có quét secret) rồi mới kiểm duyệt. Codex cần hỏi thì ghi vào phiếu và dừng. Đã thử thật: Codex đọc đúng AGENTS.md, bị chặn mạng, không ghi được git. Stack thử do Claude chạy ở bước kiểm duyệt.
- **Giữ nguyên:** người dùng duyệt phương án (bước 2) và cho phép push/PR, merge, deploy (bước 6). Thay cho phần "người dùng chuyển phiếu bằng tay" trong quyết định cùng ngày bên dưới.

## 2026-12-11: Phân vai Claude phân tích – Codex thực hiện – Claude kiểm duyệt
- **Người quyết:** người dùng: "Trước mắt setup tại đây claude phân tích ra quyết định codex thực hiện claude kiểm duyệt", rồi "Duyệt, làm đi" sau khi xem phương án.
- **Nội dung:** mặc định mọi thay đổi mã: Claude phân tích và trình phương án → người dùng duyệt → Claude tạo worktree + phiếu `contexte/giao-viec/<tên>.md` → Codex thực hiện đúng phiếu, commit vào branch → Claude kiểm duyệt (agent `kiem-duyet-codex` + stack thử) → người dùng cho phép push/PR, merge, deploy. Codex không tự quyết phạm vi/nghiệp vụ, không sửa cây prod, không push/merge/deploy. Việc nhỏ hoặc khi người dùng bảo, Claude vẫn được tự làm.
- **Lý do:** tách người quyết, người làm và người kiểm; Codex trước đây sửa thẳng cây prod (xem `trien-khai-prod.md`). Thay cho ghi chú "Codex cũng sửa trên cây này".
- **Giới hạn:** máy chưa có lệnh `codex`, nên người dùng chuyển phiếu cho Codex bằng tay (thay bởi quyết định "Claude tự gọi Codex bằng `codex exec`" cùng ngày). Hook `bao-ve.py` không chặn Codex; ràng buộc với Codex chỉ dựa trên `AGENTS.md` và bước kiểm duyệt.

## 2026-11-22: Thực hiện Đợt 1–3 theo rà soát tổng thể
- Người dùng: “Thực hiện ngay các đợt 1-2-3”, sau đó “làm tiếp”. Architect hiểu là phạm vi đã nêu trong báo cáo rà soát; các điểm đổi quy định nghiệp vụ (chỉ tính công đã duyệt, chặn tự duyệt Admin/BLĐ, mật khẩu) chưa làm, chờ chốt.
- Hồ sơ chi phí đã duyệt cuối: PM không sửa/xóa, Admin dự án/BLĐ vẫn được (có lý do). Ngưỡng chống dò đăng nhập theo IP để cao vì văn phòng dùng chung IP.
- “Chưa lập kế hoạch” hiện thực QĐ 24/10, dùng lại key `planned` để giữ style/bộ đếm.

## 2026-11-16: Tạm ngưng dùng NAS cho vận hành
- **Nội dung:** NAS `192.168.1.21` mất kết nối. Người dùng chốt: tạm thời không dùng NAS; NAS chỉ dùng làm đích backup khi kết nối lại.
  - project-service chỉ đọc file đính kèm trong `FILE_STORAGE_ROOT` (hiện `/home/fsi/QLDA-local-data`), không stat/đọc đường dẫn NAS. File chỉ có trên NAS báo rõ "đang lưu ở NAS cũ", không làm treo server.
  - File cũ chỉ có trên NAS cần chép về `FILE_STORAGE_ROOT/uploads/<cùng đường dẫn tương đối>` mới xem được; không sửa `storage_path` trong DB.
- **Mã:** `services/project-service/src/server.js` (`resolveAttachmentStoragePath`, `sendAttachment`, xuất ZIP thanh toán).

## 2026-11-05: Dự án FTHUDN2026 cho nhập OT ca tối không cần đủ 8h thường
- Người dùng xác nhận: chỉ dự án mã `FTHUDN2026` (Thành Uỷ Đồng Nai, không phải `FTUDN`), bỏ chốt “OT chỉ tính từ giờ thứ 9 sau đủ 8h thường”; giữ giới hạn 12h/ngày; giờ ca tối tính theo hệ số OT (`CC.OT`/`NS.OT`).
- Chốt chỉ nằm ở bước xem trước trên giao diện; backend/lương không đổi. So theo mã dự án, không theo tên. Không sửa công đã duyệt.

## 2026-11-04: Duyệt vá luồng Chi phí cũ trước khi deploy thêm nhanh ngày
- Người dùng trả lời “duyệt” cho ba điểm: mở/xem không tự ghi cache lên backend; chỉ làm mới lương nháp khi cấu hình thực sự đổi; lưu chi phí giữ người/ngày tạo, chỉ xóa dòng bị bỏ.
- Không đổi công thức tiền, quyền, quy trình duyệt, schema hoặc dependency. Luồng cấu hình/lương nháp phải rollback cùng transaction nếu lưu chi phí lỗi.
- Kiểm trên DB thử hiện hữu; ghi dùng fixture và dọn, không kiểm ghi production. PR #29 đã merge main10829e2, production vẫn8d39bae; bản vá cần PR riêng, không tự merge hoặc gia hạn chốt production.

## Thêm nhanh công tác phí từ chấm công — duyệt xuất bản
- Người dùng duyệt chọn nhanh ngày có check-in đúng người/dự án, chọn mức và xác nhận trước khi thêm; không mặc định chấm công là được hưởng công tác phí, không tự lưu/gửi duyệt, giữ nhập tay.
- Sau test40280 người dùng nói “ổn rồi push nhé”: được push/mở PR, không được merge/deploy. Giữ PR nháp vì đối soát fingerprint sau cleanup còn thất bại; không dùng việc chấp nhận UI để kết luận toàn bộ kiểm thử đạt.

## 2026-11-04: Cho sửa công tác phí bị từ chối
- Người dùng chốt: người lập, PM, Admin dự án/BLĐ được sửa phiếu bị từ chối (PM hoặc Admin từ chối); sửa xong gửi lại từ bước PM.
- Nội dung đổi nên dấu duyệt cũ bị xóa phía server; phiếu đã sửa luôn qua PM trước Admin, kể cả khi người gửi là PM/Admin — tránh sửa rồi tự duyệt thẳng bước cuối. Phiếu đã duyệt vẫn bất biến. Chỉ áp cho công tác phí, không đổi đề nghị thanh toán.

## 2026-11-04: Loại 6 tài khoản khỏi file xuất chấm công
- Dữ liệu HCNS ghi phòng "Triển khai Dự án Số hóa" cho tài khoản test/CTV/tài khoản phụ. Theo yêu cầu người dùng, loại theo mã NV (không theo tên) ở bước xuất; không xóa dữ liệu đã lưu, không sửa dữ liệu HCNS.
- Người dùng báo 24–26/10 bị ghi chấm công vào “Số hóa Tòa Án Đồng Nai” dù không chấm: thực tế là dòng ABSENT không giờ vào nhưng API gắn dự án. Chốt phương án (a): file xuất chỉ gồm lượt có giờ vào thật; dòng vắng/nghỉ phép vẫn lưu trong DB.

## 2026-11-04: Lưu chấm công vào DB hằng ngày thay vì xuất trực tiếp từ API
- Production báo 524 khi xuất (API chấm công ngoài chậm, Cloudflare cắt ~100 giây). Người dùng: lưu mỗi ngày, cuối tháng chỉ xuất.
- Chốt: lưu toàn bộ nhân sự API trả về (xuất vẫn lọc TKDA), không lưu email/phone; đồng bộ 12:00 + 23:30, nạp bù từ 01/10/2026 (env `CHECKIN_SYNC_BACKFILL_FROM`).
- Ngày lỗi hoặc API trả 0 dòng thì giữ dữ liệu cũ, đánh dấu để đồng bộ lại; không tự xóa dữ liệu theo phản hồi bất thường.

## 2026-11-04: Xuất Excel chấm công TKDA cho Admin dự án/BLĐ
- Người dùng yêu cầu xuất Excel 7 cột (Ngày, Họ tên, Dự án chấm, địa điểm in/out, giờ in/out), chỉ phòng triển khai dự án. Người dùng chốt: 1a (hai cột địa điểm cùng `resolvedAddress` vì API chỉ có một địa chỉ), phòng = TKDA / “Triển khai Dự án Số hóa”, quyền = Admin dự án + BLĐ (không Admin hệ thống).
- Giờ/địa điểm in-out không có trong DB nên đọc trực tiếp API chấm công ngoài lúc xuất; không lưu dữ liệu cá nhân, không migration. Tối đa 31 ngày mỗi lần; upstream lỗi trả lỗi, không trả file rỗng giả.
- Người dùng yêu cầu push sau khi nghiệm thu 40280; merge và triển khai production là các bước riêng.

## 2026-11-02: Gỡ UI Sản lượng và làm gọn Cấu hình, chỉ40280
- Người dùng chỉ rõ gỡ khối Checklist sức khỏe/khuyến nghị, Thiếu dữ liệu gì và nút khóa Cấu hình, triển khai port thử40280; không phải duyệt production hoặc xóa dữ liệu.
- Giữ sổ/API sản lượng do tiến độ WBS, S-curve và báo cáo phụ thuộc; gỡ tab/panel và điều hướng liên quan về Công việc, giữ Nạp tiến độ theo quyền cũ. Không DROP bảng/cột hoặc đổi công thức.
- Nút khóa là khóa Leader lưu DB: bỏ nút Cấu hình không đồng nghĩa tự mở khóa Leader hay loại guard backend. Giữ dữ liệu health/checklist phục vụ Tổng quan, chỉ bỏ hai khối UI Cấu hình.
- Giữ DB thử hiện có, chụp fingerprint/code trước thay đổi. Không push/merge/deploy production khi chưa có yêu cầu riêng.

## 2026-11-02: Duyệt chứng từ thanh toán tùy chọn và push
- Người dùng yêu cầu “Phần thanh toán không cần ràng buộc phần file đính kèm nữa nhé”, duyệt phương án bằng “Duyệt”, sau đó “push cho tôi nhé”.
- Không file/file mất vật lý không chặn gửi/PM/duyệt cuối; vẫn giữ bảo vệ dự án/UUID/metadata, dòng chi tiết/quyền/trạng thái và kiểm tra dự toán/ngân sách. Giữ upload/xem/tham chiếu cũ, không giả lifecycle để làm health xanh; không mở rộng sang công tác phí.
- Cho phép push nhánh sau kiểm chứng, không tự merge/deploy. Base/production hiện tại `ea8c432`; biên bản kiểm thử và ledger tại `contexte/thanh-toan-file-tuy-chon.md`.

## 2026-11-01: Cho phép push và mở Pull Request đợt ổn định UX
- Người dùng: “tiến hành Pull nhé”, sau báo cáo nghiệm thu349 checks trên40280. Cho phép xuất bản bản sửa và mở PR, không tự merge/deploy.
- Tạo nhánh riêng `fix/on-dinh-ux-tai-khoan` từ bản đã nghiệm thu, rebase lên `origin/main` sau merge PR21. Đã đối chiếu source web-admin không đổi so với snapshot nghiệm thu `4d05610`; PR chỉ chứa delta UX/tài liệu, không lặp lại mã backend/migration của PR21.
- Production vẫn cần chốt riêng rollout PR21/migration025/chuyển nhóm tài khoản; không coi delta UI của PR này là bằng chứng có thể bỏ các bước đó khi deploy từ production hiện tại.

## 2026-11-01: Duyệt sửa nháy UX/UI trên bản thử
- Người dùng: “Sửa ngay cho tôi nhé”, duyệt phạm vi theme/khởi tạo đúng màn, chuyển cảnh một lần, trạng thái tải thật, restore tab và cập nhật checkbox cục bộ đã trình.
- Làm trên `tach-admin`, stack40280/DB37632, giữ classic, công thức và quyền/backend. Không hide-body/timeout để che lỗi; loading chỉ trong vòng đời thực, dữ liệu bảng/ma trận đầy đủ trong vùng cuộn ổn định.
- Chưa cho phép push hoặc deploy đợt sửa UX; merge PR21 trước đó không thay xác nhận migration025/chuyển tài khoản production đang chờ. Nghiệm thu bằng browser/network chậm và hồi quy quyền; review tĩnh hoặc 0JS error không đủ.

## 2026-11-01: Quyền bổ sung từng user và sửa hai blocker
- Người dùng chốt BLĐ và chị Hạnh đều được bổ nhiệm vai nghiệp vụ và cần custom ngoài quyền role; duyệt phạm vi trước ba nhóm Thanh toán/Công tác phí/Chấm công. Sau review, yêu cầu “Sửa nhé” lỗi modal và grant cũ khi đổi role IAM.
- Additive theo từng dự án, không thu quyền mặc định; không cấp quyền kỹ thuật/BLĐ qua tab nghiệp vụ, không tự cấp. Đổi vai trong tab nghiệp vụ giữ grant được xác nhận; đổi qua IAM thu hồi hết, tăng version và audit cùng transaction.
- Chỉ bản thử 40280/DB37632, migration thêm bảng không thay đổi người dùng cũ. Chưa duyệt push/PR/deploy. Chi tiết `contexte/quyen-nghiep-vu-theo-user.md`.

## 2026-11-01: Duyệt tách hai nhóm Admin trên bản thử
- Người dùng xác nhận Admin dự án là chị Nguyễn Thị Hồng Hạnh, Admin còn lại là kỹ thuật, sau đó “Duyệt nhé” phạm vi tách quyền.
- Thêm `system-admin` cho kỹ thuật; `project-admin` giữ nghiệp vụ, thu quyền quản trị tài khoản và backup/restore. BLĐ/PM/Leader giữ quyền nghiệp vụ; BLĐ giữ backup, không restore.
- Chỉ bản thử 40280 và DB 37632. Đã đối chiếu UUID/username trong bản sao: `admin` chuyển kỹ thuật, `hanhnth` giữ nghiệp vụ. Không tự chuyển người dùng production, không gán theo tên; push/PR/deploy cần duyệt riêng. Chi tiết `contexte/tach-nhom-admin.md`.

## 2026-11-01: Duyệt bố cục Kế hoạch gọn, làm trên phiên gon-tab-ke-hoach
- **Người quyết:** người dùng: “Duyệt” phác thảo `qlda-uat-ui/plan-compact/proposal-1280.png`, sau đó “làm trên gon-tab-ke-hoach” khi phát hiện phiên song song cùng việc.
- **Phạm vi:** chỉ trình bày phần đầu tab Kế hoạch ở giao diện mới; giữ quyền, trạng thái, xác nhận xóa, WBS/Gantt, classic. Không phải duyệt push/PR/production.

## 2026-11-01: Cho phép push và mở PR nhánh giao-dien-huong-dan
- **Người quyết:** người dùng yêu cầu “Push vaf mowr PR nhes”.
- **Phạm vi:** push `feature/giao-dien-huong-dan` và mở PR vào `main`, gồm toàn bộ lời chào/hướng dẫn, thiết kế Hôm nay, thanh tiến độ và Utility Dock đã kiểm trên40080; lưu tài liệu review trước khi push.
- **Giới hạn:** không tự merge hoặc triển khai production; người dùng review/merge và tự chạy quy trình deploy. Nguồn kiểm thử Utility Dock4835c75, review độc lập không có material; không đổi mã nguồn trong bước xuất bản.

## 2026-11-01: Duyệt Utility Dock cho cụm giờ/ngày, theme và tài khoản trên40080
- **Người quyết:** người dùng: “Duyệt” sau mẫu `header-utility/proposal-680.png` với giao diện sáng/tối.
- **Phạm vi:** tạo điểm nhấn cho đúng cụm header được khoanh trong ảnh; tách giờ/ngày, frame theme, avatar vuông bo và tên tài khoản trong khung. Chỉ giao diện mới. Đồng hồ tiếp tục dữ liệu local thật; giữ theme/tài khoản/ảnh và menu hiện có, không suy vai trò hay tạo trạng thái online.
- **Giới hạn:** không đổi menu chính/rail, Today charts/progress, công thức/quyền/dữ liệu hoặc chức năng đang pause. Cho phép sửa phần utility shell/CSS và cache assets, không phải duyệt push/PR/production.
- **Bằng chứng:** phác thảo và nghiệm thu bản thật ở `/home/fsi/.hermes/cache/scratch/qlda-uat-ui/header-utility/`.

## 2026-11-01: Duyệt áp dụng thiết kế editorial cho Hôm nay trên 40080
- **Người quyết:** người dùng: “duyệt áp dụng lên 40080”, sau khi xem phác thảo desktop/mobile “Bản tin cá nhân + sổ dự án” được dựng bằng các skill đã cài.
- **Phạm vi:** thay trình bày Hôm nay của giao diện mới, giữ menu/shell hiện tại, model/công thức/phân quyền/dữ liệu, phân trang và tính năng đang tạm ngưng. Chưa đồng nghĩa chốt production, push hoặc mở PR.
- **Căn cứ:** hợp đồng `contexte/hom-nay-design.md`; ảnh phác thảo và bằng chứng bản thực trong scratch `qlda-uat-ui/today-redesign/`.

## 2026-11-01: Tiếp tục tinh gọn Hôm nay trên bản thử 40080, chưa chốt production
- **Người quyết:** người dùng: “Chỉnh lại trên bản 40080 trước khi tôi chốt nhé”, sau phương án giữ lời chào, gộp danh sách dự án và hướng dẫn, thu gọn biểu đồ.
- **Phạm vi:** giao diện mới trên worktree `giao-dien-huong-dan`; không đổi công thức, quyền, dữ liệu nghiệp vụ hoặc trạng thái tạm ngưng thông báo/giao việc. Classic giữ nguyên.
- **Trạng thái:** cho phép triển khai để xem thử, không phải duyệt push, PR hay production. Chờ phản hồi trước bước đóng gói/đưa lên GitHub.

## 2026-10-29: Lưu cục bộ tạm khi chủ động tắt NAS
- **Người quyết:** người dùng yêu cầu lưu ở máy hiện tại, xác nhận “rồi nhé” sau phương án và tạo chốt cho phép production.
- **Phạm vi:** cấu hình vận hành ngoài mã ứng dụng, kho `/home/fsi/QLDA-local-data`, backup local 21:00; giữ nguyên DB `.native/pgdata` và dữ liệu NAS. Không sửa .env.server.
- **Trở lại NAS:** không tự chuyển; sao chép và đối chiếu tệp, giữ log sự kiện riêng, backup NAS và xác minh trước khi hoàn nguyên. Hướng dẫn: `/home/fsi/QLDA-local-data/operations/HUONG-DAN.md`.

Quyết định mới thêm lên đầu. Ghi ngày, ai quyết, nội dung, lý do. Quyết định bị thay thế thì không xóa mà ghi "Thay bởi …".

---

## 2026-10-24: Rà soát tổng thể, vòng 1 (gate thiết lập, quá hạn giả, dự án hoàn thành, nguồn tiến độ)
- **Người quyết:** người dùng (trả lời 4 câu hỏi sau rà soát)
- **Nội dung:**
  - Gate "Thiết lập dự án bắt buộc" (`project-startup.js`): **tắt tạm thời** để vận hành lại ngay. Sau đó thiết kế lại luồng thiết lập.
  - Dự án có ngày giữ chỗ (ngày bắt đầu = ngày kết thúc) hoặc chưa có PM: chuyển sang trạng thái hiển thị **"Chưa lập kế hoạch"**, không tính quá hạn, đưa vào nhóm riêng "Cần PM nhận và đặt ngày".
  - Dự án hoàn thành: **giữ như hiện tại**, vẫn cho nhập công. Chỉ ẩn các việc chờ của dự án hoàn thành khỏi màn BLĐ.
  - Tiến độ chính thức: **sản lượng theo trọng số WBS**, hiển thị một số duy nhất. Các số khác chỉ nằm trong phần chi tiết.
- **Báo cáo:** `livrables/bao-cao/ra-soat-tong-the-giao-dien-logic-2026-10-24.md`
- **Lý do:** từ 23/10 14:08, gate chặn chấm công và chi phí ở 10/12 dự án đang chạy. Cảnh báo giả và việc có nhiều số tiến độ làm BLĐ hiểu sai tình hình.

## 2026-10-24: Chương trình chức năng mới, gói 1 là Bảng điều hành và cảnh báo sớm
- **Người quyết:** người dùng (hỏi đáp 4 vòng)
- **Nội dung:**
  - Làm cả 4 nhóm (điều hành, giảm thao tác, kế hoạch so với thực tế, chi phí). Gói đầu là bảng điều hành và cảnh báo sớm.
  - Backend dùng chung, giao diện làm trên QLDA trước. Quy trình: BRD → duyệt → code từng gói.
  - Đèn tổng lấy đèn xấu nhất. Chi phí so với dự toán. BLĐ/Admin thấy tất cả, PM thấy dự án mình.
  - Dự án quá hạn mà vẫn active thì đỏ. Chi phí thiết bị `pending` tính là chi phí thật.
  - Kênh gửi: trong hệ thống và Telegram (Zalo sau). Báo cáo tự sinh để giai đoạn sau.
- **Tài liệu:** `livrables/brd-phuong-an/brd-bang-dieu-hanh-canh-bao-som-2026-10-24.md`
- **Lý do:** BLĐ phải mở từng dự án mới biết tình hình; chưa có tín hiệu về chi phí và xu hướng.

## 2026-10-24: Thiết lập Git cục bộ và danh tính commit
- **Người quyết:** người dùng yêu cầu tiếp tục tầng 3, chọn tên luupro1996 và email GitHub riêng tư 11484832+luupro1996@users.noreply.github.com.
- **Cấu hình:** chỉ áp dụng cho repo QLDA; main, core.hooksPath=.githooks, pull.ff=only, fetch.prune=true, push.default=simple.
- **Công cụ:** Git và gh cài trong ~/.local/ cho fsi vì sudo cần mật khẩu. Không thay gói hệ thống.
- **Bảo mật:** quét staged trước commit; xác thực CLI riêng với kết nối ứng dụng. Chưa được phép coi GitHub Private hay branch protection là hoàn tất khi chưa kiểm tra remote.

## 2026-10-24: Chốt năm câu hỏi thiết lập Harness
- **Người quyết:** người dùng, trả lời trực tiếp trong phiên thiết lập.
- **Đối tượng:** QLDA nội bộ cho Ban giám đốc, PM, Leader và nhân viên; chỉ người dùng dùng Claude Code.
- **Đầu ra:** mã nguồn, kiểm thử, tài liệu, báo cáo đánh giá và hỗ trợ vận hành.
- **Cách làm:** tự kiểm tra, lập kế hoạch ngắn; dùng agent và worktree khi phù hợp; hỏi trước triển khai production.
- **Quy tắc:** phải được duyệt trước mọi thay đổi mã nguồn, kể cả stack thử/worktree; bảo vệ secrets và dữ liệu; phân quyền/lương theo dự án; bảng lương giữ nháp; báo cáo kiểm chứng trung thực; hỏi trước xóa dữ liệu và push GitHub.
- **Ưu tiên:** thay thế phần quy trình cũ cho phép sửa mã trên staging rồi mới xin duyệt triển khai. Chi tiết tại `.claude/rules/phe-duyet-va-phoi-hop.md`.

## 2026-10-24: Git, GitHub Private, phiên song song
- **Người quyết:** người dùng yêu cầu; Claude thiết kế.
- **Nội dung:**
  - Thư mục `/home/fsi/QLDA` là repo, luôn ở `main`, và chỉ cập nhật bằng `scripts/deploy-git.sh` sau khi PR đã merge.
  - Mỗi phiên Claude làm trong một worktree `.claude/worktrees/<tên>`, có branch riêng và phạm vi riêng trong `.phien`; hook chặn sửa ngoài phạm vi.
  - Secret được quét ba lớp: pre-commit, pre-push và CI. Bộ quét so khớp cả giá trị secret thật trên máy.
  - Các thao tác git/GitHub khó hoàn tác (force push, push main, merge PR, tạo repo hay đổi visibility, reset --hard…) đều phải có người dùng xác nhận.
- **Lý do:** prod phục vụ thẳng mã nguồn; nhiều phiên (Claude, Codex) cùng sửa dễ ghi đè lẫn nhau.

## 2026-10-24: Harness tầng 2 (rules, skills, agent, hook, SPEC, PLAN)
- **Người quyết:** người dùng yêu cầu; Claude chọn thành phần.
- **Nội dung:**
  - Hook `bao-ve.py` chặn ở cấp công cụ, kể cả khi bật bypass permissions. Ghi hay restart prod chỉ mở khi người dùng tự tạo `.claude/cho-phep-sua-prod` (2 giờ).
  - Thêm stack thử (`scripts/stack-thu.sh`), quy trình đóng gói có `deploy.sh` mẫu, agent rà soát gói.
- **Không thêm:**
  - `.mcp.json`: chưa có hệ thống ngoài nào cần nối. DB đọc bằng `psql` theo rule `co-so-du-lieu.md`. Một MCP Postgres sẽ phải lưu chuỗi kết nối có mật khẩu và tải package bên thứ ba.
  - `sources/`: tài liệu nguồn đặt trong `contexte/`.
  - `.env` riêng: hệ thống đã dùng `.env.server`, đổi tên sẽ làm hỏng `start-native.sh`.
- **Lý do:** chỉ thêm những gì có việc dùng thật; bảo vệ prod vì prod phục vụ thẳng mã nguồn.

## 2026-10-24: Lập cấu trúc dự án chuyên nghiệp
- **Người quyết:** người dùng
- **Nội dung:** thêm `CLAUDE.md`, `MAP.md`, `contexte/`, `livrables/`. Quy trình sửa prod bắt buộc là Staging → duyệt → deploy. Sản phẩm đầu ra gồm BRD/phương án, hướng dẫn sử dụng, gói triển khai và báo cáo định kỳ/UAT. Đối tượng gồm BLĐ/Phó bộ phận, PM/Leader và Dev/AI agent.
- **Lý do:** prod phục vụ thẳng mã nguồn, sửa nhầm là ảnh hưởng người dùng ngay.

## 2026-10-24: Hợp nhất về một folder `QLDA`
- **Người quyết:** người dùng
- **Nội dung:**
  - Đã đổi `QLDA_TKDA` thành `QLDA` và bỏ symlink.
  - Đã xóa `QLDA_DEV_WBS`, `QLDA_WORKSPACE_PILOT` (kèm `_DATA`), `QLDA_NAS`.
  - Đã xóa toàn bộ mã test, smoke và UAT, cùng các tài liệu cũ.
  - NAS vẫn giữ tên `/mnt/nas/QLDA_TKDA`, vì đổi tên phải sửa đường dẫn của 176 file đính kèm trong DB.
- **Lưu trữ trước khi xóa:** `/mnt/nas/QLDA_TKDA/archive-truoc-hop-nhat-20261024/qlda-folders-code-docs.tar.gz`.

## 2026-10-24: Bỏ gói "Kế hoạch sinh công việc" (wbs-from-plan-20261023)
- **Người quyết:** người dùng
- **Nội dung:** giữ bản trên prod của Codex (`plan-phase-wizard.js`, `plan-task-create.js`). Gói chưa từng deploy, chỉ còn trong bản lưu trữ trên NAS.

## 2026-10-24: Mục tiêu song song
- **Người quyết:** người dùng
- **Nội dung:** vừa vận hành và cải tiến prod, vừa chuẩn bị chuyển sang Workspace (mã nguồn ở `workspace/`).

## 2026-10-23: Lập kế hoạch dự án (BA vòng 1)
- **Người quyết:** người dùng (trả lời K1–K6, chi tiết trong `docs/phuong-an-lap-ke-hoach-du-an-so-hoa-2026-10-14.md`)
- **Nội dung:**
  - PM/Leader lập kế hoạch, Phó bộ phận duyệt.
  - Mỗi dự án chỉ có một kế hoạch; khi đổi thì bản mới thay bản cũ.
  - Công cụ không bắt buộc (K5).
  - Khối lượng số hóa tính bằng trang A4 quy đổi, chỉnh lý tính bằng mét. Quy đổi 1 A0 = 8 A3 = 16 A4.
  - Lập kế hoạch là bước 1 của "Thiết lập dự án".

## 2026-10-14: Module "Lập kế hoạch" (`#/plan-builder`)
- **Nội dung:** đã deploy lên prod nhưng ẩn khỏi menu (`PLAN_BUILDER_IN_MENU = false` trong `app.js`). Admin, BLĐ và PM vẫn mở được qua URL.

## 2026-10-01: Hướng Workspace
- **Nội dung:**
  - Viết lại toàn bộ QLDA trên Workspace React, không nhúng iframe.
  - Thứ tự chuyển theo mức dùng thật: chi phí và duyệt → chấm công → nhân sự, thiết bị → WBS, kế hoạch → bảng chi phí, lương.
  - Bỏ chấm công QR offline, bỏ link tracklist công khai và bỏ Báo cáo nhanh.
- **Tài liệu:** `workspace/docs/phuong-an-thay-the-qlda-2026-10-01.md`

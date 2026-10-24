# Nhật ký quyết định

Quyết định mới thêm lên đầu. Ghi ngày, ai quyết, nội dung, lý do. Quyết định bị thay thế thì không xóa mà ghi "Thay bởi …".

---

## 2026-10-24: Xác nhận repository GitHub Private
- **Người quyết:** người dùng xác nhận dùng tài khoản CLI luuphan0806-bot và repository qlda.
- **Kết quả:** tạo https://github.com/luuphan0806-bot/qlda ở chế độ Private, kiểm tra visibility trước push; main theo dõi origin/main.
- **Kiểm chứng:** stage và lịch sử sạch theo bộ quét hiện có; worktree độc lập và hooks chặn commit/push main đã thử thành công; tạo phiên docs/git-setup bằng phien.sh thành công.
- **Giới hạn:** API bảo vệ nhánh trả HTTP 403 yêu cầu GitHub Pro. Giữ Private; không đổi visibility. Hooks chỉ bảo vệ máy có cài hooks và có thể bị bỏ qua, không thay thế bảo vệ phía GitHub.
- **Danh tính:** giữ tác giả commit luupro1996 và email noreply đã được chọn; tài khoản đẩy mã là luuphan0806-bot.
- **Production:** không restart, deploy hoặc thay đổi mã ứng dụng. Tài liệu kết quả được đưa lên branch riêng để review qua PR.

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

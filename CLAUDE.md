# QLDA — Hệ thống quản lý dự án số hóa TKDA

Đây là mã chạy của **production**. Gateway phục vụ thẳng `services/web-admin/src` (không cache), nên mọi thay đổi trong cây này **lên prod ngay lập tức**.

## Bắt đầu mỗi phiên

1. Đọc [MAP.md](MAP.md) để biết cái gì nằm ở đâu, trước khi tìm hay sửa file.
2. Đọc [PLAN.md](PLAN.md) để biết việc đang làm và việc đang chờ quyết định. Đọc [contexte/quyet-dinh.md](contexte/quyet-dinh.md): không làm ngược quyết định đã chốt mà chưa hỏi lại người dùng.
3. Cần biết hệ thống phải làm gì thì xem [SPEC.md](SPEC.md), rồi đến BRD trong `docs/`.

## Mục tiêu

Hai hướng chạy song song:
- **Vận hành và cải tiến prod**: ổn định, sửa lỗi UAT, hoàn thiện lập kế hoạch, chi phí, chấm công.
- **Chuẩn bị chuyển sang Workspace**: mã nguồn trong `workspace/`, chưa nối vào prod.

## Đối tượng

| Đối tượng | Cần gì |
|---|---|
| BLĐ / Phó bộ phận | Kết luận và việc cần duyệt đặt trước; không dùng thuật ngữ kỹ thuật |
| PM / Leader | Hướng dẫn từng bước theo tab giao diện thật |
| Dev / AI agent (Codex, Claude) | Đường dẫn, lệnh, cổng, cách hoàn tác |

## Phê duyệt trước khi sửa mã

Đọc và tuân thủ [.claude/rules/phe-duyet-va-phoi-hop.md](.claude/rules/phe-duyet-va-phoi-hop.md) trong mọi phiên. **Phải được người dùng duyệt kế hoạch/phạm vi trước mọi thay đổi mã nguồn, kể cả trong stack thử hoặc worktree.** Tự kiểm tra và lập kế hoạch ngắn trước; sau khi được duyệt thì thực hiện và kiểm chứng trong phạm vi đó. Duyệt sửa mã không thay thế duyệt triển khai production, xóa dữ liệu hoặc push GitHub.

**Phân vai mặc định (2026-12-11): Claude phân tích → người dùng quyết định → Claude giao phiếu → Codex thực hiện (Claude gọi `codex exec`) → Claude kiểm duyệt.** Phiếu giao việc: `contexte/giao-viec/<tên>.md` (mẫu `MAU.md`), nằm trong worktree của Codex. Luật cho Codex: [AGENTS.md](AGENTS.md). Chi tiết 6 bước ở rule phê duyệt, mục "Phân vai Claude – Codex".

## Quy tắc (chi tiết trong `.claude/rules/`)

| Rule | Nạp khi | Nội dung |
|---|---|---|
| `bao-mat.md` | luôn luôn | Vị trí secret, cách đọc env có che giá trị, chốt an toàn NAS |
| `trien-khai-prod.md` | sửa `services/`, `platforms/`, `scripts/`, `access/` | Staging → duyệt → deploy, Codex làm theo phiếu trong worktree, `?v=` |
| `co-so-du-lieu.md` | sửa `platforms/` hoặc backend | Prod chỉ SELECT, migration chỉ thêm, số tiếp theo là 025 |
| `tai-lieu.md` | sửa `*.md`, `livrables/`, `contexte/`, `docs/` | Tiếng Việt có dấu, viết theo đối tượng, đặt tên file |
| `git-worktree.md` | luôn luôn | Prod chỉ deploy từ main qua PR; mỗi phiên một worktree, branch, phạm vi (`.phien`) |

Tóm tắt các điều bắt buộc:
- Tiếng Việt có dấu.
- Không để file tạm hay file test trong repo.
- HCNS là nguồn chuẩn.
- Không đọc hay in secret.
- Không sửa thẳng prod.

## Công cụ

- **Phiên song song**: `scripts/phien.sh moi|ds|xong` tạo và quản lý worktree; mỗi phiên có `.phien` (nhiệm vụ, branch, phạm vi). Trong worktree mà chưa có `.phien` thì hỏi người dùng và tạo trước khi sửa.
- **Git / GitHub**:
  - Bộ quét `scripts/kiem-tra-secret.py` chạy ở pre-commit, pre-push và CI.
  - `scripts/deploy-git.sh` do người dùng chạy sau khi PR đã merge.
  - `scripts/prod-sang-branch.sh` đưa thay đổi sửa thẳng trên prod lên một branch.
  - Hướng dẫn cho người dùng: `livrables/huong-dan/git-github-worktree-2026-10-24.md`.
- **Skill `stack-thu`** (`scripts/stack-thu.sh`): dựng stack thử từ bản sao code và bản dump DB prod, chạy ở cổng 3xxxx.
- **Skill `dong-goi-trien-khai`**: đóng gói vào `livrables/trien-khai/<tên>-<yyyymmdd>/`, gồm `deploy.sh` (có kiểm tra lệch prod, sao lưu, tự hoàn tác) và `GHI-CHU.md`.
- **Agent `ra-soat-trien-khai`**: rà soát độc lập, chỉ đọc, mỗi gói trước khi báo người dùng duyệt.
- **Agent `kiem-duyet-codex`**: kiểm duyệt độc lập, chỉ đọc, phần việc Codex làm theo phiếu giao việc (phạm vi, điều cấm, tiêu chí nghiệm thu, logic, secret, migration); trả ĐẠT / SỬA LẠI.
- **Hook `.claude/hooks/bao-ve.py`**: chặn các thao tác sau:
  - đọc secret;
  - xoá chốt NAS hoặc dữ liệu Postgres;
  - `pkill -f`;
  - ghi vào phần live, restart prod, ghi SQL vào prod.

  Nhóm ghi / restart / SQL chỉ mở khi **người dùng** tự chạy `touch .claude/cho-phep-sua-prod`, hiệu lực 2 giờ.
- Skill báo cáo dùng chung (cấp người dùng): `lap-bao-cao-tien-do-dinh-ky`, `ra-soat-bao-cao-du-an`, `lap-ke-hoach-du-an`, `phan-tich-yeu-cau-trien-khai`.

## Sản phẩm đầu ra → `livrables/`

`brd-phuong-an/` · `huong-dan/` · `trien-khai/<tên>-<yyyymmdd>/` · `bao-cao/`. Thư mục con chỉ tạo khi có sản phẩm đầu tiên. Tên file theo dạng `kebab-case-yyyy-mm-dd.md`; dòng đầu ghi người đọc.

## Duy trì MAP, PLAN, contexte

- Thêm, xoá, đổi tên hay di chuyển thư mục hoặc file quan trọng thì **cập nhật [MAP.md](MAP.md) trong cùng lượt làm**.
- Bắt đầu hay hoàn thành một việc thì cập nhật trạng thái trong [PLAN.md](PLAN.md).
- Quyết định quan trọng thì **thêm lên đầu [contexte/quyet-dinh.md](contexte/quyet-dinh.md)**, ghi ngày, người quyết, lý do. Không xoá quyết định cũ; nếu bị thay thì ghi "Thay bởi …".
- Kiến thức nền dài (nghiệp vụ, định mức) thì đặt thành file riêng trong `contexte/` và thêm vào MAP.md.

# AGENTS.md: hướng dẫn cho Codex trong repo QLDA

Người đọc: Codex (và mọi AI agent thực hiện mã). Cập nhật: 2026-12-11.

QLDA là hệ thống quản lý dự án số hóa của phòng TKDA, đang chạy **production**. Thư mục `/home/fsi/QLDA` chính là mã đang chạy: gateway phục vụ thẳng `services/web-admin/src`, sửa một dòng ở đó là người dùng thấy ngay.

## Vai trò của bạn

Quy trình đã chốt ngày 2026-12-11:

| Bước | Ai | Việc |
|---|---|---|
| 1. Phân tích | Claude | Đọc mã, chẩn đoán, trình phương án |
| 2. Quyết định | Người dùng | Duyệt phạm vi; ghi vào `contexte/quyet-dinh.md` |
| 3. Giao việc | Claude | Tạo worktree và branch, viết phiếu `contexte/giao-viec/<tên>.md` |
| 4. **Thực hiện** | **Codex (bạn)** | Làm đúng phiếu, ghi báo cáo vào phiếu (Claude commit thay) |
| 5. Kiểm duyệt | Claude | Đối chiếu diff với phiếu; kết luận ĐẠT hoặc SỬA LẠI |
| 6. Xuất bản | Người dùng | Cho phép push và PR, merge, chạy deploy |

Bạn là **người thực hiện**. Bạn không quyết định phạm vi, nghiệp vụ hay cách hiểu yêu cầu. Gặp điều phiếu không nói rõ thì **dừng và hỏi**, không tự chọn.

## Trước khi sửa bất cứ gì

1. Chỉ làm khi có phiếu giao việc. Thường Claude gọi bạn bằng `codex exec` với lời nhắn *"Làm theo `contexte/giao-viec/<tên>.md`, vòng n"*; người dùng cũng có thể nói câu đó trực tiếp. Nếu được yêu cầu sửa mã mà không có phiếu, trả lời rằng cần Claude lập phiếu trước, trừ khi người dùng nói rõ là bỏ qua quy trình cho việc này.
2. Kiểm tra mình đang đứng đúng chỗ:
   ```bash
   pwd                        # phải là .../QLDA/.claude/worktrees/<tên> (ghi trong phiếu), KHÔNG phải /home/fsi/QLDA
   git branch --show-current  # phải trùng branch trong phiếu
   cat .phien                 # phạm vi phải khớp mục "Phạm vi" của phiếu
   ```
   Sai bất kỳ điểm nào thì dừng, báo người dùng.
3. Đọc hết phiếu, rồi đọc các file/dòng mà phiếu dẫn. Nếu thực tế mã khác với chẩn đoán trong phiếu (dòng đã đổi, hàm không tồn tại), dừng và ghi vào mục "Câu hỏi" của phiếu.

## Khi thực hiện

- **Chỉ sửa file khớp mục "Phạm vi"** của phiếu. Cần sửa thêm file nào khác, kể cả rất nhỏ, thì dừng và hỏi. Luôn được ghi vào chính phiếu giao việc.
- **Không sửa `PLAN.md`, `MAP.md`, `contexte/**`** (trừ phiếu của mình), kể cả khi quy tắc khác nói "luôn được sửa". Claude cập nhật các file này khi kiểm duyệt và xuất bản; điều cần ghi thì đưa vào báo cáo trong phiếu.
- Làm đúng các bước trong "Việc cần làm", không làm thêm (không refactor, đổi tên, format lại hay "tiện tay sửa" ngoài phiếu). Thấy lỗi khác thì ghi vào mục "Phát hiện thêm" trong báo cáo.
- Tôn trọng mọi điều trong mục "Không được làm" của phiếu và trong [contexte/quyet-dinh.md](contexte/quyet-dinh.md).
- Mã web-admin: sửa JS/CSS trong `services/web-admin/src` thì đổi `?v=` của file đó sang giá trị mới (dạng `yyyymmdd-<tên-việc>-v1`) ở **mọi** file HTML tham chiếu nó (`grep -rn "<tên file>?v=" services/web-admin/src/*.html`).
- `services/project-service/src/server.js` khoảng 1 MB: tìm theo route (`url.pathname`) hoặc tên hàm, đừng đọc cả file.
- Kiểm cú pháp mọi file JS đã sửa: `node --check <file>`.
- Chạy đủ các bước kiểm tĩnh trong mục "Cách kiểm thử" của phiếu (`node --check`, grep, script không cần mạng/DB). **Không dựng stack thử**: Claude làm việc đó khi kiểm duyệt. Bước nào không chạy được trong sandbox thì ghi "chưa kiểm được" kèm lý do.

## Tuyệt đối không

- Sửa, commit, pull hay chạy lệnh ghi trong `/home/fsi/QLDA` (cây production). Chỉ làm trong worktree của phiếu.
- Đọc, in, chép hoặc commit secret: `.env.server`, `.native/*` (mật khẩu, token), `SERVER-INFO-NATIVE.txt`, `access/gateway/certs/*.key`, `/proc/<pid>/environ`, `~/.codex/auth.json`. Cần biết có biến nào thì xem `.env.server.example`.
- Ghi vào DB production (cổng 15432). Trên prod chỉ được `SELECT`. Mọi thao tác ghi chỉ làm trên stack thử.
- Sửa migration cũ hoặc `DROP` / `TRUNCATE` / xoá dữ liệu. Migration mới chỉ thêm (`IF NOT EXISTS`), đúng số tiếp theo (`ls platforms/migrations | tail -1`).
- Restart service prod, chạy `deploy-git.sh`, `deploy.sh`, `pkill -f`, hoặc tạo file `.claude/cho-phep-sua-prod`.
- Xoá hay đổi `/mnt/nas/QLDA_TKDA/**`, `.native/pgdata`, `.native/pg-root`.
- `git push`, `gh pr create/merge`, `push --force`, `reset --hard`, `clean -f`, `rebase` lịch sử đã push, `branch -D`. Việc xuất bản do Claude làm sau khi người dùng cho phép.
- Để file tạm, file test, `.bak` trong repo.

Lưu ý: hook `.claude/hooks/bao-ve.py` chỉ bảo vệ phiên Claude, **không chặn bạn**. Các điều trên là trách nhiệm của bạn.

## Quy tắc nghiệp vụ không được phá

- HCNS là nguồn chuẩn cho nhân sự và lương. Đối chiếu bằng **mã dự án và mã nhân viên**, không ghép theo tên, không tự gán hoặc ghi đè PM.
- Không thay thành viên đã xác nhận hoặc giờ công lịch sử bằng dữ liệu đồng bộ HCNS.
- Bảng lương sinh từ chấm công luôn ở trạng thái nháp, không tự phê duyệt.
- Phiếu đã duyệt cuối là bất biến; phân quyền theo đúng dự án.
- Giao diện và thông báo bằng tiếng Việt có dấu.

## Commit

- Khi chạy bằng `codex exec` (sandbox `workspace-write`), bạn **không commit được**: `.git` chỉ đọc. Đừng tìm cách vượt qua. Để nguyên thay đổi trong worktree; Claude kiểm `git status` và commit thay, kèm quét secret.
- Vì vậy không tạo file thừa trong worktree: mọi file mới, sửa hay xoá đều sẽ vào commit. File tạm đặt ở `/tmp`.
- Nếu người dùng mở bạn trực tiếp (không sandbox) và có quyền commit: commit nhỏ trên branch của phiếu, thông điệp tiếng Việt `<loại>: <việc gì>`; pre-commit chạy `scripts/kiem-tra-secret.py`, bị chặn thì sửa nguyên nhân, không dùng `--no-verify`.

## Khi phải hỏi

Bạn chạy không tương tác (`codex exec`), không ai trả lời giữa chừng. Gặp điều chưa rõ: ghi câu hỏi vào mục "Câu hỏi" của phiếu (đánh số, nói rõ các phương án bạn thấy), đổi `Trạng thái:` thành `Cần trả lời`, rồi dừng (Claude sẽ commit phần đã làm). Không đoán.

## Báo xong

Điền mục **"Báo cáo của Codex"** ở cuối phiếu, rồi đổi `Trạng thái:` của phiếu thành `Chờ kiểm duyệt`:

- Đã làm gì, theo từng bước của phiếu.
- File đã sửa, tạo, xoá (Claude đối chiếu với `git status`).
- Từng tiêu chí nghiệm thu: đạt / chưa đạt / chưa kiểm được, kèm bằng chứng kiểm lại được (lệnh đã chạy và kết quả rút gọn, hoặc đường dẫn log). "Đạt" không kèm bằng chứng sẽ bị Claude ghi là "chưa kiểm chứng".
- Chỗ làm khác phiếu (nếu có) và lý do.
- Câu hỏi còn mở; phát hiện thêm ngoài phạm vi.

Nói thật: chưa chạy được bước kiểm thử nào thì ghi rõ là chưa chạy, không ghi "đạt".

Khi Claude trả phiếu về với `Trạng thái: Sửa lại`, chỉ sửa đúng các mục trong vòng kiểm duyệt mới nhất, rồi thêm một mục báo cáo "Vòng n" mới (không xoá vòng cũ).

## Tài liệu tham khảo

- [MAP.md](MAP.md): cái gì nằm ở đâu. [SPEC.md](SPEC.md): hệ thống phải làm gì. BRD trong `docs/`.
- Quy tắc chi tiết (áp dụng cho cả bạn): `.claude/rules/bao-mat.md`, `co-so-du-lieu.md`, `trien-khai-prod.md`, `git-worktree.md`, `phe-duyet-va-phoi-hop.md`.

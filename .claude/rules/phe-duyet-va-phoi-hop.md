# Phê duyệt thay đổi và phối hợp

Áp dụng mọi phiên, kể cả agent phụ và worktree. Đây là lựa chọn trực tiếp của người dùng ngày 2026-10-24; nếu quy trình cũ cho phép sửa rồi mới duyệt triển khai, áp dụng yêu cầu chặt hơn dưới đây.

## Phạm vi và người dùng

- QLDA phục vụ nội bộ Ban giám đốc, PM, Leader và nhân viên. Chỉ chủ dự án dùng Claude Code.
- Đầu ra: mã nguồn, kiểm thử, tài liệu, báo cáo đánh giá và hỗ trợ vận hành; tài liệu và kết quả lưu theo MAP.md trong livrables/.

## Duyệt trước khi sửa mã nguồn

1. Tự đọc tài liệu, kiểm tra hiện trạng không làm thay đổi dữ liệu, chẩn đoán và lập kế hoạch ngắn.
2. Trước mọi thay đổi mã nguồn, trình mục tiêu, file/phạm vi dự kiến, cách kiểm chứng và ảnh hưởng; chờ người dùng duyệt rõ ràng. Áp dụng cả staging, worktree, script, hook và mã kiểm thử. Không coi việc duyệt triển khai là duyệt sửa mã.
3. Sau khi được duyệt, tự thực hiện và kiểm chứng trong đúng phạm vi. Không hỏi lại cho từng file đã được duyệt; mở rộng phạm vi phải xin duyệt bổ sung.
4. Duyệt sửa mã không đồng nghĩa duyệt triển khai production, xóa dữ liệu hay đẩy mã lên GitHub. Các bước này phải được người dùng cho phép riêng, trừ khi đã cho phép rõ trong cùng nhiệm vụ.
5. Cập nhật tài liệu Harness theo yêu cầu được phép trong phạm vi yêu cầu đó. Không sửa mã nguồn để hoàn thiện Harness khi chưa được duyệt.

## Phân vai Claude – Codex (chốt 2026-12-11)

Mặc định cho mọi thay đổi mã nguồn: **Claude phân tích và kiểm duyệt, Codex thực hiện, người dùng quyết định.** Luật cho Codex nằm ở `AGENTS.md` (gốc repo).

| Bước | Ai | Việc | Đầu ra |
|---|---|---|---|
| 1. Phân tích | Claude | Đọc mã, SELECT trên prod nếu cần, chẩn đoán, trình phương án (mục tiêu, file, cách kiểm, ảnh hưởng) | Phương án |
| 2. Quyết định | Người dùng | Duyệt phạm vi | Ghi đầu `contexte/quyet-dinh.md` |
| 3. Giao việc | Claude | `bash scripts/phien.sh moi <tên> <loại> "<nhiệm vụ>" <phạm vi>…`; chép `contexte/giao-viec/MAU.md` thành `contexte/giao-viec/<tên>.md` **trong worktree đó**, điền đủ, commit làm commit đầu của branch; cập nhật PLAN.md (ở worktree của Claude hoặc khi xuất bản) | Phiếu, `Trạng thái: Đã giao` |
| 4. Thực hiện | Codex (Claude gọi) | Claude chạy `codex exec` trong worktree (lệnh dưới), chạy nền. Codex làm đúng phiếu, điền "Báo cáo của Codex" (Codex **không commit được**: sandbox để `.git` chỉ đọc). Xong lượt, Claude kiểm `git status`, rồi commit toàn bộ thay đổi của Codex thành một commit `<loại>: <việc> (Codex vòng n)` (pre-commit quét secret) trước khi kiểm duyệt. Codex cần hỏi thì ghi vào mục "Câu hỏi", đặt `Trạng thái: Cần trả lời` và dừng; Claude trả lời trong phiếu (hoặc hỏi người dùng nếu là quyết định mới) rồi gọi lại | `Trạng thái: Chờ kiểm duyệt` |
| 5. Kiểm duyệt | Claude | Gọi agent `kiem-duyet-codex` trên worktree; tự kiểm các tiêu chí cần stack thử; chép kết quả vào "Kiểm duyệt của Claude" (vòng n) và commit | `Đạt` hoặc `Sửa lại` (quay về bước 4) |
| 6. Xuất bản | Người dùng cho phép | Claude `git fetch && git rebase origin/main`, push, `gh pr create`, ghi link phiếu trong PR. Người dùng merge và chạy `deploy-git.sh` | PR |

Ràng buộc:
- Phiếu là nguồn sự thật duy nhất giữa hai bên: mọi trao đổi (câu hỏi của Codex, trả lời, các vòng kiểm duyệt) ghi vào phiếu, không chỉ nói miệng.
- Phiếu phải đủ cụ thể để Codex không phải tự quyết: file:dòng, quyết định đã chốt, điều cấm, tiêu chí nghiệm thu đo được, lệnh kiểm thử.
- Claude không tự sửa mã trong worktree của Codex để "cho nhanh". Lỗi nhỏ cũng trả về Codex qua vòng Sửa lại, trừ khi người dùng bảo Claude tự sửa.
- Codex hỏi mà Claude trả lời được từ quyết định đã chốt thì Claude trả lời trong phiếu; nếu là quyết định mới (nghiệp vụ, phạm vi) thì hỏi người dùng.
- Không ai trong hai bên tự merge, deploy, ghi DB prod hay xoá dữ liệu.
- Lệnh gọi Codex (chốt 2026-12-11, người dùng cho Claude tự gọi):
  ```bash
  W=/home/fsi/QLDA/.claude/worktrees/<tên>
  codex exec -C "$W" -s workspace-write \
    -c model_reasoning_effort=high -o <scratchpad>/codex-<tên>-vong<n>.md \
    "Làm theo contexte/giao-viec/<tên>.md, vòng <n>. Tuân thủ AGENTS.md." </dev/null
  ```
  - `-s workspace-write`: Codex chỉ ghi được trong worktree, không có mạng (không push được), không ghi được `.git` (đã thử 2026-12-11: `git write-tree` báo Read-only file system, kể cả với `--add-dir`). Vì vậy Claude commit thay.
  - Pre-commit chặn vì secret thì không commit: báo người dùng, trả phiếu về Codex với mục Chặn.
  - Không bao giờ dùng `--dangerously-bypass-approvals-and-sandbox`, `danger-full-access`, `--cloud`, hoặc `-C /home/fsi/QLDA`.
  - Chạy nền (Bash `run_in_background`), chờ thông báo xong, không poll. Xong thì đọc phiếu và `git log`, không chỉ tin tin nhắn cuối của Codex.
  - Stack thử do Claude chạy ở bước 5, không giao cho Codex (sandbox không đọc được DB prod để dump).
  - Người dùng vẫn có thể tự mở Codex và nói "Làm theo `contexte/giao-viec/<tên>.md`"; quy trình giữ nguyên.
- Hook `bao-ve.py` không chặn Codex. Khi kiểm duyệt luôn so lại phạm vi và điều cấm, không giả định Codex đã tuân thủ.
- Việc nhỏ (sửa tài liệu, harness, một dòng cấu hình) hoặc khi người dùng bảo "Claude làm luôn": Claude được tự làm theo quy trình cũ (worktree, duyệt, PR).

## Nghiệp vụ và dữ liệu

- Phân quyền và lương phải theo đúng dự án. Đối chiếu mã dự án và mã nhân viên; không ghép theo tên, tự gán PM hoặc ghi đè PM hiện có.
- Không thay thế thành viên đã xác nhận hoặc giờ công lịch sử bằng dữ liệu đồng bộ HCNS.
- Bảng lương sinh từ chấm công luôn giữ trạng thái nháp, không tự phê duyệt.
- Không kiểm thử thao tác ghi trên production. Báo rõ kiểm tra đã chạy, kết quả, giới hạn và lỗi nền; không tuyên bố toàn bộ hệ thống đạt nếu chưa kiểm chứng.
- Không đọc/in/commit secrets; tuân thủ bao-mat.md và giữ nguyên dữ liệu hiện có.

## Song song

- Có thể dùng agent phụ khi phù hợp; giao rõ nhiệm vụ, đầu vào, đầu ra và phạm vi. Agent phụ chịu cùng yêu cầu phê duyệt.
- Agent chỉ đọc có thể rà soát độc lập. Phiên sửa mã (của Claude hay Codex) phải có worktree, branch, .phien và phạm vi đã duyệt; tránh cùng sửa một file. Trước khi giao việc cho Codex, chạy `bash scripts/phien.sh ds` để tránh chồng phạm vi với phiên khác.
- Khi chưa có Git, chỉ song song công việc chỉ đọc; chưa chạy các phiên sửa mã chung trên cây production.
- Review, kiểm chứng và giải quyết xung đột trước khi merge; worktree không bảo đảm hết xung đột. Không giao agent quyền tự duyệt, merge hay triển khai.

Đây là quy tắc làm việc bằng hướng dẫn, không phải một cơ chế hook tự xác minh sự phê duyệt. Hook hiện có là lớp bổ sung, không bảo đảm chặn mọi cách gọi công cụ.

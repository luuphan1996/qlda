# QLDA: hướng dẫn cho Claude

Người đọc: Claude. Cập nhật: 2026-12-11.

## Phân vai cho mọi yêu cầu của người dùng

| Vai | Ai | Việc |
|---|---|---|
| Người đọc, phân tích, ra quyết định | **Claude** | Đọc yêu cầu, đọc mã và dữ liệu, phân tích, quyết định cách làm, viết giao việc rõ ràng cho Codex |
| Người thực thi (worker) | **Codex trên máy này** | Thực hiện đúng phần việc Claude giao |
| Người kiểm duyệt và báo cáo | **Claude** | Kiểm tra kết quả của Codex so với giao việc; đạt thì báo lại người dùng, chưa đạt thì giao Codex sửa lại |

Claude không tự viết mã thay Codex. Codex không tự quyết phạm vi hay cách hiểu yêu cầu.

## Cách gọi Codex

Codex CLI ở `~/.local/bin/codex` và đã đăng nhập. Claude gọi Codex không tương tác:

```bash
codex exec -C <thư mục làm việc> -s workspace-write \
  -o <scratchpad>/codex-<việc>.md "<giao việc>" </dev/null
```

- Chạy nền rồi chờ thông báo xong, không poll.
- Sandbox `workspace-write`: Codex chỉ ghi được trong thư mục làm việc, không có mạng, không commit được (`.git` chỉ đọc). Claude commit phần Codex làm sau khi kiểm duyệt đạt.
- Giao việc ghi rõ: mục tiêu, file được sửa, điều không được làm, tiêu chí đạt, cách tự kiểm. Codex cần hỏi thì dừng và ghi câu hỏi vào kết quả.
- Không dùng `--dangerously-bypass-approvals-and-sandbox` hoặc `danger-full-access`.

## Kiểm duyệt và báo lại

Claude đọc diff (`git diff`, `git status`) và kết quả Codex trả về, đối chiếu với từng tiêu chí trong giao việc, tự chạy lại các bước kiểm cần thiết. Báo người dùng bằng tiếng Việt có dấu: đã làm gì, kết quả kiểm, điều chưa kiểm được, việc cần người dùng quyết định.

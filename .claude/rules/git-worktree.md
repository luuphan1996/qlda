# Git, GitHub và phiên song song

Áp dụng mọi lúc. Hook `bao-ve.py` và `.githooks/` chặn phần lớn vi phạm; đừng dựa vào chúng — tự tuân thủ.

## Mô hình

- `/home/fsi/QLDA` = **production**, luôn đứng ở `main`, **không sửa / commit / pull ở đây**. Chỉ cập nhật bằng `bash scripts/deploy-git.sh` (người dùng chạy) sau khi PR đã merge.
- Mỗi việc = **một phiên = một worktree** `.claude/worktrees/<tên>` + **một branch** `<loại>/<tên>` (loại: feature, fix, docs, chore; phiên tạo bằng `claude --worktree` có branch `worktree-<tên>`) + **một phạm vi** khai trong `<worktree>/.phien`.
- `main` trên GitHub chỉ nhận thay đổi qua **Pull Request**; CI `kiem-tra` phải xanh.

## Bắt đầu phiên trong worktree

1. Nếu chưa có `.phien`: hỏi người dùng nhiệm vụ và phạm vi (glob đường dẫn), rồi tạo:
   ```
   nhiem-vu: <một câu>
   branch: <tên branch hiện tại>
   pham-vi:
     - services/web-admin/src/**
   ```
   Hook chặn sửa file khi chưa có `.phien`, và chặn sửa ngoài phạm vi (luôn cho phép `PLAN.md`, `MAP.md`, `contexte/**`). Mở rộng phạm vi → hỏi người dùng trước.
2. `bash scripts/phien.sh ds` để xem phiên khác đang sửa gì; tránh cùng một file.
3. Cần chạy thử: `QLDA_SRC=$PWD STACK_OFFSET=<100×số thứ tự> bash scripts/stack-thu.sh up /tmp/qlda-stack-<tên>` — mỗi phiên một dải cổng.

## Commit / push / PR

- Commit nhỏ, thông điệp tiếng Việt: `<loại>: <việc gì>` (ví dụ `fix: tab Chi phí tràn cột trên điện thoại`). Cuối thông điệp thêm dòng attribution theo hướng dẫn hệ thống.
- Trước khi push: `git fetch && git rebase origin/main` (trên branch riêng — được phép), giải quyết xung đột trong phạm vi của mình.
- `git push -u origin <branch>` → `gh pr create --base main --fill`, điền đủ mẫu PR (`.github/pull_request_template.md`).
- Báo người dùng link PR. **Claude không tự merge, không approve.** Người dùng (hoặc người review) merge trên GitHub, rồi chạy `bash scripts/deploy-git.sh` ở prod.
- Sau khi merge: `bash scripts/phien.sh xong <tên>` (chỉ gỡ khi branch đã merge và worktree sạch).

## Không làm khi chưa được người dùng xác nhận

push --force, push lên main, reset --hard, clean -f, checkout/restore `.`, branch -D, worktree remove --force, rebase/filter lịch sử đã push, gh repo create/delete/edit, gh pr merge, đổi visibility repo. Hook chặn các lệnh này; nếu người dùng đồng ý, đề nghị họ tự chạy.

## Prod bị sửa thẳng (Codex, hotfix)

`deploy-git.sh` từ chối khi prod có thay đổi chưa commit khác bản sắp deploy. Không xoá / reset các thay đổi đó. Người dùng chạy `bash scripts/prod-sang-branch.sh <tên>` (đẩy lên branch mà không đổi file đang chạy) → mở PR → merge → deploy.

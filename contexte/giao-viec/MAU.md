# Phiếu giao việc: <tên ngắn>

Người đọc: Codex (thực hiện), Claude (kiểm duyệt), chủ dự án.

<!--
Mẫu do Claude điền ở bước 3. Chép file này thành contexte/giao-viec/<tên>.md TRONG worktree của Codex,
commit làm commit đầu tiên của branch. Xoá các dòng chú thích khi điền.
Quy trình đầy đủ: .claude/rules/phe-duyet-va-phoi-hop.md, mục "Phân vai Claude – Codex". Luật cho Codex: AGENTS.md.
-->

| Trường | Giá trị |
|---|---|
| Trạng thái | Đã giao <!-- Đã giao → Đang làm → (Cần trả lời →) Chờ kiểm duyệt → Sửa lại → … → Đạt --> |
| Ngày giao | yyyy-mm-dd |
| Worktree | `/home/fsi/QLDA/.claude/worktrees/<tên>` |
| Branch | `<loại>/<tên>` |
| Stack thử | Claude chạy khi kiểm duyệt: `STACK_OFFSET=<n>`, hoặc "không cần" |
| Căn cứ | Quyết định ngày … trong `contexte/quyet-dinh.md`; BRD / báo cáo liên quan |

## Mục tiêu

<!-- Một đến ba câu: sau khi xong, người dùng thấy / hệ thống làm được gì. -->

## Bối cảnh và chẩn đoán

<!-- Claude đã tìm thấy gì: file:dòng, hàm, nguyên nhân. Đủ để Codex không phải tự phân tích lại. -->

## Quyết định đã chốt

<!-- Các lựa chọn người dùng đã duyệt. Codex làm theo, không chọn lại. -->

## Việc cần làm

1. …
2. …

## Phạm vi (chỉ được sửa các file này)

<!-- Trùng với .phien của worktree. Luôn được sửa thêm chính phiếu này. -->
- `services/…`

## Không được làm

- Không đổi công thức tiền, quyền, trạng thái duyệt, schema ngoài điều ghi ở trên.
- …

## Tiêu chí nghiệm thu

- [ ] T1: …
- [ ] T2: `node --check` đạt với mọi file JS đã sửa.
- [ ] T3: (web-admin) `?v=` đã tăng cho file JS/CSS đã sửa.

## Cách kiểm thử

```bash
# lệnh cụ thể, cổng stack thử, tài khoản thử (không ghi mật khẩu vào đây)
```

## Câu hỏi

<!-- Codex ghi câu hỏi khi phải dừng; Claude hoặc người dùng trả lời ngay dưới. -->

---

## Báo cáo của Codex

### Vòng 1

- **Đã làm:**
- **File đã sửa, tạo, xoá:**
- **Commit (Claude điền):**
- **Tiêu chí nghiệm thu:** T1 … / T2 … / T3 … (đạt / chưa đạt / chưa kiểm được, kèm bằng chứng)
- **Khác phiếu:**
- **Phát hiện thêm (ngoài phạm vi):**

---

## Kiểm duyệt của Claude

### Vòng 1

- **Kết luận:** ĐẠT / SỬA LẠI
- **Chặn:**
- **Nên sửa:**
- **Ghi chú:**
- **Đã kiểm:**

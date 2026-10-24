---
paths:
  - "livrables/**"
  - "contexte/**"
  - "docs/**"
  - "*.md"
---

# Viết tài liệu và sản phẩm đầu ra

- **Tiếng Việt có dấu.** Dòng đầu tiên sau tiêu đề ghi người đọc, ví dụ `Người đọc: BLĐ, Phó bộ phận`.
- Viết theo đối tượng:
  - **BLĐ / Phó bộ phận**: kết luận và việc cần duyệt đặt lên đầu, không dùng thuật ngữ kỹ thuật, có số liệu.
  - **PM / Leader**: hướng dẫn từng bước theo đúng tên tab và nút trên giao diện.
  - **Dev / AI agent**: đường dẫn file, lệnh, cổng, cách hoàn tác.
- Vị trí và tên file:
  - `livrables/<loại>/<kebab-case>-yyyy-mm-dd.md`.
  - Các loại: `brd-phuong-an/`, `huong-dan/`, `trien-khai/`, `bao-cao/`. Chỉ tạo thư mục con khi có file đầu tiên.
- Báo cáo tiến độ, rà soát báo cáo, lập kế hoạch, phân tích hồ sơ thầu: dùng các skill sẵn có `lap-bao-cao-tien-do-dinh-ky`, `ra-soat-bao-cao-du-an`, `lap-ke-hoach-du-an`, `phan-tich-yeu-cau-trien-khai`.
- Tài liệu mới **thay thế** tài liệu cũ: ghi "Thay cho …" ở đầu tài liệu mới, rồi hỏi người dùng có xoá bản cũ không. Không để hai bản mâu thuẫn cùng tồn tại.
- Quyết định quan trọng thì thêm lên đầu `contexte/quyet-dinh.md`, theo mẫu Ngày · Người quyết · Nội dung · Lý do.
- Không chép secret, mật khẩu hay token vào tài liệu (xem `bao-mat.md`).
- Thêm, xoá hoặc đổi tên file hay thư mục quan trọng thì cập nhật `MAP.md` ngay.

---
name: stack-thu
description: Dựng stack thử QLDA tách biệt với production (bản sao code + bản dump DB prod, cổng 3xxxx) để sửa và kiểm tra trước khi đóng gói triển khai. Dùng khi cần sửa code, thử migration, tái hiện lỗi hay chạy UAT/Playwright mà không đụng prod.
---

# Stack thử

```bash
bash /home/fsi/QLDA/scripts/stack-thu.sh up            # khoảng 1 phút; mặc định /tmp/qlda-stack-thu
bash /home/fsi/QLDA/scripts/stack-thu.sh status
bash /home/fsi/QLDA/scripts/stack-thu.sh down          # dừng, giữ dữ liệu
bash /home/fsi/QLDA/scripts/stack-thu.sh xoa           # dừng và xoá toàn bộ
```

| | Prod | Stack thử |
|---|---|---|
| Web | 18080 / 18443 | http://127.0.0.1:38080 (không HTTPS) |
| project / identity | 13000 / 13001 | 33000 / 33001 |
| Postgres | 15432 | 35432 (socket ở `<THU_MUC>/run`, mật khẩu ở `<THU_MUC>/.pg-pass`) |
| Code | `/home/fsi/QLDA` | `<THU_MUC>/code` (node_modules là symlink sang prod) |

## Quy trình

1. `up`, rồi sửa file trong `<THU_MUC>/code/...`. Web-admin đọc thẳng từ `src` nên chỉ cần tải lại trang. Sửa backend thì `down` rồi `up`. `up` sẽ sao chép lại code từ prod và **xoá thay đổi**, nên giữ bản sửa ở chỗ khác hoặc chỉ restart riêng service đó.
2. Kiểm tra bằng curl hoặc Playwright. Đăng nhập bằng tài khoản thật (dữ liệu là bản sao prod), hoặc chèn `identity_sessions` token `uat-…` vào **DB thử**.
3. Khi đạt yêu cầu, chuyển sang skill `dong-goi-trien-khai`.
4. Xong việc thì chạy `xoa`.

## An toàn

- Script không mang khoá HCNS, lương hay email của prod, nên lịch HCNS sync và email không chạy. Backup và restore trỏ tới đường dẫn không tồn tại, file đính kèm và export ghi vào `<THU_MUC>`. File đính kèm cũ **không có** trong stack thử.
- DB thử chứa **dữ liệu thật** (nhân sự, chi phí). Vì vậy:
  - đặt THU_MUC ngoài repo (script tự từ chối nếu không);
  - không chép dump vào `livrables/`;
  - chạy `xoa` khi xong.
- Gateway thử nghe `0.0.0.0:38080`, nên máy khác trong LAN cũng thấy. Đừng để stack thử chạy qua đêm.
- `down` chỉ kill tiến trình có cwd nằm trong THU_MUC, không bao giờ đụng prod.

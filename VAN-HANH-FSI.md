# QLDA trên máy fsi

- Web: http://192.168.1.14:18080
- HTTPS: https://192.168.1.14:18443 (CA nội bộ)
- Public: https://ql-tkda.cloud
- Mã chạy: /home/fsi/QLDA
- Tệp đính kèm, xuất báo cáo, sao lưu: /mnt/nas/QLDA_TKDA
- PostgreSQL 16: /home/fsi/QLDA/.native/pgdata, chỉ lắng nghe 127.0.0.1:15432.
- Dữ liệu lấy từ gói QLDA_server_package_20260918.zip; giữ nguyên tài khoản trong dữ liệu.
- Bản sao lưu sau chuyển máy: /mnt/nas/QLDA_TKDA/backups/postgres/fsi-migration-20260918.dump.

## Khởi chạy

NAS phải được mount trước. Chạy bằng tài khoản fsi, không dùng sudo:

```bash
bash /home/fsi/QLDA/start-native.sh 192.168.1.14
```

## Dừng

```bash
bash /home/fsi/QLDA/stop-native.sh
```

## Kiểm tra

```bash
curl -fsS http://127.0.0.1:13000/health
curl -fsS http://127.0.0.1:13001/health
```

## Backup và restore

- Tự động lúc 21:00 hằng ngày bằng crontab của `fsi`.
- Giữ 7 snapshot trên NAS tại `/mnt/nas/QLDA_TKDA/backups/daily`.
- Giữ 3 bản sao thứ hai tại `/home/fsi/QLDA/.native/backups/daily`.
- Admin mở **Cấu hình hệ thống → Sao lưu dữ liệu** để chạy, kiểm tra hoặc khôi
  phục snapshot. Restore luôn tạo snapshot an toàn trước, yêu cầu xác thực lại
  mật khẩu và thu hồi mọi phiên đăng nhập sau khi hoàn tất.

```bash
crontab -l
bash /home/fsi/QLDA/scripts/backup-daily.sh --verify latest
```

Log hiện tại nằm trong /home/fsi/QLDA/logs.
NAS chưa được cấu hình tự mount sau reboot; dịch vụ tự khởi chạy khi tài khoản `fsi` đăng nhập.
Kiểm tra ban đầu: 9 dự án; 10 tệp mang trạng thái lost, 0 missing theo API health.
Không chạy đồng thời máy chủ cũ và máy này trên cùng dữ liệu NAS.

## Cloudflare Tunnel

- Tunnel đang phục vụ: `TKDA_WEB_FSI` (`a19ebc2a-c454-4c23-9553-d3e98fa5199f`).
- Origin: `http://127.0.0.1:18080`.
- Cấu hình: `/home/fsi/.cloudflared/config.yml`.
- Dịch vụ user systemd: `cloudflared-tkda.service`.

```bash
systemctl --user status cloudflared-tkda.service
journalctl --user -u cloudflared-tkda.service -n 100 --no-pager
systemctl --user restart cloudflared-tkda.service
```

`qlda.service` và `cloudflared-tkda.service` đã được enable, nên tự chạy khi
tài khoản `fsi` đăng nhập. Muốn chạy ngay từ lúc boot dù chưa đăng nhập, quản
trị viên chạy một lần: `sudo loginctl enable-linger fsi`.

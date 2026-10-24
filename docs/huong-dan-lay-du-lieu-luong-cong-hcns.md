# Hướng dẫn lấy dữ liệu lương, công và profile lương cho HCNS

## 1. Thông tin API

- Phương thức: `GET`
- Địa chỉ:

```text
https://ql-tkda.cloud/api/projects/integrations/hr/payroll
```

- Định dạng mặc định: JSON
- Xác thực: API key trong header `x-hr-api-key`
- API chỉ đọc dữ liệu, không sửa lương, công hoặc profile lương trên QLDA.
- API chỉ trả các dòng công đã được PM phụ trách hoặc Admin duyệt theo ngày. Dòng chưa
  duyệt, bị từ chối, mới thêm hoặc bị sửa sau lần duyệt không được chia sẻ.

Kết quả JSON gồm ba bảng:

| Đường dẫn | Nội dung |
|---|---|
| `sheets.salary.rows` | Bảng lương nhân viên |
| `sheets.attendance.rows` | Bảng công chi tiết |
| `sheets.profiles.rows` | Profile lương của dự án |
| `warnings` | Cảnh báo thiếu profile lương hoặc dữ liệu chưa hoàn chỉnh |

## 2. Cấu hình API key

API key có dạng:

```text
tkda_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

API key là thông tin bí mật. HCNS nhận key hiện hành từ quản trị hệ thống, không
gửi key qua email công khai, nhóm chat hoặc đặt trực tiếp trên URL.

Mở **Command Prompt (CMD)** trên Windows và chạy:

```cmd
set "HR_PAYROLL_API_KEY=tkda_DIEN_KEY_HIEN_HANH_VAO_DAY"
```

Kiểm tra biến đã được thiết lập:

```cmd
if defined HR_PAYROLL_API_KEY (echo API key da duoc cau hinh) else (echo Chua co API key)
```

Lệnh trên không in nội dung API key ra màn hình.

> Trong Windows CMD, ký tự xuống dòng là `^`. Không dùng `\` như trên Linux.

## 3. Các tham số được hỗ trợ

### 3.1. Chọn dự án

Chỉ truyền một trong ba tham số sau:

| Tham số | Ý nghĩa | Ví dụ |
|---|---|---|
| `projectCode` | Mã dự án, nên ưu tiên sử dụng | `FB03_DNG` |
| `projectName` | Tên dự án đầy đủ | `Dự án Thanh tra Chính phủ thành phố Đà Nẵng` |
| `projectId` | UUID dự án, giữ để tương thích | UUID của dự án |

Nếu không truyền tham số dự án, API trả phần dữ liệu PM/Admin đã duyệt của tất cả dự án
trong phạm vi thời gian truy vấn.

### 3.2. Chọn thời gian

Mỗi request chỉ được chọn đúng một trong ba cách:

| Cách lấy | Tham số | Ví dụ |
|---|---|---|
| Theo tháng | `month` | `2026-07` |
| Theo một ngày | `workDate` | `2026-07-16` |
| Theo khoảng ngày | `fromDate` và `toDate` | `2026-07-16` đến `2026-07-22` |

Khoảng ngày tối đa là 366 ngày.

### 3.3. Chọn nhân viên

| Tham số | Ý nghĩa |
|---|---|
| `employeeCode` | Khớp chính xác mã nhân viên |
| `employeeName` | Tìm theo một phần tên, không phân biệt hoa/thường hoặc dấu tiếng Việt |

Có thể truyền đồng thời mã và tên; khi đó nhân viên phải khớp cả hai điều kiện.
Không truyền hai tham số này nếu cần lấy toàn bộ nhân viên của dự án.

### 3.4. Trạng thái PM/Admin duyệt

| Giá trị | Ý nghĩa |
|---|---|
| `all` | Lấy toàn bộ dữ liệu trong phạm vi nhưng vẫn chỉ gồm dòng PM/Admin đã duyệt |
| `approved` | Bí danh của `pm_approved` |
| `pm_approved` | Chỉ lấy dữ liệu đã được PM/Admin duyệt theo ngày |

Không có chế độ đọc dữ liệu nháp qua API HCNS.

## 4. Ví dụ lấy dữ liệu dự án Thanh tra Chính phủ Đà Nẵng

### 4.1. Lấy toàn bộ lương, công và profile theo tháng

```cmd
curl.exe --get --fail --show-error ^
  -H "x-hr-api-key: %HR_PAYROLL_API_KEY%" ^
  --data-urlencode "projectCode=FB03_DNG" ^
  --data-urlencode "month=2026-07" ^
  --data-urlencode "status=all" ^
  "https://ql-tkda.cloud/api/projects/integrations/hr/payroll"
```

### 4.2. Lấy theo tên dự án, mã nhân viên và một ngày

```cmd
curl.exe --get --fail --show-error ^
  -H "x-hr-api-key: %HR_PAYROLL_API_KEY%" ^
  --data-urlencode "projectName=Dự án Thanh tra Chính phủ thành phố Đà Nẵng" ^
  --data-urlencode "employeeCode=CTV122" ^
  --data-urlencode "workDate=2026-07-16" ^
  --data-urlencode "status=all" ^
  "https://ql-tkda.cloud/api/projects/integrations/hr/payroll"
```

### 4.3. Lấy theo tên nhân viên

Thay `Nguyen Van A` bằng tên hoặc một phần tên cần tìm:

```cmd
curl.exe --get --fail --show-error ^
  -H "x-hr-api-key: %HR_PAYROLL_API_KEY%" ^
  --data-urlencode "projectCode=FB03_DNG" ^
  --data-urlencode "employeeName=Nguyen Van A" ^
  --data-urlencode "workDate=2026-07-16" ^
  --data-urlencode "status=all" ^
  "https://ql-tkda.cloud/api/projects/integrations/hr/payroll"
```

### 4.4. Lấy theo khoảng ngày

```cmd
curl.exe --get --fail --show-error ^
  -H "x-hr-api-key: %HR_PAYROLL_API_KEY%" ^
  --data-urlencode "projectCode=FB03_DNG" ^
  --data-urlencode "fromDate=2026-07-16" ^
  --data-urlencode "toDate=2026-07-22" ^
  --data-urlencode "status=all" ^
  "https://ql-tkda.cloud/api/projects/integrations/hr/payroll"
```

## 5. Lưu kết quả thành file JSON

Ví dụ lưu dữ liệu tháng 07/2026:

```cmd
curl.exe --get --fail --show-error ^
  -H "x-hr-api-key: %HR_PAYROLL_API_KEY%" ^
  --data-urlencode "projectCode=FB03_DNG" ^
  --data-urlencode "month=2026-07" ^
  --data-urlencode "status=all" ^
  "https://ql-tkda.cloud/api/projects/integrations/hr/payroll" ^
  -o "Luong-Cong-FB03_DNG-2026-07.json"
```

Nếu thành công, file được lưu tại thư mục hiện tại của CMD. Kiểm tra bằng:

```cmd
dir "Luong-Cong-FB03_DNG-2026-07.json"
```

## 6. Đọc nhanh kết quả bằng PowerShell

Sau khi đã lưu file JSON:

```powershell
$data = Get-Content ".\Luong-Cong-FB03_DNG-2026-07.json" -Raw | ConvertFrom-Json
```

Xem tổng quan:

```powershell
$data | Select-Object dateMode, fromDate, toDate, projectCount, salaryProjectCount
```

Xem bảng lương:

```powershell
$data.sheets.salary.rows | Format-Table employeeCode, fullName, salaryProfileNames, salaryProfileConfigured, totalSalary
```

Xem bảng công:

```powershell
$data.sheets.attendance.rows | Format-Table workDate, employeeCode, fullName, attendanceType, workHours, workName
```

Xem cấu hình profile lương:

```powershell
$data.sheets.profiles.rows | Format-Table profileName, projectSalaryDay, otRateWeekday, otRateSunday, startDate, endDate
```

Xem cảnh báo:

```powershell
$data.warnings | Format-List
```

## 7. Ý nghĩa dữ liệu profile trên bảng lương

Mỗi dòng trong `sheets.salary.rows` có các trường kiểm soát profile:

| Trường | Ý nghĩa |
|---|---|
| `salaryProfileNames` | Danh sách profile lương được áp dụng |
| `salaryProfileBreakdown` | Chi tiết profile, đơn giá và hệ số OT |
| `salaryProfileConfigured` | `true` khi tất cả ngày công đã có profile |
| `missingProfileDates` | Danh sách ngày công chưa có profile |
| `periodStatus` | Luôn là `pm_approved` khi có dữ liệu chia sẻ |
| `periodSource` | `attendance_daily_approval` |

API tính lương từ đúng các dòng đã được PM duyệt trong phạm vi truy vấn:

```text
periodStatus = pm_approved
periodSource = attendance_daily_approval
```

Nếu một ngày chỉ có một phần dòng được duyệt, API chỉ trả và tính lương trên
phần đã duyệt đó.

## 8. Mã lỗi thường gặp

| HTTP | Nguyên nhân | Cách xử lý |
|---|---|---|
| `200` | Thành công | Đọc dữ liệu trong `sheets` |
| `400` | Sai hoặc trùng kiểu tham số thời gian/dự án | Chỉ dùng một kiểu thời gian và một cách chọn dự án |
| `401` | API key thiếu, sai hoặc đã bị thay | Xin key hiện hành từ quản trị hệ thống |
| `404` | Không tìm thấy mã/tên dự án | Kiểm tra lại `projectCode` hoặc tên đầy đủ |
| `409` | Có nhiều dự án trùng tên | Dùng `projectCode` |
| `426` | Request không đi qua HTTPS | Dùng địa chỉ bắt đầu bằng `https://ql-tkda.cloud` |
| `503` | Server chưa cấu hình API key | Liên hệ quản trị hệ thống |

Để xem nội dung lỗi JSON khi kiểm tra, có thể bỏ tạm `--fail` khỏi lệnh `curl`.

## 9. Quy tắc bảo mật

- Không đặt API key trong query string.
- Không ghi API key cứng trong mã nguồn hoặc file chia sẻ.
- Không đăng API key lên nhóm chat, ảnh chụp màn hình hoặc ticket công khai.
- Khi nghi ngờ key bị lộ, yêu cầu quản trị viên thay key ngay.
- Chỉ dùng API qua HTTPS.
- Dữ liệu lương là dữ liệu nhạy cảm; file JSON tải về phải được lưu tại vị trí
  có phân quyền phù hợp và xóa khi không còn nhu cầu sử dụng.

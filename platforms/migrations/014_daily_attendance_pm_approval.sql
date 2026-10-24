-- Đối soát chấm công chuyển từ kỳ tháng sang PM duyệt từng ngày.
-- Bảng attendance_period_reviews cũ được giữ nguyên như dữ liệu lịch sử, nhưng
-- không còn là nguồn trạng thái hoặc nguồn chia sẻ HCNS.

ALTER TABLE attendance_entries
  ADD COLUMN IF NOT EXISTS pm_approval_status TEXT NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS pm_approved_by TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS pm_approved_by_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS pm_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pm_approval_reason TEXT DEFAULT '';

UPDATE attendance_entries
   SET pm_approval_status = 'draft'
 WHERE pm_approval_status NOT IN ('draft', 'pm_approved', 'rejected');

CREATE INDEX IF NOT EXISTS idx_attendance_project_date_pm_approval
  ON attendance_entries(project_id, work_date, pm_approval_status)
  WHERE COALESCE(source, 'attendance') <> 'progress_update';

-- Ẩn các thông báo thuộc state machine kỳ tháng để người dùng không tiếp tục
-- thấy cảnh báo đã lỗi thời. Bản ghi gốc vẫn được giữ để truy vết/audit.
UPDATE notification_recipients AS recipient
   SET archived_at = NOW()
  FROM notifications AS notification
 WHERE notification.id = recipient.notification_id
   AND notification.metadata->>'ruleCode' IN (
     'ATTENDANCE_REVIEW_PENDING',
     'ATTENDANCE_REVIEW_ADMIN_PENDING',
     'ATTENDANCE_REVIEW_ISSUES',
     'ATTENDANCE_REVIEW_UNRESOLVED',
     'ATTENDANCE_REVIEW_REJECTED'
   )
   AND recipient.archived_at IS NULL;

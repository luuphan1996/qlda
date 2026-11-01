-- Quyền nghiệp vụ bổ sung: chỉ thêm bảng, không sửa user/role hiện có.
-- Dùng cùng khóa trong identity bootstrap để tránh DDL đồng thời giữa hai service.
SELECT pg_advisory_xact_lock(76432025);
CREATE TABLE IF NOT EXISTS identity_business_access_versions (
  user_id UUID PRIMARY KEY,
  version BIGINT NOT NULL DEFAULT 0,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  changed_by UUID
);
CREATE TABLE IF NOT EXISTS identity_business_permission_grants (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  permission TEXT NOT NULL CHECK (permission IN (
    'cost.payment.pm_review','cost.payment.final_review',
    'cost.travel.pm_review','cost.travel.final_review',
    'attendance.update','attendance.review_day'
  )),
  project_id UUID NOT NULL,
  granted_by UUID NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  revoked_at TIMESTAMPTZ,
  revoked_by UUID
);
-- Không FK tới projects/identity_users: hai service bootstrap độc lập; API khóa và
-- kiểm tra user/project trước ghi. Lưu lịch sử sau xóa user không tạo lại quyền vì
-- mọi xác thực luôn cần user active có đúng UUID trong identity_users.
CREATE UNIQUE INDEX IF NOT EXISTS idx_business_grants_active
  ON identity_business_permission_grants(user_id,permission,project_id)
  WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_business_grants_user
  ON identity_business_permission_grants(user_id) WHERE revoked_at IS NULL;

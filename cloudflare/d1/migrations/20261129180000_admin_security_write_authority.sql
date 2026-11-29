-- ADMIN D1 indexes for authenticated account moderation, reporting and support writes.
CREATE INDEX IF NOT EXISTS idx_account_suspensions_active_user ON account_suspensions(user_id, revoked_at, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_sns_user_reports_status_created ON sns_user_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sns_user_reports_reporter_target_status ON sns_user_reports(reporter_id, target_user_id, status);
CREATE INDEX IF NOT EXISTS idx_admin_messages_published_created ON admin_messages(published, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_suspension_appeals_user_suspension ON account_suspension_appeals(user_id, suspension_id);
CREATE INDEX IF NOT EXISTS idx_account_suspension_appeals_suspension_id ON account_suspension_appeals(suspension_id);
CREATE INDEX IF NOT EXISTS idx_account_suspension_appeal_messages_appeal_created ON account_suspension_appeal_messages(appeal_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_admin_users_role_created ON admin_users(role, created_at);

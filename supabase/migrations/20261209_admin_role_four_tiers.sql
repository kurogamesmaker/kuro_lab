-- Keep the four-tier KUROADMIN role model accepted by the canonical table.
-- Existing OWNER and ADMIN records remain unchanged.
ALTER TABLE public.admin_users
  DROP CONSTRAINT IF EXISTS admin_users_role_check;

ALTER TABLE public.admin_users
  ADD CONSTRAINT admin_users_role_check
  CHECK (role IN ('owner', 'admin', 'moderator', 'support'));

-- Retire the legacy KURO PRO and tiered-plan system.
-- Earlier migrations are intentionally preserved as immutable history; this
-- final migration ensures a fresh database replay does not recreate the tables.
DROP TABLE IF EXISTS public.pro_user_controls CASCADE;
DROP TABLE IF EXISTS public.pro_invitations CASCADE;
DROP TABLE IF EXISTS public.pro_applications CASCADE;
DROP TABLE IF EXISTS public.pro_memberships CASCADE;
DROP TABLE IF EXISTS public.portal_announcements CASCADE;

-- IP BAN ownership moved to Cloudflare ADMIN D1.
-- Keep the historical tables for parity/rollback inspection, but prevent
-- authenticated clients and service-role callers from invoking the old
-- Supabase check or management RPCs and creating a second write path.

REVOKE ALL ON FUNCTION public.kuro_ip_ban_check(text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kuro_ip_ban_admin_list() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kuro_ip_ban_admin_logs(integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kuro_ip_ban_admin_create(text, text, text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kuro_ip_ban_admin_revoke(uuid) FROM PUBLIC, anon, authenticated, service_role;

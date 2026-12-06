-- Keep verified external-account rows bound to provider-owned identity data.
ALTER TABLE public.account_external_account_verifications
  ADD COLUMN IF NOT EXISTS provider_account_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS provider_profile_url text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS account_external_account_verifications_provider_account_unique
  ON public.account_external_account_verifications (provider, provider_account_id)
  WHERE provider_account_id <> '';

CREATE OR REPLACE FUNCTION private.kuro_invalidate_external_account_verification_on_edit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.service_name IS DISTINCT FROM NEW.service_name
     OR OLD.account_name IS DISTINCT FROM NEW.account_name
     OR OLD.profile_url IS DISTINCT FROM NEW.profile_url THEN
    DELETE FROM public.account_external_account_verifications
    WHERE account_id = OLD.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.kuro_invalidate_external_account_verification_on_edit()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS kuro_invalidate_external_account_verification_on_edit
  ON public.account_external_accounts;

CREATE TRIGGER kuro_invalidate_external_account_verification_on_edit
  AFTER UPDATE OF service_name, account_name, profile_url
  ON public.account_external_accounts
  FOR EACH ROW
  WHEN (
    OLD.service_name IS DISTINCT FROM NEW.service_name
    OR OLD.account_name IS DISTINCT FROM NEW.account_name
    OR OLD.profile_url IS DISTINCT FROM NEW.profile_url
  )
  EXECUTE FUNCTION private.kuro_invalidate_external_account_verification_on_edit();

-- Server-verified OAuth ownership records for shared external accounts.
CREATE TABLE IF NOT EXISTS public.account_external_account_verifications (
  account_id uuid PRIMARY KEY REFERENCES public.account_external_accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('discord', 'github', 'google', 'apple')),
  identity_id text NOT NULL CHECK (char_length(identity_id) BETWEEN 1 AND 255),
  provider_username text NOT NULL DEFAULT '' CHECK (char_length(provider_username) <= 80),
  verified_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT account_external_account_verifications_provider_identity_unique UNIQUE (provider, identity_id)
);

COMMENT ON TABLE public.account_external_account_verifications IS
  'サーバー側でSupabase Authの連携済みOAuth identityを照合した外部アカウント本人確認記録。';
COMMENT ON COLUMN public.account_external_account_verifications.identity_id IS
  'Supabase Authが発行する連携identity ID。公開APIでは参照不可。';

ALTER TABLE public.account_external_account_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_external_account_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT (account_id, provider, provider_username, verified_at)
  ON TABLE public.account_external_account_verifications TO anon, authenticated;
GRANT ALL ON TABLE public.account_external_account_verifications TO service_role;

CREATE POLICY "Users can read visible external account verifications"
  ON public.account_external_account_verifications
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.account_external_accounts AS account
      WHERE account.id = account_id
        AND (
          account.is_public = true
          OR account.user_id = (SELECT auth.uid())
        )
    )
  );

CREATE INDEX IF NOT EXISTS account_external_account_verifications_user_idx
  ON public.account_external_account_verifications (user_id, verified_at DESC);

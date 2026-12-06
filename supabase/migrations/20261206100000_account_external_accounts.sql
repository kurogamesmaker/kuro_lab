-- KUROLAB shared account external links. These are user-entered profile references, not OAuth identities.
CREATE TABLE IF NOT EXISTS public.account_external_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('game', 'social', 'streaming', 'other')),
  service_name text NOT NULL CHECK (char_length(btrim(service_name)) BETWEEN 1 AND 40),
  account_name text NOT NULL CHECK (char_length(btrim(account_name)) BETWEEN 1 AND 80),
  profile_url text NOT NULL DEFAULT '' CHECK (
    profile_url = '' OR (
      char_length(profile_url) <= 500
      AND profile_url ~* '^https://[^[:space:]]+$'
    )
  ),
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.account_external_accounts IS
  'KUROLABユーザーが手動登録する外部ゲーム・SNS・配信アカウント。OAuth認証済みを意味しない。';
COMMENT ON COLUMN public.account_external_accounts.is_public IS
  'trueの場合のみ公開プロフィールに表示する。初期値は非公開。';

CREATE INDEX IF NOT EXISTS account_external_accounts_user_updated_idx
  ON public.account_external_accounts (user_id, updated_at DESC);

ALTER TABLE public.account_external_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_external_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.account_external_accounts TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.account_external_accounts TO authenticated;

CREATE POLICY "Public can view public external accounts"
  ON public.account_external_accounts
  FOR SELECT
  TO anon, authenticated
  USING (
    is_public = true
    OR (SELECT auth.uid()) = user_id
  );

CREATE POLICY "Users can create their own external accounts"
  ON public.account_external_accounts
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can update their own external accounts"
  ON public.account_external_accounts
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users can delete their own external accounts"
  ON public.account_external_accounts
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "kuro_require_live_auth_user"
  ON public.account_external_accounts
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING ((SELECT private.kuro_auth_user_exists()))
  WITH CHECK ((SELECT private.kuro_auth_user_exists()));

-- KURO SNS profile data is canonical in public.profiles, never D1 or user_metadata.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS website text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS social_links jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.handle_new_kuro_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  requested_username text;
  requested_display_name text;
BEGIN
  requested_username := COALESCE(
    NEW.raw_user_meta_data ->> 'username',
    NEW.raw_user_meta_data ->> 'handle'
  );

  IF requested_username IS NULL
     OR requested_username !~ '^[A-Za-z0-9_]{3,24}$' THEN
    requested_username :=
      'kuro_' || SUBSTR(REPLACE(NEW.id::text, '-', ''), 1, 12);
  END IF;

  requested_display_name := NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'name'), '');
  IF requested_display_name IS NULL THEN
    requested_display_name := requested_username;
  END IF;

  INSERT INTO public.profiles (id, username, display_name, bio)
  VALUES (NEW.id, requested_username, LEFT(requested_display_name, 60), '')
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;

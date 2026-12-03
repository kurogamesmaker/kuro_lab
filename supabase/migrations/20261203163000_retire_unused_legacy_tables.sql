-- Retire legacy tables confirmed unused by the current application.
-- Username identity is resolved through public.profiles and Supabase Auth.
-- Keep kuro_username_auth_rate_limits: its rate-limit function/state remain separate.
-- The old TicTacToe archives were empty in PostgreSQL; migrated aggregates are retained in verified tables.
DROP TABLE public.kuro_username_accounts;
DROP TABLE public.game_tictactoe_events_archive;
DROP TABLE public.game_tictactoe_stats_archive;

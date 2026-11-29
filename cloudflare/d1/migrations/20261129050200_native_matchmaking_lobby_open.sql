-- Track whether a matched UNON lobby is still accepting late arrivals.
ALTER TABLE kuro_d1_matchmaking_queue
  ADD COLUMN lobby_open INTEGER NOT NULL DEFAULT 1;

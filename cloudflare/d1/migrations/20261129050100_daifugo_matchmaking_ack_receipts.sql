-- Retain a matched Daifugo ticket until both players acknowledge receipt.
ALTER TABLE kuro_d1_matchmaking_queue ADD COLUMN acknowledged_at TEXT;

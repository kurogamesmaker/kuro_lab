import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("UNON exposes a host-only SDK AI panel backed by its Durable Object join action", async () => {
  const sdk = await read("../game-studio/kurog-online.js");
  assert.match(sdk, /function attachUnonAiLobbyControl\(/);
  assert.match(sdk, /String\(room\.room\.host_user_id \|\| ""\) !== String\(session\.user\.id\)/);
  assert.match(sdk, /room\.addAiOpponent\(\{ difficulty: select\.value \}\)/);
  assert.match(sdk, /AI_DISABLED/);
});

test("Seven and Daifugo expose the D1 AI panel only after server status confirms host and capacity", async () => {
  const launcher = await read("../games/play/launcher.js");
  const worker = await read("../worker.js");
  assert.match(launcher, /kuroBuildD1AiOpponentRuntime/);
  assert.match(launcher, /kuro-ai-opponent-status/);
  assert.match(launcher, /kuro-ai-opponent-request/);
  assert.match(launcher, /data\.isHost\|\|!data\.isMember\|\|!data\.isWaiting\|\|!data\.hasCapacity/);
  assert.match(worker, /action === "ai_status"/);
  assert.match(worker, /isHost: String\(room\.host_user_id \|\| ""\) === userId/);
  assert.match(worker, /isMember: Boolean\(member\)/);
  assert.match(worker, /hasCapacity: Number\(room\.player_count \|\| 0\) < limit/);
});

test("D1 AI join resolves a six-character room code and enforces saved server-side game settings", async () => {
  const worker = await read("../worker.js");
  assert.match(worker, /SELECT id FROM game_online_rooms WHERE game_id=\? AND room_code=\? LIMIT 1/);
  assert.match(worker, /getKuroAiGameSettings\(runtimeSettings, gameId\)/);
  assert.match(worker, /if \(gameSettings\.enabled !== true\) return \{ error: "ai_disabled", status: 403 \}/);
  assert.match(worker, /if \(!validRoomId\) return json\(\{ error: "room_not_found" \}, 404\)/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DAIFUGO_AI_PLAYER_ID, isPersistableDaifugoResultUserId, hasDaifugoAiParticipant } from "../supabase/functions/kurogames-online/daifugo-result-sink.mjs";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("UNON and Daifugo preserve human matchmaking for 30 seconds before AI fallback", async () => {
  const sdk = await read("../game-studio/kurog-online.js");
  assert.match(sdk, /KURO_AI_AUTO_MATCH_WAIT_MS = 30000/);
  assert.match(sdk, /beginKuroAiMatchSearch\("daifugo"\)/);
  assert.match(sdk, /beginKuroAiMatchSearch\("unon"\)/);
  assert.match(sdk, /maybeUseKuroAiAutomaticMatch\("daifugo"/);
  assert.match(sdk, /maybeUseKuroAiAutomaticMatch\("unon"/);
  assert.match(sdk, /addAiOpponent\(\{ difficulty: state\.difficulty \|\| KURO_AI_AUTO_MATCH_DIFFICULTY \}\)/);
});

test("automatic fallback checks a human reservation before it creates an AI room", async () => {
  const sdk = await read("../game-studio/kurog-online.js");
  const cancelDaifugo = sdk.indexOf('invoke("daifugo_matchmaking_cancel", { preserveMatched: true })');
  const cancelUnon = sdk.indexOf('invoke("unon_matchmaking_cancel", { ruleMode: ruleMode, preserveMatched: true })');
  const humanCheck = sdk.indexOf("if (humanResult && humanResult.status === \"matched\")");
  const createRoom = sdk.indexOf("room = await KuroGames.multiplayer.createRoom", humanCheck);
  assert.ok(cancelDaifugo >= 0);
  assert.ok(cancelUnon >= 0);
  assert.ok(humanCheck > cancelDaifugo && humanCheck > cancelUnon);
  assert.ok(createRoom > humanCheck);
  assert.match(sdk, /ai_join/);
  assert.match(sdk, /daifugo_matchmaking_cancel/);
});

test("disabled or failed AI re-queues human matchmaking instead of leaving an empty room", async () => {
  const sdk = await read("../game-studio/kurog-online.js");
  assert.match(sdk, /function isKuroAiDisabledError/);
  assert.match(sdk, /async function resumeKuroHumanMatchmaking/);
  assert.match(sdk, /state\.blocked = true/);
  assert.match(sdk, /invoke\("matchmaking_join"\)/);
  assert.match(sdk, /invoke\("unon_matchmaking_join", \{ ruleMode: ruleMode \}\)/);
  assert.match(sdk, /disposeKuroAiFallbackRoom\(room\)/);
  assert.match(sdk, /return await resumeKuroHumanMatchmaking\(kind, ruleMode\)/);
});

test("D1 AI join returns the refreshed room roster for the normal lobby", async () => {
  const worker = await read("../worker.js");
  assert.match(worker, /const members = await getKuroD1OnlineRoomMembers\(onlineDb, roomId, true\)/);
  assert.match(worker, /room: room \? \{ \.\.\.room, game_data: parseKuroD1OnlineJson/);
  assert.match(worker, /"ai_join", "ai_status"/);
});

test("D1 cancel handlers can preserve a matched human reservation at the AI timeout boundary", async () => {
  const worker = await read("../worker.js");
  const launcher = await read("../games/play/launcher.js");
  assert.match(worker, /if \(body\.preserveMatched === true\)/);

  assert.match(launcher, /action:"sevens_matchmaking_cancel",preserveMatched:msg\.preserveMatched===true/);
  assert.match(launcher, /getKuroGameAuthSession\(\)/);
});

test("Seven waits for humans then requests AI through the authenticated parent bridge", async () => {
  const sevens = await read("../game-source/published/kuro-game-mwslp23x--4ccccb72-d5db-4098-a7d4-1c28a0755e7b/shared.js");
  assert.match(sevens, /SEVENS_AI_MATCH_WAIT_MS=30000/);
  assert.match(sevens, /sevensPreserveHumanReservation\(\)/);
  assert.match(sevens, /kuro-ai-opponent-request/);
  assert.match(sevens, /kuro-sevens-matchmaking-cancel-request/);
  assert.match(sevens, /sevensRequest\('room_create',\{maxPlayers:4\}\)/);
  assert.match(sevens, /sevensRequest\('sevens_matchmaking_join'\)/);
  assert.match(sevens, /result\.autoAi/);
});

test("KURO Admin documents the production AI gate for automatic matchmaking", async () => {
  const admin = await read("../admin/index.html");
  assert.match(admin, /人間の対戦相手を30秒優先検索/);
  assert.match(admin, /KURO_AI_ENABLED/);
  assert.match(admin, /実装済み/);
});


test("Daifugo AI system identity is excluded from Auth-linked result persistence", () => {
  assert.equal(DAIFUGO_AI_PLAYER_ID, "00000000-0000-4000-8000-0000000000a1");
  assert.equal(isPersistableDaifugoResultUserId(DAIFUGO_AI_PLAYER_ID), false);
  assert.equal(isPersistableDaifugoResultUserId("12ac892d-1392-40cf-9fd2-6b2580501e26"), true);
});


test("UNON automatic AI join waits until the game client has initialized its lobby", async () => {
  const sdk = await read("../game-studio/kurog-online.js");
  const unon = await read("../game-source/published/kuro-game-mwr4r29p--faa155cb-2143-4361-9a96-dc759d334e46/extra.js");
  const fallbackStart = sdk.indexOf("async function tryKuroAiAutomaticMatch");
  const deferredJoin = sdk.indexOf('if (kind === "unon") {', fallbackStart);
  const genericJoin = sdk.indexOf("await room.addAiOpponent({ difficulty: state.difficulty || KURO_AI_AUTO_MATCH_DIFFICULTY })", fallbackStart);
  assert.ok(fallbackStart >= 0 && deferredJoin > fallbackStart);
  assert.ok(genericJoin > deferredJoin);
  assert.match(sdk, /autoAiPending: true/);
  assert.match(unon, /await setRoom\(conn,uiMembers\(conn\.getPlayers\(\)\),"match"\);\s*if\(res\.autoAiPending===true\)/);
  assert.match(unon, /await conn\.addAiOpponent\(\{difficulty:"normal"\}\)/);
});

test("opaque sandbox origins use the authenticated parent ticket relay first", async () => {
  const sdk = await read("../game-studio/kurog-online.js");
  assert.match(sdk, /window\.location\.origin === "null" && window\.parent !== window/);
  assert.match(sdk, /const bridged = await requestParentDurableTicket\(roomData\)/);
});


test("UNON automatic matchmaking never exposes the manual AI difficulty panel", async () => {
  const sdk = await read("../game-studio/kurog-online.js");
  assert.match(sdk, /async function connectRoom\(roomData, members, options\)/);
  assert.match(sdk, /if \(!disableUnonAiControls\) attachUnonAiLobbyControl\(connection, session\)/);
  assert.match(sdk, /connectRoom\(result\.room, result\.members \|\| \[\], \{ disableUnonAiControls: true \}\)/);
  assert.match(sdk, /automaticMatch: kind === "unon"/);
  assert.match(sdk, /disableUnonAiControls: options\.automaticMatch === true/);
});

test("AI release auto-match respects the configured four-seat cap and separates AI-only games from human queues", async () => {
  const worker = await read("../worker.js");
  const runtime = await read("../kuro-ai/runtime-config.mjs");
  assert.match(runtime, /includes\(game\.gameId\) \? 4 : 1/);
  assert.match(worker, /Math\.min\(4, Number\(aiSettings\.maxAiPerRoom\)/);
  assert.equal((worker.match(/AND EXISTS\(SELECT 1 FROM selected WHERE is_ai=0\)/g) || []).length, 2);
  assert.match(worker, /JOIN kuro_ai_release_job_options o ON o\.job_id=j\.id AND o\.allow_ai_only=1/);
});

test("test-mode release bots stay out of autonomous and human matchmaking until explicitly enabled", async () => {
  const worker = await read("../worker.js");
  assert.match(worker, /const testJobFilter = runtime\.testReleaseEnabled === true \? "" : "AND j\.test_mode=0 "/);
  assert.match(worker, /runtime\.testReleaseEnabled === true \? "" : "AND j\.test_mode=0 "/);
  assert.equal((worker.match(/AND \(\?=1 OR j\.test_mode=0\)\)\)/g) || []).length, 2);
  assert.match(worker, /AND b\.status IN \('waiting','matched'\) AND j\.status='active'/);
});
 
test("D1 matchmaking releases closed-room and timed-out materialization reservations before reuse", async () => {
  const worker = await read("../worker.js");
  assert.equal((worker.match(/Release completed or abandoned reservations/g) || []).length, 2);
  assert.doesNotMatch(worker, /DELETE FROM kuro_d1_matchmaking_queue q\b/);
  assert.match(worker, /r\.status='closed'/);
  assert.match(worker, /matched_at<\?/);
  assert.match(worker, /Date\.now\(\) - 2 \* 60 \* 1000/);
});

test("Seven removes only the departing member and closes lobbies with fewer than two players", async () => {
  const sevens = await read("../game-source/published/kuro-game-mwslp23x--4ccccb72-d5db-4098-a7d4-1c28a0755e7b/shared.js");
  assert.match(sevens, /M\.state==='search'[\s\S]*?sevensRequest\('sevens_matchmaking_cancel'\)/);
  assert.match(sevens, /sevensRequest\('sevens_matchmaking_cancel'\)/);
  const worker = await read("../worker.js");
  assert.match(worker, /DELETE FROM kuro_d1_matchmaking_queue WHERE game_id=\(SELECT game_id FROM game_online_rooms WHERE id=\? LIMIT 1\)/);
  assert.match(worker, /player_count=\(SELECT COUNT\(\*\) FROM game_online_room_members WHERE room_id=\?\)/);
  assert.match(worker, /Number\(sevensRoom\.member_count \|\| 0\) < 2/);
  assert.match(worker, /roomPreserved: updatedRoom\?\.status === "waiting"/);
});

test("scheduled Worker hard-disables permanent AI pools and autonomous matchmaking", async () => {
  const worker = await read("../worker.js");
  assert.match(worker, /ai_autonomous_hard_kill_switch/);
  assert.doesNotMatch(worker, /runKuroAiAutonomousMatches\(env, aiRuntimeSettings\)/);
  assert.doesNotMatch(worker, /aiRuntimeSettings = await readKuroAiRuntimeSettings\(env\?\.KURO_GAME_ONLINE_DB, env\)/);
  assert.match(worker, /Normal authenticated human-vs-human game requests are unaffected/);
});

test("native D1 matchmaking binds every AI seat-cap placeholder in order", async () => {
  const worker = await read("../worker.js");
  const start = worker.indexOf("const reservationRoomId = crypto.randomUUID();");
  const end = worker.indexOf("current = await queue.prepare(", start);
  assert.ok(start >= 0 && end > start);
  const block = worker.slice(start, end);
  const sqlStart = block.indexOf('"WITH ranked AS ("');
  const bindStart = block.indexOf(").bind(", sqlStart);
  const bindEnd = block.indexOf(").all();", bindStart);
  assert.ok(sqlStart >= 0 && bindStart > sqlStart && bindEnd > bindStart);
  const sql = block.slice(sqlStart, bindStart);
  const bind = block.slice(bindStart + ").bind(".length, bindEnd);
  const placeholders = (sql.match(/\?/g) || []).length;
  const argumentsCount = bind.split(",").map(value => value.trim()).filter(Boolean).length;
  assert.equal(placeholders, 13);
  assert.equal(argumentsCount, placeholders);
  assert.match(bind, /maxAiPerRoom,\s*allowTestRelease,\s*maxAiPerRoom,\s*userId,\s*waitBefore/);
});


test("Daifugo AI is detected in every placement, not only winner or last place", () => {
  const humanWinner = "12ac892d-1392-40cf-9fd2-6b2580501e26";
  const humanLoser = "558d36ad-8074-4ea9-8c6c-4c57597ab42e";
  const aiSecond = DAIFUGO_AI_PLAYER_ID;
  const aiThird = "00000000-0000-4000-8000-0000000000b2";

  assert.equal(hasDaifugoAiParticipant(
    [humanWinner, aiSecond, aiThird, humanLoser], humanWinner, humanLoser
  ), true);
  assert.equal(hasDaifugoAiParticipant(
    [humanWinner, humanLoser], humanWinner, humanLoser
  ), false);
  // Backward compatibility while an older Worker version is being deployed.
  assert.equal(hasDaifugoAiParticipant([], aiSecond, humanLoser), true);
});

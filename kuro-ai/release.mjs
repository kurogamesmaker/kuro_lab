import { handleKuroD1AdminCheck } from "../kuro-security-d1.js";
import { getKuroAiGameSettings, readKuroAiRuntimeSettings } from "./runtime-config.mjs";

const SEVENS_GAME_ID = "4ccccb72-d5db-4098-a7d4-1c28a0755e7b";
const DAIFUGO_GAME_ID = "2eb37847-1b7e-43e4-ad98-901d5b830ac4";
const SUPPORTED_QUEUE_GAMES = new Set([SEVENS_GAME_ID, DAIFUGO_GAME_ID]);
const DIFFICULTIES = new Set(["easy", "normal", "hard", "expert"]);
const ALLOWED_ORIGINS = new Set(["https://kurolab.cc.cd", "https://admin.kurolab.cc.cd"]);
const MAX_RELEASE_COUNT = 1000;

function reply(data, status = 200, origin = null) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(data), { status, headers });
}

function syntheticAiId() {
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(-12);
  return "00000000-0000-4000-8000-" + suffix;
}

async function requireAdmin(request, env, checkAdmin) {
  const headers = new Headers(request.headers);
  headers.delete("Origin");
  const response = await checkAdmin(new Request(request.url, { method: "GET", headers }), env);
  const auth = await response.json().catch(() => ({}));
  if (!response.ok || auth?.isAdmin !== true) {
    return { response: reply({ error: auth?.error || "管理者権限が必要です。" }, response.status || 403) };
  }
  return { auth };
}

async function readJobs(database) {
  const rows = await database.prepare(
    "SELECT j.id,j.game_id,j.requested_count,j.difficulty,j.test_mode,j.status,j.created_at,j.updated_at,j.stopped_at," +
    "SUM(CASE WHEN b.status='waiting' THEN 1 ELSE 0 END) AS waiting_count," +
    "SUM(CASE WHEN b.status='matched' THEN 1 ELSE 0 END) AS matched_count," +
    "SUM(CASE WHEN b.status='playing' THEN 1 ELSE 0 END) AS playing_count," +
    "SUM(CASE WHEN b.status='completed' THEN 1 ELSE 0 END) AS completed_count," +
    "SUM(CASE WHEN b.status='stopped' THEN 1 ELSE 0 END) AS stopped_count," +
    "SUM(CASE WHEN b.status='failed' THEN 1 ELSE 0 END) AS failed_count " +
    "FROM kuro_ai_release_jobs j LEFT JOIN kuro_ai_release_bots b ON b.job_id=j.id " +
    "GROUP BY j.id ORDER BY j.created_at DESC LIMIT 30"
  ).all();
  return (Array.isArray(rows?.results) ? rows.results : []).map(row => ({
    id: String(row.id),
    gameId: String(row.game_id),
    requestedCount: Number(row.requested_count || 0),
    difficulty: String(row.difficulty || "normal"),
    testMode: Number(row.test_mode) === 1,
    status: String(row.status || "unknown"),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    stoppedAt: row.stopped_at || null,
    counts: {
      waiting: Number(row.waiting_count || 0),
      matched: Number(row.matched_count || 0),
      playing: Number(row.playing_count || 0),
      completed: Number(row.completed_count || 0),
      stopped: Number(row.stopped_count || 0),
      failed: Number(row.failed_count || 0)
    }
  }));
}

export async function handleKuroAiAdminRelease(request, env, deps = {}) {
  const origin = request.headers.get("Origin");
  const respond = (data, status = 200) => reply(data, status, origin);
  if (origin && !ALLOWED_ORIGINS.has(origin)) return respond({ error: "Origin not allowed" }, 403);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Vary": "Origin"
    } });
  }
  if (!["GET", "POST"].includes(request.method)) return respond({ error: "Method not allowed" }, 405);

  const authResult = await requireAdmin(request, env, deps.checkAdmin || handleKuroD1AdminCheck);
  if (authResult.response) return authResult.response;
  const database = env?.KURO_GAME_ONLINE_DB;
  if (!database) return respond({ error: "オンライン対戦D1に接続できません。" }, 503);

  if (request.method === "GET") {
    try {
      return respond({ ok: true, jobs: await readJobs(database), checkedAt: new Date().toISOString() });
    } catch (error) {
      return respond({ error: "AI放出状況を読み込めません。", detail: String(error?.message || error).slice(0, 160) }, 503);
    }
  }

  let body;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 12000) return respond({ error: "request_too_large" }, 413);
    body = JSON.parse(raw || "null");
  } catch (_) {
    return respond({ error: "invalid_json" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return respond({ error: "invalid_request" }, 400);

  const action = String(body.action || "create");
  const actor = String(authResult.auth.userId || authResult.auth.user?.id || "admin").slice(0, 128);
  const now = new Date().toISOString();

  if (action === "stop" || action === "pause" || action === "resume") {
    const jobId = String(body.jobId || "");
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) return respond({ error: "invalid_job_id" }, 400);
    const job = await database.prepare("SELECT id,status FROM kuro_ai_release_jobs WHERE id=? LIMIT 1").bind(jobId).first();
    if (!job) return respond({ error: "release_job_not_found" }, 404);
    const nextStatus = action === "stop" ? "stopped" : action === "pause" ? "paused" : "active";
    try {
      if (action === "stop") {
        await database.batch([
          database.prepare("UPDATE kuro_ai_release_jobs SET status=?,updated_at=?,stopped_at=? WHERE id=?")
            .bind(nextStatus, now, now, jobId),
          database.prepare(
            "DELETE FROM kuro_d1_matchmaking_queue WHERE game_id=? AND status='waiting' " +
            "AND user_id IN (SELECT user_id FROM kuro_ai_release_bots WHERE job_id=? AND status='waiting')"
          ).bind(String(job.game_id), jobId),
          database.prepare(
            "UPDATE kuro_ai_release_bots SET status='stopped',updated_at=? WHERE job_id=? AND status='waiting'"
          ).bind(now, jobId)
        ]);
      } else {
        await database.prepare(
          "UPDATE kuro_ai_release_jobs SET status=?,updated_at=? WHERE id=?"
        ).bind(nextStatus, now, jobId).run();
      }
      return respond({ ok: true, jobId, status: nextStatus, jobs: await readJobs(database) });
    } catch (error) {
      return respond({ error: "AI放出ジョブを更新できませんでした。", detail: String(error?.message || error).slice(0, 160) }, 503);
    }
  }

  if (action !== "create") return respond({ error: "unsupported_action" }, 400);
  const gameId = String(body.gameId || "");
  if (!SUPPORTED_QUEUE_GAMES.has(gameId)) {
    return respond({ error: "このゲームのAIマッチング放出はまだ対応していません。七ならべ・大富豪を選択してください。" }, 400);
  }
  const requestedCount = Math.floor(Number(body.count));
  if (!Number.isSafeInteger(requestedCount) || requestedCount < 1 || requestedCount > MAX_RELEASE_COUNT) {
    return respond({ error: "放出数は1〜1000体で指定してください。" }, 400);
  }
  const difficulty = DIFFICULTIES.has(body.difficulty) ? body.difficulty : "normal";
  const testMode = body.testMode !== false;
  let settings;
  try { settings = await readKuroAiRuntimeSettings(database, env); }
  catch (error) { return respond({ error: "AI運用設定を読み込めません。", detail: String(error?.message || error).slice(0, 120) }, 503); }
  const gameSettings = getKuroAiGameSettings(settings, gameId);
  if (gameSettings.enabled !== true) return respond({ error: "AI全体または対象ゲームの稼働がOFFです。" }, 409);
  const seats = [SEVENS_GAME_ID, DAIFUGO_GAME_ID].includes(gameId) ? 3 : 1;
  if (gameSettings.maxAiPerRoom < 1) return respond({ error: "このゲームの1試合AI上限が0です。" }, 409);

  const jobId = crypto.randomUUID();
  const statements = [
    database.prepare(
      "INSERT INTO kuro_ai_release_jobs(id,game_id,requested_count,difficulty,test_mode,status,created_by,created_at,updated_at) " +
      "VALUES(?,?,?,?,?,'active',?,?,?)"
    ).bind(jobId, gameId, requestedCount, difficulty, testMode ? 1 : 0, actor, now, now)
  ];
  const bots = [];
  for (let index = 0; index < requestedCount; index++) {
    const userId = syntheticAiId();
    const label = "KURO AI " + userId.slice(-4).toUpperCase();
    const username = "kuro_ai_" + userId.slice(-12);
    bots.push({ userId, label, username });
  }

  try {
    await database.batch(statements);
    for (let offset = 0; offset < bots.length; offset += 25) {
      const chunk = bots.slice(offset, offset + 25);
      const batch = [];
      for (const bot of chunk) {
        batch.push(database.prepare(
          "INSERT INTO profiles(id,username,display_name,bio,avatar_url,created_at,updated_at,official_follow_initialized,kuro_id) " +
          "VALUES(?,?,?, ?,NULL,?,?,1,?)"
        ).bind(bot.userId, bot.username, bot.label, testMode ? "KURO GAMESの試運転用システムAI" : "KURO GAMESのシステムAI",
          now, now, "KAI-" + bot.userId.slice(-6).toUpperCase()));
        batch.push(database.prepare(
          "INSERT INTO kuro_ai_release_bots(user_id,job_id,game_id,status,difficulty,test_mode,created_at,updated_at) " +
          "VALUES(?,?,?,'waiting',?,?,?,?)"
        ).bind(bot.userId, jobId, gameId, difficulty, testMode ? 1 : 0, now, now));
        batch.push(database.prepare(
          "INSERT INTO kuro_d1_matchmaking_queue(game_id,user_id,status,room_id,created_at,last_seen_at,matched_at,match_rule,acknowledged_at) " +
          "VALUES(?,?,'waiting',NULL,?,?,NULL,'official',NULL)"
        ).bind(gameId, bot.userId, now, now));
      }
      await database.batch(batch);
    }
    return respond({
      ok: true,
      jobId,
      gameId,
      count: requestedCount,
      difficulty,
      testMode,
      maxAiPerRoom: Math.min(seats, gameSettings.maxAiPerRoom),
      jobs: await readJobs(database)
    });
  } catch (error) {
    await database.batch([
      database.prepare("UPDATE kuro_ai_release_jobs SET status='failed',updated_at=? WHERE id=?").bind(now, jobId),
      database.prepare(
        "DELETE FROM kuro_d1_matchmaking_queue WHERE game_id=? AND status='waiting' " +
        "AND user_id IN (SELECT user_id FROM kuro_ai_release_bots WHERE job_id=? AND status='waiting')"
      ).bind(gameId, jobId),
      database.prepare("UPDATE kuro_ai_release_bots SET status='failed',updated_at=? WHERE job_id=?").bind(now, jobId)
    ]).catch(() => {});
    return respond({ error: "AIをマッチング待機キューへ放出できませんでした。", detail: String(error?.message || error).slice(0, 180) }, 503);
  }
}

import { handleKuroD1AdminCheck } from "../kuro-security-d1.js";

const AI_PLAYER_ID = "00000000-0000-4000-8000-0000000000a1";
const ONLINE_ROOM_HEALTH_URL = "https://kuro-online-room.kurogamesmaker.workers.dev/health";
const GAME_LIST = [
  { gameId: "faa155cb-2143-4361-9a96-dc759d334e46", name: "UNON", runtime: "Durable Objects", gate: "unon" },
  { gameId: "4ccccb72-d5db-4098-a7d4-1c28a0755e7b", name: "七ならべ", runtime: "Cloudflare D1", gate: "d1" },
  { gameId: "2eb37847-1b7e-43e4-ad98-901d5b830ac4", name: "大富豪", runtime: "Cloudflare D1", gate: "d1" }
];

const ALLOWED_ORIGINS = new Set(["https://kurolab.cc.cd", "https://admin.kurolab.cc.cd"]);

function json(data, status = 200, origin = null) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return new Response(JSON.stringify(data), { status, headers });
}

export async function handleKuroAiAdminStatus(request, env, deps = {}) {
  const origin = request.headers.get("Origin");
  const reply = (data, status = 200) => json(data, status, origin);
  if (request.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed" }, 403);
    return new Response(null, { status: 204, headers: {
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Vary": "Origin"
    } });
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) return reply({ error: "Origin not allowed" }, 403);
  if (request.method !== "GET") return reply({ error: "Method not allowed" }, 405);

  const checkAdmin = deps.checkAdmin || handleKuroD1AdminCheck;
  let checkResponse;
  try {
    const headers = new Headers(request.headers);
    headers.delete("Origin");
    checkResponse = await checkAdmin(new Request(request.url, { method: "GET", headers }), env);
  } catch (error) {
    return reply({ error: "管理者権限を確認できませんでした。", detail: String(error?.message || error).slice(0, 160) }, 503);
  }
  const auth = await checkResponse.json().catch(() => ({}));
  if (!checkResponse.ok || auth?.isAdmin !== true) {
    return reply({ error: auth?.error || "管理者権限が必要です。" }, checkResponse.status || 403);
  }

  const onlineDb = env?.KURO_GAME_ONLINE_DB;
  if (!onlineDb) return reply({ error: "オンライン対戦D1に接続できません。" }, 503);

  let activeRows = [];
  let roomStatsAvailable = true;
  try {
    const result = await onlineDb.prepare(
      "SELECT r.game_id AS game_id, r.status AS status, COUNT(DISTINCT r.id) AS room_count " +
      "FROM game_online_rooms r INNER JOIN game_online_room_members m ON m.room_id=r.id " +
      "WHERE m.user_id=? AND r.status IN ('waiting','playing') GROUP BY r.game_id,r.status"
    ).bind(AI_PLAYER_ID).all();
    activeRows = Array.isArray(result?.results) ? result.results : [];
  } catch (_) {
    // Preview D1 may intentionally point at the migration copy, which does not
    // necessarily contain online-room tables. Do not turn that into a false 0.
    roomStatsAvailable = false;
  }

  const fetchImpl = deps.fetch || fetch;
  let unonHealth = { reachable: false, enabled: null };
  try {
    const response = await fetchImpl(ONLINE_ROOM_HEALTH_URL, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000)
    });
    if (response.ok) {
      const health = await response.json().catch(() => ({}));
      unonHealth = { reachable: true, enabled: health?.aiEnabled === true };
    }
  } catch (_) {
    // A missing health response is presented as unknown, never as disabled.
  }

  const countFor = (gameId, status) => {
    const row = activeRows.find(item => item.game_id === gameId && item.status === status);
    return Math.max(0, Number(row?.room_count || 0));
  };
  const d1Enabled = env.KURO_AI_ENABLED === "true";
  const games = GAME_LIST.map(game => {
    const enabled = game.gate === "unon" ? unonHealth.enabled === true : d1Enabled;
    const waiting = countFor(game.gameId, "waiting");
    const playing = countFor(game.gameId, "playing");
    return {
      gameId: game.gameId,
      name: game.name,
      runtime: game.runtime,
      enabled,
      // UNON rooms live in Durable Objects, not in the D1 room-members table.
      roomStatsAvailable: game.gate === "d1" && roomStatsAvailable,
      activeRooms: { waiting, playing, total: waiting + playing }
    };
  });
  const activeRooms = activeRows.map(row => {
    const game = GAME_LIST.find(item => item.gameId === row.game_id);
    return {
      gameId: String(row.game_id || ""),
      gameName: game?.name || "その他",
      status: String(row.status || ""),
      statusLabel: row.status === "waiting" ? "待機中" : row.status === "playing" ? "対戦中" : String(row.status || ""),
      roomCount: Math.max(0, Number(row.room_count || 0))
    };
  });

  return reply({
    ok: true,
    checkedAt: new Date().toISOString(),
    gates: {
      d1: { reachable: true, enabled: d1Enabled },
      unon: unonHealth
    },
    games,
    activeRooms,
    activeRoomStats: { available: roomStatsAvailable },
    aiven: { persistenceConnected: false, note: "Aiven PostgreSQLのセッション・戦績保存は未接続です。" },
    results: { persisted: false, completedMatches: null },
    controls: { canChangeWorkerEnvironment: false, note: "Workerのマスターゲートは管理画面では変更せず、Cloudflare環境設定とデプロイで管理します。" }
  });
}

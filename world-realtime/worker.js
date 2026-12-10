import { DurableObject } from "cloudflare:workers";
import { normalizeWorldYaw } from "./heading.js";

// Browser traffic enters this Worker in Kurogamesmaker, then is relayed to the
// production KURO SNS API in Kurovideomaker. No browser request targets Supabase directly.
const AUTH_PROXY = "https://api.kurosns.cc.cd/api/supabase-proxy";
const SUPABASE_PROXY_PREFIX = "/supabase-proxy";
const ROOM_PROTOCOL = "kuro-world";
const AUTH_TICKET_ROOM = "__world_auth_tickets__";
const AUTH_TICKET_TTL_MS = 30_000;
const ROOM_CAPACITY = 100;
const ALLOWED_ORIGINS = new Set([
  "https://kurolab.cc.cd",
  "https://kurosns.cc.cd",
  "https://www.kurosns.cc.cd",
  "https://kurogamesmaker.github.io"
]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function parseProtocols(request) {
  return (request.headers.get("Sec-WebSocket-Protocol") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function corsJson(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Max-Age": "600",
      "Vary": "Origin"
    }
  });
}

function makeAuthTicket() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),
    (value) => value.toString(16).padStart(2, "0")).join("");
}

async function authenticateAccessToken(env, accessToken) {
  const headers = new Headers({
    Authorization: "Bearer " + accessToken,
    Accept: "application/json",
    // The Kurovideomaker API already allowlists the KURO WORLD page origin.
    Origin: "https://kurolab.cc.cd"
  });

  const authResponse = await fetch(AUTH_PROXY + "/auth/v1/user", {
    method: "GET",
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(10000)
  });
  if (!authResponse.ok) {
    const errorBody = await authResponse.clone().json().catch(() => ({}));
    // Supabase may report a malformed JWT as 403 bad_jwt; that is a normal
    // authentication rejection, not an upstream outage.
    if (authResponse.status === 403 && errorBody?.error_code === "bad_jwt") return null;
    if (authResponse.status >= 500 || authResponse.status === 403) {
      console.error("world Kurovideomaker auth proxy rejected request", {
        status: authResponse.status,
        code: String(errorBody?.error_code || errorBody?.error || errorBody?.code || "unknown")
      });
      throw new Error("AUTH_PROXY_UNAVAILABLE");
    }
    return null;
  }

  const user = await authResponse.json();
  if (!user || typeof user.id !== "string" || user.is_anonymous) return null;

  let profile = null;
  try {
    const profileUrl = new URL(AUTH_PROXY + "/rest/v1/profiles");
    profileUrl.searchParams.set("id", "eq." + user.id);
    profileUrl.searchParams.set("select", "username,display_name");
    profileUrl.searchParams.set("limit", "1");
    const profileResponse = await fetch(profileUrl, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(8000)
    });
    if (profileResponse.ok) {
      const rows = await profileResponse.json();
      profile = Array.isArray(rows) ? rows[0] : null;
    }
  } catch (error) {
    console.warn("profile lookup failed", String(error?.message || error));
  }

  const fallbackName =
    user.user_metadata?.display_name ||
    user.user_metadata?.name ||
    (typeof user.email === "string" ? user.email.split("@")[0] : "") ||
    "KURO USER";
  const name = String(profile?.display_name || profile?.username || fallbackName)
    .trim()
    .slice(0, 18) || "KURO USER";

  return { id: user.id, name };
}

const SUPABASE_PROXY_ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const SUPABASE_PROXY_ALLOWED_HEADERS = new Set([
  "authorization", "content-type", "apikey", "x-client-info", "x-supabase-api-version",
  "accept-profile", "content-profile", "prefer", "range", "cache-control", "accept",
  "x-upsert", "x-file-size", "x-metadata",
  "x-supabase-client-platform", "x-supabase-client-platform-version",
  "x-supabase-client-runtime", "x-supabase-client-runtime-version"
]);

function normalizeOrigin(value) {
  try {
    const parsed = new URL(String(value || ""));
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return "";
    return parsed.origin.toLowerCase();
  } catch {
    return "";
  }
}

function addSupabaseProxyCors(response, origin) {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS");
  headers.set("Access-Control-Allow-Headers",
    "authorization, content-type, apikey, x-client-info, x-supabase-api-version, accept-profile, content-profile, prefer, range, cache-control, accept, x-upsert, x-file-size, x-metadata, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version");
  headers.set("Access-Control-Expose-Headers", "content-range, x-total-count, preference-applied, cf-ray");
  headers.set("Access-Control-Max-Age", "600");
  headers.set("Vary", "Origin");
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function supabaseProxyJson(data, status, origin) {
  return addSupabaseProxyCors(json(data, status), origin);
}

function isAllowedSupabaseProxyPath(path, method) {
  if (/^\/auth\/v1\/[A-Za-z0-9/_-]+$/.test(path)) return true;
  if (path === "/rest/v1/profiles" && ["GET", "POST", "PATCH"].includes(method)) return true;
  if (path === "/functions/v1/username-auth" && method === "POST") return true;
  return path.startsWith("/storage/v1/object/avatars/") &&
    ["GET", "POST"].includes(method);
}

async function handleSupabaseProxy(request, origin) {
  if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);

  if (request.method === "OPTIONS") {
    const requestedMethod = String(request.headers.get("Access-Control-Request-Method") || "").toUpperCase();
    const requestedHeaders = String(request.headers.get("Access-Control-Request-Headers") || "")
      .split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
    const syntacticallyValidHeaders = requestedHeaders.every((header) => /^[a-z0-9-]{1,80}$/.test(header));
    if (!SUPABASE_PROXY_ALLOWED_METHODS.has(requestedMethod) || !syntacticallyValidHeaders) {
      // Keep CORS headers on trusted-origin errors too, so the browser reports the
      // actual rejected method/header instead of masking it as a missing Origin.
      return supabaseProxyJson({ error: "SUPABASE_PROXY_PREFLIGHT_NOT_ALLOWED" }, 405, origin);
    }
    const response = new Response(null, { status: 204 });
    const corsResponse = addSupabaseProxyCors(response, origin);
    // The preflight is for an origin explicitly allowlisted above. Reflect its requested
    // header names so Supabase SDK refresh-token variants remain CORS-compatible.
    const responseHeaders = new Headers(corsResponse.headers);
    if (requestedHeaders.length) {
      responseHeaders.set("Access-Control-Allow-Headers", requestedHeaders.join(", "));
    }
    responseHeaders.set("Vary", "Origin, Access-Control-Request-Method, Access-Control-Request-Headers");
    return new Response(null, { status: 204, headers: responseHeaders });
  }

  const method = request.method.toUpperCase();
  if (!SUPABASE_PROXY_ALLOWED_METHODS.has(method)) {
    return supabaseProxyJson({ error: "METHOD_NOT_ALLOWED" }, 405, origin);
  }

  const url = new URL(request.url);
  const path = url.pathname.slice(SUPABASE_PROXY_PREFIX.length) || "/";
  if (!url.pathname.startsWith(SUPABASE_PROXY_PREFIX + "/") ||
      path.length > 512 || !isAllowedSupabaseProxyPath(path, method)) {
    return supabaseProxyJson({ error: "SUPABASE_PROXY_ROUTE_NOT_ALLOWED" }, 404, origin);
  }

  const headers = new Headers();
  for (const name of [
    "accept", "authorization", "content-type", "apikey", "prefer", "range", "x-client-info",
    "x-supabase-api-version", "accept-profile", "content-profile", "cache-control",
    "x-upsert", "x-file-size", "x-metadata", "x-supabase-client-platform",
    "x-supabase-client-platform-version", "x-supabase-client-runtime", "x-supabase-client-runtime-version"
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("Origin", origin);

  let requestBody;
  if (!["GET", "HEAD"].includes(method)) {
    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > 1024 * 1024) {
      return supabaseProxyJson({ error: "REQUEST_TOO_LARGE" }, 413, origin);
    }
    requestBody = await request.arrayBuffer();
    if (requestBody.byteLength > 1024 * 1024) {
      return supabaseProxyJson({ error: "REQUEST_TOO_LARGE" }, 413, origin);
    }
  }

  try {
    const upstream = await fetch(AUTH_PROXY + path + url.search, {
      method,
      headers,
      body: requestBody,
      redirect: "manual",
      signal: AbortSignal.timeout(15000)
    });
    const responseHeaders = new Headers();
    for (const name of [
      "content-type", "cache-control", "content-range", "etag", "last-modified",
      "content-disposition", "retry-after", "preference-applied", "content-location", "x-total-count"
    ]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return addSupabaseProxyCors(new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders
    }), origin);
  } catch (error) {
    console.error("world Supabase proxy upstream unavailable", {
      name: error?.name || "Error",
      message: String(error?.message || error).slice(0, 160)
    });
    return supabaseProxyJson({ error: "SUPABASE_UPSTREAM_UNAVAILABLE" }, 502, origin);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";

    if (url.pathname === "/health" && request.method === "GET") {
      return json({
        app: "kuro-world-realtime",
        status: "ok",
        transport: "cloudflare-durable-objects",
        capacity: ROOM_CAPACITY
      });
    }

    if (url.pathname === "/ticket") {
      // Preflight requests contain no credentials or application data. Answer
      // them independently of the Origin allowlist so browser CORS negotiation
      // cannot be blocked before the authenticated POST is sent.
      if (request.method === "OPTIONS") {
        const requestedHeaders = request.headers.get("Access-Control-Request-Headers") || "";
        const requestedMethod = request.headers.get("Access-Control-Request-Method") || "";
        if (requestedMethod.toUpperCase() !== "POST" ||
            requestedHeaders.split(",").map((value) => value.trim().toLowerCase()).some((value) => value !== "content-type")) {
          return new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });
        }
        return new Response(null, {
          status: 204,
          headers: {
            // Wildcard is safe for a credential-free preflight only. The real
            // POST below still enforces ALLOWED_ORIGINS and echoes its Origin.
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "content-type",
            "Access-Control-Max-Age": "600",
            "Cache-Control": "no-store",
            "Vary": "Origin"
          }
        });
      }
      if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);
      if (request.method !== "POST") return corsJson({ error: "METHOD_NOT_ALLOWED" }, 405, origin);

      let body;
      try { body = await request.json(); }
      catch { return corsJson({ error: "INVALID_JSON" }, 400, origin); }
      const accessToken = typeof body?.accessToken === "string" ? body.accessToken : "";
      if (!accessToken || accessToken.length > 8192) {
        return corsJson({ error: "AUTH_REQUIRED" }, 401, origin);
      }

      let user;
      try {
        user = await authenticateAccessToken(env, accessToken);
      } catch (error) {
        console.error("world auth upstream request failed", String(error?.message || error));
        return corsJson({ error: "AUTH_UPSTREAM_UNAVAILABLE" }, 503, origin);
      }
      if (!user) return corsJson({ error: "AUTH_INVALID" }, 401, origin);

      const ticket = makeAuthTicket();
      const expiresAt = Date.now() + AUTH_TICKET_TTL_MS;
      try {
        const ticketRoom = env.WORLD_ROOMS.get(env.WORLD_ROOMS.idFromName(AUTH_TICKET_ROOM));
        const stored = await ticketRoom.fetch(new Request("https://world.internal/__tickets/put", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticket, userId: user.id, name: user.name, expiresAt })
        }));
        if (!stored.ok) throw new Error("ticket storage rejected");
      } catch (error) {
        console.error("world auth ticket storage failed", String(error?.message || error));
        return corsJson({ error: "AUTH_TICKET_UNAVAILABLE" }, 503, origin);
      }
      return corsJson({ ticket, expiresAt }, 200, origin);
    }

    if (url.pathname === SUPABASE_PROXY_PREFIX || url.pathname.startsWith(SUPABASE_PROXY_PREFIX + "/")) {
      return handleSupabaseProxy(request, normalizeOrigin(origin));
    }

    if (url.pathname !== "/ws") return json({ error: "ROUTE_NOT_FOUND" }, 404);
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "WEBSOCKET_UPGRADE_REQUIRED" }, 426);
    }
    if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);

    const protocols = parseProtocols(request);
    if (!protocols.includes(ROOM_PROTOCOL)) return json({ error: "WEBSOCKET_PROTOCOL_REQUIRED" }, 400);

    const ticket = String(url.searchParams.get("ticket") || "");
    if (!/^[a-f0-9]{64}$/.test(ticket)) return json({ error: "AUTH_TICKET_REQUIRED" }, 401);

    const roomName = String(url.searchParams.get("room") || "kuro_world").toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(roomName) || roomName === AUTH_TICKET_ROOM) {
      return json({ error: "INVALID_ROOM" }, 400);
    }

    try {
      const headers = new Headers(request.headers);
      headers.set("X-Kuro-World-Auth-Ticket", ticket);
      const roomRequest = new Request(request, { headers });
      const roomId = env.WORLD_ROOMS.idFromName(roomName);
      return await env.WORLD_ROOMS.get(roomId).fetch(roomRequest);
    } catch (error) {
      console.error("world durable object request failed", String(error?.message || error));
      return json({ error: "WORLD_DURABLE_OBJECT_UNAVAILABLE" }, 503);
    }
  }
};

export class KuroWorldRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.worldRooms = env.WORLD_ROOMS;
    this.ready = ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS auth_tickets (
          ticket TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `);
    });
  }

  async notifyUpdateOnce() {
    const version = "2026-12-10-live-notice-1";
    const key = "world-release-notice-version";
    const previous = await this.ctx.storage.get(key);
    if (previous === version) return;
    await this.ctx.storage.put(key, version);
    const message = "KURO WORLDが更新されました。再接続すると最新版が適用されます。";
    this.broadcast({ type: "server:update", message });
    // Older already-open clients do not know server:update, but they display error messages.
    this.broadcast({ type: "error", message });
  }

  getPlayers() {
    return this.ctx.getWebSockets().map((ws) => {
      try {
        const player = ws.deserializeAttachment();
        return player ? this.publicPlayer(player) : null;
      } catch {
        return null;
      }
    }).filter(Boolean);
  }

  publicPlayer(player) {
    return {
      id: player.id,
      userId: player.userId,
      name: player.name,
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: normalizeWorldYaw(player.yaw) ?? 0,
      scale: player.scale
    };
  }

  broadcast(message, except = null) {
    const payload = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except || ws.readyState !== WebSocket.OPEN) continue;
      try {
        ws.send(payload);
      } catch {
        // A closing socket is removed by the runtime.
      }
    }
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);

    // One-use auth tickets are stored in a dedicated Durable Object instance.
    if (url.pathname === "/__tickets/put" && request.method === "POST") {
      let data;
      try { data = await request.json(); } catch { return json({ error: "INVALID_JSON" }, 400); }
      const ticket = String(data?.ticket || "");
      const userId = String(data?.userId || "");
      const name = String(data?.name || "KURO USER").slice(0, 18);
      const expiresAt = Number(data?.expiresAt);
      if (!/^[a-f0-9]{64}$/.test(ticket) || !userId || userId.length > 128 ||
          !Number.isFinite(expiresAt) || expiresAt <= Date.now() ||
          expiresAt > Date.now() + AUTH_TICKET_TTL_MS + 5000) {
        return json({ error: "INVALID_TICKET_RECORD" }, 400);
      }
      this.ctx.storage.sql.exec("DELETE FROM auth_tickets WHERE expires_at <= ?", Date.now());
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO auth_tickets (ticket, user_id, name, expires_at) VALUES (?, ?, ?, ?)",
        ticket, userId, name, expiresAt
      );
      return json({ ok: true });
    }

    if (url.pathname === "/__tickets/consume" && request.method === "POST") {
      let data;
      try { data = await request.json(); } catch { return json({ error: "INVALID_JSON" }, 400); }
      const ticket = String(data?.ticket || "");
      if (!/^[a-f0-9]{64}$/.test(ticket)) return json({ error: "AUTH_TICKET_INVALID" }, 401);
      const records = this.ctx.storage.sql.exec(
        "DELETE FROM auth_tickets WHERE ticket = ? AND expires_at > ? RETURNING user_id, name",
        ticket, Date.now()
      ).toArray();
      const record = records[0];
      if (!record) return json({ error: "AUTH_TICKET_EXPIRED_OR_USED" }, 401);
      return json({ user: { id: record.user_id, name: record.name } });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "WEBSOCKET_UPGRADE_REQUIRED" }, 426);
    }

    const ticket = request.headers.get("X-Kuro-World-Auth-Ticket") || "";
    if (!/^[a-f0-9]{64}$/.test(ticket)) return json({ error: "AUTH_TICKET_REQUIRED" }, 401);
    try {
      const ticketStore = this.worldRooms.get(this.worldRooms.idFromName(AUTH_TICKET_ROOM));
      const consumed = await ticketStore.fetch(new Request("https://world.internal/__tickets/consume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket })
      }));
      if (!consumed.ok) return json({ error: "AUTH_TICKET_INVALID_OR_EXPIRED" }, 401);
      const result = await consumed.json();
      const roomHeaders = new Headers(request.headers);
      roomHeaders.set("X-Kuro-World-User-Id", String(result.user?.id || ""));
      roomHeaders.set("X-Kuro-World-User-Name", String(result.user?.name || "KURO USER"));
      request = new Request(request, { headers: roomHeaders });
    } catch (error) {
      console.error("world auth ticket consume failed", String(error?.message || error));
      return json({ error: "AUTH_TICKET_UNAVAILABLE" }, 503);
    }

    const userId = request.headers.get("X-Kuro-World-User-Id") || "";
    const name = request.headers.get("X-Kuro-World-User-Name") || "KURO USER";
    if (!userId) return json({ error: "AUTH_REQUIRED" }, 401);

    const currentSockets = this.ctx.getWebSockets();
    if (currentSockets.length >= ROOM_CAPACITY) {
      return json({ error: "ROOM_FULL", capacity: ROOM_CAPACITY }, 503);
    }

    await this.notifyUpdateOnce();
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const player = {
      id: crypto.randomUUID(),
      userId,
      name: String(name).slice(0, 18),
      x: 0,
      y: 0,
      z: 8,
      yaw: 0,
      scale: 1,
      lastMoveAt: 0,
      lastChatAt: 0
    };

    server.serializeAttachment(player);
    this.ctx.acceptWebSocket(server);
    const count = currentSockets.length + 1;
    server.send(JSON.stringify({ type: "welcome", playerId: player.id, count }));
    server.send(JSON.stringify({
      type: "snapshot",
      players: this.getPlayers().filter((item) => item.id !== player.id),
      count
    }));
    this.broadcast({
      type: "player:joined",
      player: this.publicPlayer(player),
      count
    }, server);

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "Sec-WebSocket-Protocol": ROOM_PROTOCOL }
    });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string" || message.length > 2048) return;
    let data;
    try {
      data = JSON.parse(message);
    } catch {
      return;
    }

    let player;
    try {
      player = ws.deserializeAttachment();
    } catch {
      return;
    }
    if (!player?.id) return;

    await this.notifyUpdateOnce();
    const now = Date.now();
    if (data?.type === "move") {
      if (now - player.lastMoveAt < 45) return;
      const x = Number(data.x);
      const y = Number(data.y ?? 0);
      const z = Number(data.z);
      const yaw = normalizeWorldYaw(data.yaw);
      const scale = Number(data.scale ?? 1);
      if (![x, y, z, scale].every(Number.isFinite) || yaw === null) return;

      player.x = Math.max(-260, Math.min(260, x));
      player.y = Math.max(-100, Math.min(120, y));
      player.z = Math.max(-260, Math.min(260, z));
      player.yaw = yaw;
      player.scale = Math.max(0.2, Math.min(1, scale));
      player.lastMoveAt = now;
      ws.serializeAttachment(player);
      this.broadcast({
        type: "player:update",
        player: this.publicPlayer(player),
        count: this.ctx.getWebSockets().length
      }, ws);
      return;
    }

    if (data?.type === "chat") {
      if (now - player.lastChatAt < 650) return;
      const text = String(data.text || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
      if (!text) return;
      player.lastChatAt = now;
      ws.serializeAttachment(player);
      this.broadcast({
        type: "chat",
        senderId: player.id,
        name: player.name,
        text
      }, ws);
    }
  }

  async webSocketClose(ws) {
    let player;
    try {
      player = ws.deserializeAttachment();
    } catch {
      return;
    }
    if (player?.id) {
      this.broadcast({
        type: "player:left",
        playerId: player.id,
        count: Math.max(0, this.ctx.getWebSockets().length - 1)
      }, ws);
    }
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, "connection error");
    } catch {
      // The connection may already be closed.
    }
  }
}

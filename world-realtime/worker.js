import { DurableObject } from "cloudflare:workers";

// This route is attached to the Kurogamesmaker account Worker (kuro-lab).
const AUTH_PROXY = "https://kurolab.cc.cd/kurosns-api/api/supabase-proxy";
const AUTH_API_KEY = "kuro-sns-cloudflare-proxy";
const ROOM_PROTOCOL = "kuro-world";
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

async function authenticateAccessToken(accessToken) {
  const headers = {
    apikey: AUTH_API_KEY,
    Authorization: "Bearer " + accessToken,
    Accept: "application/json"
  };
  const authResponse = await fetch(AUTH_PROXY + "/auth/v1/user", {
    method: "GET",
    headers
  });
  if (!authResponse.ok) return null;

  const user = await authResponse.json();
  if (!user || typeof user.id !== "string" || user.is_anonymous) return null;

  let profile = null;
  try {
    const profileUrl = new URL(AUTH_PROXY + "/rest/v1/profiles");
    profileUrl.searchParams.set("id", "eq." + user.id);
    profileUrl.searchParams.set("select", "username,display_name");
    profileUrl.searchParams.set("limit", "1");
    const profileResponse = await fetch(profileUrl, { method: "GET", headers });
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
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 18) || "KURO USER";

  return { id: user.id, name };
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

    if (url.pathname !== "/ws") return json({ error: "ROUTE_NOT_FOUND" }, 404);
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "WEBSOCKET_UPGRADE_REQUIRED" }, 426);
    }
    if (!ALLOWED_ORIGINS.has(origin)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);

    const protocols = parseProtocols(request);
    if (!protocols.includes(ROOM_PROTOCOL)) return json({ error: "WEBSOCKET_PROTOCOL_REQUIRED" }, 400);
    const accessToken = protocols.find((value) =>
      value !== ROOM_PROTOCOL && value.length <= 8192 && /^[A-Za-z0-9._~-]+$/.test(value)
    );
    if (!accessToken) return json({ error: "AUTH_REQUIRED" }, 401);

    const roomName = String(url.searchParams.get("room") || "kuro_world").toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(roomName)) return json({ error: "INVALID_ROOM" }, 400);

    let user;
    try {
      user = await authenticateAccessToken(accessToken);
    } catch (error) {
      console.error("world auth upstream request failed", String(error?.message || error));
      return json({ error: "AUTH_UPSTREAM_UNAVAILABLE" }, 503);
    }
    if (!user) return json({ error: "AUTH_INVALID" }, 401);

    try {
      const headers = new Headers(request.headers);
      headers.set("X-Kuro-World-User-Id", user.id);
      headers.set("X-Kuro-World-User-Name", user.name);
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
      yaw: player.yaw,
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
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "WEBSOCKET_UPGRADE_REQUIRED" }, 426);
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
      const yaw = Number(data.yaw);
      const scale = Number(data.scale ?? 1);
      if (![x, y, z, yaw, scale].every(Number.isFinite)) return;

      player.x = Math.max(-260, Math.min(260, x));
      player.y = Math.max(-100, Math.min(120, y));
      player.z = Math.max(-260, Math.min(260, z));
      player.yaw = Math.max(-Math.PI, Math.min(Math.PI, yaw));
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

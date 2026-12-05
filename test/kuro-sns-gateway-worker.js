const UPSTREAM_ORIGIN = "https://api.kurosns.cc.cd";

const ALLOWED_ORIGINS = new Set([
  "https://kurolab.cc.cd",
  "https://kurosns.cc.cd",
  "https://www.kurosns.cc.cd",
  "https://kurogamesmaker.github.io"
]);

const ALLOW_METHODS = "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS";
const ALLOW_HEADERS = [
  "authorization",
  "apikey",
  "content-type",
  "x-client-info",
  "x-supabase-api-version",
  "x-supabase-client-platform",
  "x-supabase-client-platform-version",
  "x-supabase-client-runtime",
  "x-supabase-client-runtime-version",
  "x-supabase-client-env",
  "accept",
  "accept-profile",
  "content-profile",
  "prefer",
  "range",
  "cache-control",
  "x-upsert",
  "x-file-size",
  "x-metadata",
  "x-requested-with"
].join(",");

function readOrigin(request) {
  const value = request.headers.get("Origin");
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) return "";
    return parsed.origin.toLowerCase();
  } catch {
    return "";
  }
}

function corsHeaders(origin) {
  const headers = new Headers({
    "Access-Control-Allow-Methods": ALLOW_METHODS,
    "Access-Control-Allow-Headers": ALLOW_HEADERS,
    "Access-Control-Expose-Headers": "content-range,range,cf-ray,x-supabase-api-version",
    "Access-Control-Max-Age": "86400",
    "Access-Control-Allow-Credentials": "true",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function addCors(response, origin) {
  // WebSocket upgrade responses (101) cannot be reconstructed as ordinary Responses.
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of corsHeaders(origin)) {
    if (name.toLowerCase() === "cache-control" && headers.has("cache-control")) continue;
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function jsonError(status, code, message, origin) {
  const headers = corsHeaders(origin);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ error: message, code }), { status, headers });
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("");
}

async function signClientIp(secret, ip, timestamp, method, pathname) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const payload = [timestamp, ip, method, pathname].join("|");
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}

export default {
  async fetch(request, env = {}) {
    const origin = readOrigin(request);
    const hasOriginHeader = Boolean(request.headers.get("Origin"));
    const allowed = !hasOriginHeader || (origin && ALLOWED_ORIGINS.has(origin));

    if (!allowed) {
      return jsonError(403, "ORIGIN_NOT_ALLOWED", "このオリジンからのアクセスは許可されていません。", "");
    }

    if (request.method === "OPTIONS") {
      if (!origin || !ALLOWED_ORIGINS.has(origin)) {
        return new Response("Origin not allowed", { status: 403, headers: { "Cache-Control": "no-store" } });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      return jsonError(405, "METHOD_NOT_ALLOWED", "このHTTPメソッドは許可されていません。", origin);
    }

    try {
      const incoming = new URL(request.url);
      if (!incoming.pathname.startsWith("/api/")) {
        return jsonError(404, "ROUTE_NOT_FOUND", "このAPIルートは公開されていません。", origin);
      }
      const upstreamUrl = new URL(UPSTREAM_ORIGIN);
      upstreamUrl.pathname = incoming.pathname;
      upstreamUrl.search = incoming.search;
      const initialUpstreamRequest = new Request(upstreamUrl.toString(), request);
      const forwardedHeaders = new Headers(initialUpstreamRequest.headers);
      // These headers are reserved for the signed gateway-to-origin IP attestation.
      // Never allow a browser-supplied value to cross the trust boundary.
      forwardedHeaders.delete("x-kuro-client-ip");
      forwardedHeaders.delete("x-kuro-client-ip-timestamp");
      forwardedHeaders.delete("x-kuro-client-ip-signature");

      if (incoming.pathname === "/api/auth-gate") {
        const secret = String(env.KURO_GATEWAY_IP_HMAC_SECRET || "");
        const clientIp = String(request.headers.get("CF-Connecting-IP") || "").trim();
        if (!secret || !clientIp || clientIp.length > 64 || /[\s,]/.test(clientIp)) {
          return jsonError(503, "IP_ATTESTATION_UNAVAILABLE", "ログイン保護用の接続情報を確認できません。", origin);
        }
        const timestamp = String(Date.now());
        const signature = await signClientIp(secret, clientIp, timestamp, request.method, incoming.pathname);
        forwardedHeaders.set("x-kuro-client-ip", clientIp);
        forwardedHeaders.set("x-kuro-client-ip-timestamp", timestamp);
        forwardedHeaders.set("x-kuro-client-ip-signature", signature);
      }

      const upstreamRequest = new Request(initialUpstreamRequest, { headers: forwardedHeaders });
      const upstreamResponse = await fetch(upstreamRequest);
      return addCors(upstreamResponse, origin);
    } catch (error) {
      console.error("[kuro-sns-gateway] upstream request failed", {
        method: request.method,
        path: new URL(request.url).pathname,
        message: String(error?.message || error)
      });
      return jsonError(502, "UPSTREAM_UNAVAILABLE", "KURO SNS本番APIへの接続に失敗しました。", origin);
    }
  }
};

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
  for (const [name, value] of corsHeaders(origin)) headers.set(name, value);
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

export default {
  async fetch(request) {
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
      const upstreamRequest = new Request(upstreamUrl.toString(), request);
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

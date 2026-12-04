const UPSTREAM_ORIGIN = "https://api.kurosns.cc.cd";
export const KURO_SNS_API_PROXY_PREFIX = "/kurosns-api";

const DIRECT_API_PREFIX = "/api";
const SUPABASE_PATH_PREFIXES = [
  "/auth/v1/",
  "/rest/v1/",
  "/storage/v1/",
  "/functions/v1/"
];

function mapUpstreamPath(pathname) {
  if (pathname === DIRECT_API_PREFIX || pathname.startsWith(DIRECT_API_PREFIX + "/")) {
    return pathname;
  }
  if (SUPABASE_PATH_PREFIXES.some(prefix => pathname.startsWith(prefix))) {
    return "/api/supabase-proxy" + pathname;
  }
  return null;
}

function errorResponse(code, status, message) {
  return new Response(JSON.stringify({ error: code, message }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

/**
 * Relays only KURO SNS API and Supabase paths to the fixed backend origin.
 * Request and response bodies remain streamed; WebSocket upgrade responses are
 * returned untouched so the realtime connection can pass through.
 */
export async function handleKuroSnsApiProxy(request) {
  const pageUrl = new URL(request.url);
  const prefix = KURO_SNS_API_PROXY_PREFIX;
  const path = pageUrl.pathname.slice(prefix.length) || "/";

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(path);
  } catch (_) {
    return errorResponse("invalid_path", 400, "Invalid API path");
  }
  if (!decodedPath.startsWith("/") ||
      decodedPath.includes("\\") ||
      decodedPath.includes("\0") ||
      decodedPath.split("/").some(segment => segment === "." || segment === "..")) {
    return errorResponse("invalid_path", 400, "Invalid API path");
  }

  const upstreamPath = mapUpstreamPath(path);
  if (!upstreamPath) {
    return errorResponse("route_not_allowed", 404, "KURO SNS route not found");
  }

  const upstreamUrl = new URL(upstreamPath, UPSTREAM_ORIGIN);
  upstreamUrl.search = pageUrl.search;

  try {
    // Preserve method, authorization, content type, request body and WebSocket headers.
    // Top-level OAuth navigation GETs do not include Origin; accept only a same-origin
    // KURO SNS page Referer and synthesize the allowed origin needed by the backend guard.
    const forwardedHeaders = new Headers(request.headers);
    if (!forwardedHeaders.has("Origin") &&
        upstreamPath === "/api/supabase-proxy/auth/v1/authorize") {
      const referer = request.headers.get("Referer");
      try {
        const refererUrl = new URL(referer || "");
        if (refererUrl.origin === pageUrl.origin &&
            refererUrl.pathname.startsWith("/kurosns/")) {
          forwardedHeaders.set("Origin", pageUrl.origin);
        }
      } catch (_) {
        // Untrusted or missing Referer is not promoted to an allowed origin.
      }
    }
    // The second Request clone disables automatic redirect following for OAuth flows.
    const routedRequest = new Request(upstreamUrl.toString(), request);
    const upstreamRequest = new Request(routedRequest, {
      redirect: "manual",
      headers: forwardedHeaders
    });
    const upstream = await fetch(upstreamRequest);

    // A 101 response carries the upgraded WebSocket; do not wrap it in a new Response.
    if (upstream.status === 101) return upstream;

    const headers = new Headers(upstream.headers);
    const location = headers.get("Location");
    if (location) {
      try {
        const redirectUrl = new URL(location, UPSTREAM_ORIGIN);
        if (redirectUrl.origin === UPSTREAM_ORIGIN) {
          redirectUrl.protocol = pageUrl.protocol;
          redirectUrl.host = pageUrl.host;
          redirectUrl.pathname = prefix + redirectUrl.pathname;
          headers.set("Location", redirectUrl.toString());
        }
      } catch (_) {
        // Keep an unparseable upstream Location unchanged.
      }
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers
    });
  } catch (error) {
    console.error("KURO SNS API upstream request failed", {
      name: error?.name || "Error",
      path: upstreamPath
    });
    return errorResponse("sns_api_unavailable", 502, "KURO SNS API is temporarily unavailable");
  }
}

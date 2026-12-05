function normalizeOrigin(value) {
  try {
    const parsed = new URL(String(value || ""));
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) return "";
    return parsed.origin.toLowerCase();
  } catch {
    return "";
  }
}

function allowedOrigins(env) {
  return new Set(
    String(env.ALLOWED_ORIGIN || "")
      .split(",")
      .map(normalizeOrigin)
      .filter(Boolean)
  );
}

function corsHeaders(request, env) {
  const origin = normalizeOrigin(request.headers.get("Origin"));
  const headers = new Headers({
    "access-control-allow-methods": "GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS",
    "access-control-allow-headers": "authorization,content-type,apikey,x-client-info,x-supabase-api-version,x-supabase-client-platform,x-supabase-client-platform-version,x-supabase-client-runtime,x-supabase-client-runtime-version,x-supabase-client-env,accept,accept-profile,content-profile,prefer,range,cache-control,x-upsert,x-file-size,x-metadata,x-requested-with",
    "access-control-max-age": "86400",
    "access-control-expose-headers": "content-range,range,cf-ray,x-supabase-api-version",
    "access-control-allow-credentials": "true",
    "cache-control": "no-store",
    "vary": "Origin"
  });
  if (origin && allowedOrigins(env).has(origin)) {
    headers.set("access-control-allow-origin", origin);
  }
  return headers;
}

function withCors(response, request, env) {
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of corsHeaders(request, env)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export default {
  async fetch(request, env) {
    const origin = normalizeOrigin(request.headers.get("Origin"));
    const isAllowed = origin && allowedOrigins(env).has(origin);

    if (request.method === "OPTIONS") {
      if (!isAllowed) {
        return new Response("Origin not allowed", { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    try {
      // Route directly to the existing production Worker. This avoids the public
      // api.kurosns.cc.cd hostname while preserving production D1 and Durable Objects.
      const upstream = await env.ORIGIN_API.fetch(request);
      return withCors(upstream, request, env);
    } catch (error) {
      console.error("[kuro-sns-interim-proxy] upstream request failed", {
        method: request.method,
        path: new URL(request.url).pathname,
        error: String(error?.message || error)
      });
      const headers = corsHeaders(request, env);
      headers.set("content-type", "application/json; charset=utf-8");
      return new Response(JSON.stringify({
        error: "SNS APIへの接続に失敗しました",
        code: "UPSTREAM_UNAVAILABLE"
      }), { status: 502, headers });
    }
  }
};

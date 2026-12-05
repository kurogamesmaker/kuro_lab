import test from "node:test";
import assert from "node:assert/strict";
import worker from "./kuro-sns-interim-worker.js";

const env = {
  ALLOWED_ORIGIN: "https://kurolab.cc.cd,https://kurosns.cc.cd,https://www.kurosns.cc.cd",
  ORIGIN_API: {
    fetch: async request => new Response(JSON.stringify({
      path: new URL(request.url).pathname,
      method: request.method,
      body: request.method === "POST" ? await request.text() : null
    }), {status: 200, headers: {"content-type": "application/json"}})
  }
};

test("interim bridge preflight allows the active KURO Lab origin", async () => {
  const response = await worker.fetch(new Request("https://bridge.example/api/health", {
    method: "OPTIONS",
    headers: {
      origin: "https://kurolab.cc.cd",
      "access-control-request-method": "GET",
      "access-control-request-headers": "authorization,content-type,apikey,x-client-info,x-supabase-api-version,x-supabase-client-platform,x-supabase-client-platform-version,x-supabase-client-runtime,x-supabase-client-runtime-version,x-supabase-client-env,accept-profile,content-profile,prefer,range"
    }
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://kurolab.cc.cd");
  assert.match(response.headers.get("access-control-allow-headers"), /authorization/i);
  assert.match(response.headers.get("access-control-allow-headers"), /apikey/i);
  assert.match(response.headers.get("access-control-allow-methods"), /GET/);
  assert.match(response.headers.get("access-control-allow-methods"), /HEAD/);
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  const allowed = (response.headers.get("access-control-allow-headers") || "").toLowerCase().split(",").map(value => value.trim());
  for (const header of ["authorization", "content-type", "apikey", "x-client-info", "x-supabase-api-version", "x-supabase-client-platform", "x-supabase-client-platform-version", "x-supabase-client-runtime", "x-supabase-client-runtime-version", "x-supabase-client-env", "accept-profile", "content-profile", "prefer", "range"]) {
    assert.ok(allowed.includes(header), "CORS must allow " + header);
  }
});

test("interim bridge rejects unapproved browser origins", async () => {
  const response = await worker.fetch(new Request("https://bridge.example/api/health", {
    method: "OPTIONS",
    headers: {origin: "https://untrusted.example"}
  }), env);
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("interim bridge forwards API requests to the existing production Worker", async () => {
  let received;
  const response = await worker.fetch(new Request("https://bridge.example/api/posts", {
    method: "POST",
    headers: {
      origin: "https://kurolab.cc.cd",
      authorization: "Bearer user-access-token",
      "content-type": "application/json"
    },
    body: JSON.stringify({text: "production route"})
  }), {
    ...env,
    ORIGIN_API: {
      fetch: async request => {
        received = request;
        return new Response(JSON.stringify({ok: true}), {
          status: 201,
          headers: {"content-type": "application/json"}
        });
      }
    }
  });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://kurolab.cc.cd");
  assert.equal(received.headers.get("authorization"), "Bearer user-access-token");
  assert.equal(new URL(received.url).pathname, "/api/posts");
  assert.deepEqual(await response.json(), {ok: true});
});

test("interim bridge returns a CORS-readable 502 when the production Worker cannot be reached", async () => {
  const response = await worker.fetch(new Request("https://bridge.example/api/health", {
    headers: {origin: "https://kurolab.cc.cd"}
  }), {
    ...env,
    ORIGIN_API: {fetch: async () => { throw new Error("service unavailable"); }}
  });
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://kurolab.cc.cd");
  assert.equal((await response.json()).code, "UPSTREAM_UNAVAILABLE");
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { handleKuroSnsApiProxy } from "../kuro-sns-proxy.js";

test("same-origin KURO SNS API calls are forwarded to the account B Worker", async t => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async request => {
    forwarded = request;
    return new Response(JSON.stringify({ saved: true }), {
      status: 201,
      headers: { "content-type": "application/json", "cache-control": "no-store" }
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const body = JSON.stringify({ text: "proxy test" });
  const request = new Request("https://kurolab.cc.cd/kurosns-api/api/posts?limit=10", {
    method: "POST",
    headers: {
      authorization: "Bearer test-token",
      origin: "https://kurolab.cc.cd",
      "content-type": "application/json"
    },
    body
  });
  const response = await handleKuroSnsApiProxy(request);

  assert.equal(response.status, 201);
  assert.equal(new URL(forwarded.url).href, "https://api.kurosns.cc.cd/api/posts?limit=10");
  assert.equal(forwarded.method, "POST");
  assert.equal(forwarded.headers.get("authorization"), "Bearer test-token");
  assert.equal(forwarded.headers.get("origin"), "https://kurolab.cc.cd");
  assert.equal(await forwarded.text(), body);
  assert.deepEqual(await response.json(), { saved: true });
});

test("direct Supabase Auth navigation is mapped through the backend Supabase relay", async t => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async request => {
    forwarded = request;
    return new Response(null, {
      status: 302,
      headers: { location: "https://api.kurosns.cc.cd/auth/v1/callback?code=oauth-code" }
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const response = await handleKuroSnsApiProxy(new Request(
    "https://kurolab.cc.cd/kurosns-api/auth/v1/authorize?provider=google"
  ));

  assert.equal(
    new URL(forwarded.url).href,
    "https://api.kurosns.cc.cd/api/supabase-proxy/auth/v1/authorize?provider=google"
  );
  assert.equal(response.status, 302);
  assert.equal(
    response.headers.get("location"),
    "https://kurolab.cc.cd/kurosns-api/auth/v1/callback?code=oauth-code"
  );
  assert.equal(forwarded.redirect, "manual");
});

test("top-level OAuth navigation derives Origin only from a same-origin KURO SNS Referer", async t => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async request => {
    forwarded = request;
    return new Response(null, {
      status: 302,
      headers: { location: "https://accounts.google.com/o/oauth2/auth?client_id=test" }
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleKuroSnsApiProxy(new Request(
    "https://kurolab.cc.cd/kurosns-api/auth/v1/authorize?provider=google",
    { headers: { referer: "https://kurolab.cc.cd/kurosns/" } }
  ));

  assert.equal(forwarded.headers.get("origin"), "https://kurolab.cc.cd");
});

test("same-origin Supabase GET user requests synthesize Origin from the KURO SNS page Referer", async t => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async request => {
    forwarded = request;
    return new Response(JSON.stringify({ id: "user-123" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const response = await handleKuroSnsApiProxy(new Request(
    "https://kurolab.cc.cd/kurosns-api/api/supabase-proxy/auth/v1/user",
    { headers: { referer: "https://kurolab.cc.cd/kurosns/?utm_source=test" } }
  ));

  assert.equal(response.status, 200);
  assert.equal(new URL(forwarded.url).pathname, "/api/supabase-proxy/auth/v1/user");
  assert.equal(forwarded.headers.get("origin"), "https://kurolab.cc.cd");
});

test("OAuth navigation does not synthesize Origin from an external Referer", async t => {
  const originalFetch = globalThis.fetch;
  let forwarded;
  globalThis.fetch = async request => {
    forwarded = request;
    return new Response(null, { status: 302, headers: { location: "https://accounts.google.com/" } });
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  await handleKuroSnsApiProxy(new Request(
    "https://kurolab.cc.cd/kurosns-api/auth/v1/authorize?provider=google",
    { headers: { referer: "https://attacker.example/" } }
  ));

  assert.equal(forwarded.headers.get("origin"), null);
});

test("external OAuth provider redirects are left unchanged", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, {
    status: 302,
    headers: { location: "https://accounts.google.com/o/oauth2/auth?client_id=test" }
  });
  t.after(() => { globalThis.fetch = originalFetch; });

  const response = await handleKuroSnsApiProxy(new Request(
    "https://kurolab.cc.cd/kurosns-api/auth/v1/authorize?provider=google"
  ));
  assert.equal(
    response.headers.get("location"),
    "https://accounts.google.com/o/oauth2/auth?client_id=test"
  );
});

test("unsupported paths are not exposed as an open proxy", async t => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return new Response("unexpected"); };
  t.after(() => { globalThis.fetch = originalFetch; });

  const response = await handleKuroSnsApiProxy(new Request(
    "https://kurolab.cc.cd/kurosns-api/internal/secrets"
  ));
  assert.equal(response.status, 404);
  assert.equal(called, false);
});

test("upstream failures return a safe 502 response", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("upstream private detail"); };
  t.after(() => { globalThis.fetch = originalFetch; });

  const response = await handleKuroSnsApiProxy(new Request(
    "https://kurolab.cc.cd/kurosns-api/api/health"
  ));
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: "sns_api_unavailable",
    message: "KURO SNS API is temporarily unavailable"
  });
});

test("production page configuration uses only the same-origin KURO Lab relay", () => {
  const config = fs.readFileSync(new URL("../kurosns/kuro-sns-config.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("../kurosns/index.html", import.meta.url), "utf8");
  const worker = fs.readFileSync(new URL("../worker.js", import.meta.url), "utf8");

  assert.match(config, /apiBase:\s*window\.location\.origin\s*\+\s*["']\/kurosns-api\/api["']/);
  assert.match(config, /supabaseUrl:\s*window\.location\.origin\s*\+\s*["']\/kurosns-api["']/);
  assert.doesNotMatch(config, /api\.kurosns\.cc\.cd/);
  assert.match(html, /kuro-sns-config\.js\?v=20261204-account-a-proxy1/);
  assert.match(worker, /handleKuroSnsApiProxy\(request\)/);
  assert.match(worker, /KURO_SNS_API_PROXY_PREFIX/);
});

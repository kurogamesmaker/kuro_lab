import test from "node:test";
import assert from "node:assert/strict";
import worker from "./kuro-sns-worker.js";

const env={
  ALLOWED_ORIGIN:"https://kurolab.cc.cd",
  SUPABASE_URL:"https://example.supabase.co",
  SUPABASE_ANON_KEY:"server-side-test-key"
};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}});

test("Auth proxy strips the browser placeholder and injects the server-side Supabase key",async t=>{
  const originalFetch=globalThis.fetch;
  let captured;
  globalThis.fetch=async(input,init={})=>{
    captured={url:new URL(typeof input==="string"?input:input.url),headers:new Headers(init.headers),method:init.method};
    return json({user:{id:"test-user"}});
  };
  t.after(()=>{globalThis.fetch=originalFetch});
  const response=await worker.fetch(new Request("https://worker.example/api/supabase-proxy/auth/v1/user",{
    headers:{
      origin:"https://kurolab.cc.cd",
      authorization:"Bearer kuro-sns-cloudflare-proxy",
      apikey:"kuro-sns-cloudflare-proxy"
    }
  }),env);
  assert.equal(response.status,200);
  assert.equal(captured.url.origin,env.SUPABASE_URL);
  assert.equal(captured.url.pathname,"/auth/v1/user");
  assert.equal(captured.headers.get("apikey"),env.SUPABASE_ANON_KEY);
  assert.equal(captured.headers.get("authorization"),null);
});

test("Profile requests preserve the real user token and use the Worker proxy",async t=>{
  const originalFetch=globalThis.fetch;
  let captured;
  globalThis.fetch=async(input,init={})=>{
    captured={url:new URL(typeof input==="string"?input:input.url),headers:new Headers(init.headers)};
    return json([]);
  };
  t.after(()=>{globalThis.fetch=originalFetch});
  const response=await worker.fetch(new Request("https://worker.example/api/supabase-proxy/rest/v1/profiles?select=id,username",{
    headers:{origin:"https://kurolab.cc.cd",authorization:"Bearer real-user-access-token"}
  }),env);
  assert.equal(response.status,200);
  assert.equal(captured.url.pathname,"/rest/v1/profiles");
  assert.equal(captured.url.search,"?select=id,username");
  assert.equal(captured.headers.get("authorization"),"Bearer real-user-access-token");
  assert.equal(captured.headers.get("apikey"),env.SUPABASE_ANON_KEY);
});


test("Username auth proxy forwards the validated origin to the Supabase Edge Function",async t=>{
  const originalFetch=globalThis.fetch;
  let captured;
  globalThis.fetch=async(input,init={})=>{
    captured={url:new URL(typeof input==="string"?input:input.url),headers:new Headers(init.headers),body:init.body};
    return json({ok:true});
  };
  t.after(()=>{globalThis.fetch=originalFetch});
  const response=await worker.fetch(new Request("https://worker.example/api/supabase-proxy/functions/v1/username-auth",{
    method:"POST",
    headers:{origin:"https://kurolab.cc.cd","content-type":"application/json",apikey:"kuro-sns-cloudflare-proxy"},
    body:JSON.stringify({action:"login",clientApp:"kuro-sns"})
  }),env);
  assert.equal(response.status,200);
  assert.equal(captured.url.pathname,"/functions/v1/username-auth");
  assert.equal(captured.headers.get("origin"),"https://kurolab.cc.cd");
  assert.equal(captured.headers.get("apikey"),env.SUPABASE_ANON_KEY);
});
test("Proxy rejects unapproved Supabase paths and unapproved origins",async()=>{
  const blockedPath=await worker.fetch(new Request("https://worker.example/api/supabase-proxy/rest/v1/users",{
    headers:{origin:"https://kurolab.cc.cd"}
  }),env);
  assert.equal(blockedPath.status,404);
  const blockedOrigin=await worker.fetch(new Request("https://worker.example/api/supabase-proxy/auth/v1/user",{
    headers:{origin:"https://untrusted.example"}
  }),env);
  assert.equal(blockedOrigin.status,403);
});

test("Proxy preflight advertises the headers required by supabase-js",async()=>{
  const response=await worker.fetch(new Request("https://worker.example/api/supabase-proxy/rest/v1/profiles",{
    method:"OPTIONS",
    headers:{
      origin:"https://kurolab.cc.cd",
      "access-control-request-method":"GET",
      "access-control-request-headers":"authorization,apikey,accept-profile,prefer"
    }
  }),env);
  assert.equal(response.status,204);
  const allowed=response.headers.get("access-control-allow-headers");
  assert.match(allowed,/authorization/i);
  assert.match(allowed,/apikey/i);
  assert.match(allowed,/accept-profile/i);
  assert.match(allowed,/prefer/i);
});

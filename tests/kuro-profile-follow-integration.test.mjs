import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("KUROLAB profile reads shared follow counts from the production KURO SNS API", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /kuroSnsPublicApi\("\/users\/"\s*\+\s*encodeURIComponent\(userId\)\)/);
  assert.match(profile, /followers:\s*Number\(payload\.followers/);
  assert.match(profile, /following:\s*Number\(payload\.following/);
});

test("KUROLAB profile reads follow state and toggles follow through the authenticated SNS API", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /kuroSnsApi\("\/users\/"\s*\+\s*encodeURIComponent\(targetId\)\)/);
  assert.match(profile, /method:\s*wasFollowing\s*\?\s*"DELETE"\s*:\s*"PUT"/);
  assert.match(profile, /Authorization",\s*"Bearer "\s*\+\s*token/);
});

test("KUROLAB profile loads follower and following lists from the shared SNS API", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /kuroSnsApi\("\/users\/"\s*\+\s*encodeURIComponent\(targetId\)\s*\+\s*"\/"\s*\+\s*kind\)/);
  assert.match(profile, /kind !== "followers" && kind !== "following"/);
});

test("KURO SNS production Worker exposes shared counts, lists, and follow mutations", () => {
  const worker = read("kurosns/kuro-sns-worker.js");
  assert.ok(worker.includes("publicProfileMatch"));
  assert.ok(worker.includes("/api/public/users/"));
  assert.ok(worker.includes("followers|following"));
  assert.ok(worker.includes("INSERT OR IGNORE INTO follows"));
  assert.ok(worker.includes("DELETE FROM follows WHERE follower_id=?"));
  assert.ok(worker.includes("FROM follows WHERE followed_id=?"));
  assert.ok(worker.includes("FROM follows WHERE follower_id=?"));
});

test("KUROLAB routes shared SNS API traffic through its same-origin Cloudflare Worker proxy", () => {
  const proxy = read("kuro-sns-proxy.js");
  const worker = read("worker.js");
  const config = read("kurosns/kuro-sns-config.js");
  assert.match(proxy, /https:\/\/api\.kurosns\.cc\.cd/);
  assert.match(proxy, /KURO_SNS_API_PROXY_PREFIX = "\/kurosns-api"/);
  assert.match(worker, /handleKuroSnsApiProxy\(request, env\)/);
  assert.match(config, /apiBase:\s*window\.location\.origin\s*\+\s*"\/kurosns-api\/api"/);
  assert.match(config, /supabaseUrl:\s*window\.location\.origin\s*\+\s*"\/kurosns-api"/);
});

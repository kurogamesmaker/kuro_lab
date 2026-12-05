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

test("KURO SNS production Worker exposes public counts and authenticated follow routes", () => {
  const worker = read("../kurosns/kuro-sns-worker.js");
  assert.match(worker, /\/api\/public\/users\/\(\[\^\/\]\+\)/);
  assert.match(worker, /FROM follows WHERE followed_id=\?/);
  assert.match(worker, /FROM follows WHERE follower_id=\?/);
  assert.match(worker, /\/users\/\(\[\^\/\]\+\)\/\(followers\|following\)/);
  assert.match(worker, /\/users\/\(\[\^\/\]\+\)\/follow/);
  assert.match(worker, /INSERT OR IGNORE INTO follows/);
  assert.match(worker, /DELETE FROM follows WHERE follower_id=\?/);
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

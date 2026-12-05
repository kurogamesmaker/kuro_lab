import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("KUROLAB profile reads follower and following counts directly from Supabase", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /db\.from\("follows"\)\.select\("\*",\s*\{\s*count:\s*"exact",\s*head:\s*true\s*\}\)\.eq\("following_id",\s*userId\)/);
  assert.match(profile, /db\.from\("follows"\)\.select\("\*",\s*\{\s*count:\s*"exact",\s*head:\s*true\s*\}\)\.eq\("follower_id",\s*userId\)/);
});

test("KUROLAB profile reads follow state from Supabase and writes follows under RLS", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /db\.from\("follows"\)\.select\("follower_id"\)/);
  assert.match(profile, /db\.from\("follows"\)\.delete\(\)[\s\S]*?\.eq\("follower_id",\s*user\.id\)\.eq\("following_id",\s*targetId\)/);
  assert.match(profile, /db\.from\("follows"\)\.insert\(\{[\s\S]*?follower_id:\s*user\.id,[\s\S]*?following_id:\s*targetId/);
  assert.match(profile, /getSupabaseFollowState\(db,\s*viewerUser\.id,\s*id\)/);
});

test("KUROLAB profile loads follower and following lists from Supabase profiles", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /db\.from\("follows"\)[\s\S]*?\.order\("created_at",\s*\{\s*ascending:\s*false\s*\}\)/);
  assert.match(profile, /db\.from\("profiles"\)[\s\S]*?\.in\("id",\s*userIds\)/);
  assert.match(profile, /kind !== "followers" && kind !== "following"/);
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

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("KUROLAB profile reads follow counts and viewer state directly from Supabase", () => {
  const profile = read("kuro-profile.js");
  const sns = read("test/kuro-sns.html");

  assert.match(profile, /db\.from\("follows"\)\.select\("follower_id", \{ count: "exact", head: true \}\)\.eq\("following_id", userId\)/);
  assert.match(profile, /db\.from\("follows"\)\.select\("following_id", \{ count: "exact", head: true \}\)\.eq\("follower_id", userId\)/);
  assert.match(profile, /counts:\s*\{\s*followers:\s*Number\(followersResult\.count\)/);
  assert.match(profile, /source: "supabase-follows"/);
  assert.match(sns, /select\('follower_id',\{count:'exact',head:true\}\)/);
  assert.match(sns, /select\('following_id',\{count:'exact',head:true\}\)/);
});

test("KUROLAB follow and unfollow actions use authenticated Supabase follows rows", () => {
  const profile = read("kuro-profile.js");
  const sns = read("test/kuro-sns.html");

  assert.match(profile, /db\.from\("follows"\)[\s\S]*?\.insert\(\{ follower_id: user\.id, following_id: targetId \}\)/);
  assert.match(profile, /db\.from\("follows"\)[\s\S]*?\.delete\(\)/);
  assert.match(sns, /supabaseAuth\.from\('follows'\)\.insert\(\{follower_id:viewer\.id,following_id:target\.id\}\)/);
  assert.match(sns, /supabaseAuth\.from\('follows'\)\.delete\(\)/);
  assert.doesNotMatch(profile, /kuroSnsApi\("\/social"/);
});

test("KUROLAB follower and following lists load IDs and profiles from Supabase", () => {
  const profile = read("kuro-profile.js");
  const sns = read("test/kuro-sns.html");

  assert.match(profile, /db\.from\("follows"\)\.select\("follower_id,created_at"\)/);
  assert.match(profile, /db\.from\("follows"\)\.select\("following_id,created_at"\)/);
  assert.match(profile, /db\.from\("profiles"\)[\s\S]*?\.in\("id", ids\)/);
  assert.match(sns, /relationships:async h=>/);
  assert.match(sns, /supabaseAuth\.from\('follows'\)\.select\('follower_id,created_at'\)/);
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

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("KUROLAB profile reads follow counts and viewer state from the authoritative KURO SNS D1 profile API", () => {
  const profile = read("kuro-profile.js");
  const snsRead = read("kuro-sns-read-d1.js");

  assert.match(profile, /kuroSnsPublicApi\("\/profiles\?" \+ params\.toString\(\)\)/);
  assert.match(profile, /counts:\s*payload\.counts/);
  assert.match(profile, /isFollowing:\s*Boolean\(payload\.isFollowing\)/);
  assert.match(profile, /loadPublicProfile\(db,\s*id,\s*signedInUser\s*&&\s*signedInUser\.id\)/);
  assert.match(profile, /viewerFollowsProfile\s*=\s*Boolean\(viewerUser\s*&&\s*viewerUser\.id\s*!==\s*id\s*&&\s*profileResult\.isFollowing\)/);

  assert.match(snsRead, /const db = env\?\.KURO_SNS_DB/);
  assert.match(snsRead, /SELECT COUNT\(\*\) AS total FROM follows WHERE following_id = \?/);
  assert.match(snsRead, /SELECT COUNT\(\*\) AS total FROM follows WHERE follower_id = \?/);
  assert.doesNotMatch(profile, /\.from\("follows"\)/);
});

test("KUROLAB follow and unfollow actions use the authenticated KURO SNS social API", () => {
  const profile = read("kuro-profile.js");
  const social = read("kuro-sns-social-d1.js");

  assert.match(profile, /kuroSnsApi\("\/social",\s*\{\s*method:\s*"POST",\s*body:\s*\{\s*action:\s*"toggle-follow",\s*targetId:\s*targetId/);
  assert.match(social, /if\(action==="toggle-follow"\)[\s\S]*?toggleFollow\(env,user,String\(body\.targetId\|\|""\)\)/);
  assert.match(social, /INSERT INTO notifications\(id,recipient_id,actor_id,type,created_at/);
  assert.doesNotMatch(profile, /\.from\("follows"\)\.(?:insert|delete)\(/);
});

test("KUROLAB follower and following lists are loaded from the same KURO SNS D1 profile API", () => {
  const profile = read("kuro-profile.js");
  const snsRead = read("kuro-sns-read-d1.js");

  assert.match(profile, /new URLSearchParams\(\{ id: String\(targetId\), list: kind \}\)/);
  assert.match(profile, /var payload = await kuroSnsPublicApi\("\/profiles\?" \+ params\.toString\(\)\)/);
  assert.match(profile, /rows = Array\.isArray\(payload\.rows\) \? payload\.rows : \[\]/);
  assert.match(snsRead, /if \(list !== "followers" && list !== "following"\)/);
  assert.match(snsRead, /INNER JOIN profiles p ON p\.id = f\.follower_id/);
  assert.match(snsRead, /INNER JOIN profiles p ON p\.id = f\.following_id/);
  assert.doesNotMatch(profile, /\.from\("follows"\)/);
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

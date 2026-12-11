import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("KUROLAB profile counts and viewer follow state come from Supabase public.follows", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /db\.from\("follows"\)\.select\("follower_id", \{ count: "exact", head: true \}\)\.eq\("following_id", userId\)/);
  assert.match(profile, /db\.from\("follows"\)\.select\("following_id", \{ count: "exact", head: true \}\)\.eq\("follower_id", userId\)/);
  assert.match(profile, /source: "supabase-follows"/);
  assert.match(profile, /db\.from\("follows"\)\.select\("follower_id"\)[\s\S]*?\.eq\("follower_id", viewerId\)[\s\S]*?\.eq\("following_id", userId\)/);
});

test("Profile rendering survives optional follow and external-account query failures", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /function readOptional\\(label, factory\\)/);
  assert.match(profile, /followers: followersResult\\.error \\? null : Number\\(followersResult\\.count\\) \\|\\| 0/);
  assert.match(profile, /following: followingResult\\.error \\? null : Number\\(followingResult\\.count\\) \\|\\| 0/);
  assert.match(profile, /viewerFollowResult\\.error \\? null : Boolean\\(viewerFollowResult\\.data\\)/);
  assert.match(profile, /viewerFollowStateAvailable/);
  assert.doesNotMatch(profile, /if \\(followersResult\\.error\\) throw followersResult\\.error/);
  assert.doesNotMatch(profile, /if \\(followingResult\\.error\\) throw followingResult\\.error/);
  assert.doesNotMatch(profile, /if \\(viewerFollowResult\\.error\\) throw viewerFollowResult\\.error/);
});

test("KUROLAB follow and unfollow write to the same Supabase public.follows table", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /db\.from\("follows"\)[\s\S]*?\.insert\(\{ follower_id: user\.id, following_id: targetId \}\)/);
  assert.match(profile, /db\.from\("follows"\)[\s\S]*?\.delete\(\)/);
  assert.doesNotMatch(profile, /kuroSnsApi\("\/social"/);
});

test("KUROLAB follower and following lists read relations and profile cards from Supabase", () => {
  const profile = read("kuro-profile.js");
  assert.match(profile, /db\.from\("follows"\)\.select\("follower_id,created_at"\)/);
  assert.match(profile, /db\.from\("follows"\)\.select\("following_id,created_at"\)/);
  assert.match(profile, /db\.from\("profiles"\)[\s\S]*?\.in\("id", ids\)/);
});

test("Production KURO SNS uses the same Supabase public.follows table for counts, lists, follow, and unfollow", () => {
  const sns = read("kurosns/index.html");
  assert.match(sns, /supabaseAuth\.from\('follows'\)\.select\('follower_id',\{count:'exact',head:true\}\)/);
  assert.match(sns, /supabaseAuth\.from\('follows'\)\.select\('following_id',\{count:'exact',head:true\}\)/);
  assert.match(sns, /readSupabaseRelationshipUsers\(owner\.id,'followers'\)/);
  assert.match(sns, /readSupabaseRelationshipUsers\(owner\.id,'following'\)/);
  assert.match(sns, /supabaseAuth\.from\('follows'\)\.insert\(\{follower_id:viewer\.id,following_id:target\.id\}\)/);
  assert.match(sns, /supabaseAuth\.from\('follows'\)\.delete\(\)\.eq\('follower_id',viewer\.id\)\.eq\('following_id',target\.id\)/);
  assert.doesNotMatch(sns, /follow:\(h,on\)=>R\(on\?'PUT':'DELETE','\/users\//);
  assert.doesNotMatch(sns, /relationships:async h=>\{[\s\S]{0,500}R\('GET',endpoint\+'\/followers'\)/);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");

test("linked-account manager lives in the profile editor, not the public profile layout", () => {
  assert.match(html, /id="profile-external-accounts-section"/);
  assert.match(html, /id="eexternalaccounts"/);
  assert.match(html, /mountProfileExternalAccountManager\(\$\('#eexternalaccounts'\),ME\.id,profileLoadId\)/);
  const profileView = html.slice(html.indexOf('id="view-profile"'), html.indexOf('id="view-settings"'));
  assert.doesNotMatch(profileView, /profile-external-manager/);
});

test("old one-field-per-social-service profile inputs are replaced by linked accounts", () => {
  for (const id of ["esx", "esinstagram", "esdiscord", "esline"]) {
    assert.doesNotMatch(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /外部アカウント連携/);
  assert.match(html, /id="elink"/); // Keep the separate personal website field.
});

test("public profiles show only explicitly public linked accounts", () => {
  assert.match(html, /\.eq\('is_public',true\)/);
  assert.match(html, /function renderPublicProfileExternalAccounts\(container,rows\)/);
  assert.match(html, /filter\(row=>row&&row\.is_public===true\)/);
  assert.doesNotMatch(html, /const socials=u\.socials\|\|\{\}/);
});

test("legacy X, Instagram, Discord and LINE links migrate to shared account rows", () => {
  assert.match(html, /const names=\{x:'X',instagram:'Instagram',discord:'Discord',line:'LINE'\}/);
  assert.match(html, /category:'social'.*is_public:true/);
  assert.match(html, /update\(\{social_links:remaining\}\)/);
});

test("linked-account writes verify the signed-in user and filter writes by owner", () => {
  assert.match(html, /String\(user\.id\)!==String\(userId\)/);
  assert.match(html, /\.eq\('id',editingId\)\.eq\('user_id',user\.id\)/);
  assert.match(html, /\.eq\('id',row\.id\)\.eq\('user_id',user\.id\)/);
});

test("basic profile saves do not overwrite the linked-account legacy field", () => {
  assert.match(html, /const profile=\{id:authUser\.id,username:[^\n]+website:values\.link\|\|''\}/);
  assert.doesNotMatch(html, /social_links:values\.socials/);
});

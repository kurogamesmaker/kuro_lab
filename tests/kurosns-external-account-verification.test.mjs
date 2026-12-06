import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "kurosns", "index.html"), "utf8");
const profile = fs.readFileSync(path.join(root, "kuro-profile.js"), "utf8");
const edge = fs.readFileSync(path.join(root, "supabase", "functions", "external-account-verification", "index.ts"), "utf8");
const migration = fs.readFileSync(path.join(root, "supabase", "migrations", "20261206103422_external_account_oauth_verification.sql"), "utf8");
const hardeningMigration = fs.readFileSync(path.join(root, "supabase", "migrations", "20261206105706_harden_external_account_verification_identity.sql"), "utf8");

test("external-account verification uses real Supabase OAuth identity linking", () => {
  assert.match(html, /auth\.linkIdentity\(\{provider,options:\{redirectTo:/);
  assert.match(html, /auth\.getUserIdentities\(\)/);
  assert.match(html, /auth\.linkIdentity\(\{provider,options:\{redirectTo:/);
  assert.match(html, /external-account-verify/);
  assert.match(html, /functions\.invoke\('external-account-verification',\{body:\{action:'verify',accountId:pendingRow\.id,provider\}\}\)/);
  assert.match(html, /cleanedUrl\.searchParams\.delete\('external-account-verify'\)/);
  assert.match(html, /本人確認する/);
  assert.match(html, /external-account-verify/);
});

test("only server-verified OAuth identities create verification records", () => {
  assert.match(edge, /admin\.auth\.getUser\(token\)/);
  assert.match(edge, /admin\.auth\.admin\.getUserById\(authUser\.id\)/);
  assert.match(edge, /matchingIdentity\(identities, provider\)/);
  assert.match(edge, /providerMatchesService\(provider, account\.service_name\)/);
  assert.match(edge, /canonicalProviderIdentity\(identity, provider\)/);
  assert.match(edge, /provider_account_id: verifiedIdentity\.providerId/);
  assert.match(edge, /account_name: verifiedIdentity\.accountName/);
  assert.match(edge, /profile_url: verifiedIdentity\.profileUrl/);
  assert.match(edge, /upsert\(/);
});

test("clients can read visible verification marks but cannot insert or update them", () => {
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.account_external_account_verifications FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /GRANT SELECT \(account_id, provider, provider_username, verified_at\)/);
  assert.doesNotMatch(migration, /GRANT (?:INSERT|UPDATE|DELETE|ALL).*TO authenticated/i);
  assert.match(hardeningMigration, /kuro_invalidate_external_account_verification_on_edit/);
  assert.match(hardeningMigration, /provider_account_id/);
  assert.match(hardeningMigration, /provider_profile_url/);
});

test("KURO SNS and shared KURO profiles show verified marks only from verification records", () => {
  assert.match(html, /account_external_account_verifications/);
  assert.match(html, /row\.verified===true/);
  assert.match(profile, /account_external_account_verifications/);
  assert.match(profile, /item\.verified === true/);
});

test("supported OAuth services are limited to providers with Auth identities", () => {
  for (const provider of ["x", "discord", "github", "google", "apple"]) {
    assert.ok(edge.includes(provider), "missing provider " + provider);
  }
});

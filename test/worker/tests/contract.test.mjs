import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = path => readFile(resolve(root, path), "utf8");

test("TiDB schemas include core SNS tables and extended application records", async () => {
  const core = await read("../infra/schema.sql");
  const extra = await read("../infra/schema-v2.sql");
  for (const table of ["users","posts","post_history","media_assets","stories","follows","post_reactions","bookmarks","conversations","conversation_members","messages","message_reactions","communities","community_members","channels","channel_messages"]) {
    assert.match(core, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  for (const table of ["sns_records","sns_edges","sns_user_settings","sns_audit_log","sns_profile_metadata"]) {
    assert.match(extra, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
  }
  assert.match(core, /image_url VARCHAR\(2048\)/);
});

test("Worker exposes auth, content, community, chat and storage handlers", async () => {
  const source = await read("src/index.ts");
  for (const handler of ["handleAuth","handleAccountDeletion","handlePosts","handlePostReaction","handleStories","handleFollow","handleNotifications","handleUsers","handleRelationships","handleCommunities","handleChannels","handleConversations","handleTrends","handlePasswordChange"]) {
    assert.ok(source.includes("function " + handler), "missing handler " + handler);
  }
  assert.match(source, /fullUiParity:\s*false/);
  assert.match(source, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(source, /await authenticate\(request,env\)/);
});

test("record and edge mutations are caller-scoped and use allowlisted kinds", async () => {
  const source = await read("src/index.ts");
  assert.match(source, /RECORD_KINDS\.has\(kind\)/);
  assert.match(source, /EDGE_KINDS\.has\(kind\)/);
  assert.match(source, /WHERE id=\? AND owner_id=\?/);
});

test("frontend preserves local mode until external service integration is configured", async () => {
  const html = await read("../kuro-sns.html");
  assert.match(html, /const REMOTE_API_ENABLED = false/);
  assert.match(html, /const LocalAPI=/);
  assert.match(html, /const RemoteAPI=/);
  assert.match(html, /lemail-wrap/);
});

test("deployment template contains placeholders, not live secrets", async () => {
  const config = await read("wrangler.toml.example");
  assert.match(config, /REPLACE_WITH_HYPERDRIVE_ID/);
  assert.doesNotMatch(config, /CLOUDINARY_API_SECRET\s*=\s*["'][^"']+["']/);
  assert.doesNotMatch(config, /SUPABASE_SERVICE_ROLE_KEY\s*=\s*["'][^"']+["']/);
});

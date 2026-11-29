import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const ACCOUNT_ID = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
const API_TOKEN = String(process.env.CLOUDFLARE_API_TOKEN || "").trim();
const GAME_DATA_DATABASE_ID = "6fbc5d53-90b7-4961-af95-98a31bb11b6e";
const OUTPUT_ROOT = path.join("game-source", "published");
const MAX_FILE_BYTES = 1_200_000;
const API_BASE = "https://api.cloudflare.com/client/v4";

if (!ACCOUNT_ID || !API_TOKEN) {
  throw new Error("Cloudflare API credentials are required for the GitHub source backup.");
}

async function queryD1(sql, params = []) {
  const response = await fetch(
    API_BASE + "/accounts/" + encodeURIComponent(ACCOUNT_ID) +
      "/d1/database/" + GAME_DATA_DATABASE_ID + "/query",
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + API_TOKEN,
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "kuro-published-game-source-sync"
      },
      body: JSON.stringify({ sql, params }),
      signal: AbortSignal.timeout(30_000)
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    const detail = Array.isArray(payload?.errors)
      ? payload.errors.map(error => error.message).join("; ")
      : "invalid Cloudflare D1 response";
    throw new Error("Cloudflare D1 query failed (HTTP " + response.status + "): " + detail);
  }
  const result = Array.isArray(payload.result) ? payload.result[0] : null;
  if (!result?.success || !Array.isArray(result.results)) {
    throw new Error("Cloudflare D1 returned an invalid query result.");
  }
  return result.results;
}

function safeText(value, field, gameId) {
  if (typeof value !== "string") {
    throw new Error("Published game " + gameId + " is missing text field " + field);
  }
  if (Buffer.byteLength(value, "utf8") > MAX_FILE_BYTES) {
    throw new Error("Published game " + gameId + " has an oversized " + field + " file.");
  }
  return value;
}

const catalog = await queryD1(
  "SELECT id,slug,title,description,category,categories,icon,search_aliases," +
    "tag_text,tag_style,tag_color,tag_text_color,published_at,updated_at " +
    "FROM game_studio_games WHERE status='published' " +
    "ORDER BY COALESCE(NULLIF(published_at,''),created_at) DESC LIMIT 250"
);
if (catalog.length === 0) {
  throw new Error("Published-game catalog is empty; refusing to treat a possible outage as a valid sync.");
}

const seen = new Set();
let synced = 0;

for (const item of catalog) {
  const id = String(item?.id || "");
  const slug = String(item?.slug || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error("Published-game catalog contains an invalid game ID.");
  }
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/i.test(slug)) {
    throw new Error("Published-game catalog contains an invalid game slug for " + id);
  }
  if (seen.has(id)) throw new Error("Published-game catalog contains a duplicate game ID.");
  seen.add(id);

  const details = await queryD1(
    "SELECT id,html_content,shared_js_content,extra_js_content " +
      "FROM game_studio_games WHERE id=? AND status='published' LIMIT 1",
    [id]
  );
  const game = details[0];
  if (!game || String(game.id || "") !== id) {
    throw new Error("Published-game detail did not match catalog record " + id);
  }

  const html = safeText(game.html_content, "html_content", id);
  if (!html.trim()) {
    throw new Error("Published game " + id + " has an empty HTML source; refusing to overwrite its GitHub backup.");
  }
  const sharedJs = safeText(game.shared_js_content ?? "", "shared_js_content", id);
  const extraJs = safeText(game.extra_js_content ?? "", "extra_js_content", id);
  const directory = path.join(OUTPUT_ROOT, slug + "--" + id);
  await mkdir(directory, { recursive: true });

  await Promise.all([
    writeFile(path.join(directory, "index.html"), html, "utf8"),
    writeFile(path.join(directory, "shared.js"), sharedJs, "utf8"),
    writeFile(path.join(directory, "extra.js"), extraJs, "utf8"),
    writeFile(path.join(directory, "metadata.json"), JSON.stringify({
      schemaVersion: 1,
      source: "Cloudflare D1 GAME DATA",
      id,
      slug,
      title: String(item.title || ""),
      description: String(item.description || ""),
      icon: String(item.icon || ""),
      category: String(item.category || "other"),
      categories: Array.isArray(item.categories) ? item.categories : [],
      search_aliases: item.search_aliases ?? null,
      tag_text: String(item.tag_text || ""),
      tag_style: String(item.tag_style || "classic"),
      tag_color: String(item.tag_color || "#ffffff"),
      tag_text_color: String(item.tag_text_color || "#df6547"),
      published_at: item.published_at || null,
      updated_at: item.updated_at || null
    }, null, 2) + "\n", "utf8")
  ]);
  synced += 1;
}

console.log("Published game source snapshots synchronized from GAME DATA D1:", synced);

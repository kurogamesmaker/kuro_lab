import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const API_BASE = (process.env.KURO_PUBLIC_API_BASE || "https://kurolab.cc.cd").replace(/\\/+$/, "");
const OUTPUT_ROOT = path.join("game-source", "published");
const MAX_FILE_BYTES = 1_200_000;

async function getJson(pathname) {
  const response = await fetch(API_BASE + pathname, {
    headers: {
      accept: "application/json",
      "user-agent": "kuro-published-game-source-sync"
    },
    signal: AbortSignal.timeout(30_000)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error("KURO published-game API returned HTTP " + response.status + " for " + pathname);
  }
  if (!payload || typeof payload !== "object") {
    throw new Error("KURO published-game API returned an invalid JSON response for " + pathname);
  }
  return payload;
}

function safeText(value, field, gameId) {
  if (typeof value !== "string") {
    throw new Error("Published game " + gameId + " is missing text field " + field);
  }
  if (Buffer.byteLength(value, "utf8") > MAX_FILE_BYTES) {
    throw new Error("Published game " + gameId + " has an oversized " + field + " file");
  }
  return value;
}

const catalog = await getJson("/api/kuro-d1/published-games?limit=250");
if (catalog.source !== "cloudflare-d1" || !Array.isArray(catalog.data)) {
  throw new Error("Published-game catalog did not come from the Cloudflare D1 API");
}
const games = catalog.data;
if (games.length === 0) {
  throw new Error("Published-game catalog is empty; refusing to treat a possible outage as a valid sync");
}

const seen = new Set();
let synced = 0;

for (const item of games) {
  const id = String(item?.id || "");
  const slug = String(item?.slug || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error("Published-game catalog contains an invalid game ID");
  }
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/i.test(slug)) {
    throw new Error("Published-game catalog contains an invalid game slug for " + id);
  }
  if (seen.has(id)) throw new Error("Published-game catalog contains a duplicate game ID");
  seen.add(id);

  const detail = await getJson("/api/kuro-d1/published-game?id=" + encodeURIComponent(id));
  if (detail.source !== "cloudflare-d1" || !detail.data || String(detail.data.id || "") !== id) {
    throw new Error("Published-game detail did not match the catalog record " + id);
  }

  const html = safeText(detail.data.html_content, "html_content", id);
  const sharedJs = safeText(detail.data.shared_js_content ?? "", "shared_js_content", id);
  const extraJs = safeText(detail.data.extra_js_content ?? "", "extra_js_content", id);
  const directory = path.join(OUTPUT_ROOT, slug + "--" + id);
  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(path.join(directory, "index.html"), html, "utf8"),
    writeFile(path.join(directory, "shared.js"), sharedJs, "utf8"),
    writeFile(path.join(directory, "extra.js"), extraJs, "utf8"),
    writeFile(path.join(directory, "metadata.json"), JSON.stringify({
      schemaVersion: 1,
      source: "Cloudflare D1 published-game API",
      id,
      slug,
      title: String(item.title || detail.data.title || ""),
      description: String(item.description || detail.data.description || ""),
      icon: String(item.icon || detail.data.icon || ""),
      category: String(item.category || "other"),
      categories: Array.isArray(item.categories) ? item.categories : [],
      published_at: item.published_at || null,
      updated_at: item.updated_at || null
    }, null, 2) + "\n", "utf8")
  ]);
  synced += 1;
}

console.log("Published game source snapshots synchronized:", synced);

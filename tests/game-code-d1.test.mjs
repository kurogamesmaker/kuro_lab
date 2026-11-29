import test from "node:test";
import assert from "node:assert/strict";
import { writeKuroGameCodeToD1 } from "../kuro-studio-d1.js";

const GAME_ID = "11111111-1111-4111-8111-111111111111";

test("writes code to the dedicated D1 and records a content version", async () => {
  const calls = [];
  const database = {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              calls.push({ kind: "upsert", sql, params });
              return { version: 2 };
            },
            async run() {
              calls.push({ kind: "version", sql, params });
              return { success: true };
            }
          };
        }
      };
    }
  };
  const row = {
    id: GAME_ID,
    html_content: "<main>Game</main>",
    shared_js_content: "globalThis.game = true;",
    extra_js_content: "",
    updated_at: "2026-11-30T00:00:00.000Z"
  };
  const result = await writeKuroGameCodeToD1(database, row, "test");

  assert.equal(result.gameId, GAME_ID);
  assert.equal(result.version, 2);
  assert.match(result.contentHash, /^[0-9a-f]{64}$/);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].kind, "upsert");
  assert.match(calls[0].sql, /RETURNING version/);
  assert.equal(calls[0].params[0], GAME_ID);
  assert.equal(calls[0].params[1], row.html_content);
  assert.equal(calls[1].kind, "version");
  assert.equal(calls[1].params[1], 2);
  assert.equal(calls[1].params[4], "test");
});

test("rejects an invalid or empty game source before writing", async () => {
  const database = { prepare() { throw new Error("should not be called"); } };
  await assert.rejects(
    () => writeKuroGameCodeToD1(database, { id: GAME_ID, html_content: "   " }),
    /Invalid game source record/
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import worker from "./kuro-sns-worker.js";

const env={};
test("health is public and identifies KURO SNS",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/health"),env);
 assert.equal(response.status,200);
 assert.equal((await response.json()).app,"kuro-sns");
});
test("API requests require Supabase bearer authentication",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/posts"),env);
 assert.equal(response.status,401);
});
test("unknown unauthenticated API routes are not exposed",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/admin"),env);
 assert.equal(response.status,401);
});

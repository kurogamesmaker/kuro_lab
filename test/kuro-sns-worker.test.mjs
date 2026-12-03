import test from "node:test";
import assert from "node:assert/strict";
import worker from "./kuro-sns-worker.js";

const env={};
const SUPABASE_URL="https://example.supabase.co";
const SUPABASE_ANON_KEY="test-publishable-key";
const USER_ID="11111111-1111-4111-8111-111111111111";
const authUser={id:USER_ID,email:"test@example.invalid",user_metadata:{name:"incorrect-auth-metadata",handle:"wrong-source"}};
const profileRow={
 id:USER_ID,username:"test_user",display_name:"テストユーザー",bio:"Supabaseのプロフィール",
 avatar_url:"https://res.cloudinary.com/example/image/upload/avatar.png",
 website:"https://example.com",social_links:{x:"https://x.com/example"},kuro_id:"KURO-TEST12345678",
 updated_at:"2026-12-04T00:00:00.000Z"
};
const jsonResponse=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}});
function mockSupabase(t,{updatedProfile}={}){
 const originalFetch=globalThis.fetch;
 const calls=[];
 globalThis.fetch=async(input,init={})=>{
  const url=new URL(typeof input==="string"?input:input.url);
  calls.push({url,method:init.method||"GET",headers:init.headers||{},body:init.body?JSON.parse(init.body):undefined});
  if(url.pathname==="/auth/v1/user"&&(init.method||"GET")==="GET")return jsonResponse(authUser);
  if(url.pathname==="/rest/v1/profiles"){
   if((init.method||"GET")==="PATCH")return jsonResponse([updatedProfile||profileRow]);
   return jsonResponse([profileRow]);
  }
  throw new Error("Unexpected mocked request: "+url.pathname);
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 return calls;
}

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
test("GET /me reads the canonical Supabase public.profiles row without D1 profile storage",async t=>{
 const calls=mockSupabase(t);
 const response=await worker.fetch(new Request("https://example.test/api/me",{headers:{authorization:"Bearer verified-access-token"}}),{SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.id,USER_ID);
 assert.equal(data.name,"テストユーザー");
 assert.equal(data.handle,"test_user");
 assert.equal(data.bio,"Supabaseのプロフィール");
 assert.deepEqual(data.socials,{x:"https://x.com/example"});
 assert.equal(data.kuroId,"KURO-TEST12345678");
 assert.equal(calls.filter(call=>call.url.pathname==="/rest/v1/profiles").length,1);
 assert.equal(calls.some(call=>call.url.pathname==="/auth/v1/user"&&call.method==="PUT"),false);
});
test("PATCH /me writes profile fields into Supabase public.profiles",async t=>{
 const updated={...profileRow,display_name:"変更後の名前",bio:"更新した自己紹介",website:"https://updated.example",avatar_url:"https://res.cloudinary.com/example/image/upload/new.png",social_links:{instagram:"https://instagram.com/example"}};
 const calls=mockSupabase(t,{updatedProfile:updated});
 const response=await worker.fetch(new Request("https://example.test/api/me",{
  method:"PATCH",
  headers:{authorization:"Bearer verified-access-token","content-type":"application/json"},
  body:JSON.stringify({name:"変更後の名前",bio:"更新した自己紹介",link:"https://updated.example",avatar:updated.avatar_url,socials:{instagram:"https://instagram.com/example"}})
 }),{SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.name,"変更後の名前");
 assert.equal(data.link,"https://updated.example");
 assert.deepEqual(data.socials,{instagram:"https://instagram.com/example"});
 const patch=calls.find(call=>call.url.pathname==="/rest/v1/profiles"&&call.method==="PATCH");
 assert.ok(patch);
 assert.equal(patch.body.display_name,"変更後の名前");
 assert.deepEqual(patch.body.social_links,{instagram:"https://instagram.com/example"});
 assert.equal(calls.some(call=>call.url.pathname==="/auth/v1/user"&&call.method==="PUT"),false);
});

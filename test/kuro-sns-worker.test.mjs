import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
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


class FakeD1 {
 constructor({allRows,firstValue}={}){this.calls=[];this.allRows=allRows;this.firstValue=firstValue;}
 prepare(sql){
  const owner=this;
  return {bind(...args){return{
   run:async()=>{owner.calls.push({sql,args});return{success:true};},
   all:async()=>({results:typeof owner.allRows==="function"?(owner.allRows(sql,args)||[]):(owner.allRows||[])}),
   first:async()=>typeof owner.firstValue==="function"?owner.firstValue(sql,args):(owner.firstValue??null)
  }}};
 }
}
const PEER_ID="22222222-2222-4222-8222-222222222222";
const peerProfile={id:PEER_ID,username:"peer_user",display_name:"正しい相手の名前",bio:"Supabaseから取得した自己紹介",avatar_url:"https://example.test/avatar.png",website:"",social_links:{},kuro_id:"",updated_at:"2026-12-04T00:00:00.000Z"};
function mockSupabaseProfiles(t){
 const originalFetch=globalThis.fetch;
 const calls=[];
 globalThis.fetch=async(input,init={})=>{
  const url=new URL(typeof input==="string"?input:input.url);
  calls.push({url,init});
  if(url.pathname==="/auth/v1/user")return jsonResponse(authUser);
  if(url.pathname==="/rest/v1/profiles"){
   const idFilter=url.searchParams.get("id");
   const usernameFilter=url.searchParams.get("username");
   if(usernameFilter)return jsonResponse([peerProfile]);
   if(idFilter==="eq."+USER_ID)return jsonResponse([profileRow]);
   if(idFilter==="eq."+PEER_ID)return jsonResponse([peerProfile]);
   if(idFilter==="in.("+PEER_ID+")")return jsonResponse([peerProfile]);
   return jsonResponse([]);
  }
  throw new Error("Unexpected Supabase request "+url.pathname);
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 return calls;
}

test("POST /posts stores only UUID and post data, not profile snapshots",async t=>{
 mockSupabaseProfiles(t);
 const db=new FakeD1();
 const response=await worker.fetch(new Request("https://example.test/api/posts",{
  method:"POST",
  headers:{authorization:"Bearer verified-access-token","content-type":"application/json"},
  body:JSON.stringify({text:"プロフィールは別DB",img:""})
 }),{SUPABASE_URL,SUPABASE_ANON_KEY,DB_POSTS:db});
 assert.equal(response.status,201);
 const insert=db.calls.find(call=>call.sql.includes("INSERT INTO posts("));
 assert.ok(insert);
 assert.equal(insert.args[1],USER_ID);
 assert.equal(insert.args[5],"{}");
 assert.equal(JSON.stringify(insert.args).includes("テストユーザー"),false);
 assert.equal(JSON.stringify(insert.args).includes("test_user"),false);
});

test("POST /conversations resolves peer username using Supabase token and stores no profile",async t=>{
 const calls=mockSupabaseProfiles(t);
 const db=new FakeD1();
 const response=await worker.fetch(new Request("https://example.test/api/conversations",{
  method:"POST",
  headers:{authorization:"Bearer verified-access-token","content-type":"application/json"},
  body:JSON.stringify({handle:"peer_user",name:"偽の古い表示名"})
 }),{SUPABASE_URL,SUPABASE_ANON_KEY,DB_DM:db});
 assert.equal(response.status,201);
 const data=await response.json();
 assert.equal(data.name,"正しい相手の名前");
 assert.equal(data.handle,"peer_user");
 const insert=db.calls.find(call=>call.sql.includes("INSERT INTO direct_conversations("));
 assert.ok(insert);
 assert.equal(insert.args[2],null);
 assert.equal(insert.args[6],"{}");
 const peerLookup=calls.find(call=>call.url.searchParams.has("username"));
 assert.ok(peerLookup);
 assert.equal(peerLookup.init.headers.authorization,"Bearer verified-access-token");
});


test("GET /posts hydrates each author from Supabase instead of D1 payload",async t=>{
 mockSupabaseProfiles(t);
 const post={id:"post-1",author_id:PEER_ID,parent_id:null,body:"投稿内容",media_json:"[]",payload:"{}",created_at:123};
 const postsDb=new FakeD1({
  allRows:sql=>sql.includes("FROM posts WHERE parent_id IS NULL")?[post]:[],
  firstValue:sql=>sql.includes("COUNT(*)")?{n:2}:null
 });
 const response=await worker.fetch(new Request("https://example.test/api/posts",{headers:{authorization:"Bearer verified-access-token"}}),{
  SUPABASE_URL,SUPABASE_ANON_KEY,DB_POSTS:postsDb,DB_LIKES:new FakeD1(),DB_SOCIAL:new FakeD1()
 });
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.items[0].name,"正しい相手の名前");
 assert.equal(data.items[0].handle,"peer_user");
 assert.equal(data.items[0].avatar,"https://example.test/avatar.png");
 assert.equal(data.items[0].bio,"Supabaseから取得した自己紹介");
});

test("GET /conversations/:id/messages uses current Supabase profile, not stale message payload",async t=>{
 mockSupabaseProfiles(t);
 const message={id:"message-1",sender_id:PEER_ID,body:"DMの本文",media_json:"[]",created_at:456,payload:JSON.stringify({name:"古いD1表示名",handle:"stale_handle",replyTo:{id:"reply-1"}}),reply_to:null};
 const dmDb=new FakeD1({
  allRows:sql=>sql.includes("FROM direct_messages")?[message]:[],
  firstValue:sql=>sql.includes("FROM direct_participants")?{allowed:1}:null
 });
 const response=await worker.fetch(new Request("https://example.test/api/conversations/conversation-1/messages",{headers:{authorization:"Bearer verified-access-token"}}),{
  SUPABASE_URL,SUPABASE_ANON_KEY,DB_DM:dmDb
 });
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data[0].name,"正しい相手の名前");
 assert.equal(data[0].handle,"peer_user");
 assert.equal(data[0].avatar,"https://example.test/avatar.png");
 assert.equal(data[0].bio,"Supabaseから取得した自己紹介");
 assert.equal(data[0].replyTo.id,"reply-1");
});

test("POST /conversations/group resolves usernames through Supabase with the access token",async t=>{
 const calls=mockSupabaseProfiles(t);
 const groupsDb=new FakeD1();
 const response=await worker.fetch(new Request("https://example.test/api/conversations/group",{
  method:"POST",
  headers:{authorization:"Bearer verified-access-token","content-type":"application/json"},
  body:JSON.stringify({handles:["peer_user"],name:"テストグループ"})
 }),{SUPABASE_URL,SUPABASE_ANON_KEY,DB_GROUP:groupsDb});
 assert.equal(response.status,201);
 const data=await response.json();
 assert.deepEqual(data.participants,[USER_ID,PEER_ID]);
 const usernameLookup=calls.find(call=>call.url.searchParams.has("username"));
 assert.ok(usernameLookup);
 assert.equal(usernameLookup.init.headers.authorization,"Bearer verified-access-token");
});

test("POST /auth-gate issues a protected pre-login proof without requiring a Supabase session",async t=>{
 const originalFetch=globalThis.fetch;
 const calls=[];
 globalThis.fetch=async(input,init={})=>{
  calls.push({url:new URL(typeof input==="string"?input:input.url),init,body:init.body?JSON.parse(init.body):null});
  return jsonResponse({success:true,token:"a".repeat(64)});
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{origin:"https://kurogamesmaker.github.io","content-type":"application/json"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user",password:"must-not-be-forwarded"})
 }),{ALLOWED_ORIGIN:"https://kurogamesmaker.github.io"});
 assert.equal(response.status,200);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurogamesmaker.github.io");
 assert.equal(calls.length,1);
 assert.equal(calls[0].url.href,"https://kurolab.cc.cd/api/kuro-auth/gate");
 assert.equal(calls[0].init.headers.origin,"https://kurolab.cc.cd");
 assert.deepEqual(calls[0].body,{operation:"issue",authAction:"login",identity:"test_user"});
 assert.equal(calls[0].body.password,undefined);
 assert.equal((await response.json()).token,"a".repeat(64));
});

test("POST /auth-gate hashes KURO IDs into the same bounded identity used by Supabase username-auth",async t=>{
 const originalFetch=globalThis.fetch;
 let forwarded=null;
 globalThis.fetch=async(input,init={})=>{
  forwarded={url:new URL(typeof input==="string"?input:input.url),body:JSON.parse(init.body)};
  return jsonResponse({success:true,token:"b".repeat(64)});
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const kuroId="KURO-0123456789ABCDEF";
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kuro-auth-kuro-id:"+kuroId));
 const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{origin:"https://kurogamesmaker.github.io","content-type":"application/json"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:kuroId})
 }),{ALLOWED_ORIGIN:"https://kurogamesmaker.github.io"});
 assert.equal(response.status,200);
 assert.equal(forwarded.url.href,"https://kurolab.cc.cd/api/kuro-auth/gate");
 assert.deepEqual(forwarded.body,{operation:"issue",authAction:"login",identity:"kuroid_"+hash.slice(0,16)});
});

test("POST /auth-gate rejects origins outside the configured KURO SNS site",async t=>{
 const originalFetch=globalThis.fetch;
 let called=false;
 globalThis.fetch=async()=>{called=true;return jsonResponse({success:true})};
 t.after(()=>{globalThis.fetch=originalFetch});
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{origin:"https://attacker.example","content-type":"application/json"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),{ALLOWED_ORIGIN:"https://kurogamesmaker.github.io"});
 assert.equal(response.status,403);
 assert.equal(called,false);
});


test("user realtime WebSocket route accepts the authenticated Supabase user room",async t=>{
 mockSupabase(t);
 let forwarded=null;
 const realtime={
  idFromName:name=>name,
  get:name=>({fetch:async request=>{forwarded={name,request};return new Response("forwarded",{status:200});}})
 };
 const response=await worker.fetch(new Request("https://example.test/api/realtime/user:"+USER_ID,{
  headers:{authorization:"Bearer verified-access-token",upgrade:"websocket"}
 }),{SUPABASE_URL,SUPABASE_ANON_KEY,REALTIME:realtime});
 assert.equal(response.status,200);
 assert.equal(forwarded.name,"user:"+USER_ID);
 assert.equal(new URL(forwarded.request.url).pathname,"/ws");
 assert.equal(new URL(forwarded.request.url).searchParams.get("userId"),USER_ID);
});

test("KURO SNS login uses the Supabase username-auth function, not the nonexistent Worker /login route",()=>{
 const html=fs.readFileSync(new URL("./kuro-sns.html",import.meta.url),"utf8");
 const authFunction=fs.readFileSync(new URL("../supabase/functions/username-auth/index.ts",import.meta.url),"utf8");
 assert.ok(html.includes("API_BASE+'/auth-gate'"));
 assert.ok(html.includes("KURO_SUPABASE_URL+'/functions/v1/username-auth'"));
 assert.equal(html.includes("API_BASE+'/login'"),false);
 assert.ok(authFunction.includes("KURO_ID_PATTERN"));
 assert.ok(authFunction.includes('eq("kuro_id"'));
 assert.ok(authFunction.includes("createKuroIdGateIdentity"));
 assert.ok(authFunction.includes(String.raw`const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;`));
 assert.ok(authFunction.includes("https://kurogamesmaker.github.io"));
});

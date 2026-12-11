import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import worker, {RealtimeHub} from "./kuro-sns-worker.js";
import {default as gatewayWorker} from "./kuro-sns-gateway-worker.js";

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

test("health responds with CORS headers for the deployed KURO SNS domain",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/health",{headers:{origin:"https://kurosns.cc.cd"}}),{ALLOWED_ORIGIN:"https://kurosns.cc.cd"});
 assert.equal(response.status,200);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurosns.cc.cd");
});
test("preflight OPTIONS returns explicit CORS headers for the production KURO SNS origin",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"OPTIONS",headers:{origin:"https://kurosns.cc.cd","access-control-request-method":"POST","access-control-request-headers":"content-type"}
 }),{ALLOWED_ORIGIN:"https://kurosns.cc.cd"});
 assert.equal(response.status,204);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurosns.cc.cd");
 assert.match(response.headers.get("access-control-allow-methods"),/POST/);
 assert.match(response.headers.get("access-control-allow-headers"),/content-type/i);
 assert.match(response.headers.get("access-control-allow-headers"),/accept-profile/i);
 assert.match(response.headers.get("access-control-allow-headers"),/prefer/i);
});

test("health responds with CORS headers for the legacy KURO Lab origin",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/health",{headers:{origin:"https://kurolab.cc.cd"}}),{ALLOWED_ORIGIN:"https://kurosns.cc.cd"});
 assert.equal(response.status,200);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
});
test("preflight OPTIONS returns CORS headers for the legacy KURO Lab origin",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"OPTIONS",headers:{origin:"https://kurolab.cc.cd","access-control-request-method":"POST","access-control-request-headers":"content-type"}
 }),{ALLOWED_ORIGIN:"https://kurosns.cc.cd"});
 assert.equal(response.status,204);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
 assert.match(response.headers.get("access-control-allow-methods"),/POST/);
 assert.match(response.headers.get("access-control-allow-headers"),/content-type/i);
});
test("preflight OPTIONS rejects unapproved origins without reflecting them",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"OPTIONS",headers:{origin:"https://attacker.example","access-control-request-method":"POST","access-control-request-headers":"content-type"}
 }),{ALLOWED_ORIGIN:"https://kurosns.cc.cd"});
 assert.equal(response.status,403);
 assert.equal(response.headers.get("access-control-allow-origin"),null);
});

test("CORS normalizes case and trailing slashes before matching allowed origins",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/health",{headers:{origin:"https://KUROLAB.cc.cd/"}}),{ALLOWED_ORIGIN:""});
 assert.equal(response.status,200);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
});
test("API requests require Supabase bearer authentication",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/posts"),env);
 assert.equal(response.status,401);
});
test("unknown unauthenticated API routes are not exposed",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/admin"),env);
 assert.equal(response.status,401);
});
test("Supabase avatar uploads are proxied with the authenticated user path and binary body",async t=>{
 const originalFetch=globalThis.fetch;
 let captured=null;
 globalThis.fetch=async(input,init={})=>{
  captured={url:new URL(input),init,body:init.body?new Uint8Array(init.body):new Uint8Array()};
  return jsonResponse({Key:"avatars/"+USER_ID+"/avatar-11111111-1111-4111-8111-111111111112.jpg"},200);
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const fileBytes=new Uint8Array([0xff,0xd8,0xff,0x00,0x01]);
 const path="/api/supabase-proxy/storage/v1/object/avatars/"+USER_ID+"/avatar-11111111-1111-4111-8111-111111111112.jpg";
 const response=await worker.fetch(new Request("https://example.test"+path,{
  method:"POST",
  headers:{origin:"https://kurolab.cc.cd",authorization:"Bearer verified-access-token","content-type":"image/jpeg","cache-control":"3600","x-upsert":"false"},
  body:fileBytes
 }),{SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(response.status,200);
 assert.equal(captured.url.origin,SUPABASE_URL);
 assert.equal(captured.url.pathname,"/storage/v1/object/avatars/"+USER_ID+"/avatar-11111111-1111-4111-8111-111111111112.jpg");
 assert.equal(captured.init.method,"POST");
 assert.equal(captured.init.headers.get("authorization"),"Bearer verified-access-token");
 assert.equal(captured.init.headers.get("apikey"),SUPABASE_ANON_KEY);
 assert.equal(captured.init.headers.get("cache-control"),"3600");
 assert.equal(captured.init.headers.get("x-upsert"),"false");
 assert.deepEqual([...captured.body],[...fileBytes]);
});

test("public Supabase avatar images can be fetched through the Cloudflare proxy without an Origin header",async t=>{
 const originalFetch=globalThis.fetch;
 const bytes=new Uint8Array([0x89,0x50,0x4e,0x47]);
 let target="";
 globalThis.fetch=async input=>{
  target=String(input);
  return new Response(bytes,{status:200,headers:{"content-type":"image/png","cache-control":"public, max-age=3600","etag":"avatar-test"}});
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const path="/api/supabase-proxy/storage/v1/object/public/avatars/"+USER_ID+"/avatar-11111111-1111-4111-8111-111111111112.png";
 const response=await worker.fetch(new Request("https://example.test"+path),{SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(response.status,200);
 assert.equal(target,SUPABASE_URL+path.replace("/api/supabase-proxy",""));
 assert.equal(response.headers.get("content-type"),"image/png");
 assert.match(response.headers.get("cache-control"),/max-age=3600/);
 assert.equal(response.headers.get("etag"),"avatar-test");
 assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[...bytes]);
});

test("public Supabase avatar proxy accepts existing timestamp-named files in the user's own folder",async t=>{
 const originalFetch=globalThis.fetch;
 let target="";
 globalThis.fetch=async input=>{target=String(input);return new Response(new Uint8Array([1,2,3]),{status:200,headers:{"content-type":"image/jpeg"}})};
 t.after(()=>{globalThis.fetch=originalFetch});
 const path="/api/supabase-proxy/storage/v1/object/public/avatars/"+USER_ID+"/avatar-1795672702850.jpg";
 const response=await worker.fetch(new Request("https://example.test"+path),{SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(response.status,200);
 assert.equal(target,SUPABASE_URL+path.replace("/api/supabase-proxy",""));
});

test("frontend avatar proxy rewrites both Supabase SDK URLs and the existing project hostname",()=>{
 const source=fs.readFileSync(new URL("./kuro-sns.html",import.meta.url),"utf8");
 assert.match(source,/isProjectStorage=imageUrl\.hostname==='cprvpphlfpmiegjiutjn\.supabase\.co'/);
 assert.match(source,/imageUrl\.origin===supabaseOrigin\|\|isProjectStorage/);
});

test("Supabase Storage proxy rejects non-avatar objects and unsafe avatar paths",async()=>{
 const badBucket=await worker.fetch(new Request("https://example.test/api/supabase-proxy/storage/v1/object/avatars-other/"+USER_ID+"/avatar-11111111-1111-4111-8111-111111111112.png",{
  method:"POST",headers:{origin:"https://kurolab.cc.cd","content-type":"image/png"},body:new Uint8Array([1])
 }),{SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(badBucket.status,404);
 const badFolder=await worker.fetch(new Request("https://example.test/api/supabase-proxy/storage/v1/object/avatars/other/avatar-11111111-1111-4111-8111-111111111112.png",{
  method:"POST",headers:{origin:"https://kurolab.cc.cd","content-type":"image/png"},body:new Uint8Array([1])
 }),{SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(badFolder.status,404);
});

test("frontend profile icons upload to Supabase avatars and route public reads through the Cloudflare proxy",()=>{
 const source=fs.readFileSync(new URL("./kuro-sns.html",import.meta.url),"utf8");
 assert.match(source,/storage\.from\(['"]avatars['"]\)\.upload/);
 assert.match(source,/storage\.from\(['"]avatars['"]\)\.getPublicUrl/);
 assert.match(source,/function avatarImageSource\(/);
 assert.match(source,/API_BASE\+'\/supabase-proxy'\+imageUrl\.pathname/);
 assert.match(source,/pickAvatarUpload/);
 assert.match(source,/API\.uploadAvatar/);
 assert.match(source,/avatar_url:values\.avatar/);
 assert.match(source,/avatar:String\(profile\.avatar_url\|\|''\)/);
 assert.match(source,/avatar_url:''/);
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
 constructor({allRows,firstValue,runValue}={}){this.calls=[];this.allRows=allRows;this.firstValue=firstValue;this.runValue=runValue;}
 prepare(sql){
  const owner=this;
  return {bind(...args){return{
   run:async()=>{owner.calls.push({sql,args});return typeof owner.runValue==="function"?owner.runValue(sql,args):{success:true};},
   all:async()=>({results:typeof owner.allRows==="function"?(owner.allRows(sql,args)||[]):(owner.allRows||[])}),
   first:async()=>{owner.calls.push({sql,args,kind:"first"});return typeof owner.firstValue==="function"?owner.firstValue(sql,args):(owner.firstValue??null)}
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

test("GET /users/:handle reads follow counts from DB_SOCIAL and post counts from DB_POSTS",async t=>{
 mockSupabaseProfiles(t);
 const socialDb=new FakeD1({firstValue:sql=>{
  if(sql.includes("FROM blocks"))return null;
  if(sql.includes("SELECT (SELECT COUNT(*) FROM follows"))return{followers:3,following:4};
  return null;
 }});
 const postsDb=new FakeD1({firstValue:sql=>sql.includes("COUNT(*) AS posts FROM posts")?{posts:7}:null});
 const response=await worker.fetch(new Request("https://example.test/api/users/peer_user",{
  headers:{authorization:"Bearer verified-access-token"}
 }),{SUPABASE_URL,SUPABASE_ANON_KEY,DB_SOCIAL:socialDb,DB_POSTS:postsDb});
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.followers,3);
 assert.equal(data.following,4);
 assert.equal(data.posts,7);
 assert.equal(socialDb.calls.some(call=>call.sql.includes("FROM posts")),false);
 assert.ok(postsDb.calls.some(call=>call.sql.includes("COUNT(*) AS posts FROM posts")));
});

test("PUT /users/:handle/follow notifies only on new relation and labels follow-back",async t=>{
 mockSupabaseProfiles(t);
 let followAttempts=0;
 const db=new FakeD1({
  firstValue:sql=>{
   if(sql.includes("FROM blocks"))return null;
   if(sql.includes("SELECT 1 FROM follows WHERE follower_id=? AND followed_id=? LIMIT 1"))return{exists:1};
   return null;
  },
  runValue:sql=>{
   if(sql.includes("INSERT OR IGNORE INTO follows"))return{meta:{changes:++followAttempts===1?1:0}};
   return{meta:{changes:1}};
  }
 });
 for(let index=0;index<2;index++){
  const response=await worker.fetch(new Request("https://example.test/api/users/peer_user/follow",{
   method:"PUT",headers:{authorization:"Bearer verified-access-token"}
  }),{SUPABASE_URL,SUPABASE_ANON_KEY,DB_SOCIAL:db});
  assert.equal(response.status,200);
 }
 const notifications=db.calls.filter(call=>call.sql.includes("INSERT INTO notifications("));
 assert.equal(notifications.length,1);
 assert.equal(notifications[0].args[3],"follow_back");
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

const GATEWAY_IP_SECRET="test-gateway-ip-attestation-secret";
async function makeGatewayIpAttestation(ip,secret=GATEWAY_IP_SECRET,method="POST",pathname="/api/auth-gate",timestamp=String(Date.now())){
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const payload=[timestamp,ip,method,pathname].join("|");
 const signature=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(payload))),value=>value.toString(16).padStart(2,"0")).join("");
 return {"x-kuro-client-ip":ip,"x-kuro-client-ip-timestamp":timestamp,"x-kuro-client-ip-signature":signature};
}
function makeAuthGateEnv(){
 const hubs=new Map();
 const REALTIME={
  idFromName:name=>String(name),
  get:id=>{
   const key=String(id);
   if(!hubs.has(key)){
    const values=new Map();
    const storage={
     async get(name){return values.get(name)},
     async put(name,value){values.set(name,value)},
     async delete(name){return values.delete(name)},
     async list(options={}){return new Map([...values.entries()].filter(([name])=>name.startsWith(options.prefix||"")) )},
     async transaction(callback){return callback(this)}
    };
    hubs.set(key,new RealtimeHub({storage},{}));
   }
   return {fetch:(input,init={})=>hubs.get(key).fetch(input instanceof Request?input:new Request(input,init))};
  }
 };
 return {ALLOWED_ORIGIN:"https://kurogamesmaker.github.io",REALTIME,KURO_GATEWAY_IP_HMAC_SECRET:GATEWAY_IP_SECRET};
}

test("POST /auth-gate issues a one-time proof before Supabase authentication and binds it to the client IP",async()=>{
 const env=makeAuthGateEnv();
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json","CF-Connecting-IP":"203.0.113.10"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.success,true);
 assert.match(data.token,/^[a-f0-9]{64}$/);
 assert.ok(data.expiresAt>Date.now());
});

test("POST /auth-gate consumes a proof once and rejects replay or mismatched identity",async()=>{
 const env=makeAuthGateEnv();
 const issue=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json","CF-Connecting-IP":"203.0.113.11"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 const {token}=await issue.json();
 const makeConsume=(identity,authAction="login")=>new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({operation:"consume",authAction,identity,token})
 });
 const mismatch=await worker.fetch(makeConsume("other_user"),env);
 assert.equal(mismatch.status,403);
 const consumed=await worker.fetch(makeConsume("test_user"),env);
 assert.equal(consumed.status,200);
 assert.equal((await consumed.json()).success,true);
 const replay=await worker.fetch(makeConsume("test_user"),env);
 assert.equal(replay.status,403);
});

test("POST /auth-gate issues and consumes a registration proof separately from login",async()=>{
 const env=makeAuthGateEnv();
 const issue=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json","CF-Connecting-IP":"203.0.113.18"},
  body:JSON.stringify({operation:"issue",authAction:"register",identity:"new_kuro_user"})
 }),env);
 assert.equal(issue.status,200);
 const {token}=await issue.json();
 const consume=(authAction)=>worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({operation:"consume",authAction,identity:"new_kuro_user",token})
 }),env);
 assert.equal((await consume("login")).status,403);
 const accepted=await consume("register");
 assert.equal(accepted.status,200);
 assert.equal((await accepted.json()).success,true);
 assert.equal((await consume("register")).status,403);
});

test("POST /auth-gate rate-limits each client IP independently",async()=>{
 const env=makeAuthGateEnv();
 const issue=ip=>worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json","CF-Connecting-IP":ip},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 for(let i=0;i<8;i++)assert.equal((await issue("203.0.113.12")).status,200);
 assert.equal((await issue("203.0.113.12")).status,429);
 assert.equal((await issue("203.0.113.13")).status,200);
});


test("POST /auth-gate accepts the deployed KURO SNS domain even when the legacy Pages origin remains configured",async()=>{
 const env=makeAuthGateEnv();
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{origin:"https://kurolab.cc.cd","content-type":"application/json","CF-Connecting-IP":"203.0.113.17"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(response.status,200);
});

test("POST /auth-gate rejects origins outside the configured KURO SNS page",async()=>{
 const env=makeAuthGateEnv();
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{origin:"https://attacker.example","content-type":"application/json","CF-Connecting-IP":"203.0.113.15"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(response.status,403);
});

test("KURO ID gate proof can be consumed using the Supabase-side normalized identity",async()=>{
 const env=makeAuthGateEnv(),kuroId="KURO-0123456789ABCDEF";
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kuro-auth-kuro-id:"+kuroId));
 const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
 const gateIdentity="kuroid_"+hash.slice(0,16);
 const issue=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json","CF-Connecting-IP":"203.0.113.16"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:kuroId})
 }),env);
 const {token}=await issue.json();
 const consume=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({operation:"consume",authAction:"login",identity:gateIdentity,token})
 }),env);
 assert.equal(consume.status,200);
});

test("KURO SNS login consumes the shared API gate and uses Supabase username-auth for email, username and KURO ID",()=>{
 const html=fs.readFileSync(new URL("./kuro-sns.html",import.meta.url),"utf8");
 const authFunction=fs.readFileSync(new URL("../supabase/functions/username-auth/index.ts",import.meta.url),"utf8");
 assert.ok(html.includes("API_BASE+'/auth-gate'"));
 assert.ok(html.includes("clientApp:'kuro-sns'"));
 assert.ok(html.includes("API_BASE+'/supabase-proxy/functions/v1/username-auth'"));
 assert.equal(html.includes("API_BASE+'/login'"),false);
 assert.ok(authFunction.includes("KURO_ID_PATTERN"));
 assert.ok(authFunction.includes('eq("kuro_id"'));
 assert.ok(authFunction.includes("createKuroIdGateIdentity"));
 assert.ok(authFunction.includes(String.raw`const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;`));
 assert.ok(authFunction.includes("clientApp === \"kuro-sns\""));
 assert.ok(authFunction.includes("https://api.kurosns.cc.cd/api/auth-gate"));
 assert.ok(authFunction.includes("https://kurogamesmaker.github.io"));
});

test("POST /auth-gate accepts ordinary email addresses and rejects malformed ones",async()=>{
 const env=makeAuthGateEnv();
 const issue=identity=>worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json","CF-Connecting-IP":"203.0.113.14"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity})
 }),env);
 assert.equal((await issue("person@example.com")).status,200);
 assert.equal((await issue("person@@example.com")).status,400);
});

test("RealtimeHub negotiates KURO SNS protocol with the Workers WebSocket API",async t=>{
 const originalPair=globalThis.WebSocketPair;
 const originalResponse=globalThis.Response;
 let acceptArgs=null;
 const server=new EventTarget();
 server.accept=(...args)=>{acceptArgs=args;};
 server.send=()=>{};
 server.readyState=1;
 const client={};
 globalThis.WebSocketPair=class {
  constructor(){this[0]=client;this[1]=server;}
 };
 globalThis.Response=class extends originalResponse {
  constructor(body,init={}){
   if(init.status===101)return {status:101,headers:new Headers(init.headers),webSocket:init.webSocket};
   return new originalResponse(body,init);
  }
 };
 t.after(()=>{
  globalThis.WebSocketPair=originalPair;
  globalThis.Response=originalResponse;
 });
 const hub=new RealtimeHub({storage:{}},{});
 const response=await hub.fetch(new Request("https://realtime.internal/ws?userId="+USER_ID,{
  headers:{upgrade:"websocket","sec-websocket-protocol":"kuro-sns, bearer.test-token"}
 }));
 assert.equal(response.status,101);
 assert.deepEqual(acceptArgs,[]);
 assert.equal(response.headers.get("sec-websocket-protocol"),"kuro-sns");
 assert.equal(response.webSocket,client);
});

test("RealtimeHub rejects WebSocket handshakes without the KURO SNS application protocol",async()=>{
 const hub=new RealtimeHub({storage:{}},{});
 const response=await hub.fetch(new Request("https://realtime.internal/ws?userId="+USER_ID,{
  headers:{upgrade:"websocket","sec-websocket-protocol":"bearer.test-token"}
 }));
 assert.equal(response.status,400);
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
 assert.ok(html.includes("API_BASE+'/supabase-proxy/functions/v1/username-auth'"));
 assert.equal(html.includes("API_BASE+'/login'"),false);
 assert.ok(authFunction.includes("KURO_ID_PATTERN"));
 assert.ok(authFunction.includes('eq("kuro_id"'));
 assert.ok(authFunction.includes("createKuroIdGateIdentity"));
 assert.ok(authFunction.includes(String.raw`const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;`));
 assert.ok(authFunction.includes("https://kurogamesmaker.github.io"));
});

test("Supabase Auth requests are proxied through the Cloudflare Worker",async t=>{
 const originalFetch=globalThis.fetch;
 let captured=null;
 globalThis.fetch=async(input,init={})=>{
  const url=new URL(typeof input==="string"?input:input.url);
  captured={url,init};
  return jsonResponse({session:{access_token:"proxy-token"}},200);
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const response=await worker.fetch(new Request("https://example.test/api/supabase-proxy/auth/v1/signup",{
  method:"POST",headers:{origin:"https://kurolab.cc.cd","content-type":"application/json",apikey:"browser-placeholder",authorization:"Bearer kuro-sns-cloudflare-proxy"},
  body:JSON.stringify({email:"test@example.invalid",password:"test-password"})
 }),{ALLOWED_ORIGIN:"https://kurolab.cc.cd",SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(response.status,200);
 assert.equal(captured.url.origin,SUPABASE_URL);
 assert.equal(captured.url.pathname,"/auth/v1/signup");
 assert.equal(captured.init.headers.get("apikey"),SUPABASE_ANON_KEY);
 assert.equal(captured.init.headers.get("authorization"),null);
 assert.equal(captured.init.headers.get("origin"),"https://kurolab.cc.cd");
 assert.deepEqual(await response.json(),{session:{access_token:"proxy-token"}});
});

test("Supabase proxy rejects unapproved paths",async()=>{
 const response=await worker.fetch(new Request("https://example.test/api/supabase-proxy/rest/v1/users",{headers:{origin:"https://kurolab.cc.cd"}}),{ALLOWED_ORIGIN:"https://kurolab.cc.cd",SUPABASE_URL,SUPABASE_ANON_KEY});
 assert.equal(response.status,404);
});

test("KURO SNS browser config routes API and Supabase traffic through Kurogamesmaker gateway",()=>{
 const config=fs.readFileSync(new URL("./kuro-sns-config.js",import.meta.url),"utf8");
 const html=fs.readFileSync(new URL("./kuro-sns.html",import.meta.url),"utf8");
 const apiWorker=fs.readFileSync(new URL("./kuro-sns-worker.js",import.meta.url),"utf8");
 assert.match(config,/apiBase:\s*["']https:\/\/kurolab\.cc\.cd\/kurosns-api\/api["']/);
 assert.match(config,/supabaseUrl:\s*["']https:\/\/kurolab\.cc\.cd\/kurosns-api\/api\/supabase-proxy["']/);
 assert.equal(config.includes("kuro-sns-gateway.kurogamesmaker.workers.dev"),false);
 assert.equal(config.includes("interim-api.kurosns.cc.cd"),false);
 assert.equal(config.includes("kuro-sns-test-api.kuro-sns-test.workers.dev"),false);
 assert.equal(config.includes("https://api.kurosns.cc.cd"),false);
 assert.equal(config.includes(".supabase.co"),false);
 assert.equal(config.includes("sb_publishable_"),false);
 assert.ok(html.includes("global:{fetch:supabaseProxyFetch}"));
 assert.ok(html.includes("API_BASE+'/supabase-proxy/functions/v1/username-auth'"));
 assert.ok(apiWorker.includes("https://kurolab.cc.cd"));
 assert.ok(apiWorker.includes('request.headers.get("cf-worker")'));
 assert.ok(apiWorker.includes('workerZone==="kurosns.cc.cd"'));
 assert.ok(apiWorker.includes("x-supabase-client-platform-version"));
});

test("primary API Worker CORS supports direct KURO Lab and Supabase SDK preflights",async()=>{
 const response=await worker.fetch(new Request("https://api.kurosns.cc.cd/api/supabase-proxy/rest/v1/profiles",{
  method:"OPTIONS",
  headers:{
   origin:"https://kurolab.cc.cd",
   "access-control-request-method":"GET",
   "access-control-request-headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version,x-supabase-client-platform,x-supabase-client-platform-version,x-supabase-client-runtime,x-supabase-client-runtime-version"
  }
 }),{ALLOWED_ORIGIN:"https://kurosns.cc.cd"});
 assert.equal(response.status,204);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
 const allowed=(response.headers.get("access-control-allow-headers")||"").toLowerCase().split(",").map(value=>value.trim());
 for(const header of ["authorization","apikey","content-type","x-client-info","x-supabase-api-version","x-supabase-client-platform","x-supabase-client-platform-version","x-supabase-client-runtime","x-supabase-client-runtime-version"])assert.ok(allowed.includes(header),"CORS must allow "+header);
 assert.match(response.headers.get("access-control-allow-methods"),/GET/);
 assert.equal(response.headers.get("access-control-allow-credentials"),"true");
});


test("Kurogamesmaker SNS gateway answers allowed CORS preflight locally",async()=>{
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/health",{
  method:"OPTIONS",
  headers:{
   origin:"https://kurolab.cc.cd",
   "access-control-request-method":"GET",
   "access-control-request-headers":"authorization,apikey,content-type,x-supabase-client-platform"
  }
 }));
 assert.equal(response.status,204);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
 assert.match(response.headers.get("access-control-allow-methods"),/GET/);
 assert.match(response.headers.get("access-control-allow-headers"),/authorization/i);
 assert.match(response.headers.get("access-control-allow-headers"),/apikey/i);
 assert.match(response.headers.get("access-control-allow-headers"),/x-supabase-client-platform/i);
});

test("Kurogamesmaker SNS gateway CORS permits Supabase Storage avatar upload headers",async()=>{
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/supabase-proxy/storage/v1/object/avatars/"+USER_ID+"/avatar-11111111-1111-4111-8111-111111111112.jpg",{
  method:"OPTIONS",
  headers:{
   origin:"https://kurolab.cc.cd",
   "access-control-request-method":"POST",
   "access-control-request-headers":"authorization,apikey,content-type,cache-control,x-upsert"
  }
 }));
 assert.equal(response.status,204);
 const allowed=(response.headers.get("access-control-allow-headers")||"").toLowerCase().split(",").map(value=>value.trim());
 for(const header of ["authorization","apikey","content-type","cache-control","x-upsert"])assert.ok(allowed.includes(header),"CORS must allow "+header);
});

test("Kurogamesmaker SNS gateway preserves Supabase public avatar cache headers",async t=>{
 const originalFetch=globalThis.fetch;
 const bytes=new Uint8Array([0x89,0x50,0x4e,0x47]);
 globalThis.fetch=async()=>new Response(bytes,{status:200,headers:{"content-type":"image/png","cache-control":"public, max-age=3600"}});
 t.after(()=>{globalThis.fetch=originalFetch});
 const url="https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/supabase-proxy/storage/v1/object/public/avatars/"+USER_ID+"/avatar-11111111-1111-4111-8111-111111111112.png";
 const response=await gatewayWorker.fetch(new Request(url));
 assert.equal(response.status,200);
 assert.match(response.headers.get("cache-control"),/max-age=3600/);
 assert.equal(response.headers.get("content-type"),"image/png");
});

test("Kurogamesmaker SNS gateway blocks unapproved browser origins",async()=>{
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/health",{
  headers:{origin:"https://attacker.example"}
 }));
 assert.equal(response.status,403);
 assert.equal(response.headers.get("access-control-allow-origin"),null);
 assert.equal((await response.json()).code,"ORIGIN_NOT_ALLOWED");
});

test("Kurogamesmaker SNS gateway forwards API paths and authorization to production KURO SNS",async t=>{
 const originalFetch=globalThis.fetch;
 let captured=null;
 globalThis.fetch=async request=>{
  captured=request;
  return new Response(JSON.stringify({app:"kuro-sns"}),{
   status:200,
   headers:{"content-type":"application/json"}
  });
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/posts?limit=10",{
  headers:{origin:"https://kurolab.cc.cd",authorization:"Bearer test-access-token",accept:"application/json"}
 }));
 assert.equal(captured.url,"https://api.kurosns.cc.cd/api/posts?limit=10");
 assert.equal(captured.headers.get("authorization"),"Bearer test-access-token");
 assert.equal(response.status,200);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
 assert.deepEqual(await response.json(),{app:"kuro-sns"});
});

test("Kurogamesmaker SNS gateway forwards the app Supabase proxy path to the production API Worker",async t=>{
 const originalFetch=globalThis.fetch;
 let captured=null;
 globalThis.fetch=async request=>{
  captured=request;
  return new Response(JSON.stringify({access_token:"test-token"}),{
   status:200,
   headers:{"content-type":"application/json"}
  });
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/supabase-proxy/auth/v1/token?grant_type=password",{
  method:"POST",
  headers:{origin:"https://kurolab.cc.cd",apikey:"browser-proxy-key","content-type":"application/json"},
  body:JSON.stringify({email:"test@example.invalid",password:"test-password"})
 }));
 assert.equal(captured.url,"https://api.kurosns.cc.cd/api/supabase-proxy/auth/v1/token?grant_type=password");
 assert.equal(captured.method,"POST");
 assert.equal(captured.headers.get("apikey"),"browser-proxy-key");
 assert.equal(response.status,200);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
});

test("Kurogamesmaker SNS gateway returns a CORS-enabled 502 when production is unreachable",async t=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{throw new Error("mock upstream failure")};
 t.after(()=>{globalThis.fetch=originalFetch});
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/health",{
  headers:{origin:"https://kurolab.cc.cd"}
 }));
 assert.equal(response.status,502);
 assert.equal(response.headers.get("access-control-allow-origin"),"https://kurolab.cc.cd");
 assert.equal((await response.json()).code,"UPSTREAM_UNAVAILABLE");
});


test("Kurogamesmaker SNS gateway never changes the fixed upstream host for slash-prefixed paths",async t=>{
 const originalFetch=globalThis.fetch;
 let captured=null;
 globalThis.fetch=async request=>{
  captured=request;
  return new Response("ok",{status:200});
 };
 t.after(()=>{globalThis.fetch=originalFetch});
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api//untrusted.example/api/health",{
  headers:{origin:"https://kurolab.cc.cd"}
 }));
 assert.equal(response.status,200);
 assert.equal(new URL(captured.url).origin,"https://api.kurosns.cc.cd");
 assert.equal(new URL(captured.url).pathname,"/api//untrusted.example/api/health");
});


test("Kurogamesmaker SNS gateway rejects non-API paths and unsupported methods",async()=>{
 const pathResponse=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/robots.txt",{
  headers:{origin:"https://kurolab.cc.cd"}
 }));
 assert.equal(pathResponse.status,404);
 assert.equal((await pathResponse.json()).code,"ROUTE_NOT_FOUND");
 const methodResponse=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/health",{
  method:"PURGE",
  headers:{origin:"https://kurolab.cc.cd"}
 }));
 assert.equal(methodResponse.status,405);
 assert.equal((await methodResponse.json()).code,"METHOD_NOT_ALLOWED");
});

test("LIVE: existing KURO Lab relay reaches production health and Supabase username-auth proxy",{
 skip: process.env.KURO_SNS_LIVE_CHECK !== "true"
},async()=>{
 const base="https://kurolab.cc.cd/kurosns-api";
 const origin="https://kurolab.cc.cd";
 const preflight=await fetch(base+"/api/supabase-proxy/functions/v1/username-auth",{
  method:"OPTIONS",
  headers:{
   Origin:origin,
   "Access-Control-Request-Method":"POST",
   "Access-Control-Request-Headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version,x-supabase-client-platform"
  },
  signal:AbortSignal.timeout(15000)
 });
 assert.equal(preflight.status,204,`Gateway preflight must succeed; body=${await preflight.clone().text()}; headers=${JSON.stringify(Object.fromEntries(preflight.headers))}`);
 assert.equal(preflight.headers.get("access-control-allow-origin"),origin);
 const allowedHeaders=(preflight.headers.get("access-control-allow-headers")||"").toLowerCase();
 for(const header of ["authorization","apikey","content-type","x-client-info","x-supabase-api-version","x-supabase-client-platform"]){
  assert.ok(allowedHeaders.split(",").map(value=>value.trim()).includes(header),`CORS must allow ${header}`);
 }

 const health=await fetch(base+"/api/health",{
  headers:{Origin:origin,Accept:"application/json"},
  signal:AbortSignal.timeout(15000)
 });
 assert.equal(health.status,200,"Gateway must reach KURO SNS production health");
 assert.equal(health.headers.get("access-control-allow-origin"),origin);
 assert.equal((await health.json()).app,"kuro-sns");

 const authProbe=await fetch(base+"/api/supabase-proxy/functions/v1/username-auth",{
  method:"POST",
  headers:{Origin:origin,"Content-Type":"application/json",apikey:"kuro-sns-cloudflare-proxy"},
  body:JSON.stringify({}),
  signal:AbortSignal.timeout(15000)
 });
 assert.equal(authProbe.status,400,"Supabase username-auth must be reached and reject the intentionally empty payload");
 assert.equal(authProbe.headers.get("access-control-allow-origin"),origin);

});


test("POST /auth-gate trusts a valid gateway IP attestation instead of the shared cross-zone Worker IP",async()=>{
 const env=makeAuthGateEnv();
 const trustedIp="203.0.113.77";
 const headers={
  origin:env.ALLOWED_ORIGIN,
  "content-type":"application/json",
  "CF-Connecting-IP":"2a06:98c0:3600::103",
  ...await makeGatewayIpAttestation(trustedIp)
 };
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",headers,
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(response.status,200);
 const {token}=await response.json();
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kuro-auth-ip:"+trustedIp));
 const expectedShard=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,"0")).join("").slice(0,16);
 assert.equal(token.slice(0,16),expectedShard);
});

test("POST /auth-gate verifies an ECDSA IP attestation from the existing KURO Lab Worker",async()=>{
 const env=makeAuthGateEnv();
 const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const publicJwk=await crypto.subtle.exportKey("jwk",pair.publicKey);
 env.KURO_GATEWAY_IP_PUBLIC_JWK=JSON.stringify(publicJwk);
 const trustedIp="203.0.113.91";
 const timestamp=String(Date.now());
 const payload=[timestamp,trustedIp,"POST","/api/auth-gate"].join("|");
 const signatureBytes=new Uint8Array(await crypto.subtle.sign(
  {name:"ECDSA",hash:"SHA-256"},pair.privateKey,new TextEncoder().encode(payload)
 ));
 const signature=Array.from(signatureBytes,value=>value.toString(16).padStart(2,"0")).join("");
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{
   origin:env.ALLOWED_ORIGIN,
   "content-type":"application/json",
   "CF-Worker":"kurolab.cc.cd",
   "x-kuro-client-ip":trustedIp,
   "x-kuro-client-ip-timestamp":timestamp,
   "x-kuro-client-ip-signature":signature
  },
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(response.status,200);
 const {token}=await response.json();
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kuro-auth-ip:"+trustedIp));
 const expectedShard=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,"0")).join("").slice(0,16);
 assert.equal(token.slice(0,16),expectedShard);
});

test("POST /auth-gate trusts the same-zone KURO SNS bridge and uses the visitor IP",async()=>{
 const env=makeAuthGateEnv();
 const visitorIp="203.0.113.90";
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{
   origin:"https://kurolab.cc.cd",
   "content-type":"application/json",
   "CF-Connecting-IP":visitorIp,
   "CF-Worker":"kurosns.cc.cd"
  },
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(response.status,200);
 const {token}=await response.json();
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kuro-auth-ip:"+visitorIp));
 const hash=Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,"0")).join("");
 assert.equal(token.slice(0,16),hash.slice(0,16));
});

test("POST /auth-gate rejects unsigned requests coming from another Cloudflare Worker",async()=>{
 const env=makeAuthGateEnv();
 const response=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{
   origin:env.ALLOWED_ORIGIN,
   "content-type":"application/json",
   "CF-Connecting-IP":"2a06:98c0:3600::103",
   "CF-Worker":"old-interim-proxy"
  },
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(response.status,403);
});

test("POST /auth-gate rejects forged or stale gateway IP attestations",async()=>{
 const env=makeAuthGateEnv();
 const valid=await makeGatewayIpAttestation("203.0.113.78");
 const forged={...valid,"x-kuro-client-ip":"203.0.113.99"};
 const forgedResponse=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json","CF-Connecting-IP":"2a06:98c0:3600::103",...forged},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(forgedResponse.status,403);

 const stale=await makeGatewayIpAttestation("203.0.113.78",GATEWAY_IP_SECRET,"POST","/api/auth-gate",String(Date.now()-180000));
 const staleResponse=await worker.fetch(new Request("https://example.test/api/auth-gate",{
  method:"POST",
  headers:{origin:env.ALLOWED_ORIGIN,"content-type":"application/json",...stale},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),env);
 assert.equal(staleResponse.status,403);
});

test("Kurogamesmaker gateway signs the edge-observed IP only for auth-gate and overwrites spoofed headers",async t=>{
 const originalFetch=globalThis.fetch;
 let captured=null;
 globalThis.fetch=async request=>{captured=request;return new Response(JSON.stringify({success:true}),{status:200});};
 t.after(()=>{globalThis.fetch=originalFetch});
 const clientIp="203.0.113.88";
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/auth-gate",{
  method:"POST",
  headers:{
   origin:"https://kurolab.cc.cd",
   "content-type":"application/json",
   "CF-Connecting-IP":clientIp,
   "x-kuro-client-ip":"198.51.100.123",
   "x-kuro-client-ip-timestamp":"1",
   "x-kuro-client-ip-signature":"0".repeat(64)
  },
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),{KURO_GATEWAY_IP_HMAC_SECRET:GATEWAY_IP_SECRET});
 assert.equal(response.status,200);
 assert.equal(captured.headers.get("x-kuro-client-ip"),clientIp);
 const timestamp=captured.headers.get("x-kuro-client-ip-timestamp");
 assert.match(timestamp,/^[0-9]{13}$/);
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(GATEWAY_IP_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 const signature=Uint8Array.from(captured.headers.get("x-kuro-client-ip-signature").match(/../g),value=>parseInt(value,16));
 const payload=[timestamp,clientIp,"POST","/api/auth-gate"].join("|");
 assert.equal(await crypto.subtle.verify("HMAC",key,signature,new TextEncoder().encode(payload)),true);
});

test("Kurogamesmaker gateway fails closed when IP attestation secret is missing",async()=>{
 const response=await gatewayWorker.fetch(new Request("https://kuro-sns-gateway.kurogamesmaker.workers.dev/api/auth-gate",{
  method:"POST",headers:{origin:"https://kurolab.cc.cd","CF-Connecting-IP":"203.0.113.1"},
  body:JSON.stringify({operation:"issue",authAction:"login",identity:"test_user"})
 }),{});
 assert.equal(response.status,503);
 assert.equal((await response.json()).code,"IP_ATTESTATION_UNAVAILABLE");
});

test("KUROLAB HTML Content Security Policy allows blob-backed video playback",()=>{
 const source=fs.readFileSync(new URL("../worker.js",import.meta.url),"utf8");
 assert.match(source,/media-src[^;]*blob:/);
});

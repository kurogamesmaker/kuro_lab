import test from "node:test";
import assert from "node:assert/strict";
import { handleKuroD1Credentials } from "../kuro-auth-credentials-d1.js";

const USER_ID="11111111-1111-4111-8111-111111111111",USERNAME="test_user",EMAIL="test@example.com";
const RAW_TOKEN="a".repeat(64),SESSION="mock-session",encoder=new TextEncoder();
async function digest(v){const d=await crypto.subtle.digest("SHA-256",encoder.encode(v));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");}
async function gate(identity,action){return{tokenHash:await digest("kuro-auth-token:"+RAW_TOKEN),identityHash:await digest("kuro-auth-username:"+identity.toLowerCase()),action,consumedAt:new Date().toISOString(),completedAt:null,expiresAt:new Date(Date.now()+120000).toISOString()};}
function fakeDb(){
 const credentials=new Map(),gates=new Map(),profiles=new Map([[USER_ID,{id:USER_ID,username:USERNAME}]]);
 return{credentials,gates,prepare(sql){let v=[];return{bind(...a){v=a;return this;},async first(){
  if(sql.includes("FROM kuro_auth_gate_tokens")){const [th,ih,action,now]=v,g=gates.get(th);return g&&g.identityHash===ih&&g.action===action&&g.consumedAt&&!g.completedAt&&g.expiresAt>now?{token_hash:th}:null;}
  if(sql.includes("UPDATE kuro_auth_gate_tokens")){const [at,th,ih,action,now]=v,g=gates.get(th);if(!g||g.identityHash!==ih||g.action!==action||!g.consumedAt||g.completedAt||g.expiresAt<=now)return null;g.completedAt=at;return{token_hash:th};}
  if(sql.includes("FROM kuro_auth_credentials WHERE username_norm=? OR email_norm=?"))return[...credentials.values()].find(r=>r.username_norm===v[0]||r.email_norm===v[1])||null;
  if(sql.includes("FROM kuro_auth_credentials WHERE user_id=?"))return credentials.get(v[0])||null;
  if(sql.includes("FROM profiles WHERE id=?"))return profiles.get(v[0])||null;
  if(sql.includes("FROM profiles WHERE lower(username)=?"))return[...profiles.values()].find(r=>r.username.toLowerCase()===v[0]&&r.id!==v[1])||null;
  if(sql.includes("FROM kuro_auth_credentials WHERE username_norm=? AND user_id<>?"))return[...credentials.values()].find(r=>r.username_norm===v[0]&&r.user_id!==v[1])||null;
  return null;
 },async run(){
  if(sql.includes("INSERT INTO kuro_auth_credentials"))credentials.set(v[0],{user_id:v[0],username_norm:v[1],email_norm:v[2],salt:v[3],password_hash:v[4],algorithm:v[5],iterations:v[6],created_at:v[7],updated_at:v[8]});
  else if(sql.includes("UPDATE kuro_auth_credentials SET username_norm")){const r=credentials.get(v[2]);if(r)r.username_norm=v[0];}
  else if(sql.includes("DELETE FROM kuro_auth_credentials"))credentials.delete(v[0]);
  return{meta:{changes:1}};
 }};}};
}
function request(body,token=""){const headers={"Content-Type":"application/json"};if(token)headers.Authorization="Bearer "+token;return new Request("https://kurolab.cc.cd/api/kuro-auth/credentials",{method:"POST",headers,body:JSON.stringify(body)});}
const nativeFetch=globalThis.fetch;

test("one-time authenticated migration stores PBKDF2 data while retaining the existing account ID",async()=>{
 const db=fakeDb(),g=await gate(USERNAME,"login");db.gates.set(g.tokenHash,g);
 globalThis.fetch=async()=>new Response(JSON.stringify({id:USER_ID,email:EMAIL,user_metadata:{username:USERNAME},is_anonymous:false}),{status:200});
 try{
  const r=await handleKuroD1Credentials(request({operation:"migrate",identity:USERNAME,authAction:"login",username:USERNAME,userId:USER_ID,password:"Kuro-Test-Password-123",gateToken:RAW_TOKEN},SESSION),{KURO_BACKEND_DB:db});
  assert.equal(r.status,200);const row=db.credentials.get(USER_ID);assert.ok(row);assert.equal(row.algorithm,"PBKDF2-SHA256");assert.notEqual(row.password_hash,"Kuro-Test-Password-123");assert.ok(g.completedAt);
 }finally{globalThis.fetch=nativeFetch;}
});

test("D1 login validates the new password and rejects a wrong password",async()=>{
 const db=fakeDb(),g=await gate(USERNAME,"login");db.gates.set(g.tokenHash,g);
 globalThis.fetch=async()=>new Response(JSON.stringify({id:USER_ID,email:EMAIL,user_metadata:{username:USERNAME},is_anonymous:false}),{status:200});
 try{await handleKuroD1Credentials(request({operation:"migrate",identity:USERNAME,authAction:"login",username:USERNAME,userId:USER_ID,password:"Kuro-Test-Password-123",gateToken:RAW_TOKEN},SESSION),{KURO_BACKEND_DB:db});}
 finally{globalThis.fetch=nativeFetch;}
 const okGate=await gate(USERNAME,"login");db.gates.set(okGate.tokenHash,okGate);
 const ok=await handleKuroD1Credentials(request({operation:"verify",identity:USERNAME,password:"Kuro-Test-Password-123",gateToken:RAW_TOKEN}),{KURO_BACKEND_DB:db});
 assert.equal(ok.status,200);assert.equal((await ok.json()).userId,USER_ID);
 const badGate=await gate(USERNAME,"login");db.gates.set(badGate.tokenHash,badGate);
 const bad=await handleKuroD1Credentials(request({operation:"verify",identity:USERNAME,password:"wrong-password",gateToken:RAW_TOKEN}),{KURO_BACKEND_DB:db});
 assert.equal(bad.status,401);assert.ok(badGate.completedAt);
});

test("unmigrated identities take the one-time legacy login route",async()=>{
 const db=fakeDb(),g=await gate(USERNAME,"login");db.gates.set(g.tokenHash,g);
 const r=await handleKuroD1Credentials(request({operation:"verify",identity:USERNAME,password:"Old-Password-123",gateToken:RAW_TOKEN}),{KURO_BACKEND_DB:db});
 assert.equal(r.status,409);assert.equal((await r.json()).code,"migration_required");assert.equal(g.completedAt,null);
});

test("email and username both resolve to the same account",async()=>{
 const db=fakeDb(),g=await gate(EMAIL,"login");db.gates.set(g.tokenHash,g);
 globalThis.fetch=async()=>new Response(JSON.stringify({id:USER_ID,email:EMAIL,user_metadata:{username:USERNAME},is_anonymous:false}),{status:200});
 try{await handleKuroD1Credentials(request({operation:"migrate",identity:EMAIL,authAction:"login",username:USERNAME,userId:USER_ID,password:"Kuro-Test-Password-123",gateToken:RAW_TOKEN},SESSION),{KURO_BACKEND_DB:db});}
 finally{globalThis.fetch=nativeFetch;}
 const v=await gate(EMAIL,"login");db.gates.set(v.tokenHash,v);
 const r=await handleKuroD1Credentials(request({operation:"verify",identity:EMAIL,password:"Kuro-Test-Password-123",gateToken:RAW_TOKEN}),{KURO_BACKEND_DB:db});
 assert.equal(r.status,200);assert.equal((await r.json()).userId,USER_ID);
});

function recentSessionToken(ageSeconds = 30) {
 const payload = btoa(JSON.stringify({ auth_time: Math.floor(Date.now() / 1000) - ageSeconds }))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
 return "header." + payload + ".signature";
}
test("a recently authenticated user without a password can set an initial D1 password", async () => {
 const db = fakeDb();
 globalThis.fetch = async () => new Response(JSON.stringify({
  id: USER_ID, email: EMAIL, user_metadata: { username: USERNAME }, is_anonymous: false
 }), { status: 200 });
 try {
  const result = await handleKuroD1Credentials(request({
   operation: "change-password",
   currentPassword: "",
   newPassword: "Kuro-Initial-Password-123"
  }, recentSessionToken()), { KURO_BACKEND_DB: db });
  assert.equal(result.status, 200);
  const payload = await result.json();
  assert.equal(payload.success, true);
  assert.equal(db.credentials.get(USER_ID)?.algorithm, "PBKDF2-SHA256");
 } finally {
  globalThis.fetch = nativeFetch;
 }
});

test("an old session cannot set an initial password without current-password verification", async () => {
 const db = fakeDb();
 globalThis.fetch = async () => new Response(JSON.stringify({
  id: USER_ID, email: EMAIL, user_metadata: { username: USERNAME }, is_anonymous: false
 }), { status: 200 });
 try {
  const result = await handleKuroD1Credentials(request({
   operation: "change-password",
   currentPassword: "",
   newPassword: "Kuro-Initial-Password-123"
  }, recentSessionToken(1200)), { KURO_BACKEND_DB: db });
  assert.equal(result.status, 401);
  assert.equal(db.credentials.has(USER_ID), false);
 } finally {
  globalThis.fetch = nativeFetch;
 }
});

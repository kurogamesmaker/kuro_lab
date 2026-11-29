const SUPABASE_URL="https://cprvpphlfpmiegjiutjn.supabase.co";
const PUBLISHABLE_KEY="sb_publishable_BYPUfB0lrh26jV8_6ZQnpQ_wfAKOVyn";
const USERNAME=/^[A-Za-z0-9_]{3,24}$/;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ITERATIONS=120000;
const ALGORITHM="PBKDF2-SHA256";
const encoder=new TextEncoder();

function reply(data,status=200){return new Response(JSON.stringify(data),{status,headers:{
 "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"
}});}
function norm(v){return String(v||"").trim().toLowerCase();}
function validEmail(v){return v.length<=254&&EMAIL.test(v);}
function b64(bytes){let s="";for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));return btoa(s);}
function unb64(s){const b=atob(String(s||""));const out=new Uint8Array(b.length);for(let i=0;i<b.length;i++)out[i]=b.charCodeAt(i);return out;}
async function sha256(v){const d=await crypto.subtle.digest("SHA-256",encoder.encode(v));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");}
async function derive(password,salt,iterations){
 const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);
 return new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations},key,256));
}
async function createRecord(password){
 if(typeof password!=="string"||password.length<8||encoder.encode(password).byteLength>256)throw new Error("invalid_password");
 const salt=crypto.getRandomValues(new Uint8Array(16));
 return {salt:b64(salt),password_hash:b64(await derive(password,salt,ITERATIONS)),algorithm:ALGORITHM,iterations:ITERATIONS};
}
async function verifyRecord(password,row){
 if(typeof password!=="string"||password.length<8||encoder.encode(password).byteLength>256||row?.algorithm!==ALGORITHM)return false;
 const rounds=Number(row.iterations);if(!Number.isSafeInteger(rounds)||rounds<50000||rounds>600000)return false;
 try{
  const salt=unb64(row.salt),expected=unb64(row.password_hash);
  if(salt.length!==16||expected.length!==32)return false;
  const actual=await derive(password,salt,rounds);let mismatch=0;
  for(let i=0;i<actual.length;i++)mismatch|=actual[i]^expected[i];
  return mismatch===0;
 }catch(_){return false;}
}
function bearer(req){const h=String(req.headers.get("Authorization")||"");return h.toLowerCase().startsWith("bearer ")?h.slice(7).trim():"";}
async function verifySession(req){
 const token=bearer(req);if(!token||token.length>8192)return null;
 try{
  const r=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{"apikey":PUBLISHABLE_KEY,"Authorization":"Bearer "+token},signal:AbortSignal.timeout(8000)});
  if(!r.ok)return null;const u=await r.json();return u?.id&&!u.is_anonymous?u:null;
 }catch(_){return null;}
}
async function parseBody(req){
 const raw=await req.text();if(encoder.encode(raw).byteLength>12000)return null;
 try{const b=JSON.parse(raw||"{}");return b&&typeof b==="object"&&!Array.isArray(b)?b:null;}catch(_){return null;}
}
async function gateRecord(db,token,identity,action){
 const t=String(token||"").toLowerCase();if(!/^[a-f0-9]{64}$/.test(t))return null;
 const th=await sha256("kuro-auth-token:"+t),ih=await sha256("kuro-auth-username:"+norm(identity)),now=new Date().toISOString();
 const row=await db.prepare("SELECT token_hash FROM kuro_auth_gate_tokens WHERE token_hash=? AND username_hash=? AND auth_action=? AND consumed_at IS NOT NULL AND auth_completed_at IS NULL AND expires_at>? LIMIT 1").bind(th,ih,action,now).first();
 return row?{tokenHash:th,identityHash:ih,action}:null;
}
async function claimGate(db,g){
 const now=new Date().toISOString();
 return !!(await db.prepare("UPDATE kuro_auth_gate_tokens SET auth_completed_at=? WHERE token_hash=? AND username_hash=? AND auth_action=? AND consumed_at IS NOT NULL AND auth_completed_at IS NULL AND expires_at>? RETURNING token_hash").bind(now,g.tokenHash,g.identityHash,g.action,now).first());
}
async function findCredential(db,identity){
 const k=norm(identity);return db.prepare("SELECT user_id,username_norm,email_norm,salt,password_hash,algorithm,iterations FROM kuro_auth_credentials WHERE username_norm=? OR email_norm=? LIMIT 1").bind(k,k).first();
}
async function identityMatches(db,user,identity){
 const k=norm(identity);if(validEmail(k))return norm(user.email)===k;
 if(!USERNAME.test(k))return false;
 const p=await db.prepare("SELECT username FROM profiles WHERE id=? LIMIT 1").bind(user.id).first();
 return p?norm(p.username)===k:norm(user.user_metadata?.username||user.user_metadata?.handle)===k;
}
async function usernameAvailable(db,name,userId){
 const k=norm(name);
 const p=await db.prepare("SELECT id FROM profiles WHERE lower(username)=? AND id<>? LIMIT 1").bind(k,userId).first();if(p)return false;
 const c=await db.prepare("SELECT user_id FROM kuro_auth_credentials WHERE username_norm=? AND user_id<>? LIMIT 1").bind(k,userId).first();
 return !c;
}
async function saveCredential(db,user,name,password){
 const username=norm(name),email=norm(user.email);
 if(!USERNAME.test(username)||!validEmail(email))throw new Error("identity_unavailable");
 if(!await usernameAvailable(db,username,user.id))throw new Error("identity_in_use");
 const rec=await createRecord(password),now=new Date().toISOString();
 await db.prepare("INSERT INTO kuro_auth_credentials(user_id,username_norm,email_norm,salt,password_hash,algorithm,iterations,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET username_norm=excluded.username_norm,email_norm=excluded.email_norm,salt=excluded.salt,password_hash=excluded.password_hash,algorithm=excluded.algorithm,iterations=excluded.iterations,updated_at=excluded.updated_at")
 .bind(user.id,username,email,rec.salt,rec.password_hash,rec.algorithm,rec.iterations,now,now).run();
 return {userId:user.id,username,email};
}
async function legacyPasswordValid(user,password){
 if(!user?.email||typeof password!=="string"||password.length<8||encoder.encode(password).byteLength>256)return false;
 try{
  const r=await fetch(SUPABASE_URL+"/auth/v1/token?grant_type=password",{method:"POST",headers:{"apikey":PUBLISHABLE_KEY,"Content-Type":"application/json"},body:JSON.stringify({email:user.email,password}),signal:AbortSignal.timeout(8000)});
  if(!r.ok)return false;const p=await r.json().catch(()=>null);return p?.user?.id===user.id&&!!p?.access_token;
 }catch(_){return false;}
}
async function verifyD1(db,b){
 const identity=norm(b.identity),password=String(b.password||"");
 if(!identity||password.length<8||encoder.encode(password).byteLength>256)return reply({success:false,code:"invalid_credentials",error:"ユーザーネームまたはパスワードが正しくありません。"},401);
 const gate=await gateRecord(db,b.gateToken,identity,"login");if(!gate)return reply({success:false,code:"invalid_gate_token"},403);
 const row=await findCredential(db,identity);if(!row)return reply({success:false,code:"migration_required"},409);
 const ok=await verifyRecord(password,row);if(!await claimGate(db,gate))return reply({success:false,code:"invalid_gate_token"},403);
 if(!ok)return reply({success:false,code:"invalid_credentials",error:"ユーザーネームまたはパスワードが正しくありません。"},401);
 return reply({success:true,userId:row.user_id,email:row.email_norm,source:"cloudflare-d1"});
}
async function migrateLegacy(req,db,b){
 const identity=norm(b.identity),action=String(b.authAction||""),password=String(b.password||""),username=norm(b.username);
 if(!identity||!["login","register"].includes(action)||!USERNAME.test(username)||password.length<8||encoder.encode(password).byteLength>256)return reply({success:false,code:"invalid_migration_request"},400);
 const gate=await gateRecord(db,b.gateToken,identity,action);if(!gate)return reply({success:false,code:"invalid_gate_token"},403);
 const user=await verifySession(req);if(!user||user.id!==String(b.userId||""))return reply({success:false,code:"session_invalid"},401);
 if(!await identityMatches(db,user,identity))return reply({success:false,code:"identity_mismatch"},403);
 const profile=await db.prepare("SELECT username FROM profiles WHERE id=? LIMIT 1").bind(user.id).first();
 if(profile&&norm(profile.username)!==username)return reply({success:false,code:"profile_identity_mismatch"},409);
 if(!profile&&norm(user.user_metadata?.username||user.user_metadata?.handle)!==username)return reply({success:false,code:"profile_identity_unavailable"},409);
 if(!await usernameAvailable(db,username,user.id))return reply({success:false,code:"identity_in_use",error:"このユーザーネームは既に使用されています。"},409);
 if(!await claimGate(db,gate))return reply({success:false,code:"invalid_gate_token"},403);
 try{return reply({success:true,...await saveCredential(db,user,username,password),source:"cloudflare-d1"});}
 catch(e){const m=String(e?.message||"");if(/unique|constraint/i.test(m)||m==="identity_in_use")return reply({success:false,code:"identity_in_use",error:"このユーザーネームまたはメールアドレスは既に使用されています。"},409);console.error("KURO D1 credential migration failed",m);return reply({success:false,code:"credential_migration_failed"},503);}
}
function tokenClaims(req){
 try{const token=bearer(req),part=token.split(".")[1];if(!part)return{};const data=part.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(part.length/4)*4,"=");return JSON.parse(atob(data));}catch(_){return{};}
}
async function passwordOperation(req,db,b){
 const user=await verifySession(req);if(!user)return reply({success:false,code:"session_invalid"},401);
 const operation=String(b.operation||"");
 const row=await db.prepare("SELECT user_id,username_norm,email_norm,salt,password_hash,algorithm,iterations FROM kuro_auth_credentials WHERE user_id=? LIMIT 1").bind(user.id).first();
 if(operation==="verify-current"){
  const password=String(b.password||""),ok=row?await verifyRecord(password,row):await legacyPasswordValid(user,password);
  return ok?reply({success:true,source:row?"cloudflare-d1":"legacy-verified"}):reply({success:false,code:"invalid_credentials"},401);
 }
 if(operation==="change-password"){
  const current=String(b.currentPassword||""),next=String(b.newPassword||"");
  if(next.length<8||next.length>72||encoder.encode(next).byteLength>256)return reply({success:false,code:"invalid_new_password"},400);
  let ok=false;
  if(row){
   ok=await verifyRecord(current,row);
  }else if(current){
   ok=await legacyPasswordValid(user,current);
  }else{
   const claims=tokenClaims(req),authTime=Number(claims.auth_time||0),age=Math.floor(Date.now()/1000)-authTime;
   ok=authTime>0&&age>=0&&age<=900;
  }
  if(!ok)return reply({success:false,code:"invalid_credentials",error:"現在のパスワードが正しくありません。"},401);
  const profile=await db.prepare("SELECT username FROM profiles WHERE id=? LIMIT 1").bind(user.id).first();
  const name=norm(row?.username_norm||profile?.username||user.user_metadata?.username||user.user_metadata?.handle);
  if(!USERNAME.test(name))return reply({success:false,code:"profile_identity_unavailable"},409);
  try{return reply({success:true,...await saveCredential(db,user,name,next),source:"cloudflare-d1"});}
  catch(e){console.error("KURO D1 password change failed",e?.message||e);return reply({success:false,code:"password_update_failed"},503);}
 }
 if(operation==="rename"){
  const name=norm(b.username);if(!USERNAME.test(name))return reply({success:false,code:"invalid_username"},400);
  if(!await usernameAvailable(db,name,user.id))return reply({success:false,code:"username_in_use"},409);
  if(row){try{await db.prepare("UPDATE kuro_auth_credentials SET username_norm=?,updated_at=? WHERE user_id=?").bind(name,new Date().toISOString(),user.id).run();}catch(_){return reply({success:false,code:"username_in_use"},409);}}
  return reply({success:true,source:"cloudflare-d1"});
 }
 if(operation==="delete"){await db.prepare("DELETE FROM kuro_auth_credentials WHERE user_id=?").bind(user.id).run();return reply({success:true,source:"cloudflare-d1"});}
 return reply({success:false,code:"unsupported_operation"},400);
}
export async function handleKuroD1Credentials(req,env){
 if(req.method!=="POST")return reply({success:false,error:"method_not_allowed"},405);
 const db=env?.KURO_BACKEND_DB;if(!db)return reply({success:false,code:"database_unavailable"},503);
 const b=await parseBody(req);if(!b)return reply({success:false,code:"invalid_request"},400);
 try{if(b.operation==="verify")return await verifyD1(db,b);if(b.operation==="migrate")return await migrateLegacy(req,db,b);return await passwordOperation(req,db,b);}
 catch(e){console.error("KURO D1 credentials endpoint failed",e?.message||e);return reply({success:false,code:"credential_service_unavailable"},503);}
}

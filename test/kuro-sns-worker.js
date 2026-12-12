const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const now=()=>Date.now(), id=()=>crypto.randomUUID();
const parse=async r=>{try{return await r.json()}catch{return{}}};
const payload=row=>({...row,...(row.payload?JSON.parse(row.payload):{})});
const CORS_METHODS="GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS";
const CORS_HEADERS="authorization,content-type,apikey,x-client-info,x-supabase-api-version,x-supabase-client-platform,x-supabase-client-platform-version,x-supabase-client-runtime,x-supabase-client-runtime-version,x-supabase-client-env,accept,accept-profile,content-profile,prefer,range,cache-control,x-upsert,x-file-size,x-metadata,x-requested-with";
function normalizeOrigin(value){
 try{
  const parsed=new URL(String(value||""));
  if(!["https:","http:"].includes(parsed.protocol)||parsed.username||parsed.password)return "";
  return parsed.origin.toLowerCase();
 }catch{return "";}
}
function corsHeaders(request,env){
 const origin=normalizeOrigin(request.headers.get("Origin"));
 const headers=new Headers({
  "access-control-allow-methods":CORS_METHODS,
  "access-control-allow-headers":CORS_HEADERS,
  "access-control-max-age":"86400",
  "access-control-expose-headers":"content-range,range,cf-ray,x-supabase-api-version",
  "access-control-allow-credentials":"true",
  "vary":"Origin"
 });
 if(origin&&allowedOrigins(env).has(origin))headers.set("access-control-allow-origin",origin);
 return headers;
}
function cors(response,request,env){
 const headers=new Headers(response.headers);
 for(const [name,value] of corsHeaders(request,env))headers.set(name,value);
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
function corsPreflight(request,env){
 const origin=normalizeOrigin(request.headers.get("Origin"));
 if(!origin||!allowedOrigins(env).has(origin))return new Response("Origin not allowed",{status:403});
 return new Response(null,{status:204,headers:corsHeaders(request,env)});
}
function allowedOrigins(env){
 return new Set([...String(env.ALLOWED_ORIGIN||"").split(","),"https://kurosns.cc.cd","https://www.kurosns.cc.cd","https://kurolab.cc.cd"].map(normalizeOrigin).filter(Boolean));
}
const PROFILE_COLUMNS="id,username,display_name,bio,avatar_url,website,social_links,kuro_id,updated_at";
const PROFILE_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function profileFromRow(row){
 const socials=row&&row.social_links&&typeof row.social_links==="object"&&!Array.isArray(row.social_links)?row.social_links:{};
 return{id:String(row.id),name:String(row.display_name||row.username||"ユーザー"),handle:String(row.username||""),avatar:String(row.avatar_url||""),bio:String(row.bio||""),link:String(row.website||""),socials,kuroId:String(row.kuro_id||"")};
}
function cleanPublicUrl(value,fallback=""){
 const raw=String(value===undefined?fallback:value||"").trim().slice(0,2048);
 if(!raw)return "";
 try{const parsed=new URL(raw);return ["https:","http:"].includes(parsed.protocol)?raw:"";}catch{return "";}
}
function cleanSocialLinks(value,fallback={}){
 const source=value&&typeof value==="object"&&!Array.isArray(value)?value:fallback;
 const result={};
 for(const key of ["x","instagram","discord","line"]){
  const item=cleanPublicUrl(source[key]).slice(0,500);
  if(item)result[key]=item;
 }
 return result;
}
async function supabaseRest(env,token,resource,options={}){
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)throw Object.assign(new Error("Supabase環境変数が未設定です"),{status:503});
 const headers={apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+token,accept:"application/json"};
 const init={method:options.method||"GET",headers};
 if(options.body!==undefined){headers["content-type"]="application/json";init.body=JSON.stringify(options.body);}
 if(options.prefer)headers.Prefer=options.prefer;
 const response=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/"+resource,init);
 if(!response.ok)throw Object.assign(new Error("Supabaseプロフィールの読み書きに失敗しました"),{status:response.status===401?401:response.status===403?403:502});
 if(response.status===204)return null;
 return await parse(response);
}
async function getSupabaseProfile(env,token,userId){
 if(!PROFILE_UUID.test(String(userId||"")))return null;
 const query=new URLSearchParams({select:PROFILE_COLUMNS,id:"eq."+userId,limit:"1"});
 const rows=await supabaseRest(env,token,"profiles?"+query.toString());
 return Array.isArray(rows)?rows[0]||null:null;
}
async function getSupabaseProfiles(env,token,userIds){
 const ids=[...new Set((userIds||[]).map(String).filter(value=>PROFILE_UUID.test(value)))];
 const profiles=new Map();
 for(let index=0;index<ids.length;index+=100){
  const chunk=ids.slice(index,index+100);
  const query=new URLSearchParams({select:PROFILE_COLUMNS,id:"in.("+chunk.join(",")+")"});
  const rows=await supabaseRest(env,token,"profiles?"+query.toString());
  for(const row of Array.isArray(rows)?rows:[])profiles.set(String(row.id),row);
 }
 return profiles;
}
async function getSupabaseProfileByUsername(env,token,username){
 const value=String(username||"").trim();
 if(!/^[A-Za-z0-9_]{3,24}$/.test(value))return null;
 const query=new URLSearchParams({select:PROFILE_COLUMNS,username:"ilike."+value,limit:"1"});
 const rows=await supabaseRest(env,token,"profiles?"+query.toString());
 return Array.isArray(rows)?rows[0]||null:null;
}
async function auth(request,env){
 const authorization=request.headers.get("authorization")||"";
 const protocolToken=(request.headers.get("sec-websocket-protocol")||"").split(",").map(v=>v.trim()).find(v=>v.startsWith("bearer."));
 const token=authorization.replace(/^Bearer\s+/i,"")||(protocolToken?protocolToken.slice(7):"");
 if(!token)throw Object.assign(new Error("認証が必要です"),{status:401});
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)throw Object.assign(new Error("Supabase環境変数が未設定です"),{status:503});
 const response=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+token}});
 if(!response.ok)throw Object.assign(new Error("Supabase認証に失敗しました"),{status:401});
 const authUser=await response.json();
 if(!authUser.id)throw Object.assign(new Error("ユーザー情報を確認できません"),{status:401});
 const userId=String(authUser.id),row=await getSupabaseProfile(env,token,userId);
 if(!row)throw Object.assign(new Error("Supabaseプロフィールが見つかりません"),{status:404});
 return{id:userId,_accessToken:token,email:authUser.email||"",...profileFromRow(row)};
}
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
const all=async s=>(await s.all()).results||[];
const first=async s=>await s.first();
const run=async s=>await s.run();
const bad=(m,s=400)=>json({error:m},s);
const body=async r=>{const b=await parse(r);return b&&typeof b==="object"?b:{}};
const KURO_ID_PATTERN=/^KURO-[A-Z0-9]{16}$/i;
async function createKuroIdGateIdentity(value){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("kuro-auth-kuro-id:"+String(value).toUpperCase()));
 const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
 return "kuroid_"+hash.slice(0,16);
}
async function sha256Hex(value){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(String(value)));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
}
function randomHex(bytes=24){
 return Array.from(crypto.getRandomValues(new Uint8Array(bytes)),byte=>byte.toString(16).padStart(2,"0")).join("");
}
async function handleSupabaseProxy(request,env){
 const url=new URL(request.url);
 const path=url.pathname.replace(/^\/api\/supabase-proxy(?=\/)/,"");
 const method=request.method.toUpperCase();
 const avatarUuid="[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
 const avatarFilename="avatar-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.(?:jpg|jpeg|png|webp)";
 const storageAvatarUploadRoute=new RegExp("^/storage/v1/object/avatars/"+avatarUuid+"/"+avatarFilename+"$","i").test(path)&&method==="POST";
 const storageAvatarPublicReadRoute=new RegExp("^/storage/v1/object/public/avatars/"+avatarUuid+"/[A-Za-z0-9_-]{1,120}\\.(?:jpg|jpeg|png|webp)$","i").test(path)&&method==="GET";
 const origin=normalizeOrigin(request.headers.get("origin"));
 const hasOriginHeader=Boolean(request.headers.get("origin"));
 if((!origin||!allowedOrigins(env).has(origin))&&!(storageAvatarPublicReadRoute&&!hasOriginHeader))return bad("Origin not allowed",403);
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)return bad("Supabase環境変数が未設定です",503);
 const authRoute=/^\/auth\/v1\/[A-Za-z0-9/_-]+$/.test(path);
 const profileRoute=path==="/rest/v1/profiles"&&["GET","POST","PATCH"].includes(method);
 const usernameAuthRoute=path==="/functions/v1/username-auth"&&method==="POST";
 if(!(authRoute&&["GET","POST","PUT","PATCH","DELETE"].includes(method))&&!profileRoute&&!usernameAuthRoute&&!storageAvatarUploadRoute&&!storageAvatarPublicReadRoute)return bad("Supabase proxy route is not allowed",404);
 const headers=new Headers();
 for(const name of ["accept","content-type","prefer","range","x-client-info","x-supabase-api-version","accept-profile","content-profile","cache-control","x-upsert","x-file-size","x-metadata"]){
  const value=request.headers.get(name);if(value)headers.set(name,value);
 }
 // The Worker validates this origin before proxying; forward it so Supabase Edge Functions
 // can apply their own clientApp-specific origin policy.
 if(origin)headers.set("origin",origin);
 const authorization=request.headers.get("authorization");
 if(authorization&&!/^Bearer\s+kuro-sns-cloudflare-proxy$/i.test(authorization))headers.set("authorization",authorization);
 headers.set("apikey",env.SUPABASE_ANON_KEY);
 let requestBody;
 if(!["GET","HEAD"].includes(method)){
  const maxBodyBytes=storageAvatarUploadRoute?5*1024*1024:1024*1024;
  const declared=Number(request.headers.get("content-length")||0);
  if(declared>maxBodyBytes)return bad("Request body is too large",413);
  requestBody=await request.arrayBuffer();
  if(requestBody.byteLength>maxBodyBytes)return bad("Request body is too large",413);
 }
 const target=env.SUPABASE_URL.replace(/\/$/,"")+path+url.search;
 const upstream=await fetch(target,{method,headers,body:requestBody,redirect:"manual"});
 const responseHeaders=new Headers();
 for(const name of ["content-type","cache-control","content-range","content-length","etag","last-modified","accept-ranges","content-disposition","preference-applied","content-location","location","retry-after","x-total-count"]){
  const value=upstream.headers.get(name);if(value)responseHeaders.set(name,value);
 }
 return new Response(upstream.body,{status:upstream.status,statusText:upstream.statusText,headers:responseHeaders});
}
async function verifyGatewayClientIpAttestation(request,env){
 const names=["x-kuro-client-ip","x-kuro-client-ip-timestamp","x-kuro-client-ip-signature"];
 const values=names.map(name=>request.headers.get(name));
 if(values.every(value=>!value)){
  const workerZone=String(request.headers.get("cf-worker")||"").trim().toLowerCase();
  // Same-zone SNS proxy requests retain the visitor IP at Cloudflare's edge.
  if(workerZone==="kurosns.cc.cd"){
   const ip=String(request.headers.get("cf-connecting-ip")||"").trim();
   if(!ip||ip.length>64||ip.includes(",")||/\s/.test(ip)){
    throw Object.assign(new Error("Trusted same-zone Worker IP is missing"),{status:403});
   }
   return ip;
  }
  // Cross-zone Worker calls must prove that the visitor IP was observed at the edge.
  if(workerZone)throw Object.assign(new Error("Signed gateway IP attestation is required"),{status:403});
  return null;
 }

 const [ip,timestampText,signature]=values;
 const hmacSecret=String(env.KURO_GATEWAY_IP_HMAC_SECRET||"");
 const publicJwkText=String(env.KURO_GATEWAY_IP_PUBLIC_JWK||"");
 const timestamp=Number(timestampText);
 const reject=()=>{throw Object.assign(new Error("Gateway IP attestation is invalid"),{status:403});};
 if(!ip||ip.length>64||ip.includes(",")||/\s/.test(ip)||!/^[0-9]{13}$/.test(timestampText||"")||
    !Number.isFinite(timestamp)||Math.abs(Date.now()-timestamp)>120000||
    !/^(?:[a-f0-9]{64}|[a-f0-9]{128})$/i.test(signature||""))reject();

 const payload=[timestampText,ip,request.method,new URL(request.url).pathname].join("|");
 const signatureBytes=Uint8Array.from(signature.match(/../g),value=>parseInt(value,16));
 let valid=false;
 if(signature.length===128&&publicJwkText){
  let publicJwk;
  try{publicJwk=JSON.parse(publicJwkText)}catch(_){reject()}
  if(publicJwk?.kty!=="EC"||publicJwk?.crv!=="P-256"||!publicJwk.x||!publicJwk.y)reject();
  const key=await crypto.subtle.importKey("jwk",publicJwk,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  valid=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,signatureBytes,new TextEncoder().encode(payload));
 }else if(signature.length===64&&hmacSecret){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(hmacSecret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  valid=await crypto.subtle.verify("HMAC",key,signatureBytes,new TextEncoder().encode(payload));
 }
 if(!valid)reject();
 return ip;
}
async function handleAuthGate(request,env,trustedClientIp=null){
 if(request.method!=="POST")return bad("Method not allowed",405);
 const b=await body(request),operation=String(b.operation||""),authAction=String(b.authAction||"");
 const identity=String(b.identity||b.username||"").trim();
 if(!["login","register"].includes(authAction)||!identity||identity.length>254)return bad("不正な認証リクエストです",400);
 let gateIdentity=identity.toLowerCase();
 if(KURO_ID_PATTERN.test(identity))gateIdentity=await createKuroIdGateIdentity(identity);
 const identityHash=await sha256Hex("kuro-auth-identity:"+gateIdentity);
 if(operation==="issue"){
  const origin=normalizeOrigin(request.headers.get("origin"));
  if(!origin||!allowedOrigins(env).has(origin))return bad("Origin not allowed",403);
  const validUsername=/^[A-Za-z0-9_]{3,24}$/.test(identity);
  const validEmail=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(identity)&&identity.length<=254;
  if(!(validUsername||validEmail||KURO_ID_PATTERN.test(identity)))return bad("ログインIDを確認してください",400);
  const ip=String(trustedClientIp||request.headers.get("CF-Connecting-IP")||"").trim();
  if(!ip||ip.length>64)return bad("認証保護サービスを利用できません",503);
  const ipHash=await sha256Hex("kuro-auth-ip:"+ip),shard=ipHash.slice(0,16);
  const token=shard+randomHex(24);
  const stub=env.REALTIME.get(env.REALTIME.idFromName("auth-gate:"+shard));
  const response=await stub.fetch("https://auth-gate.internal/issue",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({identityHash,authAction,token})
  });
  return json(await parse(response),response.status);
 }
 if(operation==="consume"){
  const token=String(b.token||"").toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(token))return bad("認証情報の有効期限が切れたか無効です",403);
  const shard=token.slice(0,16);
  const stub=env.REALTIME.get(env.REALTIME.idFromName("auth-gate:"+shard));
  const response=await stub.fetch("https://auth-gate.internal/consume",{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({identityHash,authAction,token})
  });
  return json(await parse(response),response.status);
 }
 return bad("Unsupported auth gate operation",400);
}
function profile(u){return{id:u.id,name:u.name,handle:u.handle,avatar:u.avatar,bio:u.bio,link:u.link,socials:u.socials||{},kuroId:u.kuroId||""};}
async function resolveUserId(env,value,token){
 const raw=String(value||"").trim();
 if(PROFILE_UUID.test(raw)){const row=await getSupabaseProfile(env,token,raw);return row?String(row.id):null;}
 const row=await getSupabaseProfileByUsername(env,token,raw);
 return row?String(row.id):null;
}
async function broadcast(env,userId,event){if(!env.REALTIME)return;const stub=env.REALTIME.get(env.REALTIME.idFromName("user:"+userId));await stub.fetch("https://realtime.internal/publish",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(event)});}
const KURO_LAB_NOTIFICATION_URL="https://kurolab.cc.cd/api/kuro-sns-notifications";
const KURO_BRIDGE_UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function kuroBridgeHmac(secret,value){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)));return Array.from(bytes,byte=>byte.toString(16).padStart(2,"0")).join("");}
function kuroBridgeEqual(a,b){if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
async function kuroSignedBridgePost(env,url,payload){const secret=String(env?.KURO_SNS_NOTIFICATION_SECRET||"");if(!secret)return false;const raw=JSON.stringify(payload),timestamp=String(Date.now()),signature=await kuroBridgeHmac(secret,timestamp+"."+raw);for(let attempt=0;attempt<2;attempt++){try{const result=await fetch(url,{method:"POST",headers:{"content-type":"application/json","x-kuro-sns-timestamp":timestamp,"x-kuro-sns-signature":signature},body:raw,signal:AbortSignal.timeout(4000)});if(result.ok)return true;if(result.status<500)break;}catch(error){if(attempt===1)console.warn("[kuro-sns-bridge] request failed",String(error?.message||error).slice(0,160));}}return false;}
async function sendKuroLabNotification(env,notification){let details=notification.payload;if(typeof details==="string"){try{details=JSON.parse(details)}catch{details={}}}if(!details||typeof details!=="object"||Array.isArray(details))details={};const allowed={source:"kurosns"};for(const key of ["post_id","comment_id","parent_reply_id","conversation_id","story_id","channel_id"])if(KURO_BRIDGE_UUID_RE.test(String(details[key]||"")))allowed[key]=details[key];const item={id:notification.id,recipient_id:notification.user_id,actor_id:notification.actor_id,type:notification.kind,created_at:new Date(notification.created_at).toISOString(),group_id:KURO_BRIDGE_UUID_RE.test(String(details.group_id||""))?details.group_id:null,message_id:KURO_BRIDGE_UUID_RE.test(String(details.message_id||""))?details.message_id:null,notification_details:allowed};await kuroSignedBridgePost(env,KURO_LAB_NOTIFICATION_URL,{action:"notification",notification:item});}
async function handleKuroLabReadSync(request,env){if(request.method!=="POST")return json({error:"POST required"},405);const secret=String(env?.KURO_SNS_NOTIFICATION_SECRET||"");if(!secret)return json({error:"Bridge unavailable"},503);const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>8192)return json({error:"Request too large"},413);const timestamp=String(request.headers.get("x-kuro-sns-timestamp")||""),signature=String(request.headers.get("x-kuro-sns-signature")||"").toLowerCase(),n=Number(timestamp);if(!/^[0-9]{10,16}$/.test(timestamp)||!Number.isFinite(n)||Math.abs(Date.now()-n)>300000)return json({error:"Invalid timestamp"},401);const expected=await kuroBridgeHmac(secret,timestamp+"."+raw);if(!/^[a-f0-9]{64}$/.test(signature)||!kuroBridgeEqual(signature,expected))return json({error:"Invalid signature"},401);let data;try{data=JSON.parse(raw)}catch{return json({error:"Invalid JSON"},400);}const userId=String(data?.user_id||"");if(!KURO_BRIDGE_UUID_RE.test(userId))return json({error:"Invalid user"},400);if(data.action==="read_all"){await run(stmt(env.DB_SOCIAL,"UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",now(),userId));return json({ok:true});}if(data.action==="read"){const ids=Array.isArray(data.ids)?Array.from(new Set(data.ids.filter(value=>KURO_BRIDGE_UUID_RE.test(String(value||""))))):[];if(!ids.length||ids.length>200)return json({error:"Invalid notification IDs"},400);await run(stmt(env.DB_SOCIAL,"UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL AND id IN ("+ids.map(()=>"?").join(",")+")",now(),userId,...ids));return json({ok:true});}return json({error:"Unsupported sync action"},400);}
async function notify(env,userId,actorId,kind,text,extra={}){const notification={id:id(),user_id:userId,actor_id:actorId,kind,body:text,payload:JSON.stringify(extra),created_at:now()};await run(stmt(env.DB_SOCIAL,"INSERT INTO notifications(id,user_id,actor_id,kind,body,payload,created_at) VALUES(?,?,?,?,?,?,?)",notification.id,userId,actorId,kind,text,notification.payload,notification.created_at));await broadcast(env,userId,{type:"notification",notification:{id:notification.id,kind,text,ts:notification.created_at,...extra}});try{await sendKuroLabNotification(env,notification);}catch(error){console.warn("[kuro-sns-bridge] notification delivery failed",String(error?.message||error).slice(0,160));}}
async function blocked(env,a,b){return !!await first(stmt(env.DB_SOCIAL,"SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1",a,b,b,a));}


const AGORA_APP_ID="18a40acb90be4881b4134a71782c7c26";
const AGORA_TOKEN_TTL=3600;
const agoraEncoder=new TextEncoder();
function agoraConcat(parts){
 const length=parts.reduce((sum,part)=>sum+part.length,0),out=new Uint8Array(length);
 let offset=0;for(const part of parts){out.set(part,offset);offset+=part.length;}return out;
}
function agoraU16(value){const out=new Uint8Array(2);new DataView(out.buffer).setUint16(0,value,true);return out;}
function agoraU32(value){const out=new Uint8Array(4);new DataView(out.buffer).setUint32(0,value>>>0,true);return out;}
function agoraPackBytes(value){return agoraConcat([agoraU16(value.length),value]);}
function agoraPackString(value){return agoraPackBytes(agoraEncoder.encode(String(value)));}
async function agoraHmac(keyBytes,messageBytes){
 const key=await crypto.subtle.importKey("raw",keyBytes,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return new Uint8Array(await crypto.subtle.sign("HMAC",key,messageBytes));
}
function agoraBase64(bytes){
 let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
 return btoa(binary);
}
async function buildAgoraRtcToken(channel,uid,certificate){
 const issueTs=Math.floor(Date.now()/1000),ttl=AGORA_TOKEN_TTL;
 const saltBytes=crypto.getRandomValues(new Uint8Array(4));
 const salt=(new DataView(saltBytes.buffer).getUint32(0,true)%99999999)+1;
 // Match Agora AccessToken2 exactly: HMAC key is the little-endian timestamp/salt,
 // and the message is the App Certificate / previous signing value.
 let signing=await agoraHmac(agoraU32(issueTs),agoraEncoder.encode(certificate));
 signing=await agoraHmac(agoraU32(salt),signing);
 const privilegeMap=agoraConcat([
  agoraU16(3),agoraU16(1),agoraU32(ttl),agoraU16(2),agoraU32(ttl),agoraU16(3),agoraU32(ttl)
 ]);
 const rtcService=agoraConcat([agoraU16(1),privilegeMap,agoraPackString(channel),agoraPackString(String(uid))]);
 const signingInfo=agoraConcat([
  agoraPackString(AGORA_APP_ID),agoraU32(issueTs),agoraU32(ttl),agoraU32(salt),agoraU16(1),rtcService
 ]);
 const signature=await agoraHmac(signing,signingInfo);
 const content=agoraConcat([agoraPackBytes(signature),signingInfo]);
 const compressed=await new Response(new Blob([content]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
 return "007"+agoraBase64(new Uint8Array(compressed));
}
async function getCallParticipants(env,kind,conversationId,userId){
 if(!PROFILE_UUID.test(String(conversationId||"")))throw Object.assign(new Error("会話IDが正しくありません"),{status:400});
 let rows=[];
 if(kind==="dm"){
  if(!env.DB_DM)throw Object.assign(new Error("個別チャットDBに接続できません"),{status:503});
  rows=await all(stmt(env.DB_DM,"SELECT user_id FROM direct_participants WHERE conversation_id=?",conversationId));
 }else if(kind==="group"){
  if(!env.DB_GROUP)throw Object.assign(new Error("グループチャットDBに接続できません"),{status:503});
  rows=await all(stmt(env.DB_GROUP,"SELECT user_id FROM group_members WHERE group_id=? AND left_at IS NULL",conversationId));
 }else{
  throw Object.assign(new Error("通話の種類が正しくありません"),{status:400});
 }
 const members=[...new Set(rows.map(row=>String(row.user_id||"")).filter(value=>PROFILE_UUID.test(value)))];
 if(!members.includes(String(userId)))throw Object.assign(new Error("このトークに参加していないため通話できません"),{status:403});
 if(members.length<2)throw Object.assign(new Error("通話相手がいません"),{status:409});
 return members;
}
async function handleAgoraCallRoute(request,env,user,kind){
 const input=await body(request);
 const conversationType=String(input.conversationType||"");
 const conversationId=String(input.conversationId||"");
 const callId=String(input.callId||"");
 if(!PROFILE_UUID.test(callId))return bad("通話IDが正しくありません",400);
 const members=await getCallParticipants(env,conversationType,conversationId,user.id);
 if(kind==="token"){
  const channel="kuro_"+(await sha256Hex("kuro-agora-call:"+conversationType+":"+conversationId+":"+callId)).slice(0,48);
  const digest=await sha256Hex("kuro-agora-uid:"+user.id);
  const uid=(Number.parseInt(digest.slice(0,8),16)>>>0)||1;
  const certificate=String(env.AGORA_APP_CERTIFICATE||"").trim();
  if(/^[0-9a-f]{32}$/i.test(certificate)){
   const token=await buildAgoraRtcToken(channel,uid,certificate);
   return json({appId:AGORA_APP_ID,channel,uid,token,tokenRequired:true,expiresAt:Date.now()+AGORA_TOKEN_TTL*1000});
  }
  // Explicit opt-in only: App-ID-only testing requires App Certificate authentication
  // to be disabled for this Agora project. Never enable this for production.
  if(String(env.AGORA_TEST_MODE||"").trim().toLowerCase()==="true"){
   return json({appId:AGORA_APP_ID,channel,uid,token:"",tokenRequired:false,testMode:true});
  }
  return bad("AgoraのApp Certificateが未設定です。テスト接続を使う場合はCloudflareでAGORA_TEST_MODE=trueを明示してください",503);
 }
 const signalType=String(input.signalType||"");
 const mode=input.mode==="video"?"video":"audio";
 if(!["invite","accept","reject","end","busy"].includes(signalType))return bad("通話イベントが正しくありません",400);
 if(!env.REALTIME)return bad("通話通知用Realtimeが利用できません",503);
 const event={
  type:"call_signal",signalType,callId,conversationType,conversationId,
  fromUserId:String(user.id),fromName:String(user.name||user.handle||"ユーザー"),
  fromHandle:String(user.handle||""),mode,at:Date.now()
 };
 const recipients=members.filter(memberId=>memberId!==String(user.id));
 await Promise.all(recipients.map(async memberId=>{
  const stub=env.REALTIME.get(env.REALTIME.idFromName("user:"+memberId));
  await stub.fetch("https://internal/publish",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(event)});
 }));
 return json({ok:true,notified:recipients.length});
}

async function route(request,env,u){
 const url=new URL(request.url),p=url.pathname.replace(/^\/api/,"").replace(/\/$/,"")||"/",m=request.method;
 if(p==="/calls/token"&&m==="POST")return handleAgoraCallRoute(request,env,u,"token");
 if(p==="/calls/signal"&&m==="POST")return handleAgoraCallRoute(request,env,u,"signal");
 if(p==="/health")return json({app:"kuro-sns",status:"ok",backend:"cloudflare-d1",auth:"supabase"});
 if(p==="/me"&&m==="GET")return json(profile(u));
 if(p==="/me"&&m==="PATCH"){
  const b=await body(request);
  const values={
   display_name:String(b.name!==undefined?b.name:u.name).trim().slice(0,60)||u.name,
   bio:String(b.bio!==undefined?b.bio:u.bio).slice(0,160),
   website:cleanPublicUrl(b.link,u.link).slice(0,500),
   avatar_url:cleanPublicUrl(b.avatar,u.avatar)||null,
   social_links:cleanSocialLinks(b.socials,u.socials),
   updated_at:new Date().toISOString()
  };
  const query=new URLSearchParams({id:"eq."+u.id,select:PROFILE_COLUMNS});
  const rows=await supabaseRest(env,u._accessToken,"profiles?"+query.toString(),{method:"PATCH",body:values,prefer:"return=representation"});
  if(!Array.isArray(rows)||!rows[0])return bad("Supabaseプロフィールが見つからないか、更新権限がありません",404);
  Object.assign(u,profileFromRow(rows[0]));
  return json(profile(u));
 }
 if(p==="/posts"&&m==="GET"){
  const limit=Math.min(50,Math.max(1,Number(url.searchParams.get("limit")||20))),cursor=Number(url.searchParams.get("cursor")||0),author=url.searchParams.get("author"),q=url.searchParams.get("q")||"";
  const rows=await all(stmt(env.DB_POSTS,"SELECT * FROM posts WHERE parent_id IS NULL AND (?='' OR author_id=?) AND (?='' OR body LIKE ?) ORDER BY created_at DESC LIMIT ? OFFSET ?",author||"",author||"",q,"%"+q+"%",limit+1,cursor));
  const visibleRows=[];
  for(const row of rows.slice(0,limit))if(!await blocked(env,u.id,row.author_id))visibleRows.push(row);
  const profiles=await getSupabaseProfiles(env,u._accessToken,visibleRows.map(row=>row.author_id));
  const items=[];
  for(const row of visibleRows){
   const person=profiles.get(String(row.author_id));
   const authorProfile=person?profileFromRow(person):null;
   const reactions=await first(stmt(env.DB_LIKES,"SELECT COUNT(*) AS n FROM post_reactions WHERE post_id=? AND reaction='like'",row.id));
   const saved=!!await first(stmt(env.DB_POSTS,"SELECT 1 FROM post_bookmarks WHERE user_id=? AND post_id=?",u.id,row.id));
   items.push({id:row.id,uid:row.author_id,name:authorProfile?.name||(row.author_id===u.id?u.name:"ユーザー"),handle:authorProfile?.handle||"",avatar:authorProfile?.avatar||"",bio:authorProfile?.bio||"",text:row.body,img:(JSON.parse(row.media_json||"[]")[0]||""),ts:row.created_at,likes:reactions?.n||0,reposts:0,liked:!!await first(stmt(env.DB_LIKES,"SELECT 1 FROM post_reactions WHERE user_id=? AND post_id=? AND reaction='like'",u.id,row.id)),reposted:!!await first(stmt(env.DB_POSTS,"SELECT 1 FROM post_reposts WHERE user_id=? AND post_id=?",u.id,row.id)),saved,mine:row.author_id===u.id,replies:0});
  }
  return json({items,next:rows.length>limit?String(cursor+limit):null});
 }
 if(p==="/posts"&&m==="POST"){
  const b=await body(request),postId=id(),ts=now(),text=String(b.text||"").slice(0,10000);
  if(!text&&!b.img)return bad("投稿内容を入力してください");
  await run(stmt(env.DB_POSTS,"INSERT INTO posts(id,author_id,parent_id,body,media_json,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",postId,u.id,b.parent||null,text,JSON.stringify(b.img?[b.img]:[]),"{}",ts,ts));
  return json({id:postId,uid:u.id,name:u.name,handle:u.handle,avatar:u.avatar,text,img:b.img||"",ts,likes:0,reposts:0,liked:false,reposted:false,mine:true},201);
 }
 let x=p.match(/^\/posts\/([^/]+)$/);
 if(x&&m==="GET"){
  const row=await first(stmt(env.DB_POSTS,"SELECT * FROM posts WHERE id=?",x[1]));
  if(!row)return bad("投稿が見つかりません",404);
  const replies=await all(stmt(env.DB_COMMENTS,"SELECT * FROM comments WHERE post_id=? ORDER BY created_at ASC LIMIT 100",x[1]));
  const profiles=await getSupabaseProfiles(env,u._accessToken,[row.author_id,...replies.map(item=>item.author_id)]);
  const author=profiles.get(String(row.author_id));
  const authorProfile=author?profileFromRow(author):null;
  return json({
   post:{id:row.id,uid:row.author_id,name:authorProfile?.name||(row.author_id===u.id?u.name:"ユーザー"),handle:authorProfile?.handle||"",avatar:authorProfile?.avatar||"",bio:authorProfile?.bio||"",text:row.body,ts:row.created_at,mine:row.author_id===u.id},
   replies:replies.map(item=>{const profileRow=profiles.get(String(item.author_id));const authorData=profileRow?profileFromRow(profileRow):null;return{id:item.id,uid:item.author_id,name:authorData?.name||(item.author_id===u.id?u.name:"ユーザー"),handle:authorData?.handle||"",avatar:authorData?.avatar||"",bio:authorData?.bio||"",text:item.body,ts:item.created_at,mine:item.author_id===u.id};})
  });
 }
 if(x&&m==="DELETE"){const r=await first(stmt(env.DB_POSTS,"SELECT author_id FROM posts WHERE id=?",x[1]));if(!r)return bad("投稿が見つかりません",404);if(r.author_id!==u.id)return bad("削除権限がありません",403);await run(stmt(env.DB_POSTS,"DELETE FROM posts WHERE id=?",x[1]));await run(stmt(env.DB_COMMENTS,"DELETE FROM comments WHERE post_id=?",x[1]));return json({ok:true});}
 if(x&&m==="PATCH"){const b=await body(request),r=await first(stmt(env.DB_POSTS,"SELECT * FROM posts WHERE id=?",x[1]));if(!r)return bad("投稿が見つかりません",404);if(r.author_id!==u.id)return bad("編集権限がありません",403);await run(stmt(env.DB_POSTS,"INSERT INTO post_edits(id,post_id,editor_id,body,edited_at) VALUES(?,?,?,?,?)",id(),x[1],u.id,r.body,now()));await run(stmt(env.DB_POSTS,"UPDATE posts SET body=?,updated_at=? WHERE id=?",String(b.text||"").slice(0,10000),now(),x[1]));return json({ok:true});}
 x=p.match(/^\/posts\/([^/]+)\/(like|repost|save)$/);
 if(x&&(m==="PUT"||m==="DELETE")){const [postId,kind]=x.slice(1);if(kind==="like"){if(m==="PUT"){const post=await first(stmt(env.DB_POSTS,"SELECT author_id FROM posts WHERE id=?",postId));const result=await run(stmt(env.DB_LIKES,"INSERT OR IGNORE INTO post_reactions(user_id,post_id,reaction,created_at) VALUES(?,?,?,?)",u.id,postId,"like",now()));if(post?.author_id&&post.author_id!==u.id&&Number(result?.meta?.changes||0)>0)await notify(env,post.author_id,u.id,"like","投稿にいいねが付きました",{post_id:postId});}else await run(stmt(env.DB_LIKES,"DELETE FROM post_reactions WHERE user_id=? AND post_id=? AND reaction='like'",u.id,postId));}else if(kind==="repost"){if(m==="PUT")await run(stmt(env.DB_POSTS,"INSERT OR IGNORE INTO post_reposts(user_id,post_id,created_at) VALUES(?,?,?)",u.id,postId,now()));else await run(stmt(env.DB_POSTS,"DELETE FROM post_reposts WHERE user_id=? AND post_id=?",u.id,postId));}else{if(m==="PUT")await run(stmt(env.DB_POSTS,"INSERT OR IGNORE INTO post_bookmarks(user_id,post_id,created_at) VALUES(?,?,?)",u.id,postId,now()));else await run(stmt(env.DB_POSTS,"DELETE FROM post_bookmarks WHERE user_id=? AND post_id=?",u.id,postId));}return json({ok:true});}
 x=p.match(/^\/posts\/([^/]+)\/comments$/);
 if(x&&m==="GET"){
  const rows=await all(stmt(env.DB_COMMENTS,"SELECT * FROM comments WHERE post_id=? ORDER BY created_at ASC LIMIT 100",x[1]));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.author_id));
  return json({items:rows.map(row=>{const person=profiles.get(String(row.author_id));const author=person?profileFromRow(person):null;return{id:row.id,postId:row.post_id,parent:row.parent_id,uid:row.author_id,name:author?.name||(row.author_id===u.id?u.name:"ユーザー"),handle:author?.handle||"",avatar:author?.avatar||"",bio:author?.bio||"",text:row.body,ts:row.created_at,mine:row.author_id===u.id};})});
 }
 if(x&&m==="POST"){const b=await body(request),cid=id(),ts=now();await run(stmt(env.DB_COMMENTS,"INSERT INTO comments(id,post_id,parent_id,author_id,body,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",cid,x[1],b.parent||null,u.id,String(b.text||"").slice(0,5000),"{}",ts,ts));const post=await first(stmt(env.DB_POSTS,"SELECT author_id FROM posts WHERE id=?",x[1]));const parent=b.parent?await first(stmt(env.DB_COMMENTS,"SELECT author_id FROM comments WHERE id=?",b.parent)):null;const target=parent?.author_id||post?.author_id;if(target&&target!==u.id)await notify(env,target,u.id,"reply","コメントが届きました",{post_id:x[1],comment_id:cid,...(parent?{parent_reply_id:String(b.parent)}:{})});return json({id:cid,postId:x[1],uid:u.id,text:b.text||"",ts,mine:true},201);}
 x=p.match(/^\/comments\/([^/]+)$/);
 if(x&&m==="DELETE"){const c=await first(stmt(env.DB_COMMENTS,"SELECT author_id FROM comments WHERE id=?",x[1]));if(!c)return bad("コメントが見つかりません",404);if(c.author_id!==u.id)return bad("削除権限がありません",403);await run(stmt(env.DB_COMMENTS,"DELETE FROM comments WHERE id=?",x[1]));return json({ok:true});}
 x=p.match(/^\/comments\/([^/]+)\/like$/);
 if(x&&(m==="PUT"||m==="DELETE")){if(m==="PUT")await run(stmt(env.DB_LIKES,"INSERT OR IGNORE INTO comment_reactions(user_id,comment_id,reaction,created_at) VALUES(?,?,?,?)",u.id,x[1],"like",now()));else await run(stmt(env.DB_LIKES,"DELETE FROM comment_reactions WHERE user_id=? AND comment_id=? AND reaction='like'",u.id,x[1]));return json({ok:true});}
 if(p==="/stories"&&m==="GET"){
  const rows=await all(stmt(env.DB_SOCIAL,"SELECT * FROM stories WHERE expires_at>? ORDER BY created_at DESC LIMIT 100",now()));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.author_id));
  return json({items:rows.map(row=>{const extra=JSON.parse(row.payload||"{}"),person=profiles.get(String(row.author_id)),author=person?profileFromRow(person):null;return{...extra,id:row.id,uid:row.author_id,name:author?.name||(row.author_id===u.id?u.name:"ユーザー"),handle:author?.handle||"",avatar:author?.avatar||"",bio:author?.bio||"",text:row.body,img:JSON.parse(row.media_json||"[]")[0]||"",ts:row.created_at,expiresAt:row.expires_at,mine:row.author_id===u.id};})});
 }
 if(p==="/stories"&&m==="POST"){const b=await body(request),sid=id(),ts=now();await run(stmt(env.DB_SOCIAL,"INSERT INTO stories(id,author_id,body,media_json,expires_at,created_at,payload) VALUES(?,?,?,?,?,?,?)",sid,u.id,String(b.text||"").slice(0,2000),JSON.stringify(b.img?[b.img]:[]),ts+86400000,ts,"{}"));return json({id:sid,uid:u.id,text:b.text||"",img:b.img||"",ts,expiresAt:ts+86400000,mine:true},201);}
 x=p.match(/^\/stories\/([^/]+)$/);
 if(x&&m==="DELETE"){const r=await first(stmt(env.DB_SOCIAL,"SELECT author_id FROM stories WHERE id=?",x[1]));if(!r)return bad("ストーリーが見つかりません",404);if(r.author_id!==u.id)return bad("削除権限がありません",403);await run(stmt(env.DB_SOCIAL,"DELETE FROM stories WHERE id=?",x[1]));return json({ok:true});}
 x=p.match(/^\/stories\/([^/]+)\/react$/);
 if(x&&m==="PUT"){const b=await body(request);await run(stmt(env.DB_LIKES,"INSERT INTO story_reactions(user_id,story_id,reaction,created_at) VALUES(?,?,?,?) ON CONFLICT(user_id,story_id) DO UPDATE SET reaction=excluded.reaction,created_at=excluded.created_at",u.id,x[1],String(b.emoji||"❤️"),now()));return json({ok:true});}
 if(p==="/conversations"&&m==="GET"){
  const direct=await all(stmt(env.DB_DM,"SELECT c.* FROM direct_conversations c JOIN direct_participants p ON p.conversation_id=c.id WHERE p.user_id=? ORDER BY c.updated_at DESC",u.id));
  const groups=await all(stmt(env.DB_GROUP,"SELECT g.* FROM group_conversations g JOIN group_members m ON m.group_id=g.id WHERE m.user_id=? AND m.left_at IS NULL ORDER BY g.updated_at DESC",u.id));
  let peers=[];
  if(direct.length){
   const marks=direct.map(()=>"?").join(",");
   peers=await all(stmt(env.DB_DM,"SELECT conversation_id,user_id FROM direct_participants WHERE conversation_id IN ("+marks+") AND user_id<>?",...direct.map(row=>row.id),u.id));
  }
  const peerByConversation=new Map(peers.map(row=>[String(row.conversation_id),String(row.user_id)]));
  const profiles=await getSupabaseProfiles(env,u._accessToken,peers.map(row=>row.user_id));
  const directItems=direct.map(row=>{
   const peerId=peerByConversation.get(String(row.id)),profileRow=peerId?profiles.get(peerId):null,person=profileRow?profileFromRow(profileRow):null;
   return{id:row.id,name:person?.name||"チャット",handle:person?.handle||"",avatar:person?.avatar||"",bio:person?.bio||"",group:false,ts:row.updated_at};
  });
  return json([...directItems,...groups.map(row=>({id:row.id,name:row.title,group:true,avatar:row.avatar_url||"",ts:row.updated_at}))].sort((a,b)=>(b.ts||0)-(a.ts||0)));
 }
 if(p==="/conversations/group"&&m==="POST"){const b=await body(request),handles=Array.isArray(b.handles)?b.handles:[],memberIds=[];for(const handle of handles){const resolved=await resolveUserId(env,handle,u._accessToken);if(resolved&&resolved!==u.id&&!memberIds.includes(resolved))memberIds.push(resolved);}if(!memberIds.length)return bad("グループに追加するメンバーを選んでください");const gid=id(),ts=now(),title=String(b.name||"グループ").trim().slice(0,40)||"グループ";await run(stmt(env.DB_GROUP,"INSERT INTO group_conversations(id,title,created_by,created_at,updated_at) VALUES(?,?,?,?,?)",gid,title,u.id,ts,ts));await run(stmt(env.DB_GROUP,"INSERT INTO group_members(group_id,user_id,role,joined_at) VALUES(?,?,?,?)",gid,u.id,"owner",ts));for(const member of memberIds)await run(stmt(env.DB_GROUP,"INSERT OR IGNORE INTO group_members(group_id,user_id,role,joined_at) VALUES(?,?,?,?)",gid,member,"member",ts));return json({id:gid,name:title,group:true,participants:[u.id,...memberIds]},201);}
 x=p.match(/^\/groups\/([^/]+)$/);
 if(x&&m==="PATCH"){const b=await body(request),member=await first(stmt(env.DB_GROUP,"SELECT role FROM group_members WHERE group_id=? AND user_id=? AND left_at IS NULL",x[1],u.id));if(!member||member.role!=="owner")return bad("グループ編集権限がありません",403);const title=String(b.name||"").trim().slice(0,40);if(title)await run(stmt(env.DB_GROUP,"UPDATE group_conversations SET title=?,updated_at=? WHERE id=?",title,now(),x[1]));return json({ok:true});}
 if(x&&m==="DELETE"){const member=await first(stmt(env.DB_GROUP,"SELECT role FROM group_members WHERE group_id=? AND user_id=? AND left_at IS NULL",x[1],u.id));if(!member)return bad("グループに参加していません",403);await run(stmt(env.DB_GROUP,"UPDATE group_members SET left_at=? WHERE group_id=? AND user_id=?",now(),x[1],u.id));return json({ok:true});}
 if(p==="/conversations"&&m==="POST"){
  const b=await body(request),other=await resolveUserId(env,b.userId||b.handle||"",u._accessToken);
  if(!other)return bad("相手ユーザーが見つかりません");
  if(other===u.id)return bad("自分自身とのDMは作成できません");
  const otherProfileRow=await getSupabaseProfile(env,u._accessToken,other);
  if(!otherProfileRow)return bad("相手ユーザーのプロフィールが見つかりません",404);
  const otherProfile=profileFromRow(otherProfileRow),cid=id(),ts=now();
  await run(stmt(env.DB_DM,"INSERT INTO direct_conversations(id,kind,title,created_by,created_at,updated_at,payload) VALUES(?,?,?,?,?,?,?)",cid,"direct",null,u.id,ts,ts,"{}"));
  await run(stmt(env.DB_DM,"INSERT INTO direct_participants(conversation_id,user_id,joined_at) VALUES(?,?,?),(?,?,?)",cid,u.id,ts,cid,other,ts));
  return json({id:cid,name:otherProfile.name,handle:otherProfile.handle,avatar:otherProfile.avatar,group:false},201);
 }
 x=p.match(/^\/conversations\/([^/]+)\/messages$/);
 if(x&&m==="GET"){
  const direct=await first(stmt(env.DB_DM,"SELECT 1 FROM direct_participants WHERE conversation_id=? AND user_id=?",x[1],u.id));
  let rows,tableType;
  if(direct){rows=await all(stmt(env.DB_DM,"SELECT * FROM direct_messages WHERE conversation_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200",x[1]));tableType="direct";}
  else{
   const group=await first(stmt(env.DB_GROUP,"SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND left_at IS NULL",x[1],u.id));
   if(!group)return bad("会話に参加していません",403);
   rows=await all(stmt(env.DB_GROUP,"SELECT * FROM group_messages WHERE group_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200",x[1]));tableType="group";
  }
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.sender_id));
  return json(rows.map(row=>{
   const extras=JSON.parse(row.payload||"{}"),profileRow=profiles.get(String(row.sender_id)),person=profileRow?profileFromRow(profileRow):null;
   return{...extras,id:row.id,uid:row.sender_id,mine:row.sender_id===u.id,name:person?.name||(row.sender_id===u.id?u.name:"ユーザー"),handle:person?.handle||"",avatar:person?.avatar||"",bio:person?.bio||"",text:row.body,img:JSON.parse(row.media_json||"[]")[0]||"",ts:row.created_at,replyTo:row.reply_to||extras.replyTo||null};
  }));
 }
 if(x&&m==="POST"){const b=await body(request),mid=id(),ts=now(),direct=await first(stmt(env.DB_DM,"SELECT 1 FROM direct_participants WHERE conversation_id=? AND user_id=?",x[1],u.id));if(direct){await run(stmt(env.DB_DM,"INSERT INTO direct_messages(id,conversation_id,sender_id,body,media_json,reply_to,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",mid,x[1],u.id,String(b.text||"").slice(0,5000),JSON.stringify(b.img?[b.img]:[]),b.replyTo?.id||null,JSON.stringify({replyTo:b.replyTo||null,storyReply:b.storyReply||null,profileShare:b.profileShare||null}),ts));await run(stmt(env.DB_DM,"UPDATE direct_conversations SET updated_at=? WHERE id=?",ts,x[1]));const recipients=await all(stmt(env.DB_DM,"SELECT user_id FROM direct_participants WHERE conversation_id=? AND user_id<>?",x[1],u.id));for(const recipient of recipients){await notify(env,recipient.user_id,u.id,"message","新しいメッセージが届きました",{conversation_id:x[1],message_id:mid});await broadcast(env,recipient.user_id,{type:"message",conversationId:x[1],message:{id:mid,text:b.text||"",img:b.img||"",profileShare:b.profileShare||null,ts,senderId:u.id}});}}else{const group=await first(stmt(env.DB_GROUP,"SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND left_at IS NULL",x[1],u.id));if(!group)return bad("会話に参加していません",403);await run(stmt(env.DB_GROUP,"INSERT INTO group_messages(id,group_id,sender_id,body,media_json,reply_to,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",mid,x[1],u.id,String(b.text||"").slice(0,5000),JSON.stringify(b.img?[b.img]:[]),b.replyTo?.id||null,JSON.stringify({replyTo:b.replyTo||null,storyReply:b.storyReply||null,profileShare:b.profileShare||null}),ts));await run(stmt(env.DB_GROUP,"UPDATE group_conversations SET updated_at=? WHERE id=?",ts,x[1]));const recipients=await all(stmt(env.DB_GROUP,"SELECT user_id FROM group_members WHERE group_id=? AND user_id<>? AND left_at IS NULL",x[1],u.id));for(const recipient of recipients){await notify(env,recipient.user_id,u.id,"message","新しいグループメッセージが届きました",{group_id:x[1],message_id:mid});await broadcast(env,recipient.user_id,{type:"message",conversationId:x[1],group:true,message:{id:mid,text:b.text||"",img:b.img||"",profileShare:b.profileShare||null,ts,senderId:u.id}});}}return json({id:mid,mine:true,name:u.name,text:b.text||"",img:b.img||"",profileShare:b.profileShare||null,ts},201);}
 x=p.match(/^\/conversations\/([^/]+)\/messages\/([^/]+)$/);
 if(x&&m==="PATCH"){const b=await body(request),direct=await first(stmt(env.DB_DM,"SELECT sender_id FROM direct_messages WHERE id=? AND conversation_id=?",x[2],x[1]));if(direct){if(direct.sender_id!==u.id)return bad("自分のメッセージだけ編集できます",403);await run(stmt(env.DB_DM,"UPDATE direct_messages SET body=?,edited_at=? WHERE id=?",String(b.text||"").slice(0,5000),now(),x[2]));return json({ok:true});}const group=await first(stmt(env.DB_GROUP,"SELECT sender_id FROM group_messages WHERE id=? AND group_id=?",x[2],x[1]));if(!group)return bad("メッセージが見つかりません",404);if(group.sender_id!==u.id)return bad("自分のメッセージだけ編集できます",403);await run(stmt(env.DB_GROUP,"UPDATE group_messages SET body=?,edited_at=? WHERE id=?",String(b.text||"").slice(0,5000),now(),x[2]));return json({ok:true});}
 if(x&&m==="DELETE"){const direct=await first(stmt(env.DB_DM,"SELECT sender_id FROM direct_messages WHERE id=? AND conversation_id=?",x[2],x[1]));if(direct){if(direct.sender_id!==u.id)return bad("自分のメッセージだけ削除できます",403);await run(stmt(env.DB_DM,"UPDATE direct_messages SET deleted_at=? WHERE id=?",now(),x[2]));return json({ok:true});}const group=await first(stmt(env.DB_GROUP,"SELECT sender_id FROM group_messages WHERE id=? AND group_id=?",x[2],x[1]));if(!group)return bad("メッセージが見つかりません",404);if(group.sender_id!==u.id)return bad("自分のメッセージだけ削除できます",403);await run(stmt(env.DB_GROUP,"UPDATE group_messages SET deleted_at=? WHERE id=?",now(),x[2]));return json({ok:true});}
 x=p.match(/^\/conversations\/([^/]+)\/messages\/([^/]+)\/reactions$/);
 if(x&&m==="PUT"){const b=await body(request),emoji=String(b.emoji||"❤️"),direct=await first(stmt(env.DB_DM,"SELECT 1 FROM direct_messages WHERE id=? AND conversation_id=?",x[2],x[1]));if(direct){await run(stmt(env.DB_DM,"INSERT INTO direct_reactions(message_id,user_id,reaction,created_at) VALUES(?,?,?,?) ON CONFLICT(message_id,user_id,reaction) DO NOTHING",x[2],u.id,emoji,now()));return json({ok:true});}const group=await first(stmt(env.DB_GROUP,"SELECT 1 FROM group_messages WHERE id=? AND group_id=?",x[2],x[1]));if(!group)return bad("メッセージが見つかりません",404);await run(stmt(env.DB_GROUP,"INSERT INTO group_reactions(message_id,user_id,reaction,created_at) VALUES(?,?,?,?) ON CONFLICT(message_id,user_id,reaction) DO NOTHING",x[2],u.id,emoji,now()));return json({ok:true});}
 x=p.match(/^\/conversations\/([^/]+)\/read$/);
 if(x&&m==="POST"){const ts=now();await run(stmt(env.DB_DM,"UPDATE direct_participants SET last_read_at=? WHERE conversation_id=? AND user_id=?",ts,x[1],u.id));await run(stmt(env.DB_GROUP,"UPDATE group_members SET last_read_at=? WHERE group_id=? AND user_id=?",ts,x[1],u.id));const directMessages=await all(stmt(env.DB_DM,"SELECT id FROM direct_messages WHERE conversation_id=? AND sender_id<>? AND created_at<=?",x[1],u.id,ts));for(const message of directMessages)await run(stmt(env.DB_DM,"INSERT OR IGNORE INTO direct_read_receipts(message_id,user_id,read_at) VALUES(?,?,?)",message.id,u.id,ts));const groupMessages=await all(stmt(env.DB_GROUP,"SELECT id FROM group_messages WHERE group_id=? AND sender_id<>? AND created_at<=?",x[1],u.id,ts));for(const message of groupMessages)await run(stmt(env.DB_GROUP,"INSERT OR IGNORE INTO group_read_receipts(message_id,user_id,read_at) VALUES(?,?,?)",message.id,u.id,ts));return json({ok:true});}
 if(p==="/groups"&&m==="POST"){const b=await body(request),gid=id(),ts=now();await run(stmt(env.DB_GROUP,"INSERT INTO group_conversations(id,title,created_by,created_at,updated_at) VALUES(?,?,?,?,?)",gid,String(b.name||"グループ").slice(0,40),u.id,ts,ts));await run(stmt(env.DB_GROUP,"INSERT INTO group_members(group_id,user_id,role,joined_at) VALUES(?,?,?,?)",gid,u.id,"owner",ts));for(const member of (b.userIds||[]).map(String).filter(v=>v!==u.id).slice(0,99))await run(stmt(env.DB_GROUP,"INSERT OR IGNORE INTO group_members(group_id,user_id,role,joined_at) VALUES(?,?,?,?)",gid,member,"member",ts));return json({id:gid,name:b.name,group:true},201);}
 if(p==="/communities"&&m==="GET"){const rows=await all(stmt(env.DB_COMMUNITY,"SELECT c.*,m.role_id FROM communities c JOIN community_members m ON m.community_id=c.id WHERE m.user_id=? ORDER BY c.created_at DESC",u.id));return json(rows.map(r=>({id:r.id,name:r.name,desc:r.description,invite:r.invite_code,role:r.role_id||"member"})));}
 if(p==="/communities"&&m==="POST"){const b=await body(request),cid=id(),ts=now(),invite="KURO-"+crypto.randomUUID().slice(0,8).toUpperCase(),rid=id(),chid=id();await run(stmt(env.DB_COMMUNITY,"INSERT INTO communities(id,name,description,owner_id,invite_code,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",cid,String(b.name||"新しいコミュニティ").slice(0,60),String(b.desc||"").slice(0,500),u.id,invite,ts,ts));const memberRoleId=id();await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_roles(id,community_id,name,permissions_json,is_default) VALUES(?,?,?,?,0)",rid,cid,"owner",JSON.stringify({all:true})));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_roles(id,community_id,name,color,permissions_json,is_default) VALUES(?,?,?,?,?,1)",memberRoleId,cid,"member","#777777",JSON.stringify({sendMessages:true,attachFiles:true})));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_members(community_id,user_id,role_id,joined_at) VALUES(?,?,?,?)",cid,u.id,rid,ts));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_channels(id,community_id,name,position,created_at) VALUES(?,?,?,?,?)",chid,cid,"雑談",0,ts));return json({id:cid,name:b.name,desc:b.desc||"",role:"owner",members:1,invite},201);}
 if(p==="/communities/join"&&m==="POST"){const b=await body(request),code=String(b.code||"").trim().toUpperCase(),community=await first(stmt(env.DB_COMMUNITY,"SELECT * FROM communities WHERE invite_code=?",code));if(!community)return bad("招待コードが見つかりません",404);if(await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_bans WHERE community_id=? AND user_id=?",community.id,u.id)))return bad("このコミュニティには参加できません",403);const exists=await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_members WHERE community_id=? AND user_id=?",community.id,u.id));if(exists)return bad("すでに参加しています",409);const role=await first(stmt(env.DB_COMMUNITY,"SELECT id FROM community_roles WHERE community_id=? AND is_default=1",community.id));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_members(community_id,user_id,role_id,joined_at) VALUES(?,?,?,?)",community.id,u.id,role?.id||null,now()));return json({id:community.id,name:community.name,desc:community.description,role:"member",members:1,invite:community.invite_code},201);}
 x=p.match(/^\/communities\/([^/]+)$/);
 if(x&&m==="PATCH"){const b=await body(request),member=await first(stmt(env.DB_COMMUNITY,"SELECT r.name FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));if(!member||!["owner","admin"].includes(member.name))return bad("コミュニティ編集権限がありません",403);await run(stmt(env.DB_COMMUNITY,"UPDATE communities SET name=COALESCE(?,name),description=COALESCE(?,description),updated_at=? WHERE id=?",b.name?String(b.name).slice(0,60):null,b.desc!=null?String(b.desc).slice(0,500):null,now(),x[1]));return json({ok:true});}
 if(x&&m==="DELETE"){const community=await first(stmt(env.DB_COMMUNITY,"SELECT owner_id FROM communities WHERE id=?",x[1]));if(!community)return bad("コミュニティが見つかりません",404);if(community.owner_id!==u.id)return bad("削除できるのはオーナーだけです",403);const channels=await all(stmt(env.DB_COMMUNITY,"SELECT id FROM community_channels WHERE community_id=?",x[1]));for(const channel of channels)await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_messages WHERE channel_id=?",channel.id));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_channels WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_members WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_roles WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_invites WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_bans WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM communities WHERE id=?",x[1]));return json({ok:true});}
 x=p.match(/^\/communities\/([^/]+)\/leave$/);
 if(x&&m==="POST"){const member=await first(stmt(env.DB_COMMUNITY,"SELECT r.name AS role FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));if(!member)return bad("参加していません",404);if(member.role==="owner"){const next=await first(stmt(env.DB_COMMUNITY,"SELECT user_id FROM community_members WHERE community_id=? AND user_id<>? ORDER BY joined_at LIMIT 1",x[1],u.id));if(next){const ownerRole=await first(stmt(env.DB_COMMUNITY,"SELECT id FROM community_roles WHERE community_id=? AND name='owner'",x[1]));await run(stmt(env.DB_COMMUNITY,"UPDATE community_members SET role_id=? WHERE community_id=? AND user_id=?",ownerRole?.id||null,x[1],next.user_id));await run(stmt(env.DB_COMMUNITY,"UPDATE communities SET owner_id=? WHERE id=?",next.user_id,x[1]));}else{await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_channels WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_roles WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_members WHERE community_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM communities WHERE id=?",x[1]));return json({ok:true});}}await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_members WHERE community_id=? AND user_id=?",x[1],u.id));return json({ok:true});}
 x=p.match(/^\/communities\/([^/]+)\/invite$/);
 if(x&&m==="POST"){const member=await first(stmt(env.DB_COMMUNITY,"SELECT r.name FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));if(!member||!["owner","admin"].includes(member.name))return bad("招待コードの管理権限がありません",403);const code="KURO-"+crypto.randomUUID().slice(0,8).toUpperCase();await run(stmt(env.DB_COMMUNITY,"UPDATE communities SET invite_code=?,updated_at=? WHERE id=?",code,now(),x[1]));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_invites(code,community_id,created_by,created_at) VALUES(?,?,?,?)",code,x[1],u.id,now()));return json({invite:code});}
 x=p.match(/^\/communities\/([^/]+)\/members\/([^/]+)$/);
 if(x&&m==="PUT"){const b=await body(request),actor=await first(stmt(env.DB_COMMUNITY,"SELECT r.name FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));if(!actor||actor.name!=="owner")return bad("ロールを変更できるのはオーナーだけです",403);const role=await first(stmt(env.DB_COMMUNITY,"SELECT id FROM community_roles WHERE community_id=? AND name=?",x[1],String(b.role||"member")));if(!role)return bad("ロールが見つかりません",404);await run(stmt(env.DB_COMMUNITY,"UPDATE community_members SET role_id=? WHERE community_id=? AND user_id=?",role.id,x[1],x[2]));return json({ok:true});}
 if(x&&m==="DELETE"){const actor=await first(stmt(env.DB_COMMUNITY,"SELECT r.name FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id)),target=await first(stmt(env.DB_COMMUNITY,"SELECT r.name FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],x[2]));if(!actor||!target||x[2]===u.id||!["owner","admin","moderator"].includes(actor.name))return bad("メンバーを退出させる権限がありません",403);if(actor.name!=="owner"&&target.name!=="member")return bad("同等以上のロールは退出させられません",403);await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_members WHERE community_id=? AND user_id=?",x[1],x[2]));if(url.searchParams.get("ban")==="1")await run(stmt(env.DB_COMMUNITY,"INSERT OR REPLACE INTO community_bans(community_id,user_id,actor_id,created_at) VALUES(?,?,?,?)",x[1],x[2],u.id,now()));return json({ok:true});}
 x=p.match(/^\/communities\/([^/]+)\/bans$/);
 if(x&&m==="GET"){
  const actor=await first(stmt(env.DB_COMMUNITY,"SELECT r.name FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));
  if(!actor||!["owner","admin","moderator"].includes(actor.name))return bad("BAN一覧を表示する権限がありません",403);
  const rows=await all(stmt(env.DB_COMMUNITY,"SELECT user_id FROM community_bans WHERE community_id=? ORDER BY created_at DESC",x[1]));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.user_id));
  return json(rows.map(row=>{const profileRow=profiles.get(String(row.user_id)),person=profileRow?profileFromRow(profileRow):null;return{id:row.user_id,name:person?.name||(row.user_id===u.id?u.name:"ユーザー"),handle:person?.handle||"",avatar:person?.avatar||"",bio:person?.bio||""};}));
 }
 x=p.match(/^\/communities\/([^/]+)\/bans\/([^/]+)$/);
 if(x&&m==="DELETE"){const actor=await first(stmt(env.DB_COMMUNITY,"SELECT r.name FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));if(!actor||!["owner","admin","moderator"].includes(actor.name))return bad("BAN解除権限がありません",403);await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_bans WHERE community_id=? AND user_id=?",x[1],x[2]));return json({ok:true});}
 x=p.match(/^\/communities\/([^/]+)\/channels$/);
 if(x&&m==="GET"){const member=await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_members WHERE community_id=? AND user_id=?",x[1],u.id));if(!member)return bad("コミュニティに参加していません",403);const rows=await all(stmt(env.DB_COMMUNITY,"SELECT * FROM community_channels WHERE community_id=? ORDER BY position",x[1]));return json(rows.map(r=>({id:r.id,name:r.name,topic:r.topic,unread:0})));}
 if(x&&m==="POST"){const b=await body(request),member=await first(stmt(env.DB_COMMUNITY,"SELECT m.role_id,r.permissions_json FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));if(!member)return bad("権限がありません",403);const perms=JSON.parse(member.permissions_json||"{}");if(!perms.all&&!perms.manageChannels)return bad("チャンネル作成権限がありません",403);const chid=id(),ts=now();await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_channels(id,community_id,name,position,created_at) VALUES(?,?,?,?,?)",chid,x[1],String(b.name||"新しいチャンネル").slice(0,50),Date.now(),ts));return json({id:chid,name:b.name,topic:""},201);}
 x=p.match(/^\/communities\/([^/]+)\/members$/);
 if(x&&m==="GET"){
  const rows=await all(stmt(env.DB_COMMUNITY,"SELECT m.user_id,r.name AS role FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=?",x[1]));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.user_id));
  return json(rows.map(row=>{const person=profiles.get(String(row.user_id));const data=person?profileFromRow(person):null;return{id:row.user_id,name:data?.name||(row.user_id===u.id?u.name:"ユーザー"),handle:data?.handle||"",avatar:data?.avatar||"",bio:data?.bio||"",role:row.role||"member",online:row.user_id===u.id};}));
 }
 x=p.match(/^\/communities\/([^/]+)\/messages$/);
 if(x&&m==="GET"){
  const member=await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_members WHERE community_id=? AND user_id=?",x[1],u.id));
  if(!member)return bad("権限がありません",403);
  const rows=await all(stmt(env.DB_COMMUNITY,"SELECT * FROM community_messages WHERE channel_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200",url.searchParams.get("channel")||""));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.author_id));
  return json(rows.map(row=>{const profileRow=profiles.get(String(row.author_id)),person=profileRow?profileFromRow(profileRow):null;return{id:row.id,uid:row.author_id,name:person?.name||(row.author_id===u.id?u.name:"ユーザー"),handle:person?.handle||"",avatar:person?.avatar||"",bio:person?.bio||"",text:row.body,ts:row.created_at,mine:row.author_id===u.id};}));
 }
 x=p.match(/^\/channels\/([^/]+)\/messages$/);
 if(x&&m==="GET"){
  const channelId=x[1],member=await first(stmt(env.DB_COMMUNITY,"SELECT cm.community_id,cr.permissions_json FROM community_channels cc JOIN community_members cm ON cm.community_id=cc.community_id LEFT JOIN community_roles cr ON cr.id=cm.role_id WHERE cc.id=? AND cm.user_id=?",channelId,u.id));
  if(!member)return bad("チャンネルに参加していません",403);
  const rows=await all(stmt(env.DB_COMMUNITY,"SELECT * FROM community_messages WHERE channel_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200",channelId));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.author_id));
  return json(rows.map(row=>{const profileRow=profiles.get(String(row.author_id)),person=profileRow?profileFromRow(profileRow):null;return{id:row.id,uid:row.author_id,name:person?.name||(row.author_id===u.id?u.name:"ユーザー"),handle:person?.handle||"",avatar:person?.avatar||"",bio:person?.bio||"",text:row.body,img:JSON.parse(row.media_json||"[]")[0]||"",ts:row.created_at,mine:row.author_id===u.id,replyTo:row.reply_to||null};}));
 }
 if(x&&m==="POST"){const channelId=x[1],member=await first(stmt(env.DB_COMMUNITY,"SELECT cm.community_id,cr.permissions_json FROM community_channels cc JOIN community_members cm ON cm.community_id=cc.community_id LEFT JOIN community_roles cr ON cr.id=cm.role_id WHERE cc.id=? AND cm.user_id=?",channelId,u.id));if(!member)return bad("チャンネルに参加していません",403);const perms=JSON.parse(member.permissions_json||"{}");if(perms.sendMessages===false)return bad("送信権限がありません",403);const b=await body(request),mid=id(),ts=now();await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_messages(id,channel_id,author_id,body,media_json,reply_to,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",mid,channelId,u.id,String(b.text||"").slice(0,5000),JSON.stringify(b.img?[b.img]:[]),b.replyTo||null,"{}",ts));const recipients=await all(stmt(env.DB_COMMUNITY,"SELECT m.user_id FROM community_members m JOIN community_channels c ON c.community_id=m.community_id WHERE c.id=? AND m.user_id<>?",channelId,u.id));for(const recipient of recipients)await broadcast(env,recipient.user_id,{type:"community_message",channelId,message:{id:mid,text:b.text||"",img:b.img||"",profileShare:b.profileShare||null,ts,senderId:u.id}});return json({id:mid,uid:u.id,name:u.name,handle:u.handle,text:b.text||"",img:b.img||"",ts,mine:true},201);}
 x=p.match(/^\/channels\/([^/]+)$/);
 if(x&&m==="PATCH"){const b=await body(request),member=await first(stmt(env.DB_COMMUNITY,"SELECT r.permissions_json FROM community_channels c JOIN community_members m ON m.community_id=c.community_id LEFT JOIN community_roles r ON r.id=m.role_id WHERE c.id=? AND m.user_id=?",x[1],u.id));if(!member)return bad("チャンネルに参加していません",403);const perms=JSON.parse(member.permissions_json||"{}");if(!perms.all&&!perms.manageChannels)return bad("チャンネル編集権限がありません",403);await run(stmt(env.DB_COMMUNITY,"UPDATE community_channels SET name=COALESCE(?,name),topic=COALESCE(?,topic) WHERE id=?",b.name?String(b.name).slice(0,50):null,b.topic!=null?String(b.topic).slice(0,200):null,x[1]));return json({ok:true});}
 if(x&&m==="DELETE"){const member=await first(stmt(env.DB_COMMUNITY,"SELECT c.community_id,r.permissions_json FROM community_channels c JOIN community_members m ON m.community_id=c.community_id LEFT JOIN community_roles r ON r.id=m.role_id WHERE c.id=? AND m.user_id=?",x[1],u.id));if(!member)return bad("チャンネルに参加していません",403);const perms=JSON.parse(member.permissions_json||"{}");if(!perms.all&&!perms.manageChannels)return bad("チャンネル削除権限がありません",403);const count=await first(stmt(env.DB_COMMUNITY,"SELECT COUNT(*) AS n FROM community_channels WHERE community_id=?",member.community_id));if(count.n<=1)return bad("最後のチャンネルは削除できません",409);await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_messages WHERE channel_id=?",x[1]));await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_channels WHERE id=?",x[1]));return json({ok:true});}
 x=p.match(/^\/channels\/([^/]+)\/messages\/([^/]+)$/);
 if(x&&m==="PATCH"){const b=await body(request),message=await first(stmt(env.DB_COMMUNITY,"SELECT * FROM community_messages WHERE id=? AND channel_id=?",x[2],x[1]));if(!message)return bad("メッセージが見つかりません",404);const member=await first(stmt(env.DB_COMMUNITY,"SELECT r.permissions_json FROM community_channels c JOIN community_members m ON m.community_id=c.community_id LEFT JOIN community_roles r ON r.id=m.role_id WHERE c.id=? AND m.user_id=?",x[1],u.id));const perms=JSON.parse(member?.permissions_json||"{}");if(message.author_id!==u.id&&!perms.all&&!perms.moderateMessages)return bad("編集権限がありません",403);await run(stmt(env.DB_COMMUNITY,"UPDATE community_messages SET body=?,edited_at=? WHERE id=?",String(b.text||"").slice(0,5000),now(),x[2]));return json({ok:true});}
 if(x&&m==="DELETE"){const message=await first(stmt(env.DB_COMMUNITY,"SELECT * FROM community_messages WHERE id=? AND channel_id=?",x[2],x[1]));if(!message)return bad("メッセージが見つかりません",404);const member=await first(stmt(env.DB_COMMUNITY,"SELECT r.permissions_json FROM community_channels c JOIN community_members m ON m.community_id=c.community_id LEFT JOIN community_roles r ON r.id=m.role_id WHERE c.id=? AND m.user_id=?",x[1],u.id));const perms=JSON.parse(member?.permissions_json||"{}");if(message.author_id!==u.id&&!perms.all&&!perms.moderateMessages)return bad("削除権限がありません",403);await run(stmt(env.DB_COMMUNITY,"DELETE FROM community_messages WHERE id=?",x[2]));return json({ok:true});}
 x=p.match(/^\/channels\/([^/]+)\/messages\/([^/]+)\/reactions$/);
 if(x&&m==="PUT"){const b=await body(request);await run(stmt(env.DB_LIKES,"INSERT INTO community_message_reactions(message_id,user_id,reaction,created_at) VALUES(?,?,?,?) ON CONFLICT(message_id,user_id) DO UPDATE SET reaction=excluded.reaction,created_at=excluded.created_at",x[2],u.id,String(b.emoji||"❤️"),now()));return json({ok:true});}
 x=p.match(/^\/communities\/([^/]+)\/search$/);
 if(x&&m==="GET"){
  const member=await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_members WHERE community_id=? AND user_id=?",x[1],u.id));
  if(!member)return bad("コミュニティに参加していません",403);
  const q="%"+String(url.searchParams.get("q")||"").slice(0,100)+"%";
  const rows=await all(stmt(env.DB_COMMUNITY,"SELECT m.*,c.name AS channel_name FROM community_messages m JOIN community_channels c ON c.id=m.channel_id WHERE c.community_id=? AND m.body LIKE ? AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 50",x[1],q));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.author_id));
  return json(rows.map(row=>{const profileRow=profiles.get(String(row.author_id)),person=profileRow?profileFromRow(profileRow):null;return{id:row.id,chid:row.channel_id,channel:row.channel_name,name:person?.name||(row.author_id===u.id?u.name:"ユーザー"),handle:person?.handle||"",avatar:person?.avatar||"",bio:person?.bio||"",text:row.body,ts:row.created_at};}));
 }
 if(p==="/notifications"&&m==="GET"){
  const rows=await all(stmt(env.DB_SOCIAL,"SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100",u.id));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.actor_id));
  const sns=rows.map(row=>{const extra=JSON.parse(row.payload||"{}"),profileRow=profiles.get(String(row.actor_id)),actor=profileRow?profileFromRow(profileRow):null;const text=row.kind==="follow"?((actor?.name||"ユーザー")+"さんがあなたをフォローしました"):row.body;return{...extra,id:row.id,text,actorId:row.actor_id,actorName:actor?.name||"",actorHandle:actor?.handle||"",actorAvatar:actor?.avatar||"",actorBio:actor?.bio||"",ts:row.created_at,read:!!row.read_at,kind:row.kind,source:"KURO SNS"};});
  const lab=[];
  try{
   const messageQuery=new URLSearchParams({select:"id,title,body,href,audience,recipient_id,created_at,service_scope,portal_announcement_id",published:"eq.true",or:"(audience.eq.all,recipient_id.eq."+u.id+")",order:"created_at.desc",limit:"200"});
   const messages=await supabaseRest(env,u._accessToken,"admin_messages?"+messageQuery.toString());
   const messageRows=Array.isArray(messages)?messages:[];
   const messageIds=messageRows.map(row=>String(row.id||"")).filter(Boolean);
   let readIds=new Set();
   if(messageIds.length){
    const readQuery=new URLSearchParams({select:"message_id",user_id:"eq."+u.id,message_id:"in.("+messageIds.join(",")+")"});
    const reads=await supabaseRest(env,u._accessToken,"admin_message_reads?"+readQuery.toString());
    readIds=new Set((Array.isArray(reads)?reads:[]).map(row=>String(row.message_id)));
   }
   messageRows.forEach(row=>lab.push({id:"lab-admin:"+row.id,text:String(row.title||"KURO LABからのお知らせ"),body:String(row.body||""),href:row.href||"",ts:row.created_at,read:readIds.has(String(row.id)),kind:"lab_admin",source:"KURO LAB",serviceScope:row.service_scope||"all"}));
   const mirrored=new Set(messageRows.map(row=>String(row.portal_announcement_id||"")).filter(Boolean));
   const announcementQuery=new URLSearchParams({select:"id,title,body,href,created_at",published:"eq.true",order:"created_at.desc",limit:"100"});
   const announcements=await supabaseRest(env,u._accessToken,"portal_announcements?"+announcementQuery.toString());
   for(const row of Array.isArray(announcements)?announcements:[]){
    if(!row.id||mirrored.has(String(row.id)))continue;
    lab.push({id:"lab-announcement:"+row.id,text:String(row.title||"KURO LABのお知らせ"),body:String(row.body||""),href:row.href||"",ts:row.created_at,read:false,kind:"lab_announcement",source:"KURO LAB"});
   }
   try{
    const economyResponse=await fetch("https://kurolab.cc.cd/api/kuro-economy/notifications?limit=100",{headers:{authorization:"Bearer "+u._accessToken}});
    if(!economyResponse.ok)throw new Error("KURO LAB economy notifications returned "+economyResponse.status);
    const economyPayload=await parse(economyResponse);
    for(const row of Array.isArray(economyPayload.notifications)?economyPayload.notifications:[]){
     const details=row.notification_details&&typeof row.notification_details==="object"?row.notification_details:{};
     if(row.type==="coin_reward"){
      const amount=Number(details.amount||0);
      const title=details.adminAdjustment?"管理者によるポイント補正 "+(amount>0?"+":"")+amount+" P":"ポイントを獲得しました！ +"+amount+" P";
      const bodyText=(details.description||"報酬を獲得しました。")+(details.balanceAfter!=null?"\n補正後の残高: "+details.balanceAfter+" P":"");
      lab.push({id:"lab-economy:"+row.id,text:title,body:bodyText,href:"https://kurolab.cc.cd/games/store/",ts:row.created_at,read:!!row.read_at,kind:"lab_economy",source:"KURO LAB"});
     }else if(row.type==="level_up"){
      const fromLevel=Math.max(1,Math.floor(Number(details.fromLevel)||1));
      const toLevel=Math.max(fromLevel+1,Math.floor(Number(details.toLevel)||(fromLevel+1)));
      lab.push({id:"lab-economy:"+row.id,text:"🎉 レベルアップ！",body:"おめでとうございます！レベルが Lv."+fromLevel.toLocaleString("ja-JP")+" から Lv."+toLevel.toLocaleString("ja-JP")+" に上がりました。",href:"https://kurolab.cc.cd/games/",ts:row.created_at,read:!!row.read_at,kind:"lab_economy",source:"KURO LAB"});
     }
    }
   }catch(error){console.warn("[KURO SNS] KURO LAB economy notifications unavailable:",String(error?.message||error).slice(0,180));}
  }catch(error){console.warn("[KURO SNS] KURO LAB notification bridge unavailable:",String(error?.message||error).slice(0,180));}
  return json([...sns,...lab].sort((a,b)=>new Date(b.ts||0)-new Date(a.ts||0)).slice(0,150));
 }
 if(p==="/notifications/read"&&m==="POST"){
  const b=await body(request),ids=Array.isArray(b.ids)?Array.from(new Set(b.ids.map(value=>String(value||"")).filter(Boolean))):[];
  if(!ids.length){await run(stmt(env.DB_SOCIAL,"UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",now(),u.id));await kuroSignedBridgePost(env,KURO_LAB_NOTIFICATION_URL,{action:"read_all",user_id:u.id});return json({ok:true});}
  const isUuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const snsIds=ids.filter(value=>!value.startsWith("lab-admin:")&&!value.startsWith("lab-announcement:")&&!value.startsWith("lab-economy:"));
  for(let offset=0;offset<snsIds.length;offset+=90){
   const batch=snsIds.slice(offset,offset+90);
   await run(stmt(env.DB_SOCIAL,"UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL AND id IN ("+batch.map(() => "?").join(",")+")",now(),u.id,...batch));
  }
  const adminIds=ids.filter(value=>value.startsWith("lab-admin:")).map(value=>value.slice("lab-admin:".length)).filter(isUuid);
  if(adminIds.length){
   const timestamp=new Date(now()).toISOString();
   await supabaseRest(env,u._accessToken,"admin_message_reads",{method:"POST",prefer:"resolution=merge-duplicates,return=minimal",body:adminIds.map(messageId=>({message_id:messageId,user_id:u.id,read_at:timestamp}))});
  }
  const economyIds=ids.filter(value=>value.startsWith("lab-economy:")).map(value=>value.slice("lab-economy:".length)).filter(isUuid);
  if(economyIds.length){
   const economyResponse=await fetch("https://kurolab.cc.cd/api/kuro-economy/notifications",{method:"POST",headers:{authorization:"Bearer "+u._accessToken,"content-type":"application/json"},body:JSON.stringify({action:"mark_read_many",ids:economyIds})});
   if(!economyResponse.ok)throw new Error("KURO LAB economy notification read failed: "+economyResponse.status);
  }
  return json({ok:true,updated:snsIds.length+adminIds.length+economyIds.length});
 }
 x=p.match(/^\/users\/([^/]+)$/);
 if(x&&m==="GET"){const target=await resolveUserId(env,x[1],u._accessToken);if(!target)return bad("ユーザーが見つかりません",404);if(await blocked(env,u.id,target))return bad("ブロック中のユーザーです",403);const row=await getSupabaseProfile(env,u._accessToken,target);if(!row)return bad("ユーザーが見つかりません",404);const person=profileFromRow(row);const counts=await first(stmt(env.DB_SOCIAL,"SELECT (SELECT COUNT(*) FROM follows WHERE followed_id=?) AS followers,(SELECT COUNT(*) FROM follows WHERE follower_id=?) AS following",target,target));const postCount=await first(stmt(env.DB_POSTS,"SELECT COUNT(*) AS posts FROM posts WHERE author_id=?",target));const relation=!!await first(stmt(env.DB_SOCIAL,"SELECT 1 FROM follows WHERE follower_id=? AND followed_id=?",u.id,target));return json({...person,followers:counts?.followers||0,following:counts?.following||0,posts:postCount?.posts||0,isMe:target===u.id,isFollowing:relation});}
 x=p.match(/^\/users\/([^/]+)\/follow$/);
 if(x&&(m==="PUT"||m==="DELETE")){const target=await resolveUserId(env,x[1],u._accessToken);if(!target)return bad("ユーザーが見つかりません",404);if(target===u.id)return bad("自分自身はフォローできません");if(await blocked(env,u.id,target))return bad("ブロック関係があるため操作できません",403);if(m==="PUT"){const inserted=await run(stmt(env.DB_SOCIAL,"INSERT OR IGNORE INTO follows(follower_id,followed_id,created_at) VALUES(?,?,?)",u.id,target,now()));if(Number(inserted?.meta?.changes||0)>0){const followsBack=!!await first(stmt(env.DB_SOCIAL,"SELECT 1 FROM follows WHERE follower_id=? AND followed_id=? LIMIT 1",target,u.id));await notify(env,target,u.id,followsBack?"follow_back":"follow",followsBack?"フォロー返しがありました":"新しいフォローがあります");}}else await run(stmt(env.DB_SOCIAL,"DELETE FROM follows WHERE follower_id=? AND followed_id=?",u.id,target));return json({ok:true});}
 if(p==="/users"&&m==="GET"){
  const rawQuery=String(url.searchParams.get("q")||"").trim().slice(0,80);
  const safeQuery=rawQuery.replace(/[^\p{L}\p{N}_ -]/gu," ").replace(/\s+/g," ").trim();
  const params=new URLSearchParams({select:PROFILE_COLUMNS,order:"updated_at.desc",limit:"50"});
  if(safeQuery)params.set("or","(username.ilike.*"+safeQuery+"*,display_name.ilike.*"+safeQuery+"*)");
  const people=await supabaseRest(env,u._accessToken,"profiles?"+params.toString());
  const visible=[];
  for(const row of Array.isArray(people)?people:[]){
   if(String(row.id)===u.id||await blocked(env,u.id,String(row.id)))continue;
   const relation=!!await first(stmt(env.DB_SOCIAL,"SELECT 1 FROM follows WHERE follower_id=? AND followed_id=?",u.id,String(row.id)));
   visible.push({...profileFromRow(row),isFollowing:relation});
  }
  return json(visible);
 }
 if(p==="/trends"&&m==="GET"){const rows=await all(stmt(env.DB_POSTS,"SELECT body,created_at FROM posts WHERE parent_id IS NULL ORDER BY created_at DESC LIMIT 1000"));const counts=new Map();for(const row of rows){for(const tag of row.body.matchAll(/#([^\s#@]+)/g)){const key=tag[1].toLowerCase();counts.set(key,(counts.get(key)||0)+1);}}return json([...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([tag,count])=>({tag:"#"+tag,count})));}
 if(p==="/blocked-users"&&m==="GET"){
  const rows=await all(stmt(env.DB_SOCIAL,"SELECT blocked_id FROM blocks WHERE blocker_id=? ORDER BY created_at DESC",u.id));
  const profiles=await getSupabaseProfiles(env,u._accessToken,rows.map(row=>row.blocked_id));
  return json(rows.map(row=>{const person=profiles.get(String(row.blocked_id));const data=person?profileFromRow(person):null;return{id:row.blocked_id,name:data?.name||"ユーザー",handle:data?.handle||"",avatar:data?.avatar||"",bio:data?.bio||""};}));
 }
 if(p==="/reports"&&m==="GET"){const rows=await all(stmt(env.DB_SOCIAL,"SELECT * FROM reports WHERE reporter_id=? ORDER BY created_at DESC LIMIT 100",u.id));return json(rows);}
 x=p.match(/^\/users\/([^/]+)\/block$/);
 if(x&&(m==="PUT"||m==="DELETE")){if(m==="PUT")await run(stmt(env.DB_SOCIAL,"INSERT OR IGNORE INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)",u.id,x[1],now()));else await run(stmt(env.DB_SOCIAL,"DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?",u.id,x[1]));return json({ok:true});}
 if(p==="/reports"&&m==="POST"){const b=await body(request);await run(stmt(env.DB_SOCIAL,"INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES(?,?,?,?,?,?)",id(),u.id,String(b.type||"post"),String(b.id||""),String(b.reason||"その他").slice(0,500),now()));return json({ok:true},201);}
 if(p==="/uploads"&&m==="POST"){if(!env.CLOUDINARY_CLOUD_NAME||!env.CLOUDINARY_UPLOAD_PRESET)return bad("Cloudinary設定が未完了です",503);const form=new FormData();form.append("file",new Blob([await request.arrayBuffer()],{type:request.headers.get("content-type")||"application/octet-stream"}));form.append("upload_preset",env.CLOUDINARY_UPLOAD_PRESET);const r=await fetch("https://api.cloudinary.com/v1_1/"+env.CLOUDINARY_CLOUD_NAME+"/auto/upload",{method:"POST",body:form});const data=await parse(r);if(!r.ok)return bad("Cloudinaryへのアップロードに失敗しました",502);return json({url:data.secure_url});}
 return bad("未対応のAPIルートです: "+m+" "+p,404);
}
export default {async fetch(request,env){
 const url=new URL(request.url);
 try{
  if(request.method==="OPTIONS")return corsPreflight(request,env);
  if(url.pathname==="/api/supabase-proxy"||url.pathname.startsWith("/api/supabase-proxy/"))return cors(await handleSupabaseProxy(request,env),request,env);
  if(url.pathname==="/api/auth-gate"){
   const trustedClientIp=await verifyGatewayClientIpAttestation(request,env);
   return cors(await handleAuthGate(request,env,trustedClientIp),request,env);
  }
  if(url.pathname==="/api/health")return cors(json({app:"kuro-sns",status:"ok",backend:"cloudflare-d1",auth:"supabase"}),request,env);
   if(url.pathname==="/api/notifications/read-sync")return cors(await handleKuroLabReadSync(request,env),request,env);
  const user=await auth(request,env);
  const realtime=url.pathname.match(/^\/api\/realtime\/(user|dm|group|channel):([A-Za-z0-9_-]+)$/);
  if(realtime){
   if(!env.REALTIME)return bad("Durable Objectsのバインディングが未設定です",503);
   const [,kind,roomId]=realtime;
   let allowed=false;
   if(kind==="user")allowed=roomId===user.id;
   if(kind==="dm")allowed=!!await first(stmt(env.DB_DM,"SELECT 1 FROM direct_participants WHERE conversation_id=? AND user_id=?",roomId,user.id));
   if(kind==="group")allowed=!!await first(stmt(env.DB_GROUP,"SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND left_at IS NULL",roomId,user.id));
   if(kind==="channel")allowed=!!await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_channels c JOIN community_members m ON m.community_id=c.community_id WHERE c.id=? AND m.user_id=?",roomId,user.id));
   if(!allowed)return bad("リアルタイムルームに参加していません",403);
   const roomName=kind==="user"?"user:"+roomId:kind+":"+roomId;
   const stub=env.REALTIME.get(env.REALTIME.idFromName(roomName));
   const target=new URL(request.url);target.pathname="/ws";target.searchParams.set("userId",user.id);
   return await stub.fetch(new Request(target.toString(),request));
  }
  return cors(await route(request,env,user),request,env);
 }catch(e){
  console.error("[kuro-sns-worker] request failed",{path:url.pathname,method:request.method,error:String(e?.message||e)});
  try{return cors(json({error:e.message||"Internal Server Error"},e.status||500),request,env);}
  catch(corsError){console.error("[kuro-sns-worker] error response failed",String(corsError?.message||corsError));return json({error:"Internal Server Error"},500);}
 }
}};
export class RealtimeHub {
 constructor(state,env){this.state=state;this.env=env;this.sessions=new Map();}
 async fetch(request){
  const path=new URL(request.url).pathname;
  if(request.method==="POST"&&path==="/issue"){
   const input=await request.json().catch(()=>null);
   const identityHash=String(input?.identityHash||""),authAction=String(input?.authAction||""),token=String(input?.token||"");
   if(!/^[a-f0-9]{64}$/.test(identityHash)||!["login","register"].includes(authAction)||!/^[a-f0-9]{64}$/.test(token))return json({success:false,error:"invalid_auth_gate_request"},400);
   const tokenHash=await sha256Hex("kuro-auth-token:"+token),now=Date.now(),expiresAt=now+120000;
   const result=await this.state.storage.transaction(async tx=>{
    const current=await tx.get("auth:attempts");
    const active=!!(current&&Number.isFinite(current.windowStartedAt)&&now-current.windowStartedAt<600000);
    const attempts=active?Number(current.attempts||0)+1:1;
    const windowStartedAt=active?current.windowStartedAt:now;
    await tx.put("auth:attempts",{windowStartedAt,attempts});
    const existing=await tx.list({prefix:"auth:token:"});
    for(const [key,value] of existing)if(!value||Number(value.expiresAt)<=now)await tx.delete(key);
    if(attempts>8)return {limited:true};
    await tx.put("auth:token:"+tokenHash,{identityHash,authAction,expiresAt});
    return {limited:false};
   });
   if(result.limited)return json({success:false,error:"rate_limited",message:"試行回数が多すぎます。10分ほど待ってから再度お試しください。"},429);
   return json({success:true,token,expiresAt});
  }
  if(request.method==="POST"&&path==="/consume"){
   const input=await request.json().catch(()=>null);
   const identityHash=String(input?.identityHash||""),authAction=String(input?.authAction||""),token=String(input?.token||"").toLowerCase();
   if(!/^[a-f0-9]{64}$/.test(identityHash)||!["login","register"].includes(authAction)||!/^[a-f0-9]{64}$/.test(token))return json({success:false,error:"auth_gate_token_invalid"},403);
   const tokenHash=await sha256Hex("kuro-auth-token:"+token),now=Date.now();
   const consumed=await this.state.storage.transaction(async tx=>{
    const key="auth:token:"+tokenHash,record=await tx.get(key);
    if(!record||record.authAction!==authAction||record.identityHash!==identityHash||Number(record.expiresAt)<=now)return false;
    await tx.delete(key);
    return true;
   });
   return consumed?json({success:true,source:"durable-object"}):json({success:false,error:"auth_gate_token_invalid",message:"認証の有効期限が切れたか、確認情報が無効です。もう一度お試しください。"},403);
  }
  if(request.method==="POST"&&path==="/publish"){const event=await request.json();const packet=JSON.stringify({...event,at:Date.now()});for(const socket of this.sessions.keys())if(socket.readyState===1)try{socket.send(packet)}catch{}return json({ok:true});}
  if(request.headers.get("Upgrade")!=="websocket")return new Response("WebSocket required",{status:426});
  const requestedProtocols=String(request.headers.get("Sec-WebSocket-Protocol")||"").split(",").map(value=>value.trim()).filter(Boolean);
  if(!requestedProtocols.includes("kuro-sns"))return new Response("KURO SNS WebSocket subprotocol required",{status:400});
  const pair=new WebSocketPair(),client=pair[0],server=pair[1];
  // The current Workers WebSocket.accept() accepts AcceptOptions, not a protocol string.
  // Negotiate the application subprotocol on the 101 response instead.
  server.accept();
  const userId=new URL(request.url).searchParams.get("userId")||"anonymous";
  this.sessions.set(server,{userId});server.addEventListener("message",event=>{let data;try{data=JSON.parse(event.data)}catch{return;}if(data.type==="ping")server.send(JSON.stringify({type:"pong",at:Date.now()}));if(data.type==="typing"||data.type==="presence"){const packet=JSON.stringify({...data,userId,at:Date.now()});for(const [socket,meta] of this.sessions)if(socket!==server&&socket.readyState===1)try{socket.send(packet)}catch{}}});
  const cleanup=()=>this.sessions.delete(server);server.addEventListener("close",cleanup);server.addEventListener("error",cleanup);
  return new Response(null,{status:101,webSocket:client,headers:{"Sec-WebSocket-Protocol":"kuro-sns"}});
 }
}
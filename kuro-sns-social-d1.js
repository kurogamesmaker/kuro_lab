import { mirrorKuroSnsNotification } from "./kuro-sns-notifications-d1.js";
const SUPABASE_URL="https://cprvpphlfpmiegjiutjn.supabase.co";
const SUPABASE_KEY="sb_publishable_BYPUfB0lrh26jV8_6ZQnpQ_wfAKOVyn";
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const USERNAME_RE=/^[A-Za-z0-9_]{3,24}$/;
const ORIGINS=new Set(["https://kurolab.cc.cd","https://www.kurolab.cc.cd","https://admin.kurolab.cc.cd"]);
const NOTIFICATION_MIRRORS=["KURO_BACKEND_DB","KURO_ADMIN_DB","KURO_STORE_DB"];
class SocialError extends Error{constructor(status,message,code){super(message);this.status=status;this.code=code||"SOCIAL_ERROR";}}
function json(body,status=200,origin=null){const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin"};if(origin&&ORIGINS.has(origin)){headers["Access-Control-Allow-Origin"]=origin;headers["Access-Control-Allow-Headers"]="authorization, apikey, content-type, x-client-info";headers["Access-Control-Allow-Methods"]="GET, POST, OPTIONS";}return new Response(JSON.stringify(body),{status,headers});}
function decodeJwt(token){try{const part=String(token||"").split(".")[1],b=part.replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(atob(b+"=".repeat((4-b.length%4)%4)));}catch(_){return null;}}
async function authenticate(request){
 const token=(request.headers.get("Authorization")||"").match(/^Bearer\s+(.+)$/i)?.[1]?.trim()||"";
 if(!token||token.length>8192||token.split(".").length!==3)throw new SocialError(401,"ログイン状態を確認できません。再ログインしてください。","AUTH_REQUIRED");
 let user;
 try{const response=await fetch(SUPABASE_URL+"/auth/v1/user",{headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(8000)});if(!response.ok)throw new SocialError(401,"ログイン状態を確認できません。再ログインしてください。","AUTH_INVALID");user=await response.json();}
 catch(error){if(error instanceof SocialError)throw error;throw new SocialError(503,"認証サービスに接続できません。","AUTH_UNAVAILABLE");}
 const claims=decodeJwt(token)||{};
 if(!user||!UUID_RE.test(String(user.id||""))||user.is_anonymous===true||String(claims.sub||"")!==String(user.id||"")||claims.is_anonymous===true)throw new SocialError(401,"KUROアカウントでログインしてください。","AUTH_INVALID");
 return user;
}
function getDb(env,name){const value=env?.[name];if(!value||typeof value.prepare!=="function")throw new SocialError(503,"Cloudflare D1に接続できません。","D1_UNAVAILABLE");return value;}
function profileDbs(env){return ["KURO_SNS_DB","KURO_BACKEND_DB","KURO_ADMIN_DB","KURO_GAME_DATA_DB","KURO_GAME_ONLINE_DB","KURO_STORE_DB"].map(name=>getDb(env,name));}
async function ensureActive(db,userId){const row=await db.prepare("SELECT id FROM account_suspensions WHERE user_id=? AND revoked_at IS NULL AND datetime(starts_at)<=datetime('now') AND datetime(ends_at)>datetime('now') LIMIT 1").bind(userId).first();if(row)throw new SocialError(403,"このアカウントは一時停止中のため、SNSの操作を利用できません。","ACCOUNT_SUSPENDED");}
function safeAvatar(value,userId,current){
 if(value===current)return current;if(value===null||value==="")return null;if(typeof value!=="string"||value.length>2048)return undefined;
 try{const url=new URL(value,"https://kurolab.cc.cd");if(url.protocol!=="https:"||!["kurolab.cc.cd","www.kurolab.cc.cd","cprvpphlfpmiegjiutjn.supabase.co"].includes(url.hostname))return undefined;let path=url.pathname+url.search;try{path=decodeURIComponent(path);}catch(_){}return path.includes(userId)&&path.includes("avatars/")?value:undefined;}catch(_){return undefined;}
}
async function updateProfile(env,user,body){
 const mirrors=profileDbs(env),primary=mirrors[0];await ensureActive(primary,user.id);
 const current=await primary.prepare("SELECT id,username,display_name,kuro_id,bio,avatar_url FROM profiles WHERE id=? LIMIT 1").bind(user.id).first();
 if(!current)throw new SocialError(404,"プロフィールが見つかりません。ページを再読み込みしてください。","PROFILE_NOT_FOUND");
 const username=String(body.username??current.username).trim().replace(/^@/,""),bio=body.bio===undefined?String(current.bio||""):String(body.bio).trim();
 if(!USERNAME_RE.test(username))throw new SocialError(400,"ユーザーネームは英数字と_のみ、3〜24文字で入力してください。","INVALID_USERNAME");
 if([...bio].length>160)throw new SocialError(400,"自己紹介は160文字以内で入力してください。","BIO_TOO_LONG");
 const avatar=body.avatar_url===undefined?current.avatar_url:safeAvatar(body.avatar_url,user.id,current.avatar_url);
 if(avatar===undefined)throw new SocialError(400,"プロフィール画像の参照先が正しくありません。","INVALID_AVATAR_URL");
 if(await primary.prepare("SELECT id FROM profiles WHERE lower(username)=lower(?) AND id<>? LIMIT 1").bind(username,user.id).first())throw new SocialError(409,"そのユーザーIDは使用済みです。","USERNAME_TAKEN");
 const timestamp=new Date().toISOString(),sql="UPDATE profiles SET username=?,display_name=?,bio=?,avatar_url=?,updated_at=? WHERE id=?",params=[username,username,bio,avatar,timestamp,user.id];
 try{const result=await primary.prepare(sql).bind(...params).run();if(Number(result?.meta?.changes||0)!==1)throw new SocialError(409,"プロフィールを更新できませんでした。再読み込みしてください。","PROFILE_UPDATE_CONFLICT");}
 catch(error){if(error instanceof SocialError)throw error;if(/UNIQUE constraint failed|idx_profiles_username_lower_unique/i.test(String(error?.message||error)))throw new SocialError(409,"そのユーザーIDは使用済みです。","USERNAME_TAKEN");throw error;}
 const copies=await Promise.allSettled(mirrors.slice(1).map(db=>db.prepare(sql).bind(...params).run())),failed=copies.filter(x=>x.status==="rejected").length;
 if(failed)console.error("KURO SNS profile mirror propagation incomplete",{userId:user.id,failed});
 const profile=await primary.prepare("SELECT id,username,display_name,kuro_id,bio,avatar_url,official_follow_initialized,created_at,updated_at FROM profiles WHERE id=? LIMIT 1").bind(user.id).first();
 return {profile,mirrors_updated:copies.length-failed+1,mirrors_total:mirrors.length};
}
async function initializeOfficialFollow(env,user,name){
 const target=["kuro_creator","kuro_admin"].includes(String(name||"").toLowerCase())?String(name).toLowerCase():"kuro_creator";
 const mirrors=profileDbs(env),primary=mirrors[0];await ensureActive(primary,user.id);
 const own=await primary.prepare("SELECT official_follow_initialized FROM profiles WHERE id=? LIMIT 1").bind(user.id).first();
 if(!own)return {initialized:false,pending:true};if(Number(own.official_follow_initialized||0)===1)return {initialized:true,alreadyInitialized:true};
 const official=await primary.prepare("SELECT id FROM profiles WHERE lower(username)=lower(?) LIMIT 1").bind(target).first();if(!official)return {initialized:false,pending:true};
 if(String(official.id)!==String(user.id))await primary.prepare("INSERT OR IGNORE INTO follows(follower_id,following_id,created_at) VALUES(?,?,?)").bind(user.id,String(official.id),new Date().toISOString()).run();
 const timestamp=new Date().toISOString(),results=await Promise.allSettled(mirrors.map(db=>db.prepare("UPDATE profiles SET official_follow_initialized=1,updated_at=? WHERE id=?").bind(timestamp,user.id).run())),failed=results.filter(x=>x.status==="rejected").length;
 if(failed)console.error("KURO SNS official-follow mirror incomplete",{userId:user.id,failed});
 return {initialized:true,pending:false};
}
async function toggleFollow(env,user,targetId){
 const db=getDb(env,"KURO_SNS_DB");await ensureActive(db,user.id);
 if(!UUID_RE.test(targetId))throw new SocialError(400,"フォロー先のIDが正しくありません。","INVALID_TARGET");
 if(targetId===user.id)throw new SocialError(400,"自分自身はフォローできません。","SELF_FOLLOW");
 if(!await db.prepare("SELECT id FROM profiles WHERE id=? LIMIT 1").bind(targetId).first())throw new SocialError(404,"ユーザーが見つかりません。","PROFILE_NOT_FOUND");
 const existing=await db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=? LIMIT 1").bind(user.id,targetId).first();
 if(existing)await db.prepare("DELETE FROM follows WHERE follower_id=? AND following_id=?").bind(user.id,targetId).run();
 else{
  const back=await db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=? LIMIT 1").bind(targetId,user.id).first(),createdAt=new Date().toISOString(),id=crypto.randomUUID(),type=back?"follow_back":"follow";
  const rows=await db.batch([
   db.prepare("INSERT OR IGNORE INTO follows(follower_id,following_id,created_at) VALUES(?,?,?)").bind(user.id,targetId,createdAt),
   db.prepare("INSERT INTO notifications(id,recipient_id,actor_id,type,created_at,read_at,group_id,message_id,notification_details) SELECT ?,?,?,?, ?,NULL,NULL,NULL,'{}' WHERE changes()>0").bind(id,targetId,user.id,type,createdAt)
  ]);
  if(Number(rows?.[1]?.meta?.changes||0)>0)await mirrorKuroSnsNotification(env,{id,recipient_id:targetId,actor_id:user.id,type,created_at:createdAt,read_at:null,group_id:null,message_id:null,notification_details:"{}"});
 }
 return {following:Boolean(await db.prepare("SELECT 1 FROM follows WHERE follower_id=? AND following_id=? LIMIT 1").bind(user.id,targetId).first())};
}
async function getFollowData(db,userId){
 const [following,followers]=await Promise.all([db.prepare("SELECT following_id FROM follows WHERE follower_id=? ORDER BY created_at DESC LIMIT 5000").bind(userId).all(),db.prepare("SELECT follower_id FROM follows WHERE following_id=? ORDER BY created_at DESC LIMIT 5000").bind(userId).all()]);
 return {following:(following?.results||[]).map(r=>String(r.following_id)),followers:(followers?.results||[]).map(r=>String(r.follower_id))};
}
async function getFollowList(db,userId,type){
 if(type!=="followers"&&type!=="following")throw new SocialError(400,"一覧の種類が正しくありません。","INVALID_FOLLOW_LIST");
 const sql=type==="followers"?"SELECT p.id,p.username,p.display_name,p.kuro_id,p.avatar_url,p.bio FROM follows f JOIN profiles p ON p.id=f.follower_id WHERE f.following_id=? ORDER BY f.created_at DESC LIMIT 100":"SELECT p.id,p.username,p.display_name,p.kuro_id,p.avatar_url,p.bio FROM follows f JOIN profiles p ON p.id=f.following_id WHERE f.follower_id=? ORDER BY f.created_at DESC LIMIT 100";
 const result=await db.prepare(sql).bind(userId).all();return result?.results||[];
}
async function getNotifications(env,userId,limit){
 const databases=[getDb(env,"KURO_SNS_DB"),getDb(env,"KURO_BACKEND_DB"),getDb(env,"KURO_ADMIN_DB"),getDb(env,"KURO_STORE_DB")];
 const query="SELECT n.id,n.type,n.actor_id,n.created_at,n.read_at,n.group_id,n.message_id,n.notification_details,p.username AS actor_username,p.display_name AS actor_display_name,p.avatar_url AS actor_avatar_url FROM notifications n LEFT JOIN profiles p ON p.id=n.actor_id WHERE n.recipient_id=? ORDER BY n.created_at DESC LIMIT ?";
 const [states,visible]=await Promise.all([
  Promise.all(databases.map(db=>db.prepare("SELECT id,read_at FROM notifications WHERE recipient_id=?").bind(userId).all())),
  Promise.all(databases.map(db=>db.prepare(query).bind(userId,Math.min(200,limit*2)).all()))
 ]);
 const readState=new Map();
 for(const result of states)for(const row of result?.results||[]){
  const id=String(row.id||"");
  if(!id)continue;
  const current=readState.get(id);
  if(!current||(!current.read_at&&row.read_at))readState.set(id,{read_at:row.read_at||null});
 }
 const merged=new Map();
 for(const result of visible)for(const row of result?.results||[]){
  const id=String(row.id||"");
  if(!id)continue;
  const current=merged.get(id);
  if(!current)merged.set(id,{...row});
  else{
   if(!current.actor_username&&row.actor_username)current.actor_username=row.actor_username;
   if(!current.actor_display_name&&row.actor_display_name)current.actor_display_name=row.actor_display_name;
   if(!current.actor_avatar_url&&row.actor_avatar_url)current.actor_avatar_url=row.actor_avatar_url;
   if(!current.notification_details&&row.notification_details)current.notification_details=row.notification_details;
  }
 }
 return Array.from(merged.values())
  .map(row=>({...row,read_at:readState.get(String(row.id))?.read_at??null}))
  .sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))
  .slice(0,limit);
}
async function updateNotificationCopies(env,userId,ids,action){
 const dbs=[getDb(env,"KURO_SNS_DB"),...NOTIFICATION_MIRRORS.map(name=>getDb(env,name))],marks=ids.map(()=>"?").join(","),timestamp=new Date().toISOString(),sql=action==="read"?"UPDATE notifications SET read_at=? WHERE recipient_id=? AND read_at IS NULL AND id IN ("+marks+")":"DELETE FROM notifications WHERE recipient_id=? AND id IN ("+marks+")",params=action==="read"?[timestamp,userId,...ids]:[userId,...ids];
 const results=await Promise.allSettled(dbs.map(db=>db.prepare(sql).bind(...params).run())),failed=results.filter(x=>x.status==="rejected").length;if(failed)console.error("KURO SNS notification mirror update incomplete",{action,failed});
 return {updated:results.length-failed,read_at:timestamp};
}
export async function handleKuroD1Social(request,env){
 const origin=request.headers.get("Origin");
 if(request.method==="OPTIONS"){if(origin&&!ORIGINS.has(origin))return new Response(null,{status:403});return new Response(null,{status:204,headers:{"Cache-Control":"no-store"}});}
 if(origin&&!ORIGINS.has(origin))return json({error:"Origin not allowed",code:"ORIGIN_NOT_ALLOWED"},403,origin);
 try{
  if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed"},405,origin);
  const user=await authenticate(request),db=getDb(env,"KURO_SNS_DB");
  if(request.method==="GET"){
   const url=new URL(request.url),action=String(url.searchParams.get("action")||"");
   if(action==="my-profile"){const profile=await db.prepare("SELECT id,username,display_name,kuro_id,bio,avatar_url,official_follow_initialized,created_at,updated_at FROM profiles WHERE id=? LIMIT 1").bind(user.id).first();return json({profile:profile||null,source:"cloudflare-d1"},200,origin);}
   if(action==="follow-data")return json(await getFollowData(db,user.id),200,origin);
   if(action==="follow-list"){const target=String(url.searchParams.get("userId")||user.id);if(target!==user.id)throw new SocialError(403,"自分のフォロー一覧だけ取得できます。","FORBIDDEN");return json({rows:await getFollowList(db,user.id,String(url.searchParams.get("type")||"")),source:"cloudflare-d1"},200,origin);}
   if(action==="notifications"){const limit=Math.max(1,Math.min(100,Number(url.searchParams.get("limit")||50)||50));return json({notifications:await getNotifications(env,user.id,limit),source:"cloudflare-d1"},200,origin);}
   throw new SocialError(400,"SNSの取得操作が正しくありません。","INVALID_ACTION");
  }
  const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>8192)throw new SocialError(413,"リクエストが大きすぎます。","REQUEST_TOO_LARGE");
  let body;try{body=raw?JSON.parse(raw):{};}catch(_){throw new SocialError(400,"JSONが正しくありません。","INVALID_JSON");}
  if(!body||typeof body!=="object"||Array.isArray(body))throw new SocialError(400,"JSONが正しくありません。","INVALID_JSON");
  const action=String(body.action||"");
  if(action==="update-profile")return json({...await updateProfile(env,user,body),source:"cloudflare-d1"},200,origin);
  if(action==="ensure-official-follow")return json({...await initializeOfficialFollow(env,user,body.targetUsername),source:"cloudflare-d1"},200,origin);
  if(action==="toggle-follow")return json({...await toggleFollow(env,user,String(body.targetId||"")),source:"cloudflare-d1"},200,origin);
  if(action==="mark-notifications-read"){const ids=Array.isArray(body.ids)?Array.from(new Set(body.ids.map(x=>String(x||"")).filter(x=>UUID_RE.test(x)))):[];if(!ids.length||ids.length>200)throw new SocialError(400,"通知IDを1〜200件で指定してください。","INVALID_NOTIFICATION_IDS");return json({...await updateNotificationCopies(env,user.id,ids,"read"),source:"cloudflare-d1"},200,origin);}
  if(action==="delete-notification"){const id=String(body.id||"");if(!UUID_RE.test(id))throw new SocialError(400,"通知IDが正しくありません。","INVALID_NOTIFICATION_ID");return json({...await updateNotificationCopies(env,user.id,[id],"delete"),deleted:true,source:"cloudflare-d1"},200,origin);}
  throw new SocialError(400,"SNSの更新操作が正しくありません。","INVALID_ACTION");
 }catch(error){const status=Number(error?.status)||500;if(status>=500)console.error("KURO D1 SNS social API failed",error?.message||error);return json({error:error?.message||"SNSの処理に失敗しました。",code:error?.code||"SNS_INTERNAL_ERROR"},status,origin);}
}

import mysql from "mysql2/promise";

interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  CORS_ORIGIN: string;
  CLOUDINARY_CLOUD_NAME: string;
  CLOUDINARY_API_KEY: string;
  CLOUDINARY_API_SECRET: string;
  HYPERDRIVE: { connectionString: string };
}
type DbConnection = Awaited<ReturnType<typeof mysql.createConnection>>;
type AuthUser = { id: string; email?: string; user_metadata?: Record<string, unknown> };
type RecordKind = "post" | "story" | "draft" | "scheduled_post" | "poll" | "event" | "list" | "saved_collection" | "report" | "community" | "channel" | "channel_message" | "conversation" | "message" | "notification" | "story_reply" | "post_history" | "message_reaction" | "post_collection" | "conversation_leave";
const RECORD_KINDS = new Set<RecordKind>(["post","story","draft","scheduled_post","poll","event","list","saved_collection","report","community","channel","channel_message","conversation","message","notification","story_reply","post_history"]);
const EDGE_KINDS = new Set(["follow","like","repost","bookmark","block","story_reaction","message_reaction","community_member","conversation_member"]);
const json = (data: unknown, status = 200, headers: HeadersInit = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
function cors(request: Request, env: Env): Headers {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.CORS_ORIGIN || "").split(",").map(s => s.trim()).filter(Boolean);
  const headers = new Headers({ "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" });
  if (allowed.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}
async function authenticate(request: Request, env: Env): Promise<AuthUser> {
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("AUTH_REQUIRED");
  const response = await fetch(new URL("/auth/v1/user", env.SUPABASE_URL), { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error("INVALID_SESSION");
  const user = await response.json() as AuthUser;
  if (!user?.id) throw new Error("INVALID_SESSION");
  return user;
}
async function withDb<T>(env: Env, fn: (db: DbConnection) => Promise<T>): Promise<T> {
  const db = await mysql.createConnection(env.HYPERDRIVE.connectionString);
  try { return await fn(db); } finally { await db.end(); }
}
async function ensureProfile(user: AuthUser, env: Env) {
  const metadata = user.user_metadata || {};
  const displayName = String(metadata.display_name || metadata.full_name || user.email?.split("@")[0] || "ユーザー").slice(0,80);
  const requestedHandle = String(metadata.handle || `user_${user.id.replace(/-/g,"").slice(0,12)}`).toLowerCase().replace(/[^a-z0-9_]/g,"").slice(0,30);
  const handle = requestedHandle || `user_${user.id.slice(0,8)}`;
  return withDb(env, async db => {
    await db.execute("INSERT INTO users (id,auth_email,handle,display_name) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE auth_email=VALUES(auth_email)", [user.id,user.email||null,handle,displayName]);
    const [rows] = await db.execute("SELECT id,handle,display_name AS name,bio,avatar_url AS avatar,profile_url AS link,created_at FROM users WHERE id=? LIMIT 1",[user.id]);
    const profile = (rows as Record<string,unknown>[])[0] || null;
    if (!profile) return null;
    const [metadata] = await db.execute("SELECT socials FROM sns_profile_metadata WHERE user_id=? LIMIT 1",[user.id]);
    profile.socials = (metadata as Record<string,unknown>[])[0]?.socials || {};
    const [settingsRows] = await db.execute("SELECT settings FROM sns_user_settings WHERE user_id=? LIMIT 1",[user.id]);
    const rawSettings = (settingsRows as Record<string,unknown>[])[0]?.settings;
    let settings:Record<string,unknown>={};
    if(rawSettings&&typeof rawSettings==="object")settings=rawSettings as Record<string,unknown>;
    else if(typeof rawSettings==="string"){try{settings=JSON.parse(rawSettings) as Record<string,unknown>}catch{}}
    profile.pinnedPostId = settings.pinnedPostId || null;
    const [counts] = await db.execute("SELECT (SELECT COUNT(*) FROM posts WHERE author_id=? AND parent_id IS NULL AND deleted_at IS NULL) AS posts,(SELECT COUNT(*) FROM follows WHERE followed_id=?) AS followers,(SELECT COUNT(*) FROM follows WHERE follower_id=?) AS following",[user.id,user.id,user.id]);
    Object.assign(profile,(counts as Record<string,unknown>[])[0]||{});
    return profile;
  });
}
async function cloudinarySignature(user: AuthUser, env: Env) {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) throw new Error("MEDIA_STORAGE_NOT_CONFIGURED");
  const timestamp = Math.floor(Date.now()/1000).toString(), folder = `kuro-sns/${user.id}`;
  const payload = `folder=${folder}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`;
  const digest = await crypto.subtle.digest("SHA-1",new TextEncoder().encode(payload));
  const signature = [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
  return { uploadUrl:`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/auto/upload`,apiKey:env.CLOUDINARY_API_KEY,timestamp:Number(timestamp),folder,signature };
}
function recordVisibility(value: unknown): "public"|"followers"|"private" {
  return value === "public" || value === "followers" ? value : "private";
}
async function handleRecords(request: Request, env: Env, user: AuthUser, url: URL): Promise<Response> {
  const kind = url.searchParams.get("kind") as RecordKind | null;
  if (!kind || !RECORD_KINDS.has(kind)) return json({error:"Invalid record kind"},400);
  if (request.method === "GET") {
    const parentId = url.searchParams.get("parentId");
    const limit = Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||30)));
    return withDb(env,async db=>{
      if(kind==="conversation"||kind==="message"){
        if(kind==="message"&&!parentId)return json({error:"Conversation ID required"},400);
        const conversationId=kind==="conversation"?null:parentId;
        const [rows]=kind==="conversation"
          ? await db.execute("SELECT c.id,c.kind,c.owner_id AS ownerId,c.parent_id AS parentId,c.data,c.visibility,c.created_at AS createdAt,c.updated_at AS updatedAt FROM sns_records c WHERE c.kind='conversation' AND c.deleted_at IS NULL AND (c.owner_id=? OR JSON_CONTAINS(c.data,JSON_QUOTE(?),'$.participantIds')) AND NOT EXISTS(SELECT 1 FROM sns_records lv WHERE lv.kind='conversation_leave' AND lv.owner_id=? AND lv.parent_id=c.id AND lv.deleted_at IS NULL) ORDER BY c.created_at DESC LIMIT ?",[user.id,user.id,user.id,limit])
          : await db.execute("SELECT id FROM sns_records WHERE id=? AND kind='conversation' AND deleted_at IS NULL AND JSON_CONTAINS(data,JSON_QUOTE(?),'$.participantIds') LIMIT 1",[conversationId,user.id]);
        if(kind==="conversation")return json(rows);
        if(!(rows as unknown[]).length)return json({error:"Conversation not found or access denied"},403);
        const [messages]=await db.execute("SELECT id,kind,owner_id AS ownerId,parent_id AS parentId,data,visibility,created_at AS createdAt,updated_at AS updatedAt FROM sns_records WHERE kind='message' AND parent_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT ?",[conversationId,limit]);
        return json(messages);
      }
      const where = parentId ? "kind=? AND parent_id=? AND deleted_at IS NULL AND (owner_id=? OR visibility='public')" : "kind=? AND deleted_at IS NULL AND (owner_id=? OR visibility='public')";
      const params = parentId ? [kind,parentId,user.id,limit] : [kind,user.id,limit];
      const [rows] = await db.execute(`SELECT id,kind,owner_id AS ownerId,parent_id AS parentId,data,visibility,created_at AS createdAt,updated_at AS updatedAt FROM sns_records WHERE ${where} ORDER BY created_at DESC LIMIT ?`,params);
      return json(rows);
    });
  }
  if (request.method === "POST") {
    const body = await request.json() as Record<string,unknown>;
    const id = crypto.randomUUID(), parentId = body.parentId == null ? null : String(body.parentId).slice(0,64);
    const visibility = recordVisibility(body.visibility);
    const data = body.data && typeof body.data === "object" ? body.data : {};
    return withDb(env,async db=>{
      if(kind==="message"){
        if(!parentId)return json({error:"Conversation ID required"},400);
        const [members]=await db.execute("SELECT id FROM sns_records WHERE id=? AND kind='conversation' AND deleted_at IS NULL AND JSON_CONTAINS(data,JSON_QUOTE(?),'$.participantIds') LIMIT 1",[parentId,user.id]);
        if(!(members as unknown[]).length)return json({error:"Conversation not found or access denied"},403);
      }
      await db.execute("INSERT INTO sns_records (id,kind,owner_id,parent_id,data,visibility) VALUES (?,?,?,?,CAST(? AS JSON),?)",[id,kind,user.id,parentId,JSON.stringify(data),visibility]);
      return json({id,kind,ownerId:user.id,parentId,data,visibility},201);
    });
  }
  return json({error:"Method not allowed"},405);
}
async function handleRecordItem(request: Request, env: Env, user: AuthUser, id: string): Promise<Response> {
  if (request.method === "PATCH") {
    const body = await request.json() as Record<string,unknown>;
    return withDb(env,async db=>{
      const [result] = await db.execute("UPDATE sns_records SET data=CAST(? AS JSON),visibility=? WHERE id=? AND owner_id=? AND deleted_at IS NULL",[JSON.stringify(body.data && typeof body.data==="object"?body.data:{}),recordVisibility(body.visibility),id,user.id]);
      if ((result as { affectedRows?: number }).affectedRows !== 1) return json({error:"Record not found"},404);
      return json({ok:true,id});
    });
  }
  if (request.method === "DELETE") {
    return withDb(env,async db=>{
      const [result] = await db.execute("UPDATE sns_records SET deleted_at=CURRENT_TIMESTAMP(3) WHERE id=? AND owner_id=? AND deleted_at IS NULL",[id,user.id]);
      if ((result as {affectedRows?:number}).affectedRows !== 1) return json({error:"Record not found"},404);
      return json({ok:true});
    });
  }
  return json({error:"Method not allowed"},405);
}
async function handleEdges(request: Request, env: Env, user: AuthUser, url: URL): Promise<Response> {
  const kind = url.searchParams.get("kind") || "";
  if (!EDGE_KINDS.has(kind)) return json({error:"Invalid edge kind"},400);
  if (request.method === "GET") return withDb(env,async db=>{
    if(kind==="block"){
      const [rows]=await db.execute("SELECT e.id,e.from_user_id AS fromUserId,e.to_user_id AS toUserId,e.data,e.created_at AS createdAt,u.handle,u.display_name AS name,u.avatar_url AS avatar FROM sns_edges e JOIN users u ON u.id=e.to_user_id WHERE e.kind=? AND e.from_user_id=? ORDER BY e.created_at DESC LIMIT 500",[kind,user.id]);
      return json(rows);
    }
    const [rows] = await db.execute("SELECT id,from_user_id AS fromUserId,to_user_id AS toUserId,data,created_at AS createdAt FROM sns_edges WHERE kind=? AND (from_user_id=? OR to_user_id=?) ORDER BY created_at DESC LIMIT 500",[kind,user.id,user.id]);
    return json(rows);
  });
  if (request.method === "POST") {
    const body = await request.json() as Record<string,unknown>, target = String(body.toUserId||"");
    if (!target || target===user.id) return json({error:"Invalid target"},400);
    const id = crypto.randomUUID(), data = body.data && typeof body.data==="object" ? body.data : {};
    return withDb(env,async db=>{
      await db.execute("INSERT INTO sns_edges (id,kind,from_user_id,to_user_id,data) VALUES (?,?,?,?,CAST(? AS JSON)) ON DUPLICATE KEY UPDATE data=VALUES(data)",[id,kind,user.id,target,JSON.stringify(data)]);
      return json({ok:true},201);
    });
  }
  if (request.method === "DELETE") {
    const target = url.searchParams.get("toUserId") || "";
    if (!target) return json({error:"Target required"},400);
    return withDb(env,async db=>{
      await db.execute("DELETE FROM sns_edges WHERE kind=? AND from_user_id=? AND to_user_id=?",[kind,user.id,target]);
      return json({ok:true});
    });
  }
  return json({error:"Method not allowed"},405);
}
async function handleSettings(request: Request, env: Env, user: AuthUser): Promise<Response> {
  if (request.method === "GET") return withDb(env,async db=>{
    const [rows] = await db.execute("SELECT settings FROM sns_user_settings WHERE user_id=?",[user.id]);
    const row = (rows as Record<string,unknown>[])[0];
    const value=row?.settings;
    if(typeof value==="string"){try{return json(JSON.parse(value))}catch{return json({})}}
    return json(value || {});
  });
  if (request.method === "PATCH") {
    const settings = await request.json();
    if (!settings || typeof settings!=="object" || Array.isArray(settings)) return json({error:"Settings must be an object"},400);
    return withDb(env,async db=>{
      await db.execute("INSERT INTO sns_user_settings (user_id,settings) VALUES (?,CAST(? AS JSON)) ON DUPLICATE KEY UPDATE settings=VALUES(settings)",[user.id,JSON.stringify(settings)]);
      return json({ok:true});
    });
  }
  return json({error:"Method not allowed"},405);
}

async function handleAuth(request: Request, env: Env, url: URL): Promise<Response> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({error:"AUTH_NOT_CONFIGURED"},503);
  const body = request.method === "POST" && url.pathname !== "/v1/auth/logout" ? await request.json() as Record<string,unknown> : {};
  if (url.pathname === "/v1/auth/signup" && request.method === "POST") {
    const email = String(body.email || "").trim(), password = String(body.password || "");
    if (!email || password.length < 8) return json({error:"メールアドレスと8文字以上のパスワードが必要です"},400);
    const response = await fetch(new URL("/auth/v1/signup",env.SUPABASE_URL),{
      method:"POST",headers:{apikey:env.SUPABASE_ANON_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({email,password,data:{display_name:String(body.name||"ユーザー").slice(0,80),handle:String(body.handle||"").slice(0,30)}})
    });
    const payload = await response.json() as Record<string,unknown>;
    if (!response.ok) return json({error:String(payload.msg||payload.message||payload.error_description||"SIGNUP_FAILED")},response.status);
    return json({user:payload.user||null,session:payload.access_token?{access_token:payload.access_token,refresh_token:payload.refresh_token,expires_in:payload.expires_in}:null,requiresEmailConfirmation:!payload.access_token},201);
  }
  if (url.pathname === "/v1/auth/login" && request.method === "POST") {
    const email=String(body.email||"").trim(),password=String(body.password||"");
    if(!email||!password) return json({error:"メールアドレスとパスワードが必要です"},400);
    const response=await fetch(new URL("/auth/v1/token?grant_type=password",env.SUPABASE_URL),{
      method:"POST",headers:{apikey:env.SUPABASE_ANON_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({email,password})
    });
    const payload=await response.json() as Record<string,unknown>;
    if(!response.ok) return json({error:String(payload.msg||payload.message||payload.error_description||"LOGIN_FAILED")},response.status);
    return json({user:payload.user,session:{access_token:payload.access_token,refresh_token:payload.refresh_token,expires_in:payload.expires_in}});
  }
  if(url.pathname === "/v1/auth/logout" && request.method === "POST") {
    const token=request.headers.get("Authorization")?.replace(/^Bearer\s+/i,"");
    if(!token) return json({error:"AUTH_REQUIRED"},401);
    const response=await fetch(new URL("/auth/v1/logout",env.SUPABASE_URL),{method:"POST",headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:`Bearer ${token}`}});
    return response.ok?json({ok:true}):json({error:"LOGOUT_FAILED"},response.status);
  }
  return json({error:"Not found"},404);
}


async function handlePosts(request: Request, env: Env, user: AuthUser, url: URL): Promise<Response> {
  const id = url.pathname.match(/^\/v1\/posts\/([^/]+)/)?.[1];
  if (request.method === "GET" && !id) {
    const limit=Math.min(50,Math.max(1,Number(url.searchParams.get("limit")||20)));
    const offset=Math.max(0,Number(url.searchParams.get("offset")||0));
    const author=url.searchParams.get("author");
    const q=url.searchParams.get("q");
    return withDb(env,async db=>{
      const clauses=["p.deleted_at IS NULL","p.parent_id IS NULL","(p.visibility='public' OR p.author_id=? OR (p.visibility='followers' AND EXISTS (SELECT 1 FROM follows vf WHERE vf.follower_id=? AND vf.followed_id=p.author_id)))"];
      const params:unknown[]=[user.id,user.id];
      const tab=url.searchParams.get("tab");
      const collectionId=url.searchParams.get("collectionId");
      if(author){clauses.push("p.author_id=?");params.push(author);}
      if(q){clauses.push("p.body LIKE ?");params.push("%"+q.slice(0,120)+"%");}
      if(tab==="saved"){
        clauses.push("EXISTS (SELECT 1 FROM bookmarks bm WHERE bm.post_id=p.id AND bm.user_id=?)");params.push(user.id);
        if(collectionId==="__uncategorized__"){clauses.push("NOT EXISTS(SELECT 1 FROM sns_records pc WHERE pc.kind='post_collection' AND pc.owner_id=? AND pc.parent_id=CAST(p.id AS CHAR) AND pc.deleted_at IS NULL)");params.push(user.id);}
        else if(collectionId){clauses.push("EXISTS(SELECT 1 FROM sns_records pc WHERE pc.kind='post_collection' AND pc.owner_id=? AND pc.parent_id=CAST(p.id AS CHAR) AND JSON_UNQUOTE(JSON_EXTRACT(pc.data,'$.collectionId'))=? AND pc.deleted_at IS NULL)");params.push(user.id,collectionId);}
      }
      if(tab==="following"){clauses.push("(p.author_id=? OR EXISTS (SELECT 1 FROM follows ff WHERE ff.follower_id=? AND ff.followed_id=p.author_id))");params.push(user.id,user.id);}
      const order=tab==="popular"?"likes DESC,reposts DESC,p.created_at DESC":"p.created_at DESC";
      const [rows]=await db.execute(
        `SELECT p.id,p.author_id AS uid,(p.author_id=?) AS mine,p.parent_id AS parent,p.body AS text,p.image_url AS img,p.visibility,UNIX_TIMESTAMP(p.created_at)*1000 AS ts,p.created_at AS createdAt,p.updated_at AS updatedAt,IF(p.updated_at>p.created_at,UNIX_TIMESTAMP(p.updated_at)*1000,NULL) AS editedAt,u.handle,u.display_name AS name,u.avatar_url AS avatar,(SELECT COUNT(*) FROM post_reactions pr WHERE pr.post_id=p.id AND pr.reaction='like') AS likes,(SELECT COUNT(*) FROM post_reactions pr WHERE pr.post_id=p.id AND pr.reaction='repost') AS reposts,(SELECT COUNT(*) FROM posts rp WHERE rp.parent_id=p.id AND rp.deleted_at IS NULL) AS replies,EXISTS(SELECT 1 FROM post_reactions pr WHERE pr.post_id=p.id AND pr.user_id=? AND pr.reaction='like') AS liked,EXISTS(SELECT 1 FROM post_reactions pr WHERE pr.post_id=p.id AND pr.user_id=? AND pr.reaction='repost') AS reposted,EXISTS(SELECT 1 FROM bookmarks bm WHERE bm.post_id=p.id AND bm.user_id=?) AS saved FROM posts p JOIN users u ON u.id=p.author_id WHERE ${clauses.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`,
        [user.id,user.id,user.id,user.id,...params,limit,offset]
      );
      return json({items:rows,next:(rows as unknown[]).length===limit?String(offset+limit):null});
    });
  }
  if(request.method==="POST"&&!id){
    const body=await request.json() as Record<string,unknown>;
    const text=String(body.text||"").slice(0,10000),parent=body.parent?String(body.parent):null;
    if(!text.trim()&&!body.img)return json({error:"投稿内容が必要です"},400);
    return withDb(env,async db=>{
      if(parent){
        const [parents]=await db.execute("SELECT p.id,p.author_id,p.visibility FROM posts p WHERE p.id=? AND p.deleted_at IS NULL AND (p.visibility='public' OR p.author_id=? OR (p.visibility='followers' AND EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followed_id=p.author_id)))",[parent,user.id,user.id]);
        const parentPost=(parents as {id:number|string;author_id:string;visibility:string}[])[0];
        if(!parentPost)return json({error:"返信先が見つからないか閲覧できません"},404);
        const [blocks]=await db.execute("SELECT id FROM sns_edges WHERE kind='block' AND ((from_user_id=? AND to_user_id=?) OR (from_user_id=? AND to_user_id=?)) LIMIT 1",[user.id,parentPost.author_id,parentPost.author_id,user.id]);
        if((blocks as unknown[]).length)return json({error:"ブロック関係があるため返信できません"},403);
      }
      const visibility=body.visibility==="private"?"private":body.visibility==="followers"?"followers":"public";
      const [result]=await db.execute("INSERT INTO posts (author_id,parent_id,body,image_url,visibility) VALUES (?,?,?,?,?)",[user.id,parent,text,body.img?String(body.img).slice(0,2048):null,visibility]);
      const insert=result as {insertId?:number|string};
      const [rows]=await db.execute("SELECT id,author_id AS uid,parent_id AS parent,body AS text,image_url AS img,UNIX_TIMESTAMP(created_at)*1000 AS ts,created_at AS createdAt FROM posts WHERE id=?",[insert.insertId]);
      return json((rows as unknown[])[0]||{id:insert.insertId,uid:user.id,text,parent},201);
    });
  }
  if(id&&request.method==="GET")return withDb(env,async db=>{
    const [rows]=await db.execute("SELECT p.id,p.author_id AS uid,(p.author_id=?) AS mine,p.parent_id AS parent,p.body AS text,p.image_url AS img,p.visibility,UNIX_TIMESTAMP(p.created_at)*1000 AS ts,IF(p.updated_at>p.created_at,UNIX_TIMESTAMP(p.updated_at)*1000,NULL) AS editedAt,u.handle,u.display_name AS name,u.avatar_url AS avatar,(SELECT JSON_ARRAYAGG(JSON_OBJECT('text',ph.body,'editedAt',UNIX_TIMESTAMP(ph.edited_at)*1000)) FROM post_history ph WHERE ph.post_id=p.id) AS history FROM posts p JOIN users u ON u.id=p.author_id WHERE p.id=? AND p.deleted_at IS NULL AND (p.visibility='public' OR p.author_id=? OR (p.visibility='followers' AND EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followed_id=p.author_id)))",[user.id,id,user.id,user.id]);
    const post=(rows as Record<string,unknown>[])[0];if(!post)return json({error:"投稿が見つかりません"},404);
    const [replies]=await db.execute("SELECT p.id,p.author_id AS uid,(p.author_id=?) AS mine,p.parent_id AS parent,p.body AS text,p.image_url AS img,p.visibility,UNIX_TIMESTAMP(p.created_at)*1000 AS ts,u.handle,u.display_name AS name,u.avatar_url AS avatar FROM posts p JOIN users u ON u.id=p.author_id WHERE p.parent_id=? AND p.deleted_at IS NULL AND (p.visibility='public' OR p.author_id=? OR (p.visibility='followers' AND EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followed_id=p.author_id))) ORDER BY p.created_at ASC",[user.id,id,user.id,user.id]);
    return json({post,replies});
  });
  if(!id)return json({error:"Not found"},404);
  if(request.method==="PATCH"){
    const body=await request.json() as Record<string,unknown>;
    const text=String(body.text||"").slice(0,10000);
    return withDb(env,async db=>{
      const [current]=await db.execute("SELECT body FROM posts WHERE id=? AND author_id=? AND deleted_at IS NULL LIMIT 1",[id,user.id]);
      const previous=(current as {body:string}[])[0];if(!previous)return json({error:"投稿が見つからないか編集権限がありません"},404);
      if(previous.body!==text){
        await db.execute("INSERT INTO post_history (post_id,editor_id,body) VALUES (?,?,?)",[id,user.id,previous.body]);
        await db.execute("UPDATE posts SET body=? WHERE id=? AND author_id=? AND deleted_at IS NULL",[text,id,user.id]);
      }
      return json({ok:true,id});
    });
  }
  if(request.method==="DELETE"){
    return withDb(env,async db=>{
      const [result]=await db.execute("UPDATE posts SET deleted_at=CURRENT_TIMESTAMP(3) WHERE id=? AND author_id=? AND deleted_at IS NULL",[id,user.id]);
      if((result as {affectedRows?:number}).affectedRows!==1)return json({error:"投稿が見つからないか削除権限がありません"},404);
      return json({ok:true});
    });
  }
  return json({error:"Method not allowed"},405);
}
async function handlePostReaction(request: Request,env: Env,user: AuthUser,url: URL): Promise<Response>{
  const match=url.pathname.match(/^\/v1\/posts\/([^/]+)\/(like|repost|bookmark)$/);
  if(!match)return json({error:"Not found"},404);
  const [,postId,kind]=match;
  if(request.method!=="PUT"&&request.method!=="DELETE")return json({error:"Method not allowed"},405);
  return withDb(env,async db=>{
    const [visible]=await db.execute("SELECT id FROM posts WHERE id=? AND deleted_at IS NULL AND (visibility='public' OR author_id=? OR (visibility='followers' AND EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followed_id=posts.author_id)))",[postId,user.id,user.id]);
    if(!(visible as unknown[]).length)return json({error:"投稿が見つからないか操作できません"},404);
    if(request.method==="PUT"){
      await db.execute("INSERT INTO post_reactions (user_id,post_id,reaction) VALUES (?,?,?) ON DUPLICATE KEY UPDATE created_at=CURRENT_TIMESTAMP(3)",[user.id,postId,kind]);
      if(kind==="bookmark")await db.execute("INSERT INTO bookmarks (user_id,post_id) VALUES (?,?) ON DUPLICATE KEY UPDATE created_at=CURRENT_TIMESTAMP(3)",[user.id,postId]);
    }else{
      await db.execute("DELETE FROM post_reactions WHERE user_id=? AND post_id=? AND reaction=?",[user.id,postId,kind]);
      if(kind==="bookmark")await db.execute("DELETE FROM bookmarks WHERE user_id=? AND post_id=?",[user.id,postId]);
    }
    return json({ok:true,active:request.method==="PUT"});
  });
}
async function handleStories(request: Request,env: Env,user: AuthUser,url: URL): Promise<Response>{
  const id=url.pathname.match(/^\/v1\/stories\/([^/]+)/)?.[1];
  if(request.method==="GET"&&!id)return withDb(env,async db=>{
    const [rows]=await db.execute("SELECT s.id,s.author_id AS uid,s.body AS text,s.image_url AS img,UNIX_TIMESTAMP(s.created_at)*1000 AS ts,UNIX_TIMESTAMP(s.expires_at)*1000 AS expiresAt,s.created_at AS createdAt,u.handle,u.display_name AS name,u.avatar_url AS avatar FROM stories s JOIN users u ON u.id=s.author_id WHERE s.expires_at>CURRENT_TIMESTAMP(3) AND (s.author_id=? OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followed_id=s.author_id)) ORDER BY s.created_at DESC LIMIT 200",[user.id,user.id]);
    return json(rows);
  });
  if(request.method==="POST"&&!id){
    const body=await request.json() as Record<string,unknown>;
    const text=String(body.text||"").slice(0,2000);
    return withDb(env,async db=>{
      const [result]=await db.execute("INSERT INTO stories (author_id,body,image_url,expires_at) VALUES (?,?,?,DATE_ADD(CURRENT_TIMESTAMP(3),INTERVAL 24 HOUR))",[user.id,text,body.img?String(body.img).slice(0,2048):null]);
      return json({id:(result as {insertId?:number|string}).insertId,uid:user.id,text,expiresAt:Date.now()+86400000},201);
    });
  }
  if(id&&request.method==="DELETE")return withDb(env,async db=>{
    const [result]=await db.execute("DELETE FROM stories WHERE id=? AND author_id=?",[id,user.id]);
    if((result as {affectedRows?:number}).affectedRows!==1)return json({error:"ストーリーが見つからないか削除権限がありません"},404);
    return json({ok:true});
  });
  return json({error:"Method not allowed"},405);
}
async function handleFollow(request: Request,env: Env,user: AuthUser,url: URL): Promise<Response>{
  const handle=decodeURIComponent(url.pathname.split("/")[3]||"");
  if(!handle)return json({error:"ユーザーが指定されていません"},400);
  return withDb(env,async db=>{
    const [targets]=await db.execute("SELECT id FROM users WHERE handle=? LIMIT 1",[handle]);
    const target=(targets as {id:string}[])[0];
    if(!target||target.id===user.id)return json({error:"ユーザーが見つからないか操作できません"},404);
    const [blocks]=await db.execute("SELECT id FROM sns_edges WHERE kind='block' AND ((from_user_id=? AND to_user_id=?) OR (from_user_id=? AND to_user_id=?)) LIMIT 1",[user.id,target.id,target.id,user.id]);
    if((blocks as unknown[]).length)return json({error:"ブロック関係があるためフォローできません"},403);
    if(request.method==="PUT"){
      await db.execute("INSERT INTO follows (follower_id,followed_id) VALUES (?,?) ON DUPLICATE KEY UPDATE created_at=created_at",[user.id,target.id]);
      return json({ok:true,following:true});
    }
    if(request.method==="DELETE"){
      await db.execute("DELETE FROM follows WHERE follower_id=? AND followed_id=?",[user.id,target.id]);
      return json({ok:true,following:false});
    }
    return json({error:"Method not allowed"},405);
  });
}
async function handleNotifications(request: Request,env: Env,user: AuthUser,url: URL): Promise<Response>{
  const id=url.pathname.match(/^\/v1\/notifications\/([^/]+)$/)?.[1];
  if(request.method==="GET")return withDb(env,async db=>{
    const [rows]=await db.execute("SELECT id,actor_id AS actorId,kind,body AS text,read_at AS readAt,(read_at IS NOT NULL) AS read,UNIX_TIMESTAMP(created_at)*1000 AS ts,created_at AS createdAt FROM notifications WHERE recipient_id=? ORDER BY created_at DESC LIMIT 100",[user.id]);
    return json(rows);
  });
  if(request.method==="POST")return withDb(env,async db=>{
    await db.execute("UPDATE notifications SET read_at=CURRENT_TIMESTAMP(3) WHERE recipient_id=? AND read_at IS NULL",[user.id]);
    return json({ok:true});
  });
  if(request.method==="PATCH"&&id)return withDb(env,async db=>{
    const [result]=await db.execute("UPDATE notifications SET read_at=CURRENT_TIMESTAMP(3) WHERE id=? AND recipient_id=?",[id,user.id]);
    if((result as {affectedRows?:number}).affectedRows!==1)return json({error:"通知が見つかりません"},404);
    return json({ok:true});
  });
  return json({error:"Method not allowed"},405);
}


async function handleUsers(request: Request,env: Env,user: AuthUser,url: URL): Promise<Response>{
  if(request.method!=="GET")return json({error:"Method not allowed"},405);
  const handle=url.pathname.match(/^\/v1\/users\/([^/]+)$/)?.[1];
  const query=(url.searchParams.get("q")||"").slice(0,80);
  return withDb(env,async db=>{
    if(handle){
      const [rows]=await db.execute("SELECT id,handle,display_name AS name,bio,avatar_url AS avatar,profile_url AS link,is_private AS isPrivate FROM users WHERE handle=? LIMIT 1",[decodeURIComponent(handle)]);
      const profile=(rows as Record<string,unknown>[])[0];
      if(!profile)return json({error:"ユーザーが見つかりません"},404);
      if(profile.id!==user.id){
        const [blocks]=await db.execute("SELECT id FROM sns_edges WHERE kind='block' AND ((from_user_id=? AND to_user_id=?) OR (from_user_id=? AND to_user_id=?)) LIMIT 1",[user.id,profile.id,profile.id,user.id]);
        if((blocks as unknown[]).length)return json({error:"プロフィールを表示できません"},404);
      }
      const [counts]=await db.execute("SELECT (SELECT COUNT(*) FROM posts WHERE author_id=? AND parent_id IS NULL AND deleted_at IS NULL) AS posts,(SELECT COUNT(*) FROM follows WHERE followed_id=?) AS followers,(SELECT COUNT(*) FROM follows WHERE follower_id=?) AS following,EXISTS(SELECT 1 FROM follows WHERE follower_id=? AND followed_id=?) AS isFollowing FROM users WHERE id=?",[profile.id,profile.id,profile.id,user.id,profile.id,profile.id]);
      return json({...profile,...((counts as Record<string,unknown>[])[0]||{}),isMe:profile.id===user.id});
    }
    const [rows]=await db.execute("SELECT u.id,u.handle,u.display_name AS name,u.bio,u.avatar_url AS avatar,u.profile_url AS link FROM users u WHERE u.id<>? AND (?='' OR u.handle LIKE ? OR u.display_name LIKE ?) AND NOT EXISTS(SELECT 1 FROM sns_edges b WHERE b.kind='block' AND ((b.from_user_id=? AND b.to_user_id=u.id) OR (b.from_user_id=u.id AND b.to_user_id=?))) ORDER BY u.created_at DESC LIMIT 100",[user.id,query,"%"+query+"%","%"+query+"%",user.id,user.id]);
    return json(rows);
  });
}
async function handleRelationships(request: Request,env: Env,user: AuthUser,url: URL): Promise<Response>{
  if(request.method!=="GET")return json({error:"Method not allowed"},405);
  const handle=decodeURIComponent(url.pathname.slice("/v1/relationships/".length));
  return withDb(env,async db=>{
    const [users]=await db.execute("SELECT id FROM users WHERE handle=? LIMIT 1",[handle]);
    const target=(users as {id:string}[])[0];if(!target)return json({error:"ユーザーが見つかりません"},404);
    const [followers]=await db.execute("SELECT u.id,u.display_name AS name,u.handle,u.avatar_url AS avatar,EXISTS(SELECT 1 FROM follows vf WHERE vf.follower_id=? AND vf.followed_id=u.id) AS viewerFollows FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.followed_id=? ORDER BY f.created_at DESC LIMIT 500",[user.id,target.id]);
    const [following]=await db.execute("SELECT u.id,u.display_name AS name,u.handle,u.avatar_url AS avatar,EXISTS(SELECT 1 FROM follows vf WHERE vf.follower_id=? AND vf.followed_id=u.id) AS viewerFollows FROM follows f JOIN users u ON u.id=f.followed_id WHERE f.follower_id=? ORDER BY f.created_at DESC LIMIT 500",[user.id,target.id]);
    return json({followers,following});
  });
}


async function communityRole(db: DbConnection,communityId:string,userId:string):Promise<string|null>{
 const [rows]=await db.execute("SELECT role FROM community_members WHERE community_id=? AND user_id=? AND banned=FALSE LIMIT 1",[communityId,userId]);
 return (rows as {role:string}[])[0]?.role||null;
}
async function handleCommunities(request:Request,env:Env,user:AuthUser,url:URL):Promise<Response>{
 const path=url.pathname.replace(/^\/v1\/communities\/?/,""),parts=path.split("/").filter(Boolean),id=parts[0],action=parts[1],subId=parts[2];
 if(request.method==="GET"&&!id)return withDb(env,async db=>{
  const [rows]=await db.execute("SELECT c.id,c.name,c.description AS desc,c.invite_code AS invite,c.owner_id AS ownerId,COUNT(DISTINCT cm.user_id) AS memberCount FROM communities c JOIN community_members cm ON cm.community_id=c.id AND cm.user_id=? AND cm.banned=FALSE LEFT JOIN community_members allm ON allm.community_id=c.id AND allm.banned=FALSE GROUP BY c.id ORDER BY c.created_at DESC",[user.id]);
  return json(rows);
 });
 if(request.method==="POST"&&!id){
  const body=await request.json() as Record<string,unknown>,name=String(body.name||"").trim().slice(0,80);
  if(!name)return json({error:"コミュニティ名が必要です"},400);
  return withDb(env,async db=>{
   await db.beginTransaction();
   try{
    const invite="KURO-"+crypto.randomUUID().replace(/-/g,"").slice(0,12).toUpperCase();
    const [r]=await db.execute("INSERT INTO communities (owner_id,name,description,invite_code) VALUES (?,?,?,?)",[user.id,name,String(body.desc||"").slice(0,500),invite]);
    const cid=String((r as {insertId:number|string}).insertId);
    await db.execute("INSERT INTO community_members (community_id,user_id,role) VALUES (?,?,'owner')",[cid,user.id]);
    await db.execute("INSERT INTO channels (community_id,name,topic) VALUES (?,?,'')",[cid,"雑談"]);
    await db.commit();return json({id:cid,name,desc:String(body.desc||""),invite,memberCount:1},201);
   }catch(e){await db.rollback();throw e;}
  });
 }
 if(!id&&request.method==="POST"&&action==="join"){}
 if(id&&action==="join"&&request.method==="POST"){}
 if(id==="join"&&request.method==="POST"){
  const body=await request.json() as Record<string,unknown>,code=String(body.code||"").trim();
  return withDb(env,async db=>{
   const [rows]=await db.execute("SELECT id FROM communities WHERE invite_code=? LIMIT 1",[code]);
   const cid=(rows as {id:number|string}[])[0]?.id;if(!cid)return json({error:"招待コードが見つかりません"},404);
   const [existing]=await db.execute("SELECT banned FROM community_members WHERE community_id=? AND user_id=?",[cid,user.id]);
   const member=(existing as {banned:number}[])[0];
   if(member?.banned)return json({error:"このコミュニティには参加できません"},403);
   if(!member)await db.execute("INSERT INTO community_members (community_id,user_id,role) VALUES (?,?,'member')",[cid,user.id]);
   return json({ok:true,id:String(cid)});
  });
 }
 if(!id)return json({error:"Not found"},404);
 return withDb(env,async db=>{
  const role=await communityRole(db,id,user.id);
  if(action==="leave"&&request.method==="POST"){
   if(!role)return json({error:"参加していません"},404);
   if(role==="owner"){
    const [others]=await db.execute("SELECT user_id FROM community_members WHERE community_id=? AND user_id<>? AND banned=FALSE ORDER BY joined_at LIMIT 1",[id,user.id]);
    const successor=(others as {user_id:string}[])[0]?.user_id;
    if(successor){
     await db.execute("UPDATE community_members SET role='member' WHERE community_id=? AND user_id=?",[id,user.id]);
     await db.execute("UPDATE community_members SET role='owner' WHERE community_id=? AND user_id=?",[id,successor]);
     await db.execute("UPDATE communities SET owner_id=? WHERE id=?",[successor,id]);
     await db.execute("DELETE FROM community_members WHERE community_id=? AND user_id=?",[id,user.id]);
    }else{
     await db.execute("DELETE FROM channel_messages WHERE channel_id IN (SELECT id FROM channels WHERE community_id=?)",[id]);
     await db.execute("DELETE FROM channels WHERE community_id=?",[id]);await db.execute("DELETE FROM community_members WHERE community_id=?",[id]);await db.execute("DELETE FROM communities WHERE id=? AND owner_id=?",[id,user.id]);
    }
   }else await db.execute("DELETE FROM community_members WHERE community_id=? AND user_id=?",[id,user.id]);
   return json({ok:true});
  }
  if(action==="invite"&&request.method==="POST"){
   if(!role||!["owner","admin"].includes(role))return json({error:"招待コードを再発行する権限がありません"},403);
   const invite="KURO-"+crypto.randomUUID().replace(/-/g,"").slice(0,12).toUpperCase();
   await db.execute("UPDATE communities SET invite_code=? WHERE id=?",[invite,id]);return json({invite});
  }
  if(action==="members"&&request.method==="GET"){
   if(!role)return json({error:"参加していません"},403);
   const [rows]=await db.execute("SELECT u.id,u.display_name AS name,u.handle,u.avatar_url AS avatar,cm.role,cm.banned FROM community_members cm JOIN users u ON u.id=cm.user_id WHERE cm.community_id=? AND cm.banned=FALSE ORDER BY cm.joined_at",[id]);return json(rows);
  }
  if(action==="members"&&subId&&request.method==="PUT"){
   if(role!=="owner")return json({error:"役職を変更できるのはオーナーだけです"},403);
   const body=await request.json() as Record<string,unknown>,newRole=String(body.role||"");
   if(!["owner","admin","moderator","member"].includes(newRole))return json({error:"無効な役職です"},400);
   const [target]=await db.execute("SELECT role FROM community_members WHERE community_id=? AND user_id=? AND banned=FALSE",[id,subId]);
   if(!(target as unknown[]).length)return json({error:"メンバーが見つかりません"},404);
   if(subId===user.id||(target as {role:string}[])[0].role==="owner")return json({error:"このメンバーの役職は変更できません"},403);
   if(newRole==="owner"){
    await db.execute("UPDATE community_members SET role='admin' WHERE community_id=? AND user_id=?",[id,user.id]);
    await db.execute("UPDATE community_members SET role='owner' WHERE community_id=? AND user_id=?",[id,subId]);
    await db.execute("UPDATE communities SET owner_id=? WHERE id=?",[subId,id]);
   }else await db.execute("UPDATE community_members SET role=? WHERE community_id=? AND user_id=?",[newRole,id,subId]);
   return json({ok:true});
  }
  if(action==="members"&&subId&&request.method==="DELETE"){
   const [targets]=await db.execute("SELECT role FROM community_members WHERE community_id=? AND user_id=? AND banned=FALSE",[id,subId]);
   const target=(targets as {role:string}[])[0],rank:Record<string,number>={owner:4,admin:3,moderator:2,member:1};
   if(!role||!target||subId===user.id||rank[role]<=rank[target.role]||rank[role]<2)return json({error:"このメンバーを退出させる権限がありません"},403);
   const ban=url.searchParams.get("ban")==="1";
   if(ban)await db.execute("UPDATE community_members SET banned=TRUE WHERE community_id=? AND user_id=?",[id,subId]);
   else await db.execute("DELETE FROM community_members WHERE community_id=? AND user_id=?",[id,subId]);
   return json({ok:true});
  }
  if(action==="bans"&&request.method==="GET"){
   if(!role||!["owner","admin","moderator"].includes(role))return json({error:"BAN一覧を見る権限がありません"},403);
   const [rows]=await db.execute("SELECT u.id,u.display_name AS name,u.handle,u.avatar_url AS avatar FROM community_members cm JOIN users u ON u.id=cm.user_id WHERE cm.community_id=? AND cm.banned=TRUE",[id]);return json(rows);
  }
  if(action==="bans"&&subId&&request.method==="DELETE"){
   if(!role||!["owner","admin","moderator"].includes(role))return json({error:"BANを解除する権限がありません"},403);
   await db.execute("UPDATE community_members SET banned=FALSE,role='member' WHERE community_id=? AND user_id=?",[id,subId]);return json({ok:true});
  }
  if(action==="search"&&request.method==="GET"){
   if(!role)return json({error:"参加していません"},403);
   const q="%"+(url.searchParams.get("q")||"").slice(0,100)+"%";
   const [rows]=await db.execute("SELECT cm.id,cm.channel_id AS chid,c.name AS channel,u.display_name AS name,u.handle,cm.body AS text,UNIX_TIMESTAMP(cm.created_at)*1000 AS ts FROM channel_messages cm JOIN channels c ON c.id=cm.channel_id JOIN users u ON u.id=cm.sender_id WHERE c.community_id=? AND cm.deleted_at IS NULL AND cm.body LIKE ? ORDER BY cm.created_at DESC LIMIT 50",[id,q]);return json(rows);
  }
  if(action==="channels"&&request.method==="GET"){
   if(!role)return json({error:"参加していません"},403);
   const [rows]=await db.execute("SELECT id,name,topic,0 AS unread FROM channels WHERE community_id=? ORDER BY created_at",[id]);return json(rows);
  }
  if(action==="channels"&&request.method==="POST"){
   if(!role||!["owner","admin"].includes(role))return json({error:"チャンネルを作成する権限がありません"},403);
   const body=await request.json() as Record<string,unknown>,name=String(body.name||"").trim().slice(0,80);
   if(!name)return json({error:"チャンネル名が必要です"},400);
   const [r]=await db.execute("INSERT INTO channels (community_id,name) VALUES (?,?)",[id,name]);return json({id:(r as {insertId:number|string}).insertId,name,topic:"",unread:0},201);
  }
  if(request.method==="PATCH"&&!action){
   if(!role||!["owner","admin"].includes(role))return json({error:"編集権限がありません"},403);
   const body=await request.json() as Record<string,unknown>;
   await db.execute("UPDATE communities SET name=COALESCE(?,name),description=COALESCE(?,description) WHERE id=?",[body.name===undefined?null:String(body.name).slice(0,80),body.desc===undefined?null:String(body.desc).slice(0,500),id]);return json({ok:true});
  }
  if(request.method==="DELETE"&&!action){
   if(role!=="owner")return json({error:"削除できるのはオーナーだけです"},403);
   await db.execute("DELETE FROM channel_messages WHERE channel_id IN (SELECT id FROM channels WHERE community_id=?)",[id]);
   await db.execute("DELETE FROM channels WHERE community_id=?",[id]);await db.execute("DELETE FROM community_members WHERE community_id=?",[id]);await db.execute("DELETE FROM communities WHERE id=?",[id]);return json({ok:true});
  }
  return json({error:"Not found"},404);
 });
}
async function handleChannels(request:Request,env:Env,user:AuthUser,url:URL):Promise<Response>{
 const parts=url.pathname.replace(/^\/v1\/channels\//,"").split("/"),channelId=parts[0],action=parts[1],messageId=parts[2];
 return withDb(env,async db=>{
  const [membership]=await db.execute("SELECT cm.role,cm.community_id FROM community_members cm JOIN channels c ON c.community_id=cm.community_id WHERE c.id=? AND cm.user_id=? AND cm.banned=FALSE",[channelId,user.id]);
  const member=(membership as {role:string;community_id:number|string}[])[0];if(!member)return json({error:"チャンネルにアクセスできません"},403);
  const rank:Record<string,number>={owner:4,admin:3,moderator:2,member:1};
  if(action==="messages"&&!messageId&&request.method==="GET"){
   const [rows]=await db.execute("SELECT m.id,m.sender_id AS uid,u.display_name AS name,u.handle,m.body AS text,m.image_url AS img,UNIX_TIMESTAMP(m.created_at)*1000 AS ts,m.edited_at IS NOT NULL AS edited,(m.sender_id=?) AS mine,(m.sender_id=? OR ?>=2) AS canDelete FROM channel_messages m JOIN users u ON u.id=m.sender_id WHERE m.channel_id=? AND m.deleted_at IS NULL ORDER BY m.created_at ASC LIMIT 300",[user.id,user.id,rank[member.role],channelId]);return json(rows);
  }
  if(action==="messages"&&!messageId&&request.method==="POST"){
   const body=await request.json() as Record<string,unknown>,text=String(body.text||"").slice(0,10000);
   if(!text.trim()&&!body.img)return json({error:"メッセージが必要です"},400);
   const [r]=await db.execute("INSERT INTO channel_messages (channel_id,sender_id,body,image_url) VALUES (?,?,?,?)",[channelId,user.id,text,body.img?String(body.img).slice(0,2048):null]);
   return json({id:(r as {insertId:number|string}).insertId,uid:user.id,text,img:body.img||"",mine:true,ts:Date.now()},201);
  }
  if(action==="messages"&&messageId&&request.method==="PATCH"){
   const body=await request.json() as Record<string,unknown>;
   const [r]=await db.execute("UPDATE channel_messages SET body=?,edited_at=CURRENT_TIMESTAMP(3) WHERE id=? AND channel_id=? AND sender_id=? AND deleted_at IS NULL",[String(body.text||"").slice(0,10000),messageId,channelId,user.id]);
   if((r as {affectedRows?:number}).affectedRows!==1)return json({error:"自分のメッセージだけ編集できます"},403);return json({ok:true});
  }
  if(action==="messages"&&messageId&&request.method==="DELETE"){
   const [r]=await db.execute("UPDATE channel_messages SET deleted_at=CURRENT_TIMESTAMP(3) WHERE id=? AND channel_id=? AND (sender_id=? OR ?>=2) AND deleted_at IS NULL",[messageId,channelId,user.id,rank[member.role]]);
   if((r as {affectedRows?:number}).affectedRows!==1)return json({error:"削除権限がありません"},403);return json({ok:true});
  }
  if(!action&&request.method==="PATCH"){
   if(rank[member.role]<3)return json({error:"編集権限がありません"},403);
   const body=await request.json() as Record<string,unknown>;
   await db.execute("UPDATE channels SET name=COALESCE(?,name),topic=COALESCE(?,topic) WHERE id=?",[body.name===undefined?null:String(body.name).slice(0,80),body.topic===undefined?null:String(body.topic).slice(0,200),channelId]);return json({ok:true});
  }
  if(!action&&request.method==="DELETE"){
   if(rank[member.role]<3)return json({error:"削除権限がありません"},403);
   const [count]=await db.execute("SELECT COUNT(*) AS n FROM channels WHERE community_id=?",[member.community_id]);
   if(Number((count as {n:number}[])[0]?.n||0)<2)return json({error:"最後のチャンネルは削除できません"},409);
   await db.execute("DELETE FROM channel_messages WHERE channel_id=?",[channelId]);await db.execute("DELETE FROM channels WHERE id=?",[channelId]);return json({ok:true});
  }
  return json({error:"Not found"},404);
 });
}
async function handleConversations(request:Request,env:Env,user:AuthUser,url:URL):Promise<Response>{
 const path=url.pathname.replace(/^\/v1\/conversations\/?/,""),parts=path.split("/").filter(Boolean),id=parts[0],action=parts[1],messageId=parts[2];
 if(request.method==="GET"&&!id)return withDb(env,async db=>{
  const [rows]=await db.execute("SELECT c.id,c.is_group AS group_chat,c.title,c.created_by AS createdBy,MAX(m.created_at) AS lastAt,(SELECT body FROM messages lm WHERE lm.conversation_id=c.id AND lm.deleted_at IS NULL ORDER BY lm.created_at DESC LIMIT 1) AS lastMessage,(SELECT COUNT(*) FROM messages um WHERE um.conversation_id=c.id AND um.sender_id<>? AND um.created_at>COALESCE(cm.last_read_at,'1970-01-01') AND um.deleted_at IS NULL) AS unread,cm.muted,(SELECT u.display_name FROM conversation_members peer JOIN users u ON u.id=peer.user_id WHERE peer.conversation_id=c.id AND peer.user_id<>? ORDER BY peer.joined_at LIMIT 1) AS partnerName,(SELECT u.handle FROM conversation_members peer JOIN users u ON u.id=peer.user_id WHERE peer.conversation_id=c.id AND peer.user_id<>? ORDER BY peer.joined_at LIMIT 1) AS handle,(SELECT u.avatar_url FROM conversation_members peer JOIN users u ON u.id=peer.user_id WHERE peer.conversation_id=c.id AND peer.user_id<>? ORDER BY peer.joined_at LIMIT 1) AS avatar,(SELECT JSON_ARRAYAGG(peer.user_id) FROM conversation_members peer WHERE peer.conversation_id=c.id) AS participants FROM conversation_members cm JOIN conversations c ON c.id=cm.conversation_id LEFT JOIN messages m ON m.conversation_id=c.id AND m.deleted_at IS NULL WHERE cm.user_id=? GROUP BY c.id,c.is_group,c.title,c.created_by,cm.last_read_at,cm.muted ORDER BY lastAt DESC",[user.id,user.id,user.id,user.id,user.id]);
  return json((rows as Record<string,unknown>[]).map(r=>{
   let participants=r.participants;if(typeof participants==="string"){try{participants=JSON.parse(participants)}catch{participants=[]}}
   return {...r,name:r.title||r.partnerName||"ダイレクトメッセージ",last:r.lastMessage||"",ts:r.lastAt?new Date(r.lastAt as string).getTime():0,unread:Number(r.unread||0),group:!!r.group_chat,participants:Array.isArray(participants)?participants:[]};
  }));
 });
 if(request.method==="POST"&&!id){
  const body=await request.json() as Record<string,unknown>,handle=String(body.handle||"").replace(/^@/,"");
  return withDb(env,async db=>{
   const [users]=await db.execute("SELECT id,display_name AS name,handle,avatar_url AS avatar FROM users WHERE handle=? LIMIT 1",[handle]);
   const target=(users as {id:string;name:string;handle:string;avatar:string}[])[0];if(!target||target.id===user.id)return json({error:"相手のユーザーが見つからないか、自分自身は指定できません"},404);
   const [blocks]=await db.execute("SELECT id FROM sns_edges WHERE kind='block' AND ((from_user_id=? AND to_user_id=?) OR (from_user_id=? AND to_user_id=?)) LIMIT 1",[user.id,target.id,target.id,user.id]);
   if((blocks as unknown[]).length)return json({error:"ブロック関係があるためトークを開始できません"},403);
   const [existing]=await db.execute("SELECT c.id FROM conversations c JOIN conversation_members a ON a.conversation_id=c.id AND a.user_id=? JOIN conversation_members b ON b.conversation_id=c.id AND b.user_id=? WHERE c.is_group=FALSE LIMIT 1",[user.id,target.id]);
   let cid=(existing as {id:number|string}[])[0]?.id;
   if(!cid){const [r]=await db.execute("INSERT INTO conversations (is_group,title,created_by) VALUES (FALSE,NULL,?)",[user.id]);cid=(r as {insertId:number|string}).insertId;await db.execute("INSERT INTO conversation_members (conversation_id,user_id) VALUES (?,?),(?,?)",[cid,user.id,cid,target.id]);}
   return json({id:String(cid),name:target.name,handle:target.handle,avatar:target.avatar,group:false,participants:[user.id,target.id]});
  });
 }
 if(request.method==="POST"&&id==="group"){
  const body=await request.json() as Record<string,unknown>,handles=Array.isArray(body.handles)?body.handles.map(x=>String(x).replace(/^@/,"")):[];
  if(!handles.length)return json({error:"グループに追加するメンバーを選んでください"},400);
  return withDb(env,async db=>{
   const uniqueHandles=[...new Set(handles)].filter(handle=>handle.length>0);
   const [users]=await db.execute("SELECT id,display_name AS name,handle FROM users WHERE handle IN ("+uniqueHandles.map(()=>"?").join(",")+")",uniqueHandles);
   const selected=(users as {id:string;name:string;handle:string}[]).filter(person=>person.id!==user.id);if(!selected.length)return json({error:"自分以外のメンバーを1人以上選んでください"},400);
   const selectedIds=selected.map(person=>person.id);
   const [blocks]=await db.execute("SELECT id FROM sns_edges WHERE kind='block' AND ((from_user_id=? AND to_user_id IN ("+selectedIds.map(()=>"?").join(",")+")) OR (to_user_id=? AND from_user_id IN ("+selectedIds.map(()=>"?").join(",")+"))) LIMIT 1",[user.id,...selectedIds,user.id,...selectedIds]);
   if((blocks as unknown[]).length)return json({error:"ブロック関係のあるユーザーを含むグループは作成できません"},403);
   const title=String(body.name||"").trim().slice(0,100)||selected.slice(0,2).map(person=>person.name).join("・")+" グループ";
   await db.beginTransaction();
   try{
    const [r]=await db.execute("INSERT INTO conversations (is_group,title,created_by) VALUES (TRUE,?,?)",[title,user.id]);
    const cid=(r as {insertId:number|string}).insertId;
    for(const uid of [user.id,...selectedIds])await db.execute("INSERT INTO conversation_members (conversation_id,user_id) VALUES (?,?)",[cid,uid]);
    await db.commit();
    return json({id:String(cid),name:title,group:true,createdBy:user.id,participants:[user.id,...selectedIds]},201);
   }catch(error){await db.rollback();throw error;}
  });
 }
 if(!id)return json({error:"Not found"},404);
 return withDb(env,async db=>{
  const [membership]=await db.execute("SELECT muted FROM conversation_members WHERE conversation_id=? AND user_id=?",[id,user.id]);
  if(!(membership as unknown[]).length)return json({error:"トークにアクセスできません"},403);
  if(action==="messages"&&!messageId&&request.method==="GET"){
   const [rows]=await db.execute("SELECT m.id,m.sender_id AS uid,u.display_name AS name,u.handle,m.body AS text,m.image_url AS img,UNIX_TIMESTAMP(m.created_at)*1000 AS ts,m.edited_at IS NOT NULL AS edited,(m.sender_id=?) AS mine,(m.sender_id=?) AS canDelete,m.reply_to_id AS replyTo FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=? AND m.deleted_at IS NULL ORDER BY m.created_at ASC LIMIT 500",[user.id,user.id,id]);
   const messages=rows as Record<string,unknown>[];
   if(messages.length){
    const ids=messages.map(message=>String(message.id));
    const [reactionRows]=await db.execute("SELECT message_id AS messageId,user_id AS userId,reaction FROM message_reactions WHERE message_id IN ("+ids.map(()=>"?").join(",")+")",ids);
    const reactions=new Map<string,Record<string,string[]>>();
    for(const reaction of reactionRows as {messageId:number|string;userId:string;reaction:string}[]){
     const key=String(reaction.messageId);if(!reactions.has(key))reactions.set(key,{});
     const item=reactions.get(key)!;if(!item[reaction.reaction])item[reaction.reaction]=[];item[reaction.reaction].push(String(reaction.userId));
    }
    messages.forEach(message=>{message.reactions=reactions.get(String(message.id))||{};});
   }
   return json(messages);
  }
  if(action==="messages"&&!messageId&&request.method==="POST"){
   const body=await request.json() as Record<string,unknown>,text=String(body.text||"").slice(0,10000);
   if(!text.trim()&&!body.img)return json({error:"メッセージが必要です"},400);
   const replyTo=body.replyTo&&typeof body.replyTo==="object"?(body.replyTo as Record<string,unknown>).id:null;
   if(replyTo){const [target]=await db.execute("SELECT id FROM messages WHERE id=? AND conversation_id=? AND deleted_at IS NULL",[replyTo,id]);if(!(target as unknown[]).length)return json({error:"返信先メッセージが見つかりません"},404);}
   const [r]=await db.execute("INSERT INTO messages (conversation_id,sender_id,body,image_url,reply_to_id) VALUES (?,?,?,?,?)",[id,user.id,text,body.img?String(body.img).slice(0,2048):null,replyTo||null]);
   await db.execute("INSERT INTO conversation_members (conversation_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE last_read_at=CURRENT_TIMESTAMP(3)",[id,user.id]);
   return json({id:(r as {insertId:number|string}).insertId,uid:user.id,text,img:body.img||"",mine:true,ts:Date.now(),delivery:"sent"},201);
  }
  if(action==="messages"&&messageId&&request.method==="PATCH"){
   const body=await request.json() as Record<string,unknown>;
   const [r]=await db.execute("UPDATE messages SET body=?,edited_at=CURRENT_TIMESTAMP(3) WHERE id=? AND conversation_id=? AND sender_id=? AND deleted_at IS NULL",[String(body.text||"").slice(0,10000),messageId,id,user.id]);
   if((r as {affectedRows?:number}).affectedRows!==1)return json({error:"自分のメッセージだけ編集できます"},403);return json({ok:true});
  }
  if(action==="messages"&&messageId&&request.method==="DELETE"){
   const [r]=await db.execute("UPDATE messages SET deleted_at=CURRENT_TIMESTAMP(3) WHERE id=? AND conversation_id=? AND sender_id=? AND deleted_at IS NULL",[messageId,id,user.id]);
   if((r as {affectedRows?:number}).affectedRows!==1)return json({error:"自分のメッセージだけ削除できます"},403);return json({ok:true});
  }
  if(action==="read"&&request.method==="POST"){
   await db.execute("UPDATE conversation_members SET last_read_at=CURRENT_TIMESTAMP(3) WHERE conversation_id=? AND user_id=?",[id,user.id]);return json({ok:true});
  }
  if(action==="leave"&&request.method==="POST"){
   const [convs]=await db.execute("SELECT is_group,created_by FROM conversations WHERE id=?",[id]);
   const conv=(convs as {is_group:number;created_by:string}[])[0];if(!conv?.is_group)return json({error:"個別トークからは退出できません"},409);
   await db.execute("DELETE FROM conversation_members WHERE conversation_id=? AND user_id=?",[id,user.id]);return json({ok:true});
  }
  if(!action&&request.method==="PATCH"){
   const [convs]=await db.execute("SELECT created_by,is_group FROM conversations WHERE id=?",[id]);
   const conv=(convs as {created_by:string;is_group:number}[])[0];if(!conv?.is_group||conv.created_by!==user.id)return json({error:"グループを編集する権限がありません"},403);
   const body=await request.json() as Record<string,unknown>;
   if(body.name)await db.execute("UPDATE conversations SET title=? WHERE id=?",[String(body.name).slice(0,100),id]);
   if(Array.isArray(body.handles)){
    const [users]=await db.execute("SELECT id FROM users WHERE handle IN ("+body.handles.map(()=>"?").join(",")+")",body.handles.map(x=>String(x).replace(/^@/,"")));
    const selectedIds=(users as {id:string}[]).map(person=>person.id);
    await db.execute("DELETE FROM conversation_members WHERE conversation_id=? AND user_id<>?"+(selectedIds.length?" AND user_id NOT IN ("+selectedIds.map(()=>"?").join(",")+")":""),[id,user.id,...selectedIds]);
    for(const person of users as {id:string}[])await db.execute("INSERT IGNORE INTO conversation_members (conversation_id,user_id) VALUES (?,?)",[id,person.id]);
   }
   const [members]=await db.execute("SELECT user_id FROM conversation_members WHERE conversation_id=?",[id]);
   return json({ok:true,id:String(id),name:body.name||"グループ",group:true,participants:(members as {user_id:string}[]).map(member=>member.user_id)});
  }
  if(action==="mute"&&request.method==="POST"){
   const body=await request.json() as Record<string,unknown>;
   await db.execute("UPDATE conversation_members SET muted=? WHERE conversation_id=? AND user_id=?",[!!body.muted,id,user.id]);return json({ok:true});
  }
  if(action==="messages"&&messageId&&(request.method==="PUT"||request.method==="DELETE")){
   const body=await request.json().catch(()=>({})) as Record<string,unknown>;
   const [targetMessage]=await db.execute("SELECT id FROM messages WHERE id=? AND conversation_id=? AND deleted_at IS NULL LIMIT 1",[messageId,id]);
   if(!(targetMessage as unknown[]).length)return json({error:"メッセージが見つかりません"},404);
   if(request.method==="PUT"){
    const emoji=String(body.emoji||"like").slice(0,24);
    const [current]=await db.execute("SELECT reaction FROM message_reactions WHERE message_id=? AND user_id=? LIMIT 1",[messageId,user.id]);
    if((current as {reaction:string}[])[0]?.reaction===emoji)await db.execute("DELETE FROM message_reactions WHERE message_id=? AND user_id=?",[messageId,user.id]);
    else await db.execute("INSERT INTO message_reactions (message_id,user_id,reaction) VALUES (?,?,?) ON DUPLICATE KEY UPDATE reaction=VALUES(reaction),created_at=CURRENT_TIMESTAMP(3)",[messageId,user.id,emoji]);
   }else await db.execute("DELETE FROM message_reactions WHERE message_id=? AND user_id=?",[messageId,user.id]);
   return json({ok:true});
  }
  return json({error:"Not found"},404);
 });
}


async function handleTrends(request:Request,env:Env):Promise<Response>{
 if(request.method!=="GET")return json({error:"Method not allowed"},405);
 return withDb(env,async db=>{
  const [rows]=await db.execute("SELECT body FROM posts WHERE parent_id IS NULL AND deleted_at IS NULL AND created_at>=DATE_SUB(CURRENT_TIMESTAMP(3),INTERVAL 7 DAY) ORDER BY created_at DESC LIMIT 2000");
  const counts=new Map<string,number>();
  for(const row of rows as {body:string}[]){
   const tags=new Set([...String(row.body||"").matchAll(/#([^\s#@]+)/g)].map(m=>m[1].toLowerCase()));
   for(const tag of tags)counts.set(tag,(counts.get(tag)||0)+1);
  }
  return json([...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([tag,count])=>({tag:"#"+tag,count})));
 });
}
async function handlePasswordChange(request:Request,env:Env,user:AuthUser):Promise<Response>{
 const body=await request.json() as Record<string,unknown>,oldPassword=String(body.old||""),newPassword=String(body.new||"");
 if(newPassword.length<8)return json({error:"新しいパスワードは8文字以上にしてください"},400);
 if(!user.email)return json({error:"認証メールアドレスを確認できません"},400);
 const verify=await fetch(new URL("/auth/v1/token?grant_type=password",env.SUPABASE_URL),{method:"POST",headers:{apikey:env.SUPABASE_ANON_KEY,"Content-Type":"application/json"},body:JSON.stringify({email:user.email,password:oldPassword})});
 if(!verify.ok)return json({error:"現在のパスワードが正しくありません"},401);
 const token=request.headers.get("Authorization")||"";
 const update=await fetch(new URL("/auth/v1/user",env.SUPABASE_URL),{method:"PUT",headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:token,"Content-Type":"application/json"},body:JSON.stringify({password:newPassword})});
 if(!update.ok)return json({error:"パスワードを更新できませんでした"},update.status);
 return json({ok:true});
}


async function handleAccountDeletion(request:Request,env:Env,user:AuthUser):Promise<Response>{
 const body=await request.json() as Record<string,unknown>,password=String(body.password||"");
 if(!password)return json({error:"アカウント削除には現在のパスワードが必要です"},400);
 const serviceRoleKey=env.SUPABASE_SERVICE_ROLE_KEY;
 if(!serviceRoleKey)return json({error:"ACCOUNT_DELETION_NOT_CONFIGURED"},503);
 if(!user.email)return json({error:"認証メールアドレスを確認できません"},400);
 const verified=await fetch(new URL("/auth/v1/token?grant_type=password",env.SUPABASE_URL),{method:"POST",headers:{apikey:env.SUPABASE_ANON_KEY,"Content-Type":"application/json"},body:JSON.stringify({email:user.email,password})});
 if(!verified.ok)return json({error:"現在のパスワードが正しくありません"},401);
 return withDb(env,async db=>{
  await db.beginTransaction();
  try{
   await db.execute("DELETE FROM sns_edges WHERE from_user_id=? OR to_user_id=?",[user.id,user.id]);
   await db.execute("DELETE FROM sns_audit_log WHERE actor_id=?",[user.id]);
   await db.execute("DELETE FROM sns_records WHERE owner_id=?",[user.id]);
   await db.execute("DELETE FROM sns_user_settings WHERE user_id=?",[user.id]);
   await db.execute("DELETE FROM sns_profile_metadata WHERE user_id=?",[user.id]);
   await db.execute("DELETE FROM notifications WHERE recipient_id=? OR actor_id=?",[user.id,user.id]);
   await db.execute("DELETE FROM follows WHERE follower_id=? OR followed_id=?",[user.id,user.id]);
   await db.execute("DELETE FROM message_reactions WHERE user_id=? OR message_id IN (SELECT id FROM messages WHERE sender_id=? OR conversation_id IN (SELECT conversation_id FROM conversation_members WHERE user_id=?))",[user.id,user.id,user.id]);
   await db.execute("UPDATE messages m JOIN messages target ON m.reply_to_id=target.id LEFT JOIN conversations owner_conv ON target.conversation_id=owner_conv.id SET m.reply_to_id=NULL WHERE target.sender_id=? OR owner_conv.created_by=?",[user.id,user.id]);
   await db.execute("DELETE FROM messages WHERE sender_id=? OR conversation_id IN (SELECT id FROM conversations WHERE created_by=?)",[user.id,user.id]);
   await db.execute("DELETE FROM conversation_members WHERE user_id=? OR conversation_id IN (SELECT id FROM conversations WHERE created_by=?)",[user.id,user.id]);
   await db.execute("DELETE FROM conversations WHERE created_by=?",[user.id]);
   await db.execute("DELETE FROM channel_messages WHERE sender_id=? OR channel_id IN (SELECT c.id FROM channels c JOIN communities cm ON cm.id=c.community_id WHERE cm.owner_id=?)",[user.id,user.id]);
   await db.execute("DELETE FROM channels WHERE community_id IN (SELECT id FROM communities WHERE owner_id=?)",[user.id]);
   await db.execute("DELETE FROM community_members WHERE user_id=? OR community_id IN (SELECT id FROM communities WHERE owner_id=?)",[user.id,user.id]);
   await db.execute("DELETE FROM communities WHERE owner_id=?",[user.id]);
   await db.execute("DELETE FROM stories WHERE author_id=?",[user.id]);
   await db.execute("UPDATE messages SET media_id=NULL WHERE media_id IN (SELECT id FROM media_assets WHERE owner_id=?)",[user.id]);
   await db.execute("UPDATE channel_messages SET media_id=NULL WHERE media_id IN (SELECT id FROM media_assets WHERE owner_id=?)",[user.id]);
   await db.execute("UPDATE stories SET media_id=NULL WHERE media_id IN (SELECT id FROM media_assets WHERE owner_id=?)",[user.id]);
   await db.execute("DELETE FROM post_media WHERE post_id IN (SELECT id FROM posts WHERE author_id=?) OR media_id IN (SELECT id FROM media_assets WHERE owner_id=?)",[user.id,user.id]);
   await db.execute("DELETE FROM post_history WHERE editor_id=? OR post_id IN (SELECT id FROM posts WHERE author_id=?)",[user.id,user.id]);
   await db.execute("DELETE FROM bookmarks WHERE user_id=? OR post_id IN (SELECT id FROM posts WHERE author_id=?)",[user.id,user.id]);
   await db.execute("DELETE FROM post_reactions WHERE user_id=? OR post_id IN (SELECT id FROM posts WHERE author_id=?)",[user.id,user.id]);
   await db.execute("UPDATE posts child JOIN posts parent ON child.parent_id=parent.id SET child.parent_id=NULL WHERE parent.author_id=?",[user.id]);
   await db.execute("DELETE FROM posts WHERE author_id=?",[user.id]);
   await db.execute("DELETE FROM media_assets WHERE owner_id=?",[user.id]);
   const authDelete=await fetch(new URL("/auth/v1/admin/users/"+encodeURIComponent(user.id),env.SUPABASE_URL),{method:"DELETE",headers:{apikey:serviceRoleKey,Authorization:"Bearer "+serviceRoleKey}});
   if(!authDelete.ok)throw new Error("SUPABASE_ACCOUNT_DELETE_FAILED");
   await db.execute("DELETE FROM users WHERE id=?",[user.id]);
   await db.commit();return json({ok:true});
  }catch(error){await db.rollback();throw error;}
 });
}

export default {
 async fetch(request: Request, env: Env): Promise<Response> {
  const headers = cors(request,env);
  if (request.method==="OPTIONS") return new Response(null,{status:204,headers});
  const url = new URL(request.url);
  try {
   let response: Response;
   if (url.pathname==="/health" && request.method==="GET") response=json({app:"kuro-sns",status:"ok",service:"api",apiVersion:2});
   else if (url.pathname==="/v1/capabilities" && request.method==="GET") response=json({auth:["signup","login","logout","password-change"],account:["password-confirmed-delete"],profile:["read","update"],media:["signed-upload"],posts:["feed","create","edit","delete","reactions","history"],stories:["read","create","delete"],follows:["follow","unfollow"],notifications:["read","mark-all-read"],communities:["create","join","update","delete","roles","bans"],channels:["read","create","update","delete","messages"],conversations:["direct","group","messages","read-markers","reactions"],discovery:["users","relationships","trends"],storage:["records","edges","settings"],fullUiParity:false});
   else if(url.pathname==="/v1/auth/signup" || url.pathname==="/v1/auth/login" || url.pathname==="/v1/auth/logout") response=await handleAuth(request,env,url);
   else {
    const user=await authenticate(request,env);
    if (url.pathname==="/v1/me" && request.method==="GET") response=json(await ensureProfile(user,env));
    else if (url.pathname==="/v1/me" && request.method==="DELETE") response=await handleAccountDeletion(request,env,user);
    else if (url.pathname==="/v1/me" && request.method==="PATCH") {
      const body=await request.json() as Record<string,unknown>;
      const fields:Record<string,string>={name:"display_name",bio:"bio",link:"profile_url",avatar:"avatar_url"};
      const updates=Object.entries(fields).filter(([key])=>body[key]!==undefined);
      const socials=body.socials && typeof body.socials==="object" && !Array.isArray(body.socials) ? body.socials : undefined;
      if(!updates.length && !socials) response=json({error:"No profile fields supplied"},400);
      else {
       const values=updates.map(([key])=>String(body[key]).slice(0,key==="name"?80:key==="bio"?300:2048));
       await withDb(env,async db=>{
        if(updates.length){
         const assignments=updates.map(([key])=>`${fields[key]}=?`).join(",");
         await db.execute(`UPDATE users SET ${assignments} WHERE id=?`,[...values,user.id]);
        }
        if(socials) await db.execute("INSERT INTO sns_profile_metadata (user_id,socials) VALUES (?,CAST(? AS JSON)) ON DUPLICATE KEY UPDATE socials=VALUES(socials)",[user.id,JSON.stringify(socials)]);
       });
       response=json(await ensureProfile(user,env));
      }
    }
    else if(url.pathname==="/v1/uploads/signature" && request.method==="POST") response=json(await cloudinarySignature(user,env));
    else if(url.pathname==="/v1/posts" || /^\/v1\/posts\/[^/]+$/.test(url.pathname)) response=await handlePosts(request,env,user,url);
    else if(/^\/v1\/posts\/[^/]+\/(like|repost|bookmark)$/.test(url.pathname)) response=await handlePostReaction(request,env,user,url);
    else if(url.pathname==="/v1/stories" || /^\/v1\/stories\/[^/]+$/.test(url.pathname)) response=await handleStories(request,env,user,url);
    else if(/^\/v1\/users\/[^/]+\/follow$/.test(url.pathname)) response=await handleFollow(request,env,user,url);
    else if(url.pathname==="/v1/notifications" || /^\/v1\/notifications\/[^/]+$/.test(url.pathname)) response=await handleNotifications(request,env,user,url);
    else if(url.pathname==="/v1/users" || /^\/v1\/users\/[^/]+$/.test(url.pathname)) response=await handleUsers(request,env,user,url);
    else if(url.pathname.startsWith("/v1/relationships/")) response=await handleRelationships(request,env,user,url);
    else if(url.pathname==="/v1/trends") response=await handleTrends(request,env);
    else if(url.pathname==="/v1/auth/password" && request.method==="POST") response=await handlePasswordChange(request,env,user);
    else if(url.pathname==="/v1/communities" || url.pathname.startsWith("/v1/communities/")) response=await handleCommunities(request,env,user,url);
    else if(url.pathname.startsWith("/v1/channels/")) response=await handleChannels(request,env,user,url);
    else if(url.pathname==="/v1/conversations" || url.pathname.startsWith("/v1/conversations/")) response=await handleConversations(request,env,user,url);
    else if(url.pathname==="/v1/records") response=await handleRecords(request,env,user,url);
    else if(url.pathname.startsWith("/v1/records/")) response=await handleRecordItem(request,env,user,decodeURIComponent(url.pathname.slice("/v1/records/".length)));
    else if(url.pathname==="/v1/edges") response=await handleEdges(request,env,user,url);
    else if(url.pathname==="/v1/settings") response=await handleSettings(request,env,user);
    else response=json({error:"Not found"},404);
   }
   headers.forEach((value,key)=>response.headers.set(key,value)); return response;
  } catch(error) {
   const message=error instanceof Error?error.message:"INTERNAL_ERROR";
   const status=message==="AUTH_REQUIRED"||message==="INVALID_SESSION"?401:message==="MEDIA_STORAGE_NOT_CONFIGURED"||message==="ACCOUNT_DELETION_NOT_CONFIGURED"?503:message==="SUPABASE_ACCOUNT_DELETE_FAILED"?502:500;
   return json({error:status===500?"Internal server error":message},status,headers);
  }
 }
};

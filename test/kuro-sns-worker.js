const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const now=()=>Date.now(), id=()=>crypto.randomUUID();
const parse=async r=>{try{return await r.json()}catch{return{}}};
const payload=row=>({...row,...(row.payload?JSON.parse(row.payload):{})});
function cors(response,origin="*"){const h=new Headers(response.headers);h.set("access-control-allow-origin",origin);h.set("access-control-allow-methods","GET,POST,PATCH,PUT,DELETE,OPTIONS");h.set("access-control-allow-headers","authorization,content-type");h.set("access-control-max-age","86400");return new Response(response.body,{status:response.status,headers:h});}
async function auth(request,env){
 const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)throw Object.assign(new Error("認証が必要です"),{status:401});
 if(!env.SUPABASE_URL||!env.SUPABASE_ANON_KEY)throw Object.assign(new Error("Supabase環境変数が未設定です"),{status:503});
 const r=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/auth/v1/user",{headers:{apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+token}});
 if(!r.ok)throw Object.assign(new Error("Supabase認証に失敗しました"),{status:401});
 const u=await r.json();if(!u.id)throw Object.assign(new Error("ユーザー情報を確認できません"),{status:401});
 const meta=u.user_metadata||{};
 const user={id:String(u.id),_accessToken:token,user_metadata:meta,email:u.email||"",name:String(meta.name||meta.full_name||u.email||"ユーザー"),handle:String(meta.handle||u.id.slice(0,8)),avatar:meta.avatar_url||meta.avatar||"",bio:meta.bio||"",link:meta.website||""};
 await run(stmt(env.DB_SOCIAL,"INSERT INTO user_profiles(id,handle,name,avatar_url,bio,website,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET handle=excluded.handle,name=excluded.name,avatar_url=excluded.avatar_url,bio=excluded.bio,website=excluded.website,updated_at=excluded.updated_at",user.id,user.handle,user.name,user.avatar,user.bio,user.link,Date.now()));
 return user;
}
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
const all=async s=>(await s.all()).results||[];
const first=async s=>await s.first();
const run=async s=>await s.run();
const bad=(m,s=400)=>json({error:m},s);
const body=async r=>{const b=await parse(r);return b&&typeof b==="object"?b:{}};
function profile(u){return{id:u.id,name:u.name,handle:u.handle,avatar:u.avatar,bio:u.bio,link:u.link};}
async function notify(env,userId,actorId,kind,text,extra={}){await run(stmt(env.DB_SOCIAL,"INSERT INTO notifications(id,user_id,actor_id,kind,body,payload,created_at) VALUES(?,?,?,?,?,?,?)",id(),userId,actorId,kind,text,JSON.stringify(extra),now()));}
async function blocked(env,a,b){return !!await first(stmt(env.DB_SOCIAL,"SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1",a,b,b,a));}
async function resolveUserId(env,value){const raw=String(value||"");const found=await first(stmt(env.DB_SOCIAL,"SELECT id FROM user_profiles WHERE handle=? OR id=? LIMIT 1",raw,raw));return found?.id||null;}
async function route(request,env,u){
 const url=new URL(request.url),p=url.pathname.replace(/^\/api/,"").replace(/\/$/,"")||"/",m=request.method;
 if(p==="/health")return json({app:"kuro-sns",status:"ok",backend:"cloudflare-d1",auth:"supabase"});
 if(p==="/me"&&m==="GET")return json(profile(u));
 if(p==="/me"&&m==="PATCH"){
  const b=await body(request),metadata={...(u.user_metadata||{}),name:String(b.name||u.name).slice(0,60),bio:String(b.bio||"").slice(0,160),website:String(b.link||"").slice(0,500),avatar_url:String(b.avatar||"")};
  const response=await fetch(env.SUPABASE_URL.replace(/\/$/,"")+"/auth/v1/user",{method:"PUT",headers:{apikey:env.SUPABASE_ANON_KEY,authorization:"Bearer "+u._accessToken,"content-type":"application/json"},body:JSON.stringify({data:metadata})});
  if(!response.ok)return bad("Supabaseプロフィールを更新できませんでした",502);
  const result=await response.json(),meta=result.user_metadata||metadata;
  return json({id:u.id,name:meta.name||u.name,handle:meta.handle||u.handle,avatar:meta.avatar_url||"",bio:meta.bio||"",link:meta.website||""});
 }
 if(p==="/posts"&&m==="GET"){
  const limit=Math.min(50,Math.max(1,Number(url.searchParams.get("limit")||20))),cursor=Number(url.searchParams.get("cursor")||0),author=url.searchParams.get("author"),q=url.searchParams.get("q")||"",tab=url.searchParams.get("tab");
  const rows=await all(stmt(env.DB_POSTS,"SELECT * FROM posts WHERE parent_id IS NULL AND (?='' OR author_id=?) AND (?='' OR body LIKE ?) ORDER BY created_at DESC LIMIT ? OFFSET ?",author||"",author||"",q,"%"+q+"%",limit+1,cursor));
  const items=[];
  for(const r of rows.slice(0,limit)){if(await blocked(env,u.id,r.author_id))continue;const reactions=await first(stmt(env.DB_LIKES,"SELECT COUNT(*) AS n FROM post_reactions WHERE post_id=? AND reaction='like'",r.id));const saved=!!await first(stmt(env.DB_POSTS,"SELECT 1 FROM post_bookmarks WHERE user_id=? AND post_id=?",u.id,r.id));items.push({id:r.id,uid:r.author_id,name:r.author_id===u.id?u.name:"ユーザー",handle:"",text:r.body,img:(JSON.parse(r.media_json||"[]")[0]||""),ts:r.created_at,likes:reactions?.n||0,reposts:0,liked:!!await first(stmt(env.DB_LIKES,"SELECT 1 FROM post_reactions WHERE user_id=? AND post_id=? AND reaction='like'",u.id,r.id)),reposted:!!await first(stmt(env.DB_POSTS,"SELECT 1 FROM post_reposts WHERE user_id=? AND post_id=?",u.id,r.id)),saved,mine:r.author_id===u.id,replies:0});}
  return json({items,next:rows.length>limit?String(cursor+limit):null});
 }
 if(p==="/posts"&&m==="POST"){const b=await body(request),postId=id(),ts=now();const text=String(b.text||"").slice(0,10000);if(!text&&!b.img) return bad("投稿内容を入力してください");await run(stmt(env.DB_POSTS,"INSERT INTO posts(id,author_id,parent_id,body,media_json,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",postId,u.id,b.parent||null,text,JSON.stringify(b.img?[b.img]:[]),JSON.stringify({handle:u.handle,name:u.name}),ts,ts));return json({id:postId,uid:u.id,name:u.name,handle:u.handle,text,img:b.img||"",ts,likes:0,reposts:0,liked:false,reposted:false,mine:true},201);}
 let x=p.match(/^\/posts\/([^/]+)$/);
 if(x&&m==="GET"){const r=await first(stmt(env.DB_POSTS,"SELECT * FROM posts WHERE id=?",x[1]));if(!r)return bad("投稿が見つかりません",404);const replies=await all(stmt(env.DB_COMMENTS,"SELECT * FROM comments WHERE post_id=? ORDER BY created_at ASC LIMIT 100",x[1]));return json({post:{id:r.id,uid:r.author_id,text:r.body,ts:r.created_at,mine:r.author_id===u.id},replies:replies.map(c=>({id:c.id,uid:c.author_id,text:c.body,ts:c.created_at,mine:c.author_id===u.id}))});}
 if(x&&m==="DELETE"){const r=await first(stmt(env.DB_POSTS,"SELECT author_id FROM posts WHERE id=?",x[1]));if(!r)return bad("投稿が見つかりません",404);if(r.author_id!==u.id)return bad("削除権限がありません",403);await run(stmt(env.DB_POSTS,"DELETE FROM posts WHERE id=?",x[1]));await run(stmt(env.DB_COMMENTS,"DELETE FROM comments WHERE post_id=?",x[1]));return json({ok:true});}
 if(x&&m==="PATCH"){const b=await body(request),r=await first(stmt(env.DB_POSTS,"SELECT * FROM posts WHERE id=?",x[1]));if(!r)return bad("投稿が見つかりません",404);if(r.author_id!==u.id)return bad("編集権限がありません",403);await run(stmt(env.DB_POSTS,"INSERT INTO post_edits(id,post_id,editor_id,body,edited_at) VALUES(?,?,?,?,?)",id(),x[1],u.id,r.body,now()));await run(stmt(env.DB_POSTS,"UPDATE posts SET body=?,updated_at=? WHERE id=?",String(b.text||"").slice(0,10000),now(),x[1]));return json({ok:true});}
 x=p.match(/^\/posts\/([^/]+)\/(like|repost|save)$/);
 if(x&&(m==="PUT"||m==="DELETE")){const [postId,kind]=x.slice(1);if(kind==="like"){if(m==="PUT")await run(stmt(env.DB_LIKES,"INSERT OR IGNORE INTO post_reactions(user_id,post_id,reaction,created_at) VALUES(?,?,?,?)",u.id,postId,"like",now()));else await run(stmt(env.DB_LIKES,"DELETE FROM post_reactions WHERE user_id=? AND post_id=? AND reaction='like'",u.id,postId));}else if(kind==="repost"){if(m==="PUT")await run(stmt(env.DB_POSTS,"INSERT OR IGNORE INTO post_reposts(user_id,post_id,created_at) VALUES(?,?,?)",u.id,postId,now()));else await run(stmt(env.DB_POSTS,"DELETE FROM post_reposts WHERE user_id=? AND post_id=?",u.id,postId));}else{if(m==="PUT")await run(stmt(env.DB_POSTS,"INSERT OR IGNORE INTO post_bookmarks(user_id,post_id,created_at) VALUES(?,?,?)",u.id,postId,now()));else await run(stmt(env.DB_POSTS,"DELETE FROM post_bookmarks WHERE user_id=? AND post_id=?",u.id,postId));}return json({ok:true});}
 x=p.match(/^\/posts\/([^/]+)\/comments$/);
 if(x&&m==="GET"){const rows=await all(stmt(env.DB_COMMENTS,"SELECT * FROM comments WHERE post_id=? ORDER BY created_at ASC LIMIT 100",x[1]));return json({items:rows.map(r=>({id:r.id,postId:r.post_id,parent:r.parent_id,uid:r.author_id,text:r.body,ts:r.created_at,mine:r.author_id===u.id}))});}
 if(x&&m==="POST"){const b=await body(request),cid=id(),ts=now();await run(stmt(env.DB_COMMENTS,"INSERT INTO comments(id,post_id,parent_id,author_id,body,payload,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",cid,x[1],b.parent||null,u.id,String(b.text||"").slice(0,5000),"{}",ts,ts));return json({id:cid,postId:x[1],uid:u.id,text:b.text||"",ts,mine:true},201);}
 x=p.match(/^\/comments\/([^/]+)$/);
 if(x&&m==="DELETE"){const c=await first(stmt(env.DB_COMMENTS,"SELECT author_id FROM comments WHERE id=?",x[1]));if(!c)return bad("コメントが見つかりません",404);if(c.author_id!==u.id)return bad("削除権限がありません",403);await run(stmt(env.DB_COMMENTS,"DELETE FROM comments WHERE id=?",x[1]));return json({ok:true});}
 x=p.match(/^\/comments\/([^/]+)\/like$/);
 if(x&&(m==="PUT"||m==="DELETE")){if(m==="PUT")await run(stmt(env.DB_LIKES,"INSERT OR IGNORE INTO comment_reactions(user_id,comment_id,reaction,created_at) VALUES(?,?,?,?)",u.id,x[1],"like",now()));else await run(stmt(env.DB_LIKES,"DELETE FROM comment_reactions WHERE user_id=? AND comment_id=? AND reaction='like'",u.id,x[1]));return json({ok:true});}
 if(p==="/stories"&&m==="GET"){const rows=await all(stmt(env.DB_SOCIAL,"SELECT * FROM stories WHERE expires_at>? ORDER BY created_at DESC LIMIT 100",now()));return json({items:rows.filter(r=>r.author_id===u.id||true).map(r=>({id:r.id,uid:r.author_id,text:r.body,img:JSON.parse(r.media_json||"[]")[0]||"",ts:r.created_at,expiresAt:r.expires_at,mine:r.author_id===u.id,...JSON.parse(r.payload||"{}")}))});}
 if(p==="/stories"&&m==="POST"){const b=await body(request),sid=id(),ts=now();await run(stmt(env.DB_SOCIAL,"INSERT INTO stories(id,author_id,body,media_json,expires_at,created_at,payload) VALUES(?,?,?,?,?,?,?)",sid,u.id,String(b.text||"").slice(0,2000),JSON.stringify(b.img?[b.img]:[]),ts+86400000,ts,"{}"));return json({id:sid,uid:u.id,text:b.text||"",img:b.img||"",ts,expiresAt:ts+86400000,mine:true},201);}
 x=p.match(/^\/stories\/([^/]+)$/);
 if(x&&m==="DELETE"){const r=await first(stmt(env.DB_SOCIAL,"SELECT author_id FROM stories WHERE id=?",x[1]));if(!r)return bad("ストーリーが見つかりません",404);if(r.author_id!==u.id)return bad("削除権限がありません",403);await run(stmt(env.DB_SOCIAL,"DELETE FROM stories WHERE id=?",x[1]));return json({ok:true});}
 x=p.match(/^\/stories\/([^/]+)\/react$/);
 if(x&&m==="PUT"){const b=await body(request);await run(stmt(env.DB_LIKES,"INSERT INTO story_reactions(user_id,story_id,reaction,created_at) VALUES(?,?,?,?) ON CONFLICT(user_id,story_id) DO UPDATE SET reaction=excluded.reaction,created_at=excluded.created_at",u.id,x[1],String(b.emoji||"❤️"),now()));return json({ok:true});}
 if(p==="/conversations"&&m==="GET"){const rows=await all(stmt(env.DB_DM,"SELECT c.* FROM direct_conversations c JOIN direct_participants p ON p.conversation_id=c.id WHERE p.user_id=? ORDER BY c.updated_at DESC",u.id));return json(rows.map(r=>({...JSON.parse(r.payload||"{}"),id:r.id,name:r.title||"チャット",group:r.kind==="group"})));}
 if(p==="/conversations"&&m==="POST"){const b=await body(request),other=await resolveUserId(env,b.userId||b.handle||"");if(!other)return bad("相手ユーザーが見つかりません");if(other===u.id)return bad("自分自身とのDMは作成できません");const cid=id(),ts=now();await run(stmt(env.DB_DM,"INSERT INTO direct_conversations(id,kind,title,created_by,created_at,updated_at,payload) VALUES(?,?,?,?,?,?,?)",cid,"direct",b.name||null,u.id,ts,ts,JSON.stringify({handle:b.handle||""})));await run(stmt(env.DB_DM,"INSERT INTO direct_participants(conversation_id,user_id,joined_at) VALUES(?,?,?),(?,?,?)",cid,u.id,ts,cid,other,ts));return json({id:cid,name:b.name||b.handle||"チャット",handle:b.handle||"",group:false},201);}
 x=p.match(/^\/conversations\/([^/]+)\/messages$/);
 if(x&&m==="GET"){const member=await first(stmt(env.DB_DM,"SELECT 1 FROM direct_participants WHERE conversation_id=? AND user_id=?",x[1],u.id));if(!member)return bad("会話に参加していません",403);const rows=await all(stmt(env.DB_DM,"SELECT * FROM direct_messages WHERE conversation_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200",x[1]));return json(rows.map(r=>({id:r.id,mine:r.sender_id===u.id,name:r.sender_id===u.id?u.name:"ユーザー",text:r.body,img:JSON.parse(r.media_json||"[]")[0]||"",ts:r.created_at,...JSON.parse(r.payload||"{}")})));}
 if(x&&m==="POST"){const member=await first(stmt(env.DB_DM,"SELECT 1 FROM direct_participants WHERE conversation_id=? AND user_id=?",x[1],u.id));if(!member)return bad("会話に参加していません",403);const b=await body(request),mid=id(),ts=now();await run(stmt(env.DB_DM,"INSERT INTO direct_messages(id,conversation_id,sender_id,body,media_json,reply_to,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",mid,x[1],u.id,String(b.text||"").slice(0,5000),JSON.stringify(b.img?[b.img]:[]),b.replyTo?.id||null,JSON.stringify({replyTo:b.replyTo||null,storyReply:b.storyReply||null}),ts));await run(stmt(env.DB_DM,"UPDATE direct_conversations SET updated_at=? WHERE id=?",ts,x[1]));return json({id:mid,mine:true,name:u.name,text:b.text||"",img:b.img||"",ts},201);}
 x=p.match(/^\/conversations\/([^/]+)\/read$/);
 if(x&&m==="POST"){await run(stmt(env.DB_DM,"UPDATE direct_participants SET last_read_at=? WHERE conversation_id=? AND user_id=?",now(),x[1],u.id));return json({ok:true});}
 if(p==="/groups"&&m==="POST"){const b=await body(request),gid=id(),ts=now();await run(stmt(env.DB_GROUP,"INSERT INTO group_conversations(id,title,created_by,created_at,updated_at) VALUES(?,?,?,?,?)",gid,String(b.name||"グループ").slice(0,40),u.id,ts,ts));await run(stmt(env.DB_GROUP,"INSERT INTO group_members(group_id,user_id,role,joined_at) VALUES(?,?,?,?)",gid,u.id,"owner",ts));for(const member of (b.userIds||[]).map(String).filter(v=>v!==u.id).slice(0,99))await run(stmt(env.DB_GROUP,"INSERT OR IGNORE INTO group_members(group_id,user_id,role,joined_at) VALUES(?,?,?,?)",gid,member,"member",ts));return json({id:gid,name:b.name,group:true},201);}
 if(p==="/communities"&&m==="GET"){const rows=await all(stmt(env.DB_COMMUNITY,"SELECT c.*,m.role_id FROM communities c JOIN community_members m ON m.community_id=c.id WHERE m.user_id=? ORDER BY c.created_at DESC",u.id));return json(rows.map(r=>({id:r.id,name:r.name,desc:r.description,invite:r.invite_code,role:r.role_id||"member"})));}
 if(p==="/communities"&&m==="POST"){const b=await body(request),cid=id(),ts=now(),invite="KURO-"+crypto.randomUUID().slice(0,8).toUpperCase(),rid=id(),chid=id();await run(stmt(env.DB_COMMUNITY,"INSERT INTO communities(id,name,description,owner_id,invite_code,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",cid,String(b.name||"新しいコミュニティ").slice(0,60),String(b.desc||"").slice(0,500),u.id,invite,ts,ts));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_roles(id,community_id,name,permissions_json,is_default) VALUES(?,?,?,?,1)",rid,cid,"owner",JSON.stringify({all:true})));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_members(community_id,user_id,role_id,joined_at) VALUES(?,?,?,?)",cid,u.id,rid,ts));await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_channels(id,community_id,name,position,created_at) VALUES(?,?,?,?,?)",chid,cid,"雑談",0,ts));return json({id:cid,name:b.name,desc:b.desc||"",role:"owner",members:1,invite},201);}
 x=p.match(/^\/communities\/([^/]+)\/channels$/);
 if(x&&m==="GET"){const member=await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_members WHERE community_id=? AND user_id=?",x[1],u.id));if(!member)return bad("コミュニティに参加していません",403);const rows=await all(stmt(env.DB_COMMUNITY,"SELECT * FROM community_channels WHERE community_id=? ORDER BY position",x[1]));return json(rows.map(r=>({id:r.id,name:r.name,topic:r.topic,unread:0})));}
 if(x&&m==="POST"){const b=await body(request),member=await first(stmt(env.DB_COMMUNITY,"SELECT m.role_id,r.permissions_json FROM community_members m LEFT JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=? AND m.user_id=?",x[1],u.id));if(!member)return bad("権限がありません",403);const perms=JSON.parse(member.permissions_json||"{}");if(!perms.all&&!perms.manageChannels)return bad("チャンネル作成権限がありません",403);const chid=id(),ts=now();await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_channels(id,community_id,name,position,created_at) VALUES(?,?,?,?,?)",chid,x[1],String(b.name||"新しいチャンネル").slice(0,50),Date.now(),ts));return json({id:chid,name:b.name,topic:""},201);}
 x=p.match(/^\/communities\/([^/]+)\/members$/);
 if(x&&m==="GET"){const rows=await all(stmt(env.DB_COMMUNITY,"SELECT user_id,role_id FROM community_members WHERE community_id=?",x[1]));return json(rows.map(r=>({id:r.user_id,name:r.user_id===u.id?u.name:"ユーザー",handle:"",role:r.role_id||"member",online:false})));}
 x=p.match(/^\/communities\/([^/]+)\/messages$/);
 if(x&&m==="GET"){const member=await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_members WHERE community_id=? AND user_id=?",x[1],u.id));if(!member)return bad("権限がありません",403);const rows=await all(stmt(env.DB_COMMUNITY,"SELECT * FROM community_messages WHERE channel_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200",url.searchParams.get("channel")||""));return json(rows.map(r=>({id:r.id,uid:r.author_id,name:r.author_id===u.id?u.name:"ユーザー",text:r.body,ts:r.created_at,mine:r.author_id===u.id})));}
 x=p.match(/^\/channels\/([^/]+)\/messages$/);
 if(x&&m==="GET"){const channelId=x[1],member=await first(stmt(env.DB_COMMUNITY,"SELECT cm.community_id,cr.permissions_json FROM community_channels cc JOIN community_members cm ON cm.community_id=cc.community_id LEFT JOIN community_roles cr ON cr.id=cm.role_id WHERE cc.id=? AND cm.user_id=?",channelId,u.id));if(!member)return bad("チャンネルに参加していません",403);const rows=await all(stmt(env.DB_COMMUNITY,"SELECT * FROM community_messages WHERE channel_id=? AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200",channelId));return json(rows.map(r=>({id:r.id,uid:r.author_id,name:r.author_id===u.id?u.name:"ユーザー",handle:"",text:r.body,img:JSON.parse(r.media_json||"[]")[0]||"",ts:r.created_at,mine:r.author_id===u.id,replyTo:r.reply_to||null}))); }
 if(x&&m==="POST"){const channelId=x[1],member=await first(stmt(env.DB_COMMUNITY,"SELECT cm.community_id,cr.permissions_json FROM community_channels cc JOIN community_members cm ON cm.community_id=cc.community_id LEFT JOIN community_roles cr ON cr.id=cm.role_id WHERE cc.id=? AND cm.user_id=?",channelId,u.id));if(!member)return bad("チャンネルに参加していません",403);const perms=JSON.parse(member.permissions_json||"{}");if(perms.sendMessages===false)return bad("送信権限がありません",403);const b=await body(request),mid=id(),ts=now();await run(stmt(env.DB_COMMUNITY,"INSERT INTO community_messages(id,channel_id,author_id,body,media_json,reply_to,payload,created_at) VALUES(?,?,?,?,?,?,?,?)",mid,channelId,u.id,String(b.text||"").slice(0,5000),JSON.stringify(b.img?[b.img]:[]),b.replyTo||null,"{}",ts));return json({id:mid,uid:u.id,name:u.name,handle:u.handle,text:b.text||"",img:b.img||"",ts,mine:true},201);}
 if(p==="/notifications"&&m==="GET"){const rows=await all(stmt(env.DB_SOCIAL,"SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100",u.id));return json(rows.map(r=>({id:r.id,text:r.body,ts:r.created_at,read:!!r.read_at,kind:r.kind,...JSON.parse(r.payload||"{}")})));}
 if(p==="/notifications/read"&&m==="POST"){await run(stmt(env.DB_SOCIAL,"UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL",now(),u.id));return json({ok:true});}
 x=p.match(/^\/users\/([^/]+)$/);
 if(x&&m==="GET"){const target=await resolveUserId(env,x[1]);if(!target)return bad("ユーザーが見つかりません",404);if(await blocked(env,u.id,target))return bad("ブロック中のユーザーです",403);const person=await first(stmt(env.DB_SOCIAL,"SELECT * FROM user_profiles WHERE id=?",target));const counts=await first(stmt(env.DB_SOCIAL,"SELECT (SELECT COUNT(*) FROM follows WHERE followed_id=?) AS followers,(SELECT COUNT(*) FROM follows WHERE follower_id=?) AS following,(SELECT COUNT(*) FROM posts WHERE author_id=?) AS posts",target,target,target));const relation=!!await first(stmt(env.DB_SOCIAL,"SELECT 1 FROM follows WHERE follower_id=? AND followed_id=?",u.id,target));return json({id:person.id,name:person.name,handle:person.handle,avatar:person.avatar_url,bio:person.bio,link:person.website,followers:counts.followers,following:counts.following,posts:counts.posts,isMe:target===u.id,isFollowing:relation});}
 x=p.match(/^\/users\/([^/]+)\/follow$/);
 if(x&&(m==="PUT"||m==="DELETE")){const target=await resolveUserId(env,x[1]);if(!target)return bad("ユーザーが見つかりません",404);if(target===u.id)return bad("自分自身はフォローできません");if(await blocked(env,u.id,target))return bad("ブロック関係があるため操作できません",403);if(m==="PUT"){await run(stmt(env.DB_SOCIAL,"INSERT OR IGNORE INTO follows(follower_id,followed_id,created_at) VALUES(?,?,?)",u.id,target,now()));await notify(env,target,u.id,"follow",u.name+"さんがあなたをフォローしました");}else await run(stmt(env.DB_SOCIAL,"DELETE FROM follows WHERE follower_id=? AND followed_id=?",u.id,target));return json({ok:true});}
 if(p==="/users"&&m==="GET"){const q=url.searchParams.get("q")||"",like="%"+q+"%";const rows=await all(stmt(env.DB_SOCIAL,"SELECT p.id,p.handle,p.name,p.avatar_url,(SELECT COUNT(*) FROM follows f WHERE f.follower_id=? AND f.followed_id=p.id) AS is_following FROM user_profiles p WHERE p.id<>? AND (?='' OR p.handle LIKE ? OR p.name LIKE ?) ORDER BY p.updated_at DESC LIMIT 50",u.id,u.id,q,like,like));const visible=[];for(const person of rows)if(!await blocked(env,u.id,person.id))visible.push({id:person.id,handle:person.handle,name:person.name,avatar:person.avatar_url,isFollowing:!!person.is_following});return json(visible);}
 x=p.match(/^\/users\/([^/]+)\/block$/);
 if(x&&(m==="PUT"||m==="DELETE")){if(m==="PUT")await run(stmt(env.DB_SOCIAL,"INSERT OR IGNORE INTO blocks(blocker_id,blocked_id,created_at) VALUES(?,?,?)",u.id,x[1],now()));else await run(stmt(env.DB_SOCIAL,"DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?",u.id,x[1]));return json({ok:true});}
 if(p==="/reports"&&m==="POST"){const b=await body(request);await run(stmt(env.DB_SOCIAL,"INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES(?,?,?,?,?,?)",id(),u.id,String(b.type||"post"),String(b.id||""),String(b.reason||"その他").slice(0,500),now()));return json({ok:true},201);}
 if(p==="/uploads"&&m==="POST"){if(!env.CLOUDINARY_CLOUD_NAME||!env.CLOUDINARY_UPLOAD_PRESET)return bad("Cloudinary設定が未完了です",503);const form=new FormData();form.append("file",new Blob([await request.arrayBuffer()],{type:request.headers.get("content-type")||"application/octet-stream"}));form.append("upload_preset",env.CLOUDINARY_UPLOAD_PRESET);const r=await fetch("https://api.cloudinary.com/v1_1/"+env.CLOUDINARY_CLOUD_NAME+"/auto/upload",{method:"POST",body:form});const data=await parse(r);if(!r.ok)return bad("Cloudinaryへのアップロードに失敗しました",502);return json({url:data.secure_url});}
 return bad("未対応のAPIルートです: "+m+" "+p,404);
}
export default {async fetch(request,env){
 const origin=env.ALLOWED_ORIGIN||"*";
 if(request.method==="OPTIONS")return cors(new Response(null,{status:204}),origin);
 const url=new URL(request.url);
 if(url.pathname==="/api/health")return cors(json({app:"kuro-sns",status:"ok",backend:"cloudflare-d1"}),origin);
 try{
  const user=await auth(request,env);
  const realtime=url.pathname.match(/^\/api\/realtime\/(dm|group|channel):([A-Za-z0-9_-]+)$/);
  if(realtime){
   const [,kind,roomId]=realtime;
   let allowed=false;
   if(kind==="dm")allowed=!!await first(stmt(env.DB_DM,"SELECT 1 FROM direct_participants WHERE conversation_id=? AND user_id=?",roomId,user.id));
   if(kind==="group")allowed=!!await first(stmt(env.DB_GROUP,"SELECT 1 FROM group_members WHERE group_id=? AND user_id=? AND left_at IS NULL",roomId,user.id));
   if(kind==="channel")allowed=!!await first(stmt(env.DB_COMMUNITY,"SELECT 1 FROM community_channels c JOIN community_members m ON m.community_id=c.community_id WHERE c.id=? AND m.user_id=?",roomId,user.id));
   if(!allowed)return bad("リアルタイムルームに参加していません",403);
   const stub=env.REALTIME.get(env.REALTIME.idFromName(kind+":"+roomId));
   const target=new URL(request.url);target.pathname="/ws";target.searchParams.set("userId",user.id);
   return await stub.fetch(new Request(target.toString(),request));
  }
  return cors(await route(request,env,user),origin);
 }
 catch(e){return cors(json({error:e.message||"Internal Server Error"},e.status||500),origin);}
}};
export class RealtimeHub {
 constructor(state,env){this.state=state;this.env=env;this.sessions=new Map();}
 async fetch(request){
  if(request.headers.get("Upgrade")!=="websocket")return new Response("WebSocket required",{status:426});
  const pair=new WebSocketPair(),client=pair[0],server=pair[1];server.accept();
  const userId=new URL(request.url).searchParams.get("userId")||"anonymous";
  this.sessions.set(server,{userId});server.addEventListener("message",event=>{let data;try{data=JSON.parse(event.data)}catch{return;}if(data.type==="ping")server.send(JSON.stringify({type:"pong",at:Date.now()}));if(data.type==="typing"||data.type==="presence"){const packet=JSON.stringify({...data,userId,at:Date.now()});for(const [socket,meta] of this.sessions)if(socket!==server&&socket.readyState===1)try{socket.send(packet)}catch{}}});
  const cleanup=()=>this.sessions.delete(server);server.addEventListener("close",cleanup);server.addEventListener("error",cleanup);
  return new Response(null,{status:101,webSocket:client});
 }
}
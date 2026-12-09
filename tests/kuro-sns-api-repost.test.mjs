import test from "node:test";
import assert from "node:assert/strict";
import worker from "../cloudflare/kuro-sns-api/worker.js";

const SUPABASE_URL="https://example.supabase.co";
const SUPABASE_ANON_KEY="test-publishable-key";
const USER_ID="11111111-1111-4111-8111-111111111111";
const POST_ID="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const authUser={id:USER_ID,email:"test@example.invalid"};
const profileRow={
  id:USER_ID,username:"test_user",display_name:"テストユーザー",bio:"",
  avatar_url:"",website:"",social_links:{},kuro_id:"",updated_at:"2026-12-08T00:00:00.000Z"
};
const jsonResponse=(value,status=200)=>new Response(JSON.stringify(value),{
  status,headers:{"content-type":"application/json"}
});

class FakeD1 {
  constructor({posts=[],isBlocked=false}={}){
    this.posts=new Map(posts.map(post=>[String(post.id),post]));
    this.reposts=new Map();
    this.likes=new Map();
    this.isBlocked=isBlocked;
    this.calls=[];
  }
  prepare(sql){
    const owner=this;
    return {bind(...args){return{
      first:async()=>{
        owner.calls.push({sql,args,kind:"first"});
        if(sql.includes("SELECT author_id FROM posts WHERE id=?"))return owner.posts.get(String(args[0]))||null;
        if(sql.includes("INSERT OR IGNORE INTO post_reactions")){
          const [userId,postId,reaction,createdAt]=args,key=String(userId)+":"+String(postId)+":"+String(reaction);
          if(owner.likes.has(key))return null;
          owner.likes.set(key,{userId:String(userId),postId:String(postId),reaction:String(reaction),createdAt});
          return {user_id:String(userId)};
        }
        if(sql.includes("SELECT 1 AS liked FROM post_reactions")){
          return owner.likes.has(String(args[0])+":"+String(args[1])+":like")?{liked:1}:null;
        }
        if(sql.includes("SELECT COUNT(*) AS n FROM post_reactions")){
          const postId=String(args[0]);
          return {n:[...owner.likes.values()].filter(row=>row.postId===postId&&row.reaction==="like").length};
        }
        if(sql.includes("SELECT 1 AS reposted FROM post_reposts")){
          return owner.reposts.has(String(args[0])+":"+String(args[1]))?{reposted:1}:null;
        }
        if(sql.includes("SELECT COUNT(*) AS n FROM post_reposts")){
          const postId=String(args[0]);
          return {n:[...owner.reposts.values()].filter(row=>row.postId===postId).length};
        }
        if(sql.includes("SELECT 1 FROM blocks"))return owner.isBlocked?{blocked:1}:null;
        throw new Error("Unexpected D1 first query: "+sql);
      },
      run:async()=>{
        owner.calls.push({sql,args,kind:"run"});
        if(sql.includes("INSERT OR IGNORE INTO post_reposts")){
          const [userId,postId,createdAt]=args,key=String(userId)+":"+String(postId);
          if(!owner.reposts.has(key))owner.reposts.set(key,{userId:String(userId),postId:String(postId),createdAt});
          return {success:true};
        }
        if(sql.includes("DELETE FROM post_reactions")){
          owner.likes.delete(String(args[0])+":"+String(args[1])+":like");
          return {success:true};
        }
        if(sql.includes("DELETE FROM post_reposts")){
          owner.reposts.delete(String(args[0])+":"+String(args[1]));
          return {success:true};
        }
        throw new Error("Unexpected D1 write query: "+sql);
      },
      all:async()=>({results:[]})
    }}};
  }
}

function mockSupabase(t){
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(input,init={})=>{
    const url=new URL(typeof input==="string"?input:input.url);
    if(url.pathname==="/auth/v1/user")return jsonResponse(authUser);
    if(url.pathname==="/rest/v1/profiles")return jsonResponse([profileRow]);
    throw new Error("Unexpected Supabase request: "+url.pathname+" "+(init.method||"GET"));
  };
  t.after(()=>{globalThis.fetch=originalFetch});
}

async function repostRequest(db,method,postId=POST_ID){
  return worker.fetch(new Request("https://example.test/api/posts/"+postId+"/repost",{
    method,
    headers:{authorization:"Bearer verified-access-token","content-type":"application/json"}
  }),{
    SUPABASE_URL,SUPABASE_ANON_KEY,
    DB_POSTS:db,
    DB_SOCIAL:new FakeD1()
  });
}

async function likeRequest(db,likesDb,method,postId=POST_ID,socialDb=new FakeD1()){
  return worker.fetch(new Request("https://example.test/api/posts/"+postId+"/like",{
    method,
    headers:{authorization:"Bearer verified-access-token","content-type":"application/json"}
  }),{
    SUPABASE_URL,SUPABASE_ANON_KEY,
    DB_POSTS:db,DB_LIKES:likesDb,DB_SOCIAL:socialDb
  });
}

test("repost PUT is idempotent and returns the confirmed count and state",async t=>{
  mockSupabase(t);
  const db=new FakeD1({posts:[{id:POST_ID,author_id:"22222222-2222-4222-8222-222222222222"}]});

  const first=await repostRequest(db,"PUT");
  assert.equal(first.status,200);
  assert.deepEqual(await first.json(),{ok:true,reposted:true,reposts:1});

  const duplicate=await repostRequest(db,"PUT");
  assert.equal(duplicate.status,200);
  assert.deepEqual(await duplicate.json(),{ok:true,reposted:true,reposts:1});
  assert.equal(db.reposts.size,1);
});

test("repost DELETE removes only the current user's repost and returns the updated count",async t=>{
  mockSupabase(t);
  const db=new FakeD1({posts:[{id:POST_ID,author_id:"22222222-2222-4222-8222-222222222222"}]});

  await repostRequest(db,"PUT");
  const response=await repostRequest(db,"DELETE");
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true,reposted:false,reposts:0});
  assert.equal(db.reposts.size,0);
});

test("repost rejects a missing post without creating an orphan row",async t=>{
  mockSupabase(t);
  const db=new FakeD1();

  const response=await repostRequest(db,"PUT");
  assert.equal(response.status,404);
  assert.deepEqual(await response.json(),{error:"投稿が見つかりません"});
  assert.equal(db.reposts.size,0);
});

test("repost rejects a post blocked by either account",async t=>{
  mockSupabase(t);
  const db=new FakeD1({posts:[{id:POST_ID,author_id:"22222222-2222-4222-8222-222222222222"}]});
  const socialDb=new FakeD1({isBlocked:true});
  const response=await worker.fetch(new Request("https://example.test/api/posts/"+POST_ID+"/repost",{
    method:"PUT",headers:{authorization:"Bearer verified-access-token"}
  }),{
    SUPABASE_URL,SUPABASE_ANON_KEY,DB_POSTS:db,DB_SOCIAL:socialDb
  });
  assert.equal(response.status,404);
  assert.deepEqual(await response.json(),{error:"この投稿は操作できません"});
  assert.equal(db.reposts.size,0);
});

test("like PUT is idempotent and returns the confirmed count and state",async t=>{
  mockSupabase(t);
  const db=new FakeD1({posts:[{id:POST_ID,author_id:USER_ID}]});
  const likesDb=new FakeD1();

  const first=await likeRequest(db,likesDb,"PUT");
  assert.equal(first.status,200);
  assert.deepEqual(await first.json(),{ok:true,liked:true,likes:1});

  const duplicate=await likeRequest(db,likesDb,"PUT");
  assert.equal(duplicate.status,200);
  assert.deepEqual(await duplicate.json(),{ok:true,liked:true,likes:1});
  assert.equal(likesDb.likes.size,1);
});

test("like DELETE removes the current user's like and returns the updated count",async t=>{
  mockSupabase(t);
  const db=new FakeD1({posts:[{id:POST_ID,author_id:USER_ID}]});
  const likesDb=new FakeD1();

  await likeRequest(db,likesDb,"PUT");
  const response=await likeRequest(db,likesDb,"DELETE");
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true,liked:false,likes:0});
  assert.equal(likesDb.likes.size,0);
});

test("like rejects a missing post without creating a reaction",async t=>{
  mockSupabase(t);
  const likesDb=new FakeD1();

  const response=await likeRequest(new FakeD1(),likesDb,"PUT");
  assert.equal(response.status,404);
  assert.deepEqual(await response.json(),{error:"投稿が見つかりません"});
  assert.equal(likesDb.likes.size,0);
});

test("like rejects a post blocked by either account",async t=>{
  mockSupabase(t);
  const db=new FakeD1({posts:[{id:POST_ID,author_id:"22222222-2222-4222-8222-222222222222"}]});
  const likesDb=new FakeD1();
  const response=await likeRequest(db,likesDb,"PUT",POST_ID,new FakeD1({isBlocked:true}));
  assert.equal(response.status,404);
  assert.deepEqual(await response.json(),{error:"この投稿は操作できません"});
  assert.equal(likesDb.likes.size,0);
});

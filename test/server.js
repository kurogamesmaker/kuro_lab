#!/usr/bin/env node
/* Kuro SNS server — 依存パッケージなし (Node 18+)
 *   node server.js  →  http://localhost:3000
 *   環境変数: PORT=3000  DATA_DIR=./data
 * kuro-sns.html を同じフォルダに置くと / で配信します。データは data/db.json と data/uploads に保存されます。 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const PORT = +process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const UP = path.join(DATA, 'uploads'), DBF = path.join(DATA, 'db.json');
fs.mkdirSync(UP, { recursive: true });

const now = () => Date.now();
const nid = () => now().toString(36) + crypto.randomBytes(4).toString('hex');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const len = s => [...String(s)].length;

/* ---------- データ ---------- */
let db = { users: [], posts: [], stories: [], follows: [], likes: [], reposts: [], saves: [], comms: [], channels: [], chmsgs: [], convs: [], msgs: [], notifs: [], sessions: [], reads: {}, members: [], bans: [] };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DBF, 'utf8')) }; } catch (e) { if (e.code !== 'ENOENT') throw e; }
let wt = null;
const save = () => { clearTimeout(wt); wt = setTimeout(flush, 200); };
function flush() { clearTimeout(wt); const t = DBF + '.tmp'; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DBF); }
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { flush(); process.exit(0); });
if (!db.comms.length) {
  const c = { id: nid(), name: 'みんなの広場', desc: 'だれでも入れる広場です', owner: null, open: true, invite: crypto.randomBytes(5).toString('hex'), ts: now() };
  db.comms.push(c);
  ['雑談', '自己紹介', 'お知らせ'].forEach(n => db.channels.push({ id: nid(), cid: c.id, name: n }));
  save();
}

/* ---------- ユーティリティ ---------- */
const E = (status, msg) => Object.assign(new Error(msg), { status });
const U = id => db.users.find(u => u.id === id);
const UH = h => { h = String(h || '').replace(/^@/, '').toLowerCase(); return db.users.find(u => u.handle.toLowerCase() === h); };
const cnt = (a, f) => { let n = 0; for (const x of a) if (f(x)) n++; return n; };
const HANDLE_RE = /^[A-Za-z0-9_.\u3040-\u30ff\u4e00-\u9fff]{1,20}$/;
const safeImg = u => !u || /^\/api\/files\/[a-z0-9]+\.(png|jpg|gif|webp)$/.test(u);

const hits = new Map();
function limit(key, n, ms) {
  const t = now(), a = (hits.get(key) || []).filter(x => x > t - ms);
  if (a.length >= n) throw E(429, '操作が多すぎます。少し待ってからやり直してください');
  a.push(t); hits.set(key, a);
}
setInterval(() => { const t = now(); for (const [k, a] of hits) if (!a.some(x => x > t - 36e5)) hits.delete(k); }, 6e5).unref();

/* ---------- リアルタイム(SSE) ---------- */
const clients = new Map(); // uid -> Set<res>
function emit(uids) {
  const targets = uids ? uids : [...clients.keys()];
  for (const id of new Set(targets)) for (const r of clients.get(id) || []) r.write('data: {}\n\n');
}
setInterval(() => { for (const set of clients.values()) for (const r of set) r.write(': ping\n\n'); }, 25000).unref();

/* ---------- 表示用の形 ---------- */
const uv = (u, me) => ({
  id: u.id, name: u.name, handle: u.handle, bio: u.bio || '', link: u.link || '', socials: u.socials || {}, avatar: u.avatar || '',
  posts: cnt(db.posts, p => p.uid === u.id && !p.parent),
  followers: cnt(db.follows, f => f.b === u.id), following: cnt(db.follows, f => f.a === u.id),
  isMe: !!me && u.id === me.id, isFollowing: !!me && db.follows.some(f => f.a === me.id && f.b === u.id)
});
const pv = (p, me) => {
  const u = U(p.uid) || { name: '退会したユーザー', handle: 'unknown' };
  const has = a => a.some(x => x.pid === p.id && x.uid === me);
  return {
    id: p.id, uid: p.uid, name: u.name, handle: u.handle, avatar: u.avatar || '', text: p.text, img: p.img || '', ts: p.ts,
    likes: cnt(db.likes, x => x.pid === p.id), reposts: cnt(db.reposts, x => x.pid === p.id), replies: cnt(db.posts, x => x.parent === p.id),
    liked: has(db.likes), reposted: has(db.reposts), saved: has(db.saves), mine: p.uid === me
  };
};
const cv = (c, me) => {
  const o = U(c.a === me ? c.b : c.a), ms = db.msgs.filter(m => m.cid === c.id), l = ms[ms.length - 1], rd = db.reads[c.id + ':' + me] || 0;
  return { id: c.id, name: o ? o.name : '退会したユーザー', handle: o ? o.handle : '', avatar: o ? o.avatar || '' : '', last: l ? (l.text || '[画像]') : '', ts: l ? l.ts : c.ts, unread: ms.filter(m => m.from !== me && m.ts > rd).length };
};
function notify(to, actor, key, text, extra) {
  if (!to || to === actor) return;
  if (key && db.notifs.some(n => n.key === key)) return;
  db.notifs.push({ id: nid(), uid: to, key, text, ts: now(), read: false, ...extra });
  if (db.notifs.length > 20000) db.notifs = db.notifs.slice(-15000);
  emit([to]);
}

/* ---------- 認証 ---------- */
function newSession(uid) {
  const t = crypto.randomBytes(32).toString('hex'), tt = now();
  db.sessions = db.sessions.filter(s => s.exp > tt);
  db.sessions.push({ h: sha(t), uid, exp: tt + 30 * 864e5 }); save(); return t;
}
function tokenOf(ctx) { const a = ctx.req.headers.authorization || ''; return a.startsWith('Bearer ') ? a.slice(7) : ctx.q.get('token') || ''; }
function auth(ctx) {
  const t = tokenOf(ctx);
  const s = t && db.sessions.find(x => x.h === sha(t) && x.exp > now()), u = s && U(s.uid);
  if (!u) throw E(401, 'ログインが必要です');
  return u;
}
async function body(ctx, max = 2e6) {
  const bufs = []; let n = 0;
  for await (const c of ctx.req) { n += c.length; if (n > max) throw E(413, 'データが大きすぎます'); bufs.push(c); }
  return Buffer.concat(bufs);
}
async function json(ctx) {
  try { const o = JSON.parse((await body(ctx, 1e6)).toString() || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { if (e.status) throw e; throw E(400, '不正なリクエストです'); }
}
const str = (v, max, label) => { v = typeof v === 'string' ? v.trim() : ''; if (len(v) > max) throw E(400, label + 'は' + max + '文字までです'); return v; };

/* ---------- ルート ---------- */
const routes = [], R = (m, re, fn) => routes.push([m, re, fn]);
const HANDLED = Symbol('handled');

R('GET', /^\/health$/, () => ({ app: 'kuro-sns' }));

R('POST', /^\/login$/, async ctx => {
  limit('login:' + ctx.ip, 15, 6e4);
  const b = await json(ctx), name = str(b.name, 20, '名前'), handle = String(b.handle || '').replace(/^@/, ''), pw = typeof b.password === 'string' ? b.password : '';
  if (!name || !HANDLE_RE.test(handle)) throw E(400, 'IDは英数字・日本語・_ . で20文字までです');
  if (pw.length < 6 || pw.length > 128) throw E(400, 'パスワードは6〜128文字です');
  let u = UH(handle);
  if (u) {
    const h = await scrypt(pw, Buffer.from(u.salt, 'hex'), 64);
    if (!crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'))) throw E(401, 'IDまたはパスワードが違います');
  } else {
    limit('signup:' + ctx.ip, 5, 36e5);
    const salt = crypto.randomBytes(16);
    u = { id: nid(), name, handle, bio: '', link: '', avatar: '', salt: salt.toString('hex'), hash: (await scrypt(pw, salt, 64)).toString('hex'), ts: now() };
    db.users.push(u);
    for (const c of db.comms) if (c.open && !c.owner) c.owner = u.id;
    ensureOpen(u);
    notify(u.id, null, null, 'Kuro SNS へようこそ! まずはプロフィールを整えて、最初の投稿をしてみましょう。', {});
  }
  return { token: newSession(u.id), user: uv(u, u) };
});
R('GET', /^\/me$/, ctx => { const me = auth(ctx); return uv(me, me); });
R('PATCH', /^\/me$/, async ctx => {
  const me = auth(ctx), b = await json(ctx);
  if (b.name !== undefined) { const n = str(b.name, 20, '名前'); if (!n) throw E(400, '名前を入力してください'); me.name = n; }
  if (b.bio !== undefined) me.bio = str(b.bio, 160, '自己紹介');
  if (b.link !== undefined) { const l = str(b.link, 200, 'リンク'); if (l && !/^https?:\/\/[^\s]+$/.test(l)) throw E(400, 'リンクは http(s):// で始めてください'); me.link = l; }
  if (b.socials !== undefined) {
    if (!b.socials || typeof b.socials !== 'object' || Array.isArray(b.socials)) throw E(400, 'SNSリンクの形式が不正です');
    const rules = {
      x: /^https:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[^\s]+$/i,
      instagram: /^https:\/\/(?:www\.)?instagram\.com\/[^\s]+$/i,
      discord: /^https:\/\/(?:discord\.gg|discord\.com)\/[^\s]+$/i,
      line: /^https:\/\/line\.me\/[^\s]+$/i
    };
    const links = { ...(me.socials || {}) };
    for (const key of Object.keys(rules)) if (Object.prototype.hasOwnProperty.call(b.socials, key)) {
      const value = str(b.socials[key], 200, key + 'のURL');
      if (value && !rules[key].test(value)) throw E(400, key + 'の公式URLを入力してください');
      links[key] = value;
    }
    me.socials = links;
  }
  if (b.avatar !== undefined) { if (!safeImg(b.avatar)) throw E(400, '画像が不正です'); me.avatar = b.avatar || ''; }
  save(); emit(); return uv(me, me);
});

async function checkPw(u, pw) {
  if (typeof pw !== 'string' || !pw) throw E(400, 'パスワードを入力してください');
  const h = await scrypt(pw, Buffer.from(u.salt, 'hex'), 64);
  if (!crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'))) throw E(403, 'パスワードが違います');
}
R('POST', /^\/me\/password$/, async ctx => {
  const me = auth(ctx); limit('pw:' + me.id, 10, 36e5);
  const b = await json(ctx), np = typeof b.new === 'string' ? b.new : '';
  await checkPw(me, b.old);
  if (np.length < 6 || np.length > 128) throw E(400, '新しいパスワードは6〜128文字です');
  const salt = crypto.randomBytes(16); me.salt = salt.toString('hex'); me.hash = (await scrypt(np, salt, 64)).toString('hex');
  const cur = sha(tokenOf(ctx)); db.sessions = db.sessions.filter(x => x.uid !== me.id || x.h === cur); save(); return null;
});
R('DELETE', /^\/me$/, async ctx => {
  const me = auth(ctx); limit('del:' + me.id, 5, 36e5);
  await checkPw(me, (await json(ctx)).password); purgeUser(me.id); return null;
});


/* ---------- ストーリー(24時間で自動失効) ---------- */
R('GET', /^\/stories$/, ctx => {
  const me = auth(ctx), active = (db.stories || []).filter(s => s.expiresAt > now());
  if (active.length !== (db.stories || []).length) { db.stories = active; save(); }
  return active.sort((a, b) => b.ts - a.ts).map(s => {
    const u = U(s.uid) || {};
    return { id: s.id, uid: s.uid, name: u.name || s.name || '退会したユーザー',
      handle: u.handle || s.handle || '', avatar: u.avatar || '', text: s.text || '',
      img: s.img || '', ts: s.ts, expiresAt: s.expiresAt, mine: s.uid === me.id };
  });
});
R('POST', /^\/stories$/, async ctx => {
  const me = auth(ctx); limit('story:' + me.id, 20, 864e5);
  const b = await json(ctx), text = str(b.text, 160, 'ストーリー'), img = b.img || '';
  if (!safeImg(img)) throw E(400, '画像が不正です');
  if (!text && !img) throw E(400, '文章か画像を追加してください');
  const ts = now(), story = { id: nid(), uid: me.id, text, img, ts, expiresAt: ts + 864e5 };
  db.stories.push(story); save(); emit();
  return { ...story, name: me.name, handle: me.handle, avatar: me.avatar || '', mine: true };
});
R('DELETE', /^\/stories\/([^/]+)$/, ctx => {
  const me = auth(ctx), s = (db.stories || []).find(x => x.id === ctx.params[0]);
  if (!s) throw E(404, 'ストーリーが見つかりません');
  if (s.uid !== me.id) throw E(403, '自分のストーリーだけ削除できます');
  db.stories = db.stories.filter(x => x.id !== s.id); save(); emit();
  return null;
});

R('GET', /^\/posts$/, ctx => {
  const me = auth(ctx), q = (ctx.q.get('q') || '').toLowerCase().trim(), author = ctx.q.get('author'), tab = ctx.q.get('tab'), i = Math.max(0, +ctx.q.get('cursor') || 0);
  const fol = new Set(db.follows.filter(f => f.a === me.id).map(f => f.b)); fol.add(me.id);
  const sv = new Set(db.saves.filter(s => s.uid === me.id).map(s => s.pid));
  const a = db.posts.filter(p => !p.parent && (!author || p.uid === author) && (!q || p.text.toLowerCase().includes(q)) &&
    (tab !== 'following' || fol.has(p.uid)) && (tab !== 'saved' || sv.has(p.id))).sort((x, y) => y.ts - x.ts);
  return { items: a.slice(i, i + 20).map(p => pv(p, me.id)), next: a.length > i + 20 ? String(i + 20) : null };
});
R('POST', /^\/posts$/, async ctx => {
  const me = auth(ctx); limit('post:' + me.id, 30, 6e4);
  const b = await json(ctx), text = str(b.text, 200, '投稿'), img = b.img || '';
  if (!safeImg(img)) throw E(400, '画像が不正です');
  if (!text && !img) throw E(400, '内容を入力してください');
  let par = null;
  if (b.parent) { par = db.posts.find(x => x.id === b.parent); if (!par) throw E(404, '返信先の投稿が見つかりません'); }
  const p = { id: nid(), uid: me.id, text, img, ts: now(), parent: par ? par.id : null };
  db.posts.push(p);
  const told = new Set();
  if (par) { told.add(par.uid); notify(par.uid, me.id, null, me.name + 'さんがあなたの投稿に返信しました', { postId: par.id }); }
  for (const m of text.matchAll(/@([A-Za-z0-9_.\u3040-\u30ff\u4e00-\u9fff]+)/g)) {
    const u = UH(m[1]); if (u && !told.has(u.id)) { told.add(u.id); notify(u.id, me.id, null, me.name + 'さんがあなたをメンションしました', { postId: par ? par.id : p.id }); }
  }
  save(); emit(); return pv(p, me.id);
});
R('GET', /^\/posts\/([^/]+)$/, ctx => {
  const me = auth(ctx), p = db.posts.find(x => x.id === ctx.params[0]);
  if (!p) throw E(404, '投稿が見つかりません');
  return { post: pv(p, me.id), replies: db.posts.filter(x => x.parent === p.id).sort((a, b) => a.ts - b.ts).map(x => pv(x, me.id)) };
});
R('DELETE', /^\/posts\/([^/]+)$/, ctx => {
  const me = auth(ctx), p = db.posts.find(x => x.id === ctx.params[0]);
  if (!p) throw E(404, '投稿が見つかりません');
  if (p.uid !== me.id) throw E(403, '自分の投稿だけ削除できます');
  const gone = new Set([p.id, ...db.posts.filter(x => x.parent === p.id).map(x => x.id)]);
  db.posts = db.posts.filter(x => !gone.has(x.id));
  for (const k of ['likes', 'reposts', 'saves']) db[k] = db[k].filter(x => !gone.has(x.pid));
  db.notifs = db.notifs.filter(n => !gone.has(n.postId));
  save(); emit(); return null;
});
const KINDS = { like: ['likes', '投稿にいいねしました'], repost: ['reposts', '投稿をリポストしました'], save: ['saves', null] };
for (const m of ['PUT', 'DELETE']) R(m, /^\/posts\/([^/]+)\/(like|repost|save)$/, ctx => {
  const me = auth(ctx); limit('react:' + me.id, 120, 6e4);
  const p = db.posts.find(x => x.id === ctx.params[0]);
  if (!p) throw E(404, '投稿が見つかりません');
  const [k, msg] = KINDS[ctx.params[1]], has = db[k].some(x => x.pid === p.id && x.uid === me.id);
  if (ctx.req.method === 'PUT' && !has) {
    db[k].push({ pid: p.id, uid: me.id, ts: now() });
    if (msg) notify(p.uid, me.id, ctx.params[1] + ':' + me.id + ':' + p.id, me.name + 'さんがあなたの' + msg, { postId: p.id });
  } else if (ctx.req.method === 'DELETE' && has) db[k] = db[k].filter(x => !(x.pid === p.id && x.uid === me.id));
  save(); if (k !== 'saves') emit(); return null;
});
R('GET', /^\/trends$/, ctx => {
  auth(ctx); const since = now() - 7 * 864e5, c = new Map();
  for (const p of db.posts) if (!p.parent && p.ts > since) for (const t of new Set([...p.text.matchAll(/#([^\s#@]+)/g)].map(m => m[1].toLowerCase()))) c.set(t, (c.get(t) || 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, n]) => ({ tag: '#' + t, count: n }));
});

R('GET', /^\/users$/, ctx => {
  const me = auth(ctx), q = (ctx.q.get('q') || '').toLowerCase().trim();
  const fol = new Set(db.follows.filter(f => f.a === me.id).map(f => f.b));
  return db.users.filter(u => u.id !== me.id && (!q || u.name.toLowerCase().includes(q) || u.handle.toLowerCase().includes(q)))
    .sort((a, b) => (fol.has(a.id) - fol.has(b.id)) || b.ts - a.ts).slice(0, 8).map(u => uv(u, me));
});
R('GET', /^\/users\/([^/]+)$/, ctx => { const me = auth(ctx), u = UH(ctx.params[0]); if (!u) throw E(404, 'ユーザーが見つかりません'); return uv(u, me); });
for (const m of ['PUT', 'DELETE']) R(m, /^\/users\/([^/]+)\/follow$/, ctx => {
  const me = auth(ctx); limit('follow:' + me.id, 60, 6e4);
  const u = UH(ctx.params[0]); if (!u) throw E(404, 'ユーザーが見つかりません');
  if (u.id === me.id) throw E(400, '自分はフォローできません');
  const has = db.follows.some(f => f.a === me.id && f.b === u.id);
  if (ctx.req.method === 'PUT' && !has) { db.follows.push({ a: me.id, b: u.id }); notify(u.id, me.id, 'follow:' + me.id + ':' + u.id, me.name + 'さんにフォローされました', { handle: me.handle }); }
  else if (ctx.req.method === 'DELETE') db.follows = db.follows.filter(f => !(f.a === me.id && f.b === u.id));
  save(); emit([u.id, me.id]); return null;
});

/* ---------- コミュニティ(招待制・役割つき) ---------- */
const ROLE = { owner: 4, admin: 3, moderator: 2, member: 1 };
const code = () => crypto.randomBytes(5).toString('hex');
const mem = (cid, uid) => db.members.find(m => m.cid === cid && m.uid === uid);
const memberIds = cid => db.members.filter(m => m.cid === cid).map(m => m.uid);
const peers = uid => { const cs = new Set(db.members.filter(m => m.uid === uid).map(m => m.cid)); return db.members.filter(m => cs.has(m.cid)).map(m => m.uid); };
function joinComm(c, uid, role) {
  db.members.push({ cid: c.id, uid, role, ts: now() });
  for (const ch of db.channels) if (ch.cid === c.id) db.reads['ch:' + ch.id + ':' + uid] = now();
}
function ensureOpen(me) {
  let ch = false;
  for (const c of db.comms) if (c.open && !mem(c.id, me.id) && !db.bans.some(b => b.cid === c.id && b.uid === me.id)) { joinComm(c, me.id, c.owner === me.id ? 'owner' : 'member'); ch = true; }
  if (ch) save();
}
function commOf(id) { const c = db.comms.find(x => x.id === id); if (!c) throw E(404, 'コミュニティが見つかりません'); return c; }
function needMember(me, cid) { const c = commOf(cid), m = mem(cid, me.id); if (!m) throw E(403, 'このコミュニティのメンバーではありません'); return [c, m]; }
function needRole(me, cid, min) { const r = needMember(me, cid); if (ROLE[r[1].role] < ROLE[min]) throw E(403, 'この操作の権限がありません'); return r; }
function chOf(id) { const ch = db.channels.find(x => x.id === id); if (!ch) throw E(404, 'チャンネルが見つかりません'); return ch; }
const chUnread = (ch, uid) => { const rd = db.reads['ch:' + ch.id + ':' + uid] || 0; return cnt(db.chmsgs, m => m.chid === ch.id && m.uid !== uid && m.ts > rd); };
const cmv = (c, me) => ({ id: c.id, name: c.name, desc: c.desc || '', role: mem(c.id, me.id).role, open: !!c.open, invite: c.invite, members: cnt(db.members, x => x.cid === c.id), unread: db.channels.filter(h => h.cid === c.id).reduce((a, h) => a + chUnread(h, me.id), 0) });
function dropComm(cid) {
  const ids = new Set(db.channels.filter(c => c.cid === cid).map(c => c.id));
  db.chmsgs = db.chmsgs.filter(m => !ids.has(m.chid)); db.channels = db.channels.filter(c => c.cid !== cid);
  db.members = db.members.filter(m => m.cid !== cid); db.bans = db.bans.filter(b => b.cid !== cid); db.comms = db.comms.filter(c => c.id !== cid);
  for (const k of Object.keys(db.reads)) if (k.startsWith('ch:') && ids.has(k.split(':')[1])) delete db.reads[k];
}
function purgeUser(id) {
  const ps = peers(id);
  for (const c of db.comms.filter(c => c.owner === id)) {
    const next = db.members.filter(m => m.cid === c.id && m.uid !== id).sort((a, b) => ROLE[b.role] - ROLE[a.role] || a.ts - b.ts)[0];
    if (next) { next.role = 'owner'; c.owner = next.uid; } else dropComm(c.id);
  }
  const mine = new Set(db.posts.filter(p => p.uid === id).map(p => p.id));
  const gone = new Set(db.posts.filter(p => mine.has(p.id) || mine.has(p.parent)).map(p => p.id));
  db.posts = db.posts.filter(p => !gone.has(p.id));
  db.stories = (db.stories || []).filter(s => s.uid !== id);
  for (const k of ['likes', 'reposts', 'saves']) db[k] = db[k].filter(x => x.uid !== id && !gone.has(x.pid));
  db.follows = db.follows.filter(f => f.a !== id && f.b !== id);
  db.members = db.members.filter(m => m.uid !== id); db.bans = db.bans.filter(b => b.uid !== id);
  db.chmsgs = db.chmsgs.filter(m => m.uid !== id);
  const cc = new Set(db.convs.filter(c => c.a === id || c.b === id).map(c => c.id));
  db.convs = db.convs.filter(c => !cc.has(c.id)); db.msgs = db.msgs.filter(m => !cc.has(m.cid));
  db.notifs = db.notifs.filter(n => n.uid !== id && !gone.has(n.postId));
  db.sessions = db.sessions.filter(x => x.uid !== id); db.users = db.users.filter(u => u.id !== id);
  for (const k of Object.keys(db.reads)) if (k.endsWith(':' + id)) delete db.reads[k];
  for (const r of clients.get(id) || []) r.end(); clients.delete(id);
  save(); emit(ps.filter(x => x !== id));
}
/* 古いデータの移行: 招待コード・メンバー表がないコミュニティを整える */
for (const c of db.comms) {
  if (!c.invite) c.invite = code();
  if (c.desc === undefined) c.desc = '';
  if (!db.members.some(m => m.cid === c.id)) {
    if (c.owner === null) { c.open = true; if (db.users[0]) c.owner = db.users[0].id; }
    for (const u of db.users) joinComm(c, u.id, c.owner === u.id ? 'owner' : 'member');
  }
}

R('GET', /^\/communities$/, ctx => { const me = auth(ctx); ensureOpen(me); return db.comms.filter(c => mem(c.id, me.id)).map(c => cmv(c, me)); });
R('POST', /^\/communities$/, async ctx => {
  const me = auth(ctx); limit('comm:' + me.id, 5, 36e5);
  const b = await json(ctx), name = str(b.name, 30, 'コミュニティ名'); if (!name) throw E(400, '名前を入力してください');
  const c = { id: nid(), name, desc: str(b.desc, 200, '説明'), owner: me.id, open: false, invite: code(), ts: now() };
  db.comms.push(c); db.channels.push({ id: nid(), cid: c.id, name: '雑談', topic: '' }); joinComm(c, me.id, 'owner'); save(); return cmv(c, me);
});
R('POST', /^\/communities\/join$/, async ctx => {
  const me = auth(ctx); limit('join:' + me.id, 20, 36e5);
  const k = String((await json(ctx)).code || '').trim().toLowerCase(), c = k && db.comms.find(x => x.invite.toLowerCase() === k);
  if (!c) throw E(404, '招待コードが正しくありません');
  if (db.bans.some(b => b.cid === c.id && b.uid === me.id)) throw E(403, 'このコミュニティには参加できません');
  if (!mem(c.id, me.id)) { joinComm(c, me.id, 'member'); save(); emit(memberIds(c.id)); }
  return cmv(c, me);
});
R('PATCH', /^\/communities\/([^/]+)$/, async ctx => {
  const me = auth(ctx), [c] = needRole(me, ctx.params[0], 'moderator'), b = await json(ctx);
  if (b.name !== undefined) { const n = str(b.name, 30, 'コミュニティ名'); if (!n) throw E(400, '名前を入力してください'); c.name = n; }
  if (b.desc !== undefined) c.desc = str(b.desc, 200, '説明');
  save(); emit(memberIds(c.id)); return cmv(c, me);
});
R('DELETE', /^\/communities\/([^/]+)$/, ctx => { const me = auth(ctx), [c] = needRole(me, ctx.params[0], 'owner'), ids = memberIds(c.id); dropComm(c.id); save(); emit(ids); return null; });
R('POST', /^\/communities\/([^/]+)\/leave$/, ctx => {
  const me = auth(ctx), [c, m] = needMember(me, ctx.params[0]);
  if (m.role === 'owner') throw E(400, 'オーナーは抜けられません。オーナーを譲るか、コミュニティを削除してください');
  if (c.open) throw E(400, 'このコミュニティからは抜けられません');
  db.members = db.members.filter(x => x !== m); save(); emit([...memberIds(c.id), me.id]); return null;
});
R('POST', /^\/communities\/([^/]+)\/invite$/, ctx => { const me = auth(ctx), [c] = needRole(me, ctx.params[0], 'moderator'); c.invite = code(); save(); return cmv(c, me); });
R('GET', /^\/communities\/([^/]+)\/members$/, ctx => {
  const me = auth(ctx); needMember(me, ctx.params[0]);
  return db.members.filter(m => m.cid === ctx.params[0]).map(m => { const u = U(m.uid); return u && { id: u.id, name: u.name, handle: u.handle, avatar: u.avatar || '', role: m.role, online: clients.has(u.id) }; })
    .filter(Boolean).sort((a, b) => ROLE[b.role] - ROLE[a.role] || a.name.localeCompare(b.name, 'ja'));
});
R('PUT', /^\/communities\/([^/]+)\/members\/([^/]+)$/, async ctx => {
  const me = auth(ctx), [c, actor] = needRole(me, ctx.params[0], 'moderator'), t = mem(c.id, ctx.params[1]), role = (await json(ctx)).role;
  if (!t || t.uid === me.id) throw E(404, 'メンバーが見つかりません');
  if (!['admin', 'moderator', 'member', 'owner'].includes(role)) throw E(400, '役割が不正です');
  if (role === 'owner') {
    if (actor.role !== 'owner') throw E(403, 'オーナーだけが所有権を譲渡できます');
    actor.role = 'admin'; c.owner = t.uid; t.role = 'owner';
  } else {
    if (actor.role !== 'owner') {
      if (ROLE[t.role] >= ROLE[actor.role] && t.role !== role) throw E(403, '自分と同じか上の役割の人は操作できません');
      if (ROLE[role] > ROLE[actor.role]) throw E(403, '自分より上の役割には変更できません');
    }
    t.role = role;
  }
  save(); emit(memberIds(c.id)); return null;
});
R('DELETE', /^\/communities\/([^/]+)\/members\/([^/]+)$/, ctx => {
  const me = auth(ctx), [c, mm] = needRole(me, ctx.params[0], 'moderator'), t = mem(c.id, ctx.params[1]);
  if (!t || t.uid === me.id) throw E(404, 'メンバーが見つかりません');
  if (ROLE[t.role] >= ROLE[mm.role]) throw E(403, '自分と同じか上の役割の人は操作できません');
  db.members = db.members.filter(x => x !== t);
  if (ctx.q.get('ban') === '1' && !db.bans.some(b => b.cid === c.id && b.uid === t.uid)) db.bans.push({ cid: c.id, uid: t.uid, ts: now() });
  save(); emit([...memberIds(c.id), t.uid]); return null;
});
R('GET', /^\/communities\/([^/]+)\/bans$/, ctx => {
  const me = auth(ctx); needRole(me, ctx.params[0], 'moderator');
  return db.bans.filter(b => b.cid === ctx.params[0]).map(b => { const u = U(b.uid); return u && { id: u.id, name: u.name, handle: u.handle }; }).filter(Boolean);
});
R('DELETE', /^\/communities\/([^/]+)\/bans\/([^/]+)$/, ctx => {
  const me = auth(ctx); needRole(me, ctx.params[0], 'moderator');
  db.bans = db.bans.filter(b => !(b.cid === ctx.params[0] && b.uid === ctx.params[1])); save(); return null;
});
R('GET', /^\/communities\/([^/]+)\/search$/, ctx => {
  const me = auth(ctx); needMember(me, ctx.params[0]);
  const q = (ctx.q.get('q') || '').toLowerCase().trim(); if (!q) return [];
  const chs = new Map(db.channels.filter(c => c.cid === ctx.params[0]).map(c => [c.id, c]));
  return db.chmsgs.filter(m => chs.has(m.chid) && (m.text || '').toLowerCase().includes(q)).slice(-50).reverse().map(m => {
    const u = U(m.uid) || {}; return { id: m.id, chid: m.chid, channel: chs.get(m.chid).name, name: u.name || '退会したユーザー', handle: u.handle || '', avatar: u.avatar || '', text: m.text, ts: m.ts };
  });
});

/* チャンネル */
R('GET', /^\/communities\/([^/]+)\/channels$/, ctx => {
  const me = auth(ctx); needMember(me, ctx.params[0]);
  return db.channels.filter(c => c.cid === ctx.params[0]).map(c => ({ id: c.id, name: c.name, topic: c.topic || '', unread: chUnread(c, me.id) }));
});
R('POST', /^\/communities\/([^/]+)\/channels$/, async ctx => {
  const me = auth(ctx), [c] = needRole(me, ctx.params[0], 'moderator'); limit('chan:' + me.id, 30, 36e5);
  const b = await json(ctx), name = str(b.name, 30, 'チャンネル名'); if (!name) throw E(400, '名前を入力してください');
  if (cnt(db.channels, x => x.cid === c.id) >= 50) throw E(400, 'チャンネルは50個までです');
  const ch = { id: nid(), cid: c.id, name, topic: str(b.topic, 100, 'トピック') }; db.channels.push(ch); save(); emit(memberIds(c.id)); return { id: ch.id, name, topic: ch.topic, unread: 0 };
});
R('PATCH', /^\/channels\/([^/]+)$/, async ctx => {
  const me = auth(ctx), ch = chOf(ctx.params[0]); needRole(me, ch.cid, 'moderator'); const b = await json(ctx);
  if (b.name !== undefined) { const n = str(b.name, 30, 'チャンネル名'); if (!n) throw E(400, '名前を入力してください'); ch.name = n; }
  if (b.topic !== undefined) ch.topic = str(b.topic, 100, 'トピック');
  save(); emit(memberIds(ch.cid)); return null;
});
R('DELETE', /^\/channels\/([^/]+)$/, ctx => {
  const me = auth(ctx), ch = chOf(ctx.params[0]); needRole(me, ch.cid, 'moderator');
  if (cnt(db.channels, x => x.cid === ch.cid) <= 1) throw E(400, '最後のチャンネルは削除できません');
  db.channels = db.channels.filter(x => x !== ch); db.chmsgs = db.chmsgs.filter(m => m.chid !== ch.id);
  for (const k of Object.keys(db.reads)) if (k.startsWith('ch:' + ch.id + ':')) delete db.reads[k];
  save(); emit(memberIds(ch.cid)); return null;
});
const chm = (m, me, mm) => { const u = U(m.uid) || {}; return { id: m.id, uid: m.uid, mine: m.uid === me.id, canDelete: m.uid === me.id || ROLE[mm.role] >= 2, name: u.name || '退会したユーザー', handle: u.handle || '', avatar: u.avatar || '', text: m.text, img: m.img, ts: m.ts, edited: !!m.edited }; };
R('GET', /^\/channels\/([^/]+)\/messages$/, ctx => {
  const me = auth(ctx), ch = chOf(ctx.params[0]), [, mm] = needMember(me, ch.cid);
  db.reads['ch:' + ch.id + ':' + me.id] = now(); save();
  return db.chmsgs.filter(m => m.chid === ch.id).slice(-200).map(m => chm(m, me, mm));
});
R('POST', /^\/channels\/([^/]+)\/messages$/, async ctx => {
  const me = auth(ctx); limit('chmsg:' + me.id, 60, 6e4);
  const ch = chOf(ctx.params[0]); needMember(me, ch.cid);
  const b = await json(ctx), text = str(b.text, 1000, 'メッセージ'), img = b.img || '';
  if (!safeImg(img)) throw E(400, '画像が不正です'); if (!text && !img) throw E(400, '内容を入力してください');
  db.chmsgs.push({ id: nid(), chid: ch.id, uid: me.id, text, img, ts: now() });
  db.reads['ch:' + ch.id + ':' + me.id] = now();
  const told = new Set();
  for (const m of text.matchAll(/@([A-Za-z0-9_.\u3040-\u30ff\u4e00-\u9fff]+)/g)) {
    const u = UH(m[1]); if (u && !told.has(u.id) && mem(ch.cid, u.id)) { told.add(u.id); notify(u.id, me.id, null, me.name + 'さんが #' + ch.name + ' であなたをメンションしました', { handle: me.handle }); }
  }
  save(); emit(memberIds(ch.cid)); return null;
});
R('PATCH', /^\/channels\/([^/]+)\/messages\/([^/]+)$/, async ctx => {
  const me = auth(ctx), ch = chOf(ctx.params[0]); needMember(me, ch.cid);
  const m = db.chmsgs.find(x => x.id === ctx.params[1] && x.chid === ch.id); if (!m) throw E(404, 'メッセージが見つかりません');
  if (m.uid !== me.id) throw E(403, '自分のメッセージだけ編集できます');
  const text = str((await json(ctx)).text, 1000, 'メッセージ'); if (!text) throw E(400, '内容を入力してください');
  m.text = text; m.edited = true; save(); emit(memberIds(ch.cid)); return null;
});
R('DELETE', /^\/channels\/([^/]+)\/messages\/([^/]+)$/, ctx => {
  const me = auth(ctx), ch = chOf(ctx.params[0]), [, mm] = needMember(me, ch.cid);
  const m = db.chmsgs.find(x => x.id === ctx.params[1] && x.chid === ch.id); if (!m) throw E(404, 'メッセージが見つかりません');
  if (m.uid !== me.id && ROLE[mm.role] < 2) throw E(403, '削除する権限がありません');
  db.chmsgs = db.chmsgs.filter(x => x !== m); save(); emit(memberIds(ch.cid)); return null;
});

/* ダイレクトメッセージ */
const myConv = (me, id) => { const c = db.convs.find(x => x.id === id && (x.a === me.id || x.b === me.id)); if (!c) throw E(404, 'トークが見つかりません'); return c; };
R('GET', /^\/conversations$/, ctx => { const me = auth(ctx); return db.convs.filter(c => c.a === me.id || c.b === me.id).map(c => cv(c, me.id)).sort((a, b) => b.ts - a.ts); });
R('POST', /^\/conversations$/, async ctx => {
  const me = auth(ctx), u = UH((await json(ctx)).handle);
  if (!u) throw E(404, 'そのIDのユーザーはいません'); if (u.id === me.id) throw E(400, '自分とはトークできません');
  let c = db.convs.find(x => (x.a === me.id && x.b === u.id) || (x.a === u.id && x.b === me.id));
  if (!c) { c = { id: nid(), a: me.id, b: u.id, ts: now() }; db.convs.push(c); save(); }
  return cv(c, me.id);
});
R('GET', /^\/conversations\/([^/]+)\/messages$/, ctx => {
  const me = auth(ctx), c = myConv(me, ctx.params[0]), o = U(c.a === me.id ? c.b : c.a) || {};
  return db.msgs.filter(m => m.cid === c.id).slice(-300).map(m => ({ id: m.id, mine: m.from === me.id, name: o.name, text: m.text, img: m.img, ts: m.ts }));
});
R('POST', /^\/conversations\/([^/]+)\/messages$/, async ctx => {
  const me = auth(ctx); limit('dm:' + me.id, 60, 6e4);
  const c = myConv(me, ctx.params[0]), b = await json(ctx), text = str(b.text, 1000, 'メッセージ'), img = b.img || '';
  if (!safeImg(img)) throw E(400, '画像が不正です'); if (!text && !img) throw E(400, '内容を入力してください');
  db.msgs.push({ id: nid(), cid: c.id, from: me.id, text, img, ts: now() }); save(); emit([c.a, c.b]); return null;
});
R('POST', /^\/conversations\/([^/]+)\/read$/, ctx => { const me = auth(ctx), c = myConv(me, ctx.params[0]); db.reads[c.id + ':' + me.id] = now(); save(); emit([me.id]); return null; });

/* 通知 */
R('GET', /^\/notifications$/, ctx => {
  const me = auth(ctx);
  return db.notifs.filter(n => n.uid === me.id).slice(-100).reverse().map(n => ({ id: n.id, text: n.text, ts: n.ts, read: n.read, postId: n.postId, handle: n.handle }));
});
R('POST', /^\/notifications\/read$/, ctx => { const me = auth(ctx); db.notifs.forEach(n => { if (n.uid === me.id) n.read = true; }); save(); return null; });

/* 画像アップロード(生バイト) */
const MAGIC = [['png', 'image/png', b => b.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))], ['jpg', 'image/jpeg', b => b[0] === 0xff && b[1] === 0xd8],
  ['gif', 'image/gif', b => b.slice(0, 3).toString() === 'GIF'], ['webp', 'image/webp', b => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP']];
R('POST', /^\/uploads$/, async ctx => {
  const me = auth(ctx); limit('up:' + me.id, 30, 36e5);
  const type = String(ctx.req.headers['content-type'] || '').split(';')[0], m = MAGIC.find(x => x[1] === type);
  if (!m) throw E(415, 'png / jpg / gif / webp の画像だけ使えます');
  const buf = await body(ctx, 5e6);
  if (!m[2](buf)) throw E(415, '画像ファイルではありません');
  const name = nid() + '.' + m[0]; fs.writeFileSync(path.join(UP, name), buf); return { url: '/api/files/' + name };
});

/* リアルタイム */
R('GET', /^\/events$/, ctx => {
  const me = auth(ctx);
  ctx.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  ctx.res.write('retry: 3000\n\n');
  const first = !clients.has(me.id); if (first) clients.set(me.id, new Set()); clients.get(me.id).add(ctx.res);
  if (first) emit(peers(me.id));
  ctx.req.on('close', () => { const s = clients.get(me.id); if (s) { s.delete(ctx.res); if (!s.size) { clients.delete(me.id); emit(peers(me.id)); } } });
  return HANDLED;
});

/* ---------- HTTPサーバー ---------- */
const MIME = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
function send(res, code, data, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}
http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('Content-Security-Policy', CSP);
  try {
    const url = new URL(req.url, 'http://localhost'), p = url.pathname;
    const ip = req.socket.remoteAddress || '';
    if (req.method === 'GET' && (p === '/' || p === '/index.html' || p === '/kuro-sns.html')) {
      return send(res, 200, fs.readFileSync(path.join(__dirname, 'kuro-sns.html')), 'text/html; charset=utf-8');
    }
    const f = /^\/api\/files\/([a-z0-9]+\.(png|jpg|gif|webp))$/.exec(p);
    if (req.method === 'GET' && f) {
      const file = path.join(UP, f[1]);
      if (!fs.existsSync(file)) return send(res, 404, '{"error":"not found"}');
      res.writeHead(200, { 'Content-Type': MIME[f[2]], 'Cache-Control': 'public, max-age=31536000, immutable' });
      return fs.createReadStream(file).pipe(res);
    }
    if (!p.startsWith('/api/')) return send(res, 404, '{"error":"not found"}');
    const ap = p.slice(4);
    for (const [m, re, fn] of routes) {
      if (m !== req.method) continue;
      const mt = re.exec(ap); if (!mt) continue;
      const out = await fn({ req, res, q: url.searchParams, params: mt.slice(1).map(decodeURIComponent), ip });
      if (out === HANDLED) return;
      return out === null || out === undefined ? (res.writeHead(204), res.end()) : send(res, 200, JSON.stringify(out));
    }
    send(res, 404, '{"error":"not found"}');
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, JSON.stringify({ error: e.status ? e.message : 'サーバーでエラーが起きました' }));
  }
}).listen(PORT, () => console.log('Kuro SNS: http://localhost:' + PORT));

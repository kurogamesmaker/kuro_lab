(() => {
  'use strict';
  // This community system is a browser-local prototype. It never calls a community server API.
  const STORE_KEY = 'kuro-sns-community-prototype-v1';
  let store = null, memoryStore = null, delegatesInstalled = false;
  const $ = (s, root = document) => root.querySelector(s);
  const uid = p => (p || 'item') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const me = () => window.Kuro && window.Kuro.me;
  const txt = v => String(v == null ? '' : v);
  const manager = r => ['owner', 'admin', 'moderator'].includes(r);
  const roleLabel = r => ({ owner: 'オーナー', admin: '管理者', moderator: 'モデレーター', member: 'メンバー' }[r] || 'メンバー');

  function toast(message) {
    const t = $('#toast'); if (!t) return;
    t.textContent = message; t.classList.add('show');
    clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove('show'), 2300);
  }
  function readStore() {
    try { const v = localStorage.getItem(STORE_KEY); if (v) return JSON.parse(v); } catch (_) {}
    return memoryStore;
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (_) { memoryStore = store; }
  }
  function channel(name, type, topic) {
    return { id: uid('channel'), name, type, topic: topic || '', messages: [], pinnedMessageId: null };
  }
  function seed(user) {
    const current = { id: txt(user.id) || 'local-user', name: txt(user.name) || 'テストユーザー', handle: txt(user.handle) || 'local_user', avatar: user.avatar || '' };
    const g = { id: 'demo-user-game', name: 'ゲーム開発ノート', handle: 'game_note_demo', avatar: '' };
    const p = { id: 'demo-user-pixel', name: 'ピクセル工房', handle: 'pixel_room_demo', avatar: '' };
    const d = { id: 'demo-user-daily', name: '日々のメモ', handle: 'daily_log_demo', avatar: '' };
    const f = { id: 'demo-user-friend', name: 'テストフレンド', handle: 'test_friend_demo', avatar: '' };
    const now = Date.now();
    const dev = {
      id: 'community-kuro-dev', name: 'KURO開発ラボ', icon: '🛠️', iconImage: '', cover: '#34366F', coverImage: '',
      category: '開発', desc: 'KURO Labやゲーム制作について相談・共有する開発コミュニティです。',
      rules: ['相手を尊重して話しましょう', '質問には分かる範囲で丁寧に回答しましょう', '個人情報や秘密情報を書き込まないでください'],
      recruiting: true, recruitmentText: '開発に興味がある人を募集中！初心者も歓迎。', invite: 'KURODEV',
      members: [{ ...g, role: 'owner', online: true }, { ...current, role: 'admin', online: true }, { ...p, role: 'moderator', online: false }],
      channels: [channel('雑談', 'chat', '開発以外の話も気軽にどうぞ'), channel('開発', 'development', '制作中の機能や進捗を共有'), channel('質問', 'question', '困ったことを相談')],
      createdAt: now - 86400000
    };
    const game = {
      id: 'community-game-room', name: 'ゲーム交流広場', icon: '🎮', iconImage: '', cover: '#276A72', coverImage: '',
      category: 'ゲーム', desc: '好きなゲームの話題やプレイ募集をする場所です。',
      rules: ['ネタバレには注意書きを付けましょう', '募集内容は分かりやすく書きましょう'],
      recruiting: true, recruitmentText: 'ゲーム好きのメンバーを募集中！', invite: 'GAMEPLAY',
      members: [{ ...d, role: 'owner', online: true }, { ...current, role: 'member', online: true }, { ...f, role: 'moderator', online: true }],
      channels: [channel('雑談', 'chat', 'ゲームの話題を自由に'), channel('ゲーム募集', 'game', '一緒に遊ぶ仲間を募集'), channel('質問', 'question', '攻略や設定の質問')],
      createdAt: now - 43200000
    };
    const pixel = {
      id: 'community-pixel-art', name: 'ピクセルデザイン部', icon: '🎨', iconImage: '', cover: '#A45C84', coverImage: '',
      category: 'デザイン', desc: 'ドット絵・UI・アイコンなどのデザインを見せ合うコミュニティ。',
      rules: ['作品への感想は具体的かつ丁寧に', '他の人の作品を無断転載しない'],
      recruiting: true, recruitmentText: '作品を見せ合えるメンバー募集中。', invite: 'PIXELART',
      members: [{ ...p, role: 'owner', online: true }, { ...f, role: 'member', online: false }],
      channels: [channel('雑談', 'chat', 'デザインの話をしましょう'), channel('作品投稿', 'design', '制作した作品を共有'), channel('質問', 'question', 'デザインの相談')],
      createdAt: now - 21600000
    };
    dev.channels[0].messages.push(
      { id: uid('msg'), name: g.name, handle: g.handle, text: 'KURO開発ラボへようこそ！進捗やアイデアを気軽に共有してください。', ts: now - 7200000, mine: false },
      { id: uid('msg'), name: p.name, handle: p.handle, text: 'UIの改善案をまとめています。質問チャンネルも使ってください！', ts: now - 3600000, mine: false }
    );
    game.channels[1].messages.push({ id: uid('msg'), name: d.name, handle: d.handle, text: '今週遊ぶゲームを募集中です。遊びたいタイトルを書いてください！', ts: now - 5400000, mine: false });
    pixel.channels[1].messages.push({ id: uid('msg'), name: p.name, handle: p.handle, text: '最近作ったアイコンを共有します。余白の取り方について意見を聞きたいです。', ts: now - 2400000, mine: false });
    return { version: 1, communities: [dev, game, pixel] };
  }
  function ensure() {
    const user = me(); if (!user) return false;
    store = readStore();
    if (!store || !Array.isArray(store.communities)) { store = seed(user); save(); }
    else {
      const first = store.communities.find(c => c.id === 'community-kuro-dev');
      if (first && !first.members.some(m => String(m.id) === String(user.id))) {
        first.members.push({ id: String(user.id), name: user.name, handle: user.handle, avatar: user.avatar || '', role: 'admin', online: true });
        save();
      }
    }
    return true;
  }
  const community = cid => store && store.communities.find(c => c.id === String(cid));
  const currentMember = c => c && me() && c.members.find(m => String(m.id) === String(me().id));
  const roleIn = c => (currentMember(c) || {}).role || 'member';
  const joined = () => store ? store.communities.filter(c => currentMember(c)) : [];
  const ROLE_RANK = Object.freeze({ owner: 4, admin: 3, moderator: 2, member: 1 });
  function requireManager(c) {
    const actor = currentMember(c);
    if (!c || !actor || !manager(actor.role)) throw new Error('この操作の権限がありません');
    return actor;
  }
  const refresh = () => { save(); if (window.Kuro && window.Kuro.refresh) window.Kuro.refresh(); renderMeta(); };

  function patchApi() {
    if (!ensure()) return false;
    const a = window.Kuro && window.Kuro.api;
    if (!a || a.__kuroCommunityLocalOnly) return true;
    a.__kuroCommunityLocalOnly = true;
    a.communities = async () => joined().map(c => ({
      id: c.id, name: c.name, desc: c.desc || '', role: roleIn(c), members: c.members.length,
      unread: 0, icon: c.icon, iconImage: c.iconImage, cover: c.cover, category: c.category, recruiting: !!c.recruiting
    }));
    a.createCommunity = async (name, desc, meta) => {
      const u = me();
      const c = {
        id: uid('community'), name: txt(name).trim(), desc: txt(desc), icon: meta.icon || '🌐', iconImage: meta.iconImage || '',
        cover: meta.cover || '#4F46E5', coverImage: meta.coverImage || '', category: meta.category || 'その他',
        rules: meta.rules || [], recruiting: !!meta.recruiting, recruitmentText: meta.recruitmentText || '',
        invite: uid('KURO').replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase(),
        members: [{ id: String(u.id), name: u.name, handle: u.handle, avatar: u.avatar || '', role: 'owner', online: true }],
        channels: [channel('雑談', 'chat'), channel('ゲーム', 'game'), channel('開発', 'development'), channel('質問', 'question')],
        createdAt: Date.now()
      };
      store.communities.unshift(c); save(); return { id: c.id, name: c.name, desc: c.desc, role: 'owner', members: 1 };
    };
    a.updateCommunity = async (cid, updates) => {
      const c = community(cid); if (!c) throw new Error('コミュニティが見つかりません');
      if (!manager(roleIn(c))) throw new Error('設定を変更する権限がありません');
      Object.assign(c, updates || {}); refresh();
    };
    a.deleteCommunity = async cid => {
      const c = community(cid); if (!c) return;
      if (roleIn(c) !== 'owner') throw new Error('削除できるのはオーナーだけです');
      store.communities = store.communities.filter(x => x.id !== c.id); refresh();
    };
    a.joinCommunity = async code => {
      const c = store.communities.find(x => x.id === String(code) || (x.invite || '').toLowerCase() === String(code).toLowerCase());
      if (!c) throw new Error('コミュニティが見つかりません');
      const u = me(), userId = String(u.id);
      if ((c.bans || []).includes(userId)) throw new Error('このコミュニティには参加できません');
      if (!currentMember(c)) c.members.push({ id: userId, name: u.name, handle: u.handle, avatar: u.avatar || '', role: 'member', online: true });
      refresh(); return { id: c.id, name: c.name };
    };
    a.leaveCommunity = async cid => {
      const c = community(cid); if (!c) return;
      if (roleIn(c) === 'owner') throw new Error('オーナーは先に権限を譲渡してください');
      const u = me(); c.members = c.members.filter(m => String(m.id) !== String(u.id)); refresh();
    };
    a.resetInvite = async cid => {
      const c = community(cid); if (!c || !manager(roleIn(c))) throw new Error('権限がありません');
      c.invite = uid('KURO').replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase(); save(); return { invite: c.invite };
    };
    a.setRole = async (cid, memberId, nextRole) => {
      const c = community(cid), actor = requireManager(c);
      const target = c.members.find(m => String(m.id) === String(memberId));
      if (!target) throw new Error('メンバーが見つかりません');
      if (String(target.id) === String(actor.id)) throw new Error('自分の役割はここから変更できません');
      if (!Object.prototype.hasOwnProperty.call(ROLE_RANK, nextRole)) throw new Error('役割が不正です');
      if (actor.role !== 'owner') {
        if (ROLE_RANK[target.role] >= ROLE_RANK[actor.role]) throw new Error('自分と同じか上の役割のメンバーは変更できません');
        if (!['member', 'moderator'].includes(nextRole) || ROLE_RANK[nextRole] > ROLE_RANK[actor.role]) throw new Error('自分より上の役割には変更できません');
      }
      if (nextRole === 'owner') {
        if (actor.role !== 'owner') throw new Error('オーナーだけが譲渡できます');
        const old = c.members.find(m => m.role === 'owner');
        if (!old) throw new Error('現在のオーナーが見つかりません');
        old.role = 'admin';
      }
      target.role = nextRole;
      refresh();
    };
    a.kick = async (cid, memberId, ban) => {
      const c = community(cid), actor = requireManager(c);
      const target = c.members.find(m => String(m.id) === String(memberId));
      if (!target) throw new Error('メンバーが見つかりません');
      if (String(target.id) === String(actor.id) || target.role === 'owner' || (actor.role !== 'owner' && ROLE_RANK[target.role] >= ROLE_RANK[actor.role])) {
        throw new Error('自分と同じか上の役割のメンバーは退出させられません');
      }
      c.members = c.members.filter(m => m !== target);
      c.bans = c.bans || [];
      if (ban && !c.bans.includes(String(memberId))) c.bans.push(String(memberId));
      refresh();
    };
    a.unban = async (cid, memberId) => {
      const c = community(cid); requireManager(c);
      c.bans = (c.bans || []).filter(x => x !== String(memberId));
      refresh();
    };
    a.bans = async cid => {
      const c = community(cid); requireManager(c);
      return (c.bans || []).map(memberId => ({ id: memberId, name: 'ブロック中ユーザー', handle: memberId }));
    };
    a.members = async cid => {
      const c = community(cid);
      if (!c || !currentMember(c)) throw new Error('メンバーではありません');
      return c.members.map(m => ({ ...m }));
    };
    a.channels = async cid => {
      const c = community(cid); return c && currentMember(c) ? c.channels.map(ch => ({ ...ch, messages: undefined, unread: 0 })) : [];
    };
    a.createChannel = async (cid, name, options) => {
      const c = community(cid); if (!c || !manager(roleIn(c))) throw new Error('作成する権限がありません');
      c.channels.push(channel(txt(name).trim(), options?.type || 'chat', options?.topic || '')); refresh();
    };
    a.updateChannel = async (channelId, updates) => {
      for (const c of store.communities) {
        const ch = c.channels.find(x => x.id === String(channelId));
        if (ch) { if (!manager(roleIn(c))) throw new Error('権限がありません'); Object.assign(ch, updates || {}); refresh(); return; }
      }
    };
    a.deleteChannel = async channelId => {
      for (const c of store.communities) {
        const i = c.channels.findIndex(x => x.id === String(channelId));
        if (i >= 0) { if (!manager(roleIn(c))) throw new Error('権限がありません'); if (c.channels.length < 2) throw new Error('最後のチャンネルは削除できません'); c.channels.splice(i, 1); refresh(); return; }
      }
    };
    a.chMessages = async channelId => {
      for (const c of store.communities) {
        const ch = c.channels.find(x => x.id === String(channelId));
        if (ch) {
          if (!currentMember(c)) throw new Error('メンバーではありません');
          return ch.messages.map(m => ({ ...m, canDelete: !!m.mine || manager(roleIn(c)) }));
        }
      }
      return [];
    };
    a.sendChMessage = async (channelId, payload) => {
      for (const c of store.communities) {
        const ch = c.channels.find(x => x.id === String(channelId));
        if (ch) {
          if (!currentMember(c)) throw new Error('参加していないコミュニティには投稿できません');
          const u = me(); ch.messages.push({ id: uid('msg'), name: u.name, handle: u.handle, text: payload.text || '', img: payload.img || '', ts: Date.now(), mine: true, canDelete: true });
          save(); return;
        }
      }
    };
    a.editChMessage = async (cid, mid, text) => {
      for (const c of store.communities) {
        const ch = c.channels.find(x => x.id === String(cid));
        if (ch) {
          if (!currentMember(c)) throw new Error('メンバーではありません');
          const m = ch.messages.find(x => String(x.id) === String(mid));
          if (!m || !m.mine) throw new Error('自分の投稿だけ編集できます');
          m.text = text; m.edited = true; save(); return;
        }
      }
    };
    a.deleteChMessage = async (cid, mid) => {
      for (const c of store.communities) {
        const ch = c.channels.find(x => x.id === String(cid));
        if (ch) {
          if (!currentMember(c)) throw new Error('メンバーではありません');
          const message = ch.messages.find(m => String(m.id) === String(mid));
          if (!message) throw new Error('メッセージが見つかりません');
          if (!message.mine && !manager(roleIn(c))) throw new Error('削除する権限がありません');
          ch.messages = ch.messages.filter(m => String(m.id) !== String(mid));
          if (ch.pinnedMessageId === String(mid)) ch.pinnedMessageId = null;
          save(); return;
        }
      }
      throw new Error('メッセージが見つかりません');
    };
    a.searchComm = async (cid, query) => {
      const c = community(cid);
      if (!c || !currentMember(c)) throw new Error('メンバーではありません');
      const q = txt(query).toLocaleLowerCase(), out = [];
      c.channels.forEach(ch => ch.messages.forEach(m => { if ((m.text || '').toLocaleLowerCase().includes(q)) out.push({ ...m, chid: ch.id, channel: ch.name }); }));
      return out.sort((x, y) => y.ts - x.ts).slice(0, 50);
    };
    return true;
  }

  function addStyle() {
    if ($('#kuro-community-prototype-style')) return;
    const s = document.createElement('style'); s.id = 'kuro-community-prototype-style';
    s.textContent =
      '.kuro-community-modal-backdrop{position:fixed;inset:0;z-index:120;background:#10102099;display:flex;align-items:center;justify-content:center;padding:16px}' +
      '.kuro-community-modal{width:min(680px,100%);max-height:92vh;overflow:auto;background:var(--card,#fff);color:var(--ink,#14142B);border:1px solid var(--line,#ddd);border-radius:20px;padding:20px;box-shadow:0 24px 80px #0003}' +
      '.kuro-community-modal h2{margin:0 0 14px;font-size:21px}.kuro-community-modal h3{margin:18px 0 8px;font-size:14px}' +
      '.kuro-community-modal label{display:block;font-size:12px;font-weight:700;color:var(--muted);margin:10px 0 6px}' +
      '.kuro-community-modal input,.kuro-community-modal textarea,.kuro-community-modal select{width:100%;min-height:40px;border:1px solid var(--line);border-radius:10px;padding:9px 11px;background:var(--bg);color:var(--ink);font:inherit}' +
      '.kuro-community-modal input[type=checkbox],.kuro-community-modal input[type=color]{width:auto;min-height:30px}' +
      '.kuro-community-modal textarea{min-height:76px;resize:vertical}.kuro-community-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.kuro-community-row>*{flex:1;min-width:120px}' +
      '.kuro-community-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px;flex-wrap:wrap}' +
      '.kuro-community-actions button,.kuro-community-card button{border:1px solid var(--line);border-radius:999px;padding:9px 14px;background:var(--card);font:inherit;font-size:13px;font-weight:700;cursor:pointer}' +
      '.kuro-community-actions .primary,.kuro-community-card button.primary{background:var(--accent);color:white;border-color:var(--accent)}.kuro-community-actions .danger{color:var(--danger)}' +
      '.kuro-community-card{display:flex;gap:12px;padding:13px;border:1px solid var(--line);border-radius:15px;margin:10px 0;background:var(--card)}' +
      '.kuro-community-card .icon{width:48px;height:48px;border-radius:14px;display:grid;place-items:center;flex:none;font-size:24px;background:var(--bg);overflow:hidden}.kuro-community-card .icon img,.kuro-community-banner .icon img{width:100%;height:100%;object-fit:cover}' +
      '.kuro-community-card .info{flex:1;min-width:0}.kuro-community-card .info strong{display:block;font-size:14px}.kuro-community-card .info small{display:block;color:var(--muted);font-size:11px;margin-top:3px}.kuro-community-card .info p{font-size:12px;line-height:1.6;margin:7px 0;color:var(--muted)}' +
      '.kuro-community-meta{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.kuro-community-tag{font-size:10px;padding:3px 8px;border-radius:20px;background:var(--accent-soft);color:var(--accent)}' +
      '.kuro-community-banner{padding:10px 15px;background:var(--card);background-size:cover;background-position:center;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:11px;min-height:68px}' +
      '.kuro-community-banner .icon{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;flex:none;font-size:22px;background:var(--bg);overflow:hidden}.kuro-community-banner .info{flex:1;min-width:0}.kuro-community-banner .info strong{display:block;font-size:14px}.kuro-community-banner .info small{display:block;color:var(--muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.kuro-community-banner .actions{display:flex;gap:6px;margin:0}.kuro-community-banner button{border:1px solid var(--line);border-radius:18px;padding:7px 10px;font-size:11px;background:var(--card);font-weight:700}' +
      '.kuro-community-pinned{margin:9px 20px 0;padding:9px 12px;border:1px solid #E5D28B;background:#FFF9DF;border-radius:12px;color:#4B421C;font-size:12px;line-height:1.6}.kuro-community-pinned strong{display:block;font-size:11px;margin-bottom:3px}.kuro-community-pinned button{float:right;font-size:10px;color:#6B5A20;background:transparent;border:0}' +
      '.kuro-community-message-pin{font-size:10px;border:1px solid var(--line);border-radius:12px;padding:3px 8px;background:var(--card);margin:4px 4px 0 0;color:var(--accent);cursor:pointer}.kuro-community-message-pin.is-pinned{background:var(--accent-soft);border-color:var(--accent)}' +
      '.kuro-community-rules{padding:10px 12px;background:var(--bg);border-radius:12px;font-size:12px;line-height:1.8}' +
      '@media(max-width:900px){.kuro-community-banner{padding:8px}.kuro-community-banner .actions button{padding:6px 8px}.kuro-community-modal-backdrop{align-items:flex-start;padding:8px}.kuro-community-modal{padding:15px}}';
    document.head.appendChild(s);
  }
  function node(tag, text, cls) {
    const n = document.createElement(tag); if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text); return n;
  }
  function modal(title) {
    const backdrop = node('div', null, 'kuro-community-modal-backdrop');
    const panel = node('section', null, 'kuro-community-modal'); panel.appendChild(node('h2', title));
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    backdrop.appendChild(panel); document.body.appendChild(backdrop);
    return { panel, close };
  }
  function field(panel, label, control) { panel.appendChild(node('label', label)); panel.appendChild(control); return control; }
  function input(value, placeholder, max) { const n = node('input'); n.value = value || ''; n.placeholder = placeholder || ''; if (max) n.maxLength = max; return n; }
  function area(value, placeholder) { const n = node('textarea'); n.value = value || ''; n.placeholder = placeholder || ''; return n; }
  function btn(label, fn, cls) { const n = node('button', label, cls); n.type = 'button'; n.addEventListener('click', fn); return n; }
  function actions(panel, items) { const row = node('div', null, 'kuro-community-actions'); items.forEach(i => row.appendChild(btn(i.label, i.run, i.cls))); panel.appendChild(row); }
  function imageIcon(c, cls) {
    const box = node('span', null, cls || 'icon');
    if (c.iconImage) { const img = node('img'); img.src = c.iconImage; img.alt = c.name + ' アイコン'; box.appendChild(img); }
    else box.textContent = c.icon || '🌐';
    return box;
  }
  function readImage(file, done) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 700 * 1024) { toast('PNG・JPG・WebP・GIF、700KB以下の画像を選んでください'); return; }
    const reader = new FileReader(); reader.onload = () => done(String(reader.result || '')); reader.onerror = () => toast('画像を読み込めませんでした');
    reader.readAsDataURL(file);
  }

  function openCreate() {
    const { panel, close } = modal('コミュニティを作成');
    const name = input('', '例：クリエイター交流会', 30), desc = area('', 'どんなコミュニティか紹介しましょう');
    const category = node('select');
    ['ゲーム','開発','デザイン','雑談','学習','その他'].forEach(v => category.appendChild(node('option',v)));
    const icon = input('🌐','絵文字で設定（例：🎮）',8), cover = input('#4F46E5','',7); cover.type = 'color';
    const rules = area('相手を尊重しましょう','ルールを1行ずつ入力');
    const recruiting = node('input'); recruiting.type = 'checkbox'; recruiting.checked = true; recruiting.style.width = 'auto';
    const recruitText = input('新しいメンバーを募集中！','募集メッセージ',100);
    const iconFile = node('input'); iconFile.type='file'; iconFile.accept='image/png,image/jpeg,image/webp,image/gif';
    const coverFile = node('input'); coverFile.type='file'; coverFile.accept=iconFile.accept;
    let iconImage='', coverImage='';
    field(panel,'コミュニティ名',name); field(panel,'説明',desc);
    const row=node('div',null,'kuro-community-row'), left=node('div'), right=node('div');
    field(left,'カテゴリ',category); field(right,'アイコン（絵文字）',icon); row.append(left,right); panel.appendChild(row);
    field(panel,'アイコン画像（任意）',iconFile); field(panel,'背景画像（任意）',coverFile); field(panel,'背景色',cover);
    iconFile.addEventListener('change',()=>readImage(iconFile.files && iconFile.files[0],v=>{iconImage=v;}));
    coverFile.addEventListener('change',()=>readImage(coverFile.files && coverFile.files[0],v=>{coverImage=v;}));
    field(panel,'ルール（1行ずつ）',rules); field(panel,'メンバー募集を有効にする',recruiting); field(panel,'募集メッセージ',recruitText);
    actions(panel,[
      {label:'キャンセル',run:close},
      {label:'作成する',cls:'primary',run:async()=>{
        if(!name.value.trim()) return toast('コミュニティ名を入力してください');
        await window.Kuro.api.createCommunity(name.value.trim(),desc.value.trim(),{
          icon:icon.value.trim()||'🌐',iconImage,cover:cover.value,coverImage,category:category.value,
          rules:rules.value.split('\n').map(x=>x.trim()).filter(Boolean),recruiting:recruiting.checked,recruitmentText:recruitText.value.trim()
        });
        close(); await window.Kuro.refresh(); toast('コミュニティを作成しました');
      }}
    ]);
  }

  function card(c, isJoined) {
    const box=node('article',null,'kuro-community-card'); box.appendChild(imageIcon(c));
    const info=node('div',null,'info');
    info.append(node('strong',c.name),node('small',(c.category||'その他')+' ・ '+c.members.length+'人'),node('p',c.desc||'説明はまだありません'));
    if(c.recruiting) info.appendChild(node('p','募集：'+(c.recruitmentText||'新しいメンバーを募集中')));
    const tags=node('div',null,'kuro-community-meta');
    tags.append(node('span',c.category||'その他','kuro-community-tag'),node('span',c.recruiting?'メンバー募集中':'募集停止中','kuro-community-tag'));
    info.appendChild(tags); box.appendChild(info);
    const side=node('div');
    if(isJoined) side.appendChild(btn('概要',()=>openInfo(c)));
    else if(c.recruiting) side.appendChild(btn('参加する',async()=>{await window.Kuro.api.joinCommunity(c.id);await window.Kuro.refresh();toast('コミュニティに参加しました');},'primary'));
    box.appendChild(side); return box;
  }
  function openHub() {
    const {panel,close}=modal('コミュニティを見つける');
    panel.appendChild(node('p','募集しているコミュニティに参加したり、新しい場所を作成できます。'));
    const mine=joined(),open=store.communities.filter(c=>c.recruiting&&!currentMember(c));
    panel.appendChild(node('h3','参加中のコミュニティ'));
    if(mine.length) mine.forEach(c=>panel.appendChild(card(c,true))); else panel.appendChild(node('p','参加中のコミュニティはありません'));
    panel.appendChild(node('h3','メンバー募集中'));
    if(open.length) open.forEach(c=>panel.appendChild(card(c,false))); else panel.appendChild(node('p','現在募集中のコミュニティはありません'));
    const code=input('','招待コードで参加');
    field(panel,'招待コード',code);
    actions(panel,[{label:'閉じる',run:close},{label:'コードで参加',cls:'primary',run:async()=>{
      if(!code.value.trim()) return toast('招待コードを入力してください');
      try{await window.Kuro.api.joinCommunity(code.value.trim());close();await window.Kuro.refresh();toast('参加しました');}
      catch(e){toast(e.message||'参加できませんでした');}
    }},{label:'コミュニティを作成',run:()=>{close();openCreate();}}]);
  }
  function openInfo(c) {
    const {panel,close}=modal(c.name);
    panel.append(node('p',c.desc||'説明はまだありません'),node('p','カテゴリ：'+(c.category||'その他')+' ・ メンバー：'+c.members.length+'人'));
    if(c.recruiting) panel.appendChild(node('p','募集：'+(c.recruitmentText||'新しいメンバーを募集中')));
    panel.appendChild(node('h3','ルール'));
    const list=node('ul',null,'kuro-community-rules');
    (c.rules||[]).forEach(v=>list.appendChild(node('li',v)));
    if(!list.children.length)list.appendChild(node('li','ルールはまだ設定されていません'));
    panel.appendChild(list); const menu=[{label:'閉じる',run:close}]; if(currentMember(c)&&roleIn(c)!=='owner') menu.unshift({label:'このコミュニティから退会',cls:'danger',run:async()=>{if(!confirm('「'+c.name+'」から退会しますか？'))return;await window.Kuro.api.leaveCommunity(c.id);close();await window.Kuro.refresh();toast('退会しました');}}); if(roleIn(c)==='owner') panel.appendChild(node('p','オーナーは先にメンバーへ権限を譲渡すると退会できます。')); actions(panel,menu);
  }
  function activeCommunity() {
    const b=$('#rail .srv.on'); return b ? community(b.dataset.communityId) : null;
  }
  function openSettings() {
    const c=activeCommunity(); if(!c)return;
    if(!manager(roleIn(c))) return openInfo(c);
    const {panel,close}=modal('コミュニティ設定');
    const name=input(c.name,'コミュニティ名',30),desc=area(c.desc,'説明'),rules=area((c.rules||[]).join('\n'),'ルールを1行ずつ入力');
    const category=node('select');
    ['ゲーム','開発','デザイン','雑談','学習','その他'].forEach(v=>{const o=node('option',v);o.value=v;o.selected=v===c.category;category.appendChild(o);});
    const icon=input(c.icon||'🌐','絵文字',8),cover=input(c.cover||'#4F46E5','',7);cover.type='color';
    const recruiting=node('input');recruiting.type='checkbox';recruiting.checked=!!c.recruiting;recruiting.style.width='auto';
    const recruitText=input(c.recruitmentText||'','募集メッセージ',100);
    const iconFile=node('input');iconFile.type='file';iconFile.accept='image/png,image/jpeg,image/webp,image/gif';
    const coverFile=node('input');coverFile.type='file';coverFile.accept=iconFile.accept;
    let iconImage=c.iconImage||'',coverImage=c.coverImage||'';
    iconFile.addEventListener('change',()=>readImage(iconFile.files&&iconFile.files[0],v=>{iconImage=v;}));
    coverFile.addEventListener('change',()=>readImage(coverFile.files&&coverFile.files[0],v=>{coverImage=v;}));
    field(panel,'コミュニティ名',name);field(panel,'説明',desc);
    const row=node('div',null,'kuro-community-row'),l=node('div'),r=node('div');
    field(l,'カテゴリ',category);field(r,'アイコン（絵文字）',icon);row.append(l,r);panel.appendChild(row);
    field(panel,'アイコン画像（任意）',iconFile);field(panel,'背景画像（任意）',coverFile);field(panel,'背景色',cover);
    field(panel,'ルール（1行ずつ）',rules);field(panel,'メンバー募集を有効にする',recruiting);field(panel,'募集メッセージ',recruitText);
    panel.appendChild(node('p','招待コード：'+c.invite));
    actions(panel,[
      {label:'閉じる',run:close},
      {label:'保存',cls:'primary',run:async()=>{
        if(!name.value.trim())return toast('コミュニティ名を入力してください');
        await window.Kuro.api.updateCommunity(c.id,{name:name.value.trim(),desc:desc.value.trim(),rules:rules.value.split('\n').map(x=>x.trim()).filter(Boolean),
          category:category.value,icon:icon.value.trim()||'🌐',iconImage,cover:cover.value,coverImage,recruiting:recruiting.checked,recruitmentText:recruitText.value.trim()});
        close();await window.Kuro.refresh();toast('設定を保存しました');
      }}
    ]);
  }
  function openChannelCreator() {
    const c=activeCommunity();if(!c||!manager(roleIn(c)))return toast('チャンネル作成は管理者以上が行えます');
    const {panel,close}=modal('チャンネルを作成'),name=input('','例：質問',30),topic=input('','チャンネルの説明',100),type=node('select');
    [['chat','雑談'],['game','ゲーム'],['development','開発'],['question','質問'],['design','デザイン'],['announcement','お知らせ']].forEach(([v,l])=>{const o=node('option',l);o.value=v;type.appendChild(o);});
    field(panel,'チャンネル名',name);field(panel,'種類',type);field(panel,'説明',topic);
    actions(panel,[{label:'キャンセル',run:close},{label:'作成',cls:'primary',run:async()=>{
      if(!name.value.trim())return toast('チャンネル名を入力してください');
      await window.Kuro.api.createChannel(c.id,name.value.trim(),{type:type.value,topic:topic.value.trim()});
      close();await window.Kuro.refresh();toast('チャンネルを作成しました');
    }}]);
  }
  function openMember(member) {
    const c=activeCommunity();if(!c)return;
    const {panel,close}=modal(member.name);
    panel.appendChild(node('p','@'+member.handle+' ・ 現在の役割：'+roleLabel(member.role)));
    const own=roleIn(c),self=String(member.id)===String((me()||{}).id);
    if(!self&&manager(own)){
      const select=node('select'),roles=own==='owner'?['member','moderator','admin','owner']:['member','moderator'];
      roles.forEach(v=>{const o=node('option',roleLabel(v));o.value=v;o.selected=v===member.role;select.appendChild(o);});
      field(panel,'役割を変更',select);
      actions(panel,[{label:'閉じる',run:close},{label:'保存',cls:'primary',run:async()=>{
        await window.Kuro.api.setRole(c.id,member.id,select.value);close();await window.Kuro.refresh();toast('役割を更新しました');
      }}]);
      if(member.role!=='owner')panel.appendChild(btn('メンバーを退出させる',async()=>{
        if(!confirm(member.name+' さんを退出させますか？'))return;
        await window.Kuro.api.kick(c.id,member.id,false);close();await window.Kuro.refresh();toast('退出させました');
      },'kuro-community-actions danger'));
    } else actions(panel,[{label:'閉じる',run:close}]);
  }

  function renderMeta() {
    if(!store)return;
    const pane=$('.msgpane'),c=activeCommunity();if(!pane)return;
    let banner=$('#kuro-community-banner');
    if(!c){if(banner)banner.remove();const pinned=$('#kuro-community-pinned');if(pinned)pinned.remove();return;}
    if(!banner){banner=node('div',null,'kuro-community-banner');banner.id='kuro-community-banner';const head=$('.msghead',pane);if(head)head.after(banner);else pane.prepend(banner);}
    banner.replaceChildren(imageIcon(c));
    const info=node('div',null,'info');info.append(node('strong',c.name),node('small',(c.category||'その他')+' ・ '+c.members.length+'人 ・ '+(c.recruiting?'メンバー募集中':'募集停止中')));
    banner.appendChild(info);
    const actionsBox=node('div',null,'actions');actionsBox.appendChild(btn('概要',()=>openInfo(c)));
    if(manager(roleIn(c)))actionsBox.appendChild(btn('設定',openSettings));
    banner.appendChild(actionsBox);
    banner.style.backgroundColor=c.cover||'';banner.style.backgroundImage=c.coverImage?'url("'+c.coverImage+'")':'';
    renderPinned(c);
  }
  function renderPinned(c) {
    const messages=$('#cmsgs');if(!messages)return;
    let box=$('#kuro-community-pinned');
    const selected=$('#chlist .ch.sel'),chid=selected&&selected.dataset.channelId;
    const ch=c.channels.find(x=>x.id===chid),m=ch&&ch.messages.find(x=>String(x.id)===String(ch.pinnedMessageId));
    if(!m){if(box)box.remove();return;}
    if(!box){box=node('div',null,'kuro-community-pinned');box.id='kuro-community-pinned';messages.before(box);}
    box.replaceChildren(node('strong','📌 固定投稿'),node('span',m.name+'：'+(m.text||'[画像]')));
    if(manager(roleIn(c)))box.appendChild(btn('解除',()=>{ch.pinnedMessageId=null;save();renderPinned(c);decorateMessages();toast('固定を解除しました');}));
  }
  function decorateMessages() {
    const box=$('#cmsgs'),c=activeCommunity();if(!box||!c)return;
    const selected=$('#chlist .ch.sel'),chid=selected&&selected.dataset.channelId,ch=c.channels.find(x=>x.id===chid);if(!ch)return;
    box.querySelectorAll('.cm[data-community-message-id]').forEach(row=>{
      const mid=row.dataset.communityMessageId;if(row.querySelector('.kuro-community-message-pin'))return;
      const m=ch.messages.find(x=>String(x.id)===String(mid));if(!m)return;
      if(!manager(roleIn(c))&&!m.mine)return;
      const b=btn(ch.pinnedMessageId===mid?'📌 固定中':'📌 固定',()=>{
        ch.pinnedMessageId=ch.pinnedMessageId===mid?null:mid;save();renderPinned(c);decorateMessages();
        toast(ch.pinnedMessageId===mid?'投稿を固定しました':'固定を解除しました');
      },'kuro-community-message-pin');
      if(ch.pinnedMessageId===mid)b.classList.add('is-pinned');
      row.appendChild(b);
    });
    renderPinned(c);
  }

  function installDelegates() {
    if(delegatesInstalled)return;delegatesInstalled=true;
    document.addEventListener('click',e=>{
      const plus=e.target.closest('#rail .srv.new');
      if(plus){e.preventDefault();e.stopImmediatePropagation();openHub();return;}
      if(e.target.closest('#cheadbtn')){e.preventDefault();e.stopImmediatePropagation();openSettings();return;}
      const add=e.target.closest('#chlist button.ch');
      if(add&&add.textContent.trim().startsWith('＋')){e.preventDefault();e.stopImmediatePropagation();openChannelCreator();return;}
      const member=e.target.closest('#mlist .mem');
      if(member){
        const c=activeCommunity(),name=member.querySelector('.n')?.textContent||'',m=c&&c.members.find(x=>x.name===name);
        if(m){e.preventDefault();e.stopImmediatePropagation();openMember(m);}
      }
    },true);
  }
  function boot() {
    if(!me())return;
    addStyle();if(!patchApi())return;installDelegates();
    renderMeta();decorateMessages();
    const rail=$('#rail');if(rail&&!rail.__kuroCommunityObserver){rail.__kuroCommunityObserver=true;new MutationObserver(renderMeta).observe(rail,{childList:true,subtree:true});}
    const channels=$('#chlist');if(channels&&!channels.__kuroCommunityObserver){channels.__kuroCommunityObserver=true;new MutationObserver(renderMeta).observe(channels,{childList:true,subtree:true});}
    const messages=$('#cmsgs');if(messages&&!messages.__kuroCommunityObserver){messages.__kuroCommunityObserver=true;new MutationObserver(decorateMessages).observe(messages,{childList:true,subtree:true});}
  }
  window.addEventListener('kuro-sns-api-ready',boot);
  window.addEventListener('kuro-sns-ready',boot);
  boot();
})();
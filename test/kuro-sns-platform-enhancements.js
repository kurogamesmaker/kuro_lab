/* KURO SNS full platform prototype extensions.
 * Everything in this file is confined to /test/kuro-sns and browser-local data.
 * No remote APIs, production endpoints, or Supabase calls are made here.
 */
(() => {
  'use strict';
  const STORE_KEY = 'kuro-sns-v1';
  const STYLE_ID = 'kuro-sns-platform-style';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const node = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  };
  const api = () => window.Kuro && window.Kuro.api;
  const currentUser = () => window.Kuro && window.Kuro.me;
  const isLocal = () => !!(window.Kuro && !window.Kuro.remote);
  const safeText = value => String(value || '');
  const safeUrl = value => {
    try {
      const url = new URL(String(value || ''));
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch (_) { return ''; }
  };
  const uid = () => 'kpf-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const toast = message => {
    const t = $('#toast');
    if (t) { t.textContent = message; t.classList.add('show'); clearTimeout(t.__platformTimer); t.__platformTimer = setTimeout(() => t.classList.remove('show'), 2400); }
  };
  const escapeHTML = value => String(value || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const accountId = () => String((currentUser() || {}).id || 'guest');
  const accountKey = key => key + ':' + accountId();
  let activeCustomView = '';
  let selectedCollection = 'all';
  let scheduledTimer = null;
  let postObserver = null;
  let profileObserver = null;
  let localApiWrapped = false;
  let navigationBound = false;
  let safetyHandlerBound = false;
  let postLookupVersion = null;
  let postLookupCache = new Map();

  function getPostLookup(state) {
    const shared = window.KuroLocalDB;
    const version = shared && typeof shared.version === 'number' ? shared.version : null;
    if (version === null || version !== postLookupVersion) {
      postLookupCache = new Map((state.posts || []).map(item => [String(item.id), item]));
      postLookupVersion = version;
    }
    return postLookupCache;
  }

  function readState() {
    if (!isLocal()) return null;
    try {
      const value = window.KuroLocalDB && typeof window.KuroLocalDB.read === 'function'
        ? window.KuroLocalDB.read()
        : JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      return value && typeof value === 'object' ? value : null;
    } catch (_) { return null; }
  }
  function writeState(state) {
    if (!isLocal() || !state) return false;
    try {
      if (window.KuroLocalDB && typeof window.KuroLocalDB.write === 'function') window.KuroLocalDB.write(state);
      else localStorage.setItem(STORE_KEY, JSON.stringify(state));
      return true;
    } catch (_) { toast('ブラウザの保存容量が不足しています'); return false; }
  }
  function mutateState(callback) {
    const state = readState();
    if (!state) throw new Error('ローカル試作データを読み込めません');
    const result = callback(state);
    writeState(state);
    return result;
  }
  function ensureState(state) {
    state.posts = Array.isArray(state.posts) ? state.posts : [];
    state.users = Array.isArray(state.users) ? state.users : [];
    state.convs = Array.isArray(state.convs) ? state.convs : [];
    state.msgs = state.msgs && typeof state.msgs === 'object' ? state.msgs : {};
    state.notifs = Array.isArray(state.notifs) ? state.notifs : [];
    state.scheduledPosts = Array.isArray(state.scheduledPosts) ? state.scheduledPosts : [];
    state.drafts = Array.isArray(state.drafts) ? state.drafts : [];
    state.savedCollections = Array.isArray(state.savedCollections) ? state.savedCollections : [];
    state.blockedUsers = Array.isArray(state.blockedUsers) ? state.blockedUsers : [];
    state.mutedUsers = Array.isArray(state.mutedUsers) ? state.mutedUsers : [];
    state.safetyReports = Array.isArray(state.safetyReports) ? state.safetyReports : [];
    if (!state.savedCollections.some(c => c.id === 'default')) state.savedCollections.unshift({id:'default', name:'あとで読む', postIds:[]});
    state.savedCollections.forEach(c => { c.postIds = Array.isArray(c.postIds) ? c.postIds : []; });
    return state;
  }
  const localState = () => { const state = readState(); return state ? ensureState(state) : null; };
  const saveState = state => writeState(ensureState(state));
  function showDialog(title, contentBuilder, wide = false) {
    const overlay = node('div', 'kuro-platform-overlay');
    overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
    const panel = node('section', 'kuro-platform-dialog' + (wide ? ' wide' : ''));
    const header = node('div', 'kuro-platform-dialog-head');
    header.appendChild(node('h2', '', title));
    const closeButton = node('button', 'kuro-platform-close', '閉じる');
    closeButton.type = 'button';
    const close = () => overlay.remove();
    closeButton.addEventListener('click', close);
    header.appendChild(closeButton);
    panel.appendChild(header);
    contentBuilder(panel, close);
    overlay.appendChild(panel);
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    document.addEventListener('keydown', function onKey(event) {
      if (event.key === 'Escape' && overlay.isConnected) { close(); document.removeEventListener('keydown', onKey); }
    });
    document.body.appendChild(overlay);
    closeButton.focus();
    return {overlay, panel, close};
  }
  function field(parent, label, value, options = {}) {
    const wrap = node('label', 'kuro-platform-field');
    wrap.appendChild(node('span', '', label));
    const input = node(options.multiline ? 'textarea' : 'input');
    if (!options.multiline) input.type = options.type || 'text';
    if (options.max) input.maxLength = options.max;
    if (options.placeholder) input.placeholder = options.placeholder;
    if (options.rows) input.rows = options.rows;
    input.value = value || '';
    wrap.appendChild(input); parent.appendChild(wrap); return input;
  }
  function action(parent, label, handler, cls = 'btn ghost') {
    const b = node('button', cls, label); b.type = 'button'; b.addEventListener('click', handler); parent.appendChild(b); return b;
  }
  function openSavedCollections() {
    const state = localState(); if (!state) return;
    const {panel, close} = showDialog('コレクションに保存', body => {
      body.appendChild(node('p', 'kuro-platform-note', '投稿を自分用のコレクションに整理します。この操作はこのブラウザ内だけに保存されます。'));
      const collectionList = node('div', 'kuro-collection-picker');
      state.savedCollections.forEach(collection => {
        const row = node('label', 'kuro-collection-choice');
        const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = collection.id === 'default';
        row.append(checkbox, node('span', '', collection.name + '（' + collection.postIds.length + '件）'));
        checkbox.addEventListener('change', () => {
          const postId = openSavedCollections.postId;
          mutateState(data => {
            const target = data.savedCollections.find(c => c.id === collection.id); if (!target) return;
            target.postIds = target.postIds.filter(id => id !== postId);
            if (checkbox.checked) target.postIds.push(postId);
            const post = data.posts.find(p => String(p.id) === String(postId));
            if (post) post.saved = data.savedCollections.some(c => c.postIds.includes(postId));
          });
        });
        collectionList.appendChild(row);
      });
      body.appendChild(collectionList);
      const createName = field(body, '新しいコレクション名', '', {max:32, placeholder:'例：ゲーム制作の参考'});
      action(body, 'コレクションを作成', () => {
        const name = createName.value.trim(); if (!name) return toast('名前を入力してください');
        mutateState(data => { if (data.savedCollections.some(c => c.name.toLowerCase() === name.toLowerCase())) throw new Error('同じ名前のコレクションがあります'); data.savedCollections.push({id:uid(),name,postIds:[]}); });
        toast('コレクションを作成しました'); close(); openSavedCollections();
      });
    });
    void panel;
  }
  function openSavePicker(postId) {
    openSavedCollections.postId = String(postId);
    const state = localState(); if (!state) return;
    const {panel, close} = showDialog('保存先を選択', body => {
      body.appendChild(node('p','kuro-platform-note','保存先を複数選択できます。'));
      state.savedCollections.forEach(collection => {
        const row = node('label','kuro-collection-choice'), checkbox = node('input');
        checkbox.type='checkbox'; checkbox.checked=collection.postIds.includes(String(postId));
        checkbox.addEventListener('change',()=>{
          mutateState(data=>{
            const c=data.savedCollections.find(x=>x.id===collection.id);if(!c)return;
            c.postIds=c.postIds.filter(id=>id!==String(postId));
            if(checkbox.checked)c.postIds.push(String(postId));
            const post=data.posts.find(p=>String(p.id)===String(postId));if(post)post.saved=data.savedCollections.some(x=>x.postIds.includes(String(postId)));
          });
        });
        row.append(checkbox,node('span','',collection.name+'（'+collection.postIds.length+'件）'));body.appendChild(row);
      });
      const name=field(body,'新しいコレクション','',{max:32,placeholder:'コレクション名'});
      action(body,'作成してこの投稿を保存',()=>{
        const title=name.value.trim();if(!title)return toast('名前を入力してください');
        mutateState(data=>{
          const c={id:uid(),name:title,postIds:[String(postId)]};data.savedCollections.push(c);
          const post=data.posts.find(p=>String(p.id)===String(postId));if(post)post.saved=true;
        });
        close();toast('保存しました');
      });
      action(body,'閉じる',close);
    });
    void panel;
  }
  function navigateCustom(view) {
    activeCustomView = view;
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.navitem[data-go]').forEach(v => v.classList.toggle('active', v.dataset.go === view));
    if (view === 'saved') renderSavedPage();
    if (view === 'activity') renderActivityPage();
    if (view === 'safety') renderSafetyPage();
  }
  function ensureCustomViews() {
    const nav = $('.nav');
    if (nav && !$('#kuro-nav-saved')) {
      const item = node('button','navitem',''); item.id='kuro-nav-saved'; item.dataset.go='saved';
      item.appendChild(node('span','kuro-nav-icon','▣')); item.appendChild(node('span','l','保存'));
      const discover=$('.navitem[data-go="discover"]'); if(discover)discover.after(item); else nav.appendChild(item);
      const home=$('.navitem[data-go="home"]'),chat=$('.navitem[data-go="chat"]'),community=$('.navitem[data-go="community"]'),saved=$('#kuro-nav-saved');
      if(home&&discover&&chat&&community&&saved){home.after(discover);discover.after(chat);chat.after(community);community.after(saved);}
    }
    if (nav) {
      const discover=$('.navitem[data-go="discover"]');
      const label=$('.l',discover);if(label)label.textContent='探索';
      const title=$('#view-discover h1');if(title)title.textContent='探索';
    }
    if (nav && !$('#kuro-nav-safety')) {
      const item=node('button','navitem','');item.id='kuro-nav-safety';item.dataset.platformSafety='1';
      item.append(node('span','kuro-nav-icon','盾'),node('span','l','安全'));
      const set=$('#setbtn');if(set)set.before(item);else nav.appendChild(item);
    }
    const main=$('.main');
    if (main && !$('#view-saved')) {
      const section=node('section','view');section.id='view-saved';
      const feed=node('div','feedcol kuro-platform-view');
      const head=node('div','feedhead');head.append(node('h1','','保存'));
      const controls=node('div','kuro-saved-controls');
      const select=node('select');select.id='kuro-saved-collection';select.setAttribute('aria-label','コレクション');
      select.addEventListener('change',()=>{selectedCollection=select.value;renderSavedPage();});
      action(controls,'＋ コレクション',createCollection,'btn ghost');controls.prepend(select);
      head.appendChild(controls);
      const content=node('div','feedscroll');content.id='kuro-saved-content';feed.append(head,content);section.appendChild(feed);main.appendChild(section);
    }
    if (main && !$('#view-activity')) {
      const section=node('section','view');section.id='view-activity';
      const feed=node('div','feedcol kuro-platform-view');const head=node('div','feedhead');head.append(node('h1','','活動ダッシュボード'));
      action(head,'プロフィールに戻る',()=>{const b=$('[data-go="profile"]');if(b)b.click();},'btn ghost');
      const content=node('div','feedscroll');content.id='kuro-activity-content';feed.append(head,content);section.appendChild(feed);main.appendChild(section);
    }
    if (main && !$('#view-safety')) {
      const section=node('section','view');section.id='view-safety';
      const feed=node('div','feedcol kuro-platform-view');const head=node('div','feedhead');head.append(node('h1','','安全とプライバシー'));
      const content=node('div','feedscroll');content.id='kuro-safety-content';feed.append(head,content);section.appendChild(feed);main.appendChild(section);
    }
  }
  function createCollection() {
    showDialog('コレクションを作成', body => {
      const name=field(body,'名前','',{max:32,placeholder:'例：参考にしたい投稿'});
      const description=field(body,'説明（任意）','',{max:100,placeholder:'このコレクションについて'});
      action(body,'作成',()=>{
        const value=name.value.trim();if(!value)return toast('名前を入力してください');
        try{mutateState(data=>{if(data.savedCollections.some(c=>c.name.toLowerCase()===value.toLowerCase()))throw new Error('同じ名前のコレクションがあります');data.savedCollections.push({id:uid(),name:value,description:description.value.trim(),postIds:[]});});}
        catch(e){return toast(e.message);}
        toast('コレクションを作成しました');renderSavedPage();
      });
    });
  }
  function renderSavedPage() {
    const state=localState(), box=$('#kuro-saved-content'), select=$('#kuro-saved-collection');
    if(!state||!box||!select)return;
    select.replaceChildren();
    const options=[['all','すべての保存'],...state.savedCollections.map(c=>[c.id,c.name+'（'+c.postIds.length+'）'])];
    options.forEach(([value,label])=>{const o=node('option','',label);o.value=value;select.appendChild(o);});
    if(!options.some(x=>x[0]===selectedCollection))selectedCollection='all';
    select.value=selectedCollection;
    box.replaceChildren();
    const posts=state.posts.filter(p=>!p.parent && (p.saved || state.savedCollections.some(c=>c.postIds.includes(String(p.id)))));
    const wanted=selectedCollection==='all'?posts:posts.filter(p=>{
      const c=state.savedCollections.find(x=>x.id===selectedCollection);return c&&c.postIds.includes(String(p.id));
    });
    if(!wanted.length){box.appendChild(node('div','kuro-platform-empty','保存した投稿はまだありません。投稿の「保存先」からコレクションに追加できます。'));return;}
    wanted.sort((a,b)=>(b.ts||0)-(a.ts||0)).forEach(post=>{
      const card=node('article','kuro-saved-card');card.append(node('small','', (post.name||'ユーザー')+'  @'+(post.handle||'')),node('p','',post.text||''));
      const collections=state.savedCollections.filter(c=>c.postIds.includes(String(post.id)));
      card.appendChild(node('small','kuro-platform-note','保存先：'+(collections.map(c=>c.name).join('、')||'あとで読む')));
      action(card,'投稿を開く',()=>{if(typeof window.openThread==='function')window.openThread(post.id);});
      action(card,'保存先を編集',()=>openSavePicker(post.id));
      action(card,'保存を解除',()=>{
        mutateState(data=>{
          data.savedCollections.forEach(c=>c.postIds=c.postIds.filter(id=>id!==String(post.id)));
          const p=data.posts.find(x=>String(x.id)===String(post.id));if(p)p.saved=false;
        });renderSavedPage();
      },'btn ghost');
      box.appendChild(card);
    });
  }

  function createProfileActions() {
    const profile=$('#view-profile'), main=$('.pmain',profile);if(!main)return;
    let panel=$('#kuro-platform-profile-tools');
    if(!panel){panel=node('div','kuro-platform-profile-tools');panel.id='kuro-platform-profile-tools';const anchor=$('#prelation');if(anchor)anchor.after(panel);else main.appendChild(panel);}
    panel.replaceChildren();
    const handle=($('#pid')?.textContent||'').replace(/^@/,'').trim(),own=handle===safeText((currentUser()||{}).handle);
    if(own){
      action(panel,'開発者プロフィール',openDeveloperEditor,'btn ghost');
      action(panel,'実績・活動を見る',()=>navigateCustom('activity'),'btn ghost');
      action(panel,'安全設定',()=>navigateCustom('safety'),'btn ghost');
    }
    const user=findUser(handle);
    if(user&&user.gameProfile&&user.gameProfile.games&&user.gameProfile.games.length){
      const section=node('section','kuro-game-profile-card');
      section.append(node('h3','','ゲーム開発・作品'),node('p','',user.gameProfile.bio||''));
      if(user.gameProfile.studio)section.appendChild(node('small','kuro-platform-note',user.gameProfile.studio+' ・ '+(user.gameProfile.role||'開発者')));
      user.gameProfile.games.forEach(game=>{
        const row=node('div','kuro-game-profile-item');row.append(node('b','',game.name),node('span','',game.description||''));
        const url=safeUrl(game.url);if(url){const link=node('a','', '作品ページを開く');link.href=url;link.target='_blank';link.rel='noopener noreferrer';row.appendChild(link);}
        section.appendChild(row);
      });
      panel.appendChild(section);
    }
  }
  function findUser(handle) {
    const state=localState();if(!state)return null;
    if(handle===safeText(state.user&&state.user.handle))return state.user;
    return state.users.find(u=>u.handle===handle)||null;
  }
  function openDeveloperEditor() {
    const state=localState();if(!state||!state.user)return;
    const current=state.user.gameProfile||{};
    showDialog('ゲーム開発者プロフィール',body=>{
      body.appendChild(node('p','kuro-platform-note','制作情報、使用技術、公開作品をプロフィールに表示します。URLはhttp/httpsのみ対応します。'));
      const enabled=field(body,'開発者プロフィールを公開','',{type:'text'});
      enabled.value=current.enabled?'公開中':'非公開';
      const studio=field(body,'チーム・スタジオ名',current.studio,{max:50});
      const role=field(body,'役割',current.role,{max:40,placeholder:'例：個人開発 / プログラマー'});
      const bio=field(body,'開発紹介',current.bio,{max:400,multiline:true,rows:4,placeholder:'制作しているもの、活動内容'});
      const skills=field(body,'使用技術（カンマ区切り）',(current.skills||[]).join(', '),{max:180,placeholder:'JavaScript, Unity, Blender'});
      const games=field(body,'作品一覧（1行に1作品：作品名 | URL | 説明）',(current.games||[]).map(g=>[g.name,g.url,g.description||''].join(' | ')).join('\n'),{max:1600,multiline:true,rows:6,placeholder:'KURO Games | https://example.com | ブラウザゲーム'});
      action(body,'保存',()=>{
        const parsed=[];
        for(const line of games.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)){
          const [name,url,description]=line.split('|').map(x=>x.trim());
          const safe=safeUrl(url);if(!name||!safe)return toast('作品名と有効なURL（http/https）を入力してください');
          parsed.push({name:name.slice(0,50),url:safe,description:(description||'').slice(0,120)});
        }
        mutateState(data=>{data.user.gameProfile={enabled:enabled.value.trim()==='公開中'||enabled.value.trim().toLowerCase()==='yes'||enabled.value.trim()==='公開',studio:studio.value.trim(),role:role.value.trim(),bio:bio.value.trim(),skills:skills.value.split(',').map(x=>x.trim()).filter(Boolean).slice(0,12),games:parsed};});
        toast('開発者プロフィールを保存しました');if(window.Kuro&&window.Kuro.refresh)window.Kuro.refresh();createProfileActions();
      });
    },true);
  }

  function profileStats() {
    const state=localState();if(!state)return null;
    const me=state.user||{}, own=state.posts.filter(p=>String(p.uid)===String(me.id));
    const replies=own.filter(p=>p.parent).length, posts=own.filter(p=>!p.parent);
    const likes=posts.reduce((sum,p)=>sum+(Number(p.likes)||0),0);
    const following=(state.following||[]).length;
    const followers=(state.followedByUser&&state.followedByUser[me.id]||[]).length;
    const saved=state.posts.filter(p=>p.saved).length;
    const now=Date.now(),days=Array.from({length:7},(_,i)=>{const day=new Date(now-(6-i)*86400000);day.setHours(0,0,0,0);return day;});
    const chart=days.map(day=>({label:(day.getMonth()+1)+'/'+day.getDate(),count:posts.filter(p=>p.ts>=day.getTime()&&p.ts<day.getTime()+86400000).length}));
    const achieved=[
      {id:'first-post',name:'はじめての投稿',desc:'最初の投稿を公開',done:posts.length>=1},
      {id:'reply',name:'会話のはじまり',desc:'返信を投稿',done:replies>=1},
      {id:'social',name:'交流好き',desc:'投稿へのリアクションを合計10件獲得',done:likes>=10},
      {id:'followers',name:'つながり',desc:'フォロワー5人以上',done:followers>=5},
      {id:'article',name:'記事デビュー',desc:'長文記事を公開',done:posts.some(p=>p.article&&p.article.body)},
      {id:'developer',name:'開発者プロフィール',desc:'作品情報を登録',done:!!(me.gameProfile&&me.gameProfile.enabled&&(me.gameProfile.games||[]).length)},
      {id:'community',name:'コミュニティ参加',desc:'コミュニティを作成',done:(state.comms||[]).length>0}
    ];
    return {posts:posts.length,replies,likes,following,followers,saved,chart,achieved};
  }
  function renderActivityPage() {
    const box=$('#kuro-activity-content'),stats=profileStats();if(!box||!stats)return;
    box.replaceChildren();
    const grid=node('div','kuro-activity-grid');
    [['投稿',stats.posts],['返信',stats.replies],['獲得リアクション',stats.likes],['フォロワー',stats.followers],['フォロー中',stats.following],['保存',stats.saved]].forEach(([label,value])=>{
      const card=node('div','kuro-activity-stat');card.append(node('small','',label),node('b','',value));grid.appendChild(card);
    });
    box.appendChild(grid);
    box.appendChild(node('h2','kuro-activity-title','過去7日間の投稿'));
    const chart=node('div','kuro-activity-chart'),max=Math.max(1,...stats.chart.map(x=>x.count));
    stats.chart.forEach(day=>{
      const col=node('div','kuro-chart-column'),bar=node('div','kuro-chart-bar');
      bar.style.height=Math.max(5,day.count/max*110)+'px';bar.title=day.count+'件';col.append(bar,node('small','',day.label),node('b','',day.count));chart.appendChild(col);
    });
    box.appendChild(chart);
    box.appendChild(node('h2','kuro-activity-title','実績・称号'));
    const achievements=node('div','kuro-achievements');
    stats.achieved.forEach(item=>{
      const card=node('div','kuro-achievement'+(item.done?' unlocked':''));
      card.append(node('span','kuro-achievement-icon',item.done?'★':'☆'),node('div','',item.name),node('small','',item.desc),node('b','',item.done?'獲得済み':'未獲得'));
      achievements.appendChild(card);
    });
    box.appendChild(achievements);
  }

  function userNameById(state,id) {
    if(String(state.user.id)===String(id))return state.user.name;
    const user=state.users.find(u=>String(u.id)===String(id));return user&&user.name||String(id);
  }
  function renderSafetyPage() {
    const box=$('#kuro-safety-content'),state=localState();if(!box||!state)return;
    box.replaceChildren();
    box.append(node('p','kuro-platform-note','ここでのブロック・ミュート・通報はテスト用ブラウザ内だけに保存されます。本番のアカウント保護・通報処理には接続されません。'));
    [['blockedUsers','ブロック中'],['mutedUsers','ミュート中']].forEach(([key,title])=>{
      box.appendChild(node('h2','kuro-activity-title',title));
      const ids=state[key]||[];
      if(!ids.length)box.appendChild(node('div','kuro-platform-empty','該当ユーザーはいません'));
      ids.forEach(id=>{
        const row=node('div','kuro-safety-row');row.append(node('b','',userNameById(state,id)),node('small','',id));
        action(row,'解除',()=>{mutateState(data=>{data[key]=data[key].filter(x=>String(x)!==String(id));});refreshModeration();renderSafetyPage();},'btn ghost');box.appendChild(row);
      });
    });
    box.appendChild(node('h2','kuro-activity-title','通報履歴（試作）'));
    if(!state.safetyReports.length)box.appendChild(node('div','kuro-platform-empty','通報履歴はありません'));
    state.safetyReports.slice().reverse().forEach(report=>{
      const row=node('div','kuro-safety-report');row.append(node('b','',userNameById(state,report.targetId)),node('span','',report.reason),node('small','',new Date(report.ts).toLocaleString('ja-JP')));box.appendChild(row);
    });
  }
  function toggleModeration(kind, userId) {
    const key=kind==='block'?'blockedUsers':'mutedUsers';
    mutateState(state=>{
      const list=state[key],id=String(userId);
      state[key]=list.includes(id)?list.filter(x=>x!==id):[...list,id];
    });
    refreshModeration();toast(kind==='block'?'ブロック設定を更新しました':'ミュート設定を更新しました');
  }
  function reportUser(userId, postId) {
    const reasons=['スパム・宣伝','嫌がらせ','なりすまし','不適切な投稿','その他'];
    showDialog('通報する',body=>{
      body.appendChild(node('p','kuro-platform-note','理由を選んでください。通報内容は試作データとして保存され、外部へは送信されません。'));
      const select=node('select');reasons.forEach(reason=>{const o=node('option','',reason);o.value=reason;select.appendChild(o);});body.appendChild(select);
      action(body,'通報を記録',()=>{
        mutateState(state=>state.safetyReports.push({id:uid(),targetId:String(userId),postId:String(postId||''),reason:select.value,ts:Date.now()}));
        toast('通報内容を試作データに記録しました');renderSafetyPage();
      });
    });
  }
  function openSafetyMenu(userId, postId, trigger) {
    const old=$('.kuro-post-safety-menu');if(old)old.remove();
    const state=localState();if(!state)return;
    const blocked=state.blockedUsers.includes(String(userId)),muted=state.mutedUsers.includes(String(userId));
    const menu=node('div','kuro-post-safety-menu');
    const b1=node('button','',blocked?'ブロック解除':'このユーザーをブロック');b1.type='button';b1.onclick=()=>{toggleModeration('block',userId);menu.remove();};
    const b2=node('button','',muted?'ミュート解除':'このユーザーをミュート');b2.type='button';b2.onclick=()=>{toggleModeration('mute',userId);menu.remove();};
    const b3=node('button','danger','投稿・ユーザーを通報');b3.type='button';b3.onclick=()=>{menu.remove();reportUser(userId,postId);};
    menu.append(b1,b2,b3);trigger.after(menu);
  }
  function refreshModeration() {
    const state=localState();if(!state)return;
    const hidden=new Set([...state.blockedUsers,...state.mutedUsers].map(String));
    $$('.post[data-post-uid]').forEach(post=>{post.hidden=hidden.has(String(post.dataset.postUid));});
    if(window.Kuro&&window.Kuro.api&&!window.Kuro.api.__kuroModerationWrapped){
      const a=window.Kuro.api, feed=a.feed.bind(a), users=a.users.bind(a);
      a.feed=async options=>{const result=await feed(options),current=localState(),blocked=new Set([...(current?.blockedUsers||[]),...(current?.mutedUsers||[])].map(String));return {...result,items:(result.items||[]).filter(p=>!blocked.has(String(p.uid)))};};
      a.users=async query=>{const current=localState(),blocked=new Set([...(current?.blockedUsers||[]),...(current?.mutedUsers||[])].map(String));return (await users(query)).filter(u=>!blocked.has(String(u.id)));};
      window.Kuro.api.__kuroModerationWrapped=true;
    }
    if($('#view-safety')?.classList.contains('active'))renderSafetyPage();
  }

  function enhancePostCards(root = document) {
    const cards = [];
    if (root && typeof root.matches === 'function' && root.matches('.post[data-post-id]')) cards.push(root);
    if (root && typeof root.querySelectorAll === 'function') {
      root.querySelectorAll('.post[data-post-id]').forEach(card => cards.push(card));
    }
    if (!cards.length) return;
    const state = localState();
    if (!state) return;
    const postsById = getPostLookup(state);
    cards.forEach(post=>{
      const id=String(post.dataset.postId),userId=String(post.dataset.postUid||'');
      const data=postsById.get(id);
      if(data&&data.article&&!post.querySelector('.kuro-article-open')){
        const button=node('button','kuro-article-open','記事を読む ・ '+data.article.title);button.type='button';
        button.addEventListener('click',()=>openArticle(data.article));const body=$('.body',post);if(body)body.after(button);
      }
      if(userId&&userId!==String(state.user.id)&&!post.querySelector('.kuro-post-safety-trigger')){
        const top=post.querySelector('.body')?.previousElementSibling;
        if(top){
          const trigger=node('button','kuro-post-safety-trigger','•••');trigger.type='button';trigger.setAttribute('aria-label','投稿とユーザーの安全設定');
          trigger.addEventListener('click',()=>openSafetyMenu(userId,id,trigger));top.appendChild(trigger);
        }
      }
      if(!post.querySelector('.kuro-save-collection')){
        const actions=$('.actions',post);if(actions){
          const button=node('button','act kuro-save-collection','');button.type='button';button.append(node('span','','▣'),node('span','cnt','保存先'));
          button.addEventListener('click',()=>openSavePicker(id));actions.appendChild(button);
        }
      }
    });
  }
  function openArticle(article) {
    showDialog(article.title||'記事',body=>{
      body.appendChild(node('p','kuro-platform-note','長文記事（試作）'));
      const text=node('div','kuro-article-content');text.textContent=article.body||'';body.appendChild(text);
    },true);
  }

  async function createPostWithExtras(payload) {
    const featureState=window.KuroFeatures&&window.KuroFeatures.state;
    const previous=featureState?{images:featureState.images.slice(),pollDraft:featureState.pollDraft,quoteDraft:featureState.quoteDraft,visibilityDraft:featureState.visibilityDraft}:null;
    if(featureState){
      featureState.images=(payload.images||[]).slice(0,4);
      featureState.pollDraft=payload.poll&&Array.isArray(payload.poll.options)?{options:payload.poll.options.slice(0,4)}:null;
      featureState.quoteDraft=payload.quoteId?String(payload.quoteId):null;
      featureState.visibilityDraft=payload.visibility||'public';
    }
    try{return await api().createPost({text:payload.text||'',img:(payload.images||[])[0]||'',visibility:payload.visibility||'public'});}
    finally{
      if(featureState&&previous){
        featureState.images=previous.images;featureState.pollDraft=previous.pollDraft;featureState.quoteDraft=previous.quoteDraft;featureState.visibilityDraft=previous.visibilityDraft||'public';
        window.KuroFeatures.renderComposerState?.();
      }
    }
  }

  function makePlatformComposer(kind='post', existing=null) {
    const title=kind==='article'?'長文記事を作成':kind==='schedule'?'投稿を予約':kind==='draft'?'下書きを編集':'投稿ツール';
    showDialog(title,(body,close)=>{
      body.appendChild(node('p','kuro-platform-note','下書き・予約には画像、投票、引用、公開範囲も保存されます。予約投稿はページを開いている間、または次回アクセス時に公開処理されます。'));
      const articleTitle=kind==='article'?field(body,'記事タイトル',existing?.title,{max:100,placeholder:'記事のタイトル'}):null;
      const text=field(body,kind==='article'?'概要・フィードに表示する文章':'投稿本文',existing?.text,{max:kind==='article'?240:200,multiline:true,rows:3,placeholder:'伝えたいことを書く'});
      const articleBody=kind==='article'?field(body,'記事本文（最大8,000文字）',existing?.body,{max:8000,multiline:true,rows:12,placeholder:'記事本文を書く'}):null;
      const date=kind==='schedule'?field(body,'公開日時',existing?.scheduledAt?new Date(existing.scheduledAt).toISOString().slice(0,16):'',{type:'datetime-local'}):null;

      const images=Array.isArray(existing?.images)?existing.images.slice(0,4):[];
      const mediaInput=node('input');mediaInput.type='file';mediaInput.accept='image/png,image/jpeg,image/gif,image/webp';mediaInput.multiple=true;
      const mediaPreview=node('div','kuro-advanced-media');
      const renderMedia=()=>{mediaPreview.replaceChildren();images.forEach((url,index)=>{const item=node('span'),img=node('img'),remove=node('button','','削除');img.src=url;img.alt='添付画像 '+(index+1);remove.type='button';remove.onclick=()=>{images.splice(index,1);renderMedia();};item.append(img,remove);mediaPreview.appendChild(item);});};
      mediaInput.addEventListener('change',async()=>{
        const files=Array.from(mediaInput.files||[]);mediaInput.value='';if(!files.length)return;
        if(images.length+files.length>4)return toast('画像は合計4枚までです');
        if(files.some(file=>!/^image\/(png|jpeg|gif|webp)$/.test(file.type)||file.size>5*1024*1024))return toast('PNG・JPG・GIF・WebP、1枚5MB以下の画像を選んでください');
        try{const uploaded=await Promise.all(files.map(file=>api().upload(file)));images.push(...uploaded.filter(url=>typeof url==='string'&&/^(https?:\/\/|data:image\/|blob:|\/)/.test(url)));renderMedia();}
        catch(error){toast(error.message||'画像を追加できませんでした');}
      });
      body.append(node('div','kuro-platform-subhead','画像（最大4枚）'),mediaInput,mediaPreview);

      const pollOptions=Array.isArray(existing?.poll?.options)?existing.poll.options.slice(0,4):[];
      const pollWrap=node('div','kuro-platform-poll');pollWrap.appendChild(node('div','kuro-platform-subhead','投票の選択肢（任意・2〜4個）'));
      const pollFields=node('div','kuro-platform-poll-fields');pollWrap.appendChild(pollFields);
      const renderPollFields=()=>{
        pollFields.replaceChildren();
        for(let i=0;i<Math.max(2,pollOptions.length);i++){
          const input=node('input');input.type='text';input.maxLength=40;input.placeholder='選択肢 '+(i+1);input.value=pollOptions[i]||'';
          input.addEventListener('input',()=>{pollOptions[i]=input.value;});pollFields.appendChild(input);
        }
      };
      renderPollFields();
      action(pollWrap,'選択肢を追加',()=>{if(pollOptions.length>=4)return toast('選択肢は4つまでです');pollOptions.push('');renderPollFields();});
      body.appendChild(pollWrap);

      const visibility=node('select');
      [['public','全体公開'],['followers','フォロワー限定'],['private','自分のみ']].forEach(([value,label])=>{const option=node('option','',label);option.value=value;visibility.appendChild(option);});
      visibility.value=existing?.visibility||'public';
      const visibilityField=node('label','kuro-platform-field');visibilityField.append(node('span','','公開範囲'),visibility);body.appendChild(visibilityField);

      const quote=node('select');const noQuote=node('option','','引用なし');noQuote.value='';quote.appendChild(noQuote);quote.value=existing?.quoteId||'';
      const quoteField=node('label','kuro-platform-field');quoteField.append(node('span','','引用する投稿（任意）'),quote);body.appendChild(quoteField);
      try{api().feed({tab:'latest'}).then(result=>{(result.items||[]).slice(0,20).forEach(post=>{const option=node('option','',(post.name||post.handle||'ユーザー')+'：'+String(post.text||'（画像投稿）').slice(0,48));option.value=String(post.id);quote.appendChild(option);});if(existing?.quoteId)quote.value=String(existing.quoteId);}).catch(()=>{});}catch(_){}

      function readExtras(){
        const values=Array.from(pollFields.querySelectorAll('input')).map(input=>input.value.trim()).filter(Boolean);
        if(values.length===1)throw new Error('投票を作る場合は選択肢を2つ以上入力してください');
        return{images:images.slice(0,4),poll:values.length>=2?{options:values.slice(0,4)}:null,quoteId:quote.value||null,visibility:visibility.value};
      }
      const saveAsDraft=action(body,'下書きとして保存',()=>{
        let extras;try{extras=readExtras();}catch(error){return toast(error.message);}
        const item={id:existing?.id||uid(),kind:kind==='article'?'article':'post',title:articleTitle?articleTitle.value.trim():'',text:text.value.trim(),body:articleBody?articleBody.value.trim():'',...extras,updatedAt:Date.now()};
        if(!item.text&&!item.images.length&&(!item.body||!item.title))return toast('本文または記事情報を入力してください');
        mutateState(state=>{state.drafts=state.drafts.filter(d=>d.id!==item.id);state.drafts.push(item);});
        close();toast('下書きを保存しました');renderDraftManager();
      },'btn ghost');
      if(kind==='schedule'){
        action(body,'予約する',()=>{
          let extras;try{extras=readExtras();}catch(error){return toast(error.message);}
          const when=new Date(date.value).getTime();
          if(!text.value.trim()&&!extras.images.length)return toast('本文または画像を追加してください');
          if(!Number.isFinite(when)||when<Date.now()+60000||when>Date.now()+30*86400000)return toast('公開日時は1分後から30日以内に設定してください');
          mutateState(state=>state.scheduledPosts.push({id:uid(),text:text.value.trim(),...extras,scheduledAt:when,createdAt:Date.now()}));
          ensureScheduledTimer();
          close();toast('投稿を予約しました');
        },'btn');
      }else{
        action(body,kind==='article'?'記事を公開':'投稿する',async()=>{
          const value=text.value.trim();let extras;try{extras=readExtras();}catch(error){return toast(error.message);}
          if(!value&&!extras.images.length)return toast('本文または画像を追加してください');
          if(kind==='article'&&(!articleTitle.value.trim()||!articleBody.value.trim()))return toast('記事タイトルと本文を入力してください');
          try{
            await createPostWithExtras({text:value,...extras});
            if(kind==='article')mutateState(state=>{const own=state.posts.filter(p=>String(p.uid)===String(state.user.id)).sort((x,y)=>(y.ts||0)-(x.ts||0))[0];if(own)own.article={title:articleTitle.value.trim(),body:articleBody.value.trim(),updatedAt:Date.now()};});
            if(existing?.id)mutateState(state=>{state.drafts=state.drafts.filter(d=>d.id!==existing.id);});
            close();toast(kind==='article'?'記事を公開しました':'投稿しました');refreshHome();
          }catch(error){toast(error.message||'投稿できませんでした');}
        },'btn');
      }
      if(kind==='draft'||kind==='post')saveAsDraft.textContent='下書きに保存';
      renderMedia();
    },kind==='article');
  }

  function refreshHome() {
    if(typeof window.loadFeed==='function')window.loadFeed();
    if(typeof window.loadTrends==='function')window.loadTrends();
    enhancePostCards();
  }
  function ensureScheduledTimer() {
    if(scheduledTimer||!isLocal()||!currentUser())return;
    const state=localState();
    if(state&&state.scheduledPosts.length)scheduledTimer=setInterval(publishDuePosts,30000);
  }
  async function publishDuePosts() {
    if(!isLocal()||!currentUser())return;
    const state=localState();
    if(!state||!state.scheduledPosts.length){
      if(scheduledTimer){clearInterval(scheduledTimer);scheduledTimer=null;}
      return;
    }
    const due=state.scheduledPosts.filter(p=>p.scheduledAt<=Date.now());
    if(!due.length)return;
    const published=new Set();
    for(const post of due){try{await createPostWithExtras(post);published.add(String(post.id));}catch(error){toast('予約投稿の公開に失敗しました。再試行します: '+(error.message||''));}}
    if(published.size){
      mutateState(data=>{data.scheduledPosts=data.scheduledPosts.filter(post=>!published.has(String(post.id)));});
      toast(published.size+'件の予約投稿を公開しました');refreshHome();
      const remaining=localState();
      if(!remaining||!remaining.scheduledPosts.length){if(scheduledTimer){clearInterval(scheduledTimer);scheduledTimer=null;}}
    }
  }
  function renderDraftManager() {
    const state=localState();if(!state)return;
    showDialog('下書き・予約投稿',body=>{
      body.appendChild(node('p','kuro-platform-note','未公開の下書きと予約済みの投稿を管理します。'));
      body.appendChild(node('h3','kuro-platform-subhead','下書き'));
      if(!state.drafts.length)body.appendChild(node('div','kuro-platform-empty','下書きはありません'));
      state.drafts.forEach(draft=>{
        const row=node('div','kuro-draft-row');row.append(node('b','',draft.title||draft.text.slice(0,45)||'画像・投票投稿'),node('small','',(draft.kind==='article'?'長文記事':'投稿')+' ・ '+(draft.images?.length||0)+'枚'+(draft.poll?' ・ 投票':'')));
        action(row,'編集',()=>{makePlatformComposer(draft.kind==='article'?'article':'draft',draft);});
        action(row,'削除',()=>{mutateState(data=>{data.drafts=data.drafts.filter(x=>x.id!==draft.id);});renderDraftManager();},'btn ghost');body.appendChild(row);
      });
      body.appendChild(node('h3','kuro-platform-subhead','予約投稿'));
      if(!state.scheduledPosts.length)body.appendChild(node('div','kuro-platform-empty','予約投稿はありません'));
      state.scheduledPosts.slice().sort((a,b)=>a.scheduledAt-b.scheduledAt).forEach(post=>{
        const row=node('div','kuro-draft-row');row.append(node('b','',post.text.slice(0,60)||'画像・投票投稿'),node('small','',new Date(post.scheduledAt).toLocaleString('ja-JP')+' ・ '+(post.images?.length||0)+'枚'+(post.poll?' ・ 投票':'')));
        action(row,'取消',()=>{mutateState(data=>{data.scheduledPosts=data.scheduledPosts.filter(x=>x.id!==post.id);});renderDraftManager();},'btn ghost');body.appendChild(row);
      });
    },true);
  }

  function openGroupChatCreator() {
    const a=api();if(!a)return;
    showDialog('グループチャットを作成',async body=>{
      const name=field(body,'グループ名','',{max:40,placeholder:'例：ゲーム制作チーム'});
      body.appendChild(node('p','kuro-platform-note','招待するメンバーを選んでください。ここではデモユーザーを含むローカル試作です。'));
      const list=node('div','kuro-group-member-list');body.appendChild(list);
      try{
        const users=await a.users('');
        users.forEach(user=>{
          const row=node('label','kuro-group-member');const checkbox=node('input');checkbox.type='checkbox';checkbox.value=user.id;
          row.append(checkbox,node('span','',user.name+'  @'+user.handle));list.appendChild(row);
        });
        if(!users.length)list.appendChild(node('div','kuro-platform-empty','招待できるデモユーザーがいません'));
      }catch(_){list.appendChild(node('div','kuro-platform-empty','ユーザーを取得できませんでした'));}
      action(body,'グループを作成',async()=>{
        const members=$$('input[type="checkbox"]:checked',list).map(input=>input.value);
        if(!name.value.trim())return toast('グループ名を入力してください');
        if(members.length<2)return toast('自分以外に2人以上選択してください');
        try{
          const id=uid();
          mutateState(state=>{
            const users=state.users.filter(u=>members.includes(String(u.id)));
            state.convs.push({id,name:name.value.trim(),handle:'group-'+id,kind:'group',members:[String(state.user.id),...members],memberNames:users.map(u=>u.name),avatar:''});
            state.msgs[id]=[{id:uid(),mine:true,name:state.user.name,text:'グループチャットを作成しました',ts:Date.now(),system:true}];
          });
          await window.loadConvs?.();
          const row=$('.conv[data-conversation-id="'+id+'"]');
          if(row)row.click();
          toast('グループチャットを作成しました（ローカルのみ）');
        }catch(error){toast(error.message||'グループを作成できませんでした');}
      });
    },true);
  }

  function addPlatformControls() {
    const home=$('#view-home'), composer=$('.composer .bar',home);
    if(composer&&!$('#kuro-composer-tools')){
      const tools=node('div','kuro-composer-tools');tools.id='kuro-composer-tools';
      action(tools,'下書き・予約',renderDraftManager,'btn ghost');
      action(tools,'長文記事',()=>makePlatformComposer('article'),'btn ghost');
      action(tools,'投稿予約',()=>makePlatformComposer('schedule'),'btn ghost');
      composer.prepend(tools);
    }
    const convHead=$('.convlist>div');
    if(convHead&&!$('#kuro-group-chat-button')){
      const b=node('button','kuro-group-chat-button','グループ＋');b.id='kuro-group-chat-button';b.type='button';b.onclick=openGroupChatCreator;convHead.appendChild(b);
    }
    const list=$('.convlist');
    if(list&&!$('#kuro-group-help')){const note=node('small','kuro-group-help','グループチャットは試作環境内のみ');const h=$('h1',list);if(h)h.after(note);}
  }

  function installModeration() {
    if(!isLocal())return;
    refreshModeration();
    if(safetyHandlerBound)return;
    safetyHandlerBound=true;
    document.addEventListener('click',event=>{
      const safety=event.target.closest('[data-platform-safety]');
      if(safety){event.preventDefault();event.stopImmediatePropagation();navigateCustom('safety');return;}
    },true);
    const safetyButton=$('#kuro-nav-safety');
    if(safetyButton&&!safetyButton.dataset.kuroSafe){
      safetyButton.dataset.kuroSafe='1';
      safetyButton.addEventListener('click',event=>{event.preventDefault();navigateCustom('safety');});
    }
  }

  function installCustomNavigation() {
    if(navigationBound)return;
    navigationBound=true;
    document.addEventListener('click',event=>{
      const button=event.target.closest('#kuro-nav-saved,[data-go="saved"]');
      if(!button)return;
      event.preventDefault();event.stopImmediatePropagation();navigateCustom('saved');
    },true);
  }

  function installObservers() {
    const main=$('.main');
    if (main && !postObserver) {
      postObserver = new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(added => {
          if (added.nodeType === 1) enhancePostCards(added);
        }));
      });
      postObserver.observe(main, {childList:true, subtree:true});
    }
    const profile=$('#view-profile');
    if(profile&&!profileObserver){
      profileObserver=new MutationObserver(()=>{createProfileActions();});
      ['#pname','#pid','#pavatar'].forEach(selector=>{const target=$(selector,profile);if(target)profileObserver.observe(target,{childList:true,subtree:true,characterData:true});});
    }
  }
  function installStyles() {
    if($('#'+STYLE_ID))return;
    const style=node('style');style.id=STYLE_ID;
    style.textContent=[
      '.kuro-platform-overlay{position:fixed;inset:0;z-index:160;background:rgba(20,20,43,.58);display:flex;align-items:center;justify-content:center;padding:18px}',
      '.kuro-platform-dialog{width:min(560px,100%);max-height:92vh;overflow:auto;background:#fff;color:#14142b;border-radius:18px;padding:20px;box-shadow:0 18px 60px #14142b33;display:flex;flex-direction:column;gap:12px}',
      '.kuro-platform-dialog.wide{width:min(780px,100%)}',
      '.kuro-platform-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:12px}',
      '.kuro-platform-dialog-head h2{margin:0;font-size:19px}',
      '.kuro-platform-close{border:1px solid #e6e6ef;border-radius:18px;padding:7px 12px;font-size:12px}',
      '.kuro-platform-note{font-size:12px;line-height:1.65;color:#6b6b80;margin:0}',
      '.kuro-platform-field{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:700}',
      '.kuro-platform-field input,.kuro-platform-field textarea,.kuro-platform-dialog select{width:100%;border:1px solid #e6e6ef;border-radius:10px;padding:10px 12px;font:inherit;font-weight:400;color:#14142b;background:#fff}',
      '.kuro-platform-field input{height:42px}',
      '.kuro-platform-field textarea{resize:vertical;line-height:1.6}',
      '.kuro-platform-dialog>.btn{align-self:flex-end}',
      '.kuro-platform-subhead,.kuro-activity-title{font-size:15px;font-weight:900;margin:14px 0 4px}',
      '.kuro-platform-empty{padding:28px 16px;text-align:center;font-size:13px;color:#6b6b80;line-height:1.7}',
      '.kuro-nav-icon{width:20px;text-align:center;font-size:17px}',
      '.kuro-platform-view{max-width:850px}',
      '.kuro-saved-controls{display:flex;gap:8px;padding:10px 16px;align-items:center}',
      '.kuro-saved-controls select{height:38px;flex:1;min-width:0;border:1px solid #e6e6ef;border-radius:10px;padding:0 10px;background:#fff}',
      '.kuro-saved-card{background:#fff;border-bottom:1px solid #e6e6ef;padding:16px 20px;display:flex;flex-direction:column;gap:8px}',
      '.kuro-saved-card p{font-size:14px;line-height:1.7;white-space:pre-wrap;margin:0}',
      '.kuro-saved-card small{font-size:11px;color:#6b6b80}',
      '.kuro-saved-card .btn{height:34px;padding:0 14px;align-self:flex-start;font-size:12px}',
      '.kuro-collection-picker,.kuro-group-member-list{display:grid;gap:8px}',
      '.kuro-collection-choice,.kuro-group-member{display:flex;align-items:center;gap:10px;border:1px solid #e6e6ef;border-radius:10px;padding:10px;font-size:13px}',
      '.kuro-collection-choice input,.kuro-group-member input{width:17px;height:17px;accent-color:#4f46e5}',
      '.kuro-platform-profile-tools{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}',
      '.kuro-game-profile-card{width:100%;border:1px solid #e6e6ef;border-radius:14px;padding:14px;background:#fff}',
      '.kuro-game-profile-card h3{font-size:15px;margin:0 0 8px}',
      '.kuro-game-profile-card p{font-size:13px;line-height:1.6;margin:6px 0}',
      '.kuro-game-profile-item{display:grid;gap:4px;padding:9px 0;border-top:1px solid #e6e6ef;font-size:13px}',
      '.kuro-game-profile-item span,.kuro-game-profile-item a{font-size:12px;color:#6b6b80;overflow-wrap:anywhere}',
      '.kuro-activity-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:16px}',
      '.kuro-activity-stat{border:1px solid #e6e6ef;border-radius:14px;padding:14px;background:#fff;display:flex;flex-direction:column;gap:7px}',
      '.kuro-activity-stat small{font-size:11px;color:#6b6b80}',
      '.kuro-activity-stat b{font-size:24px}',
      '.kuro-activity-chart{display:flex;align-items:flex-end;justify-content:space-around;gap:9px;padding:18px 14px 12px;border:1px solid #e6e6ef;border-radius:14px;background:#fff;margin:0 16px;min-height:165px}',
      '.kuro-chart-column{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:5px;font-size:10px;color:#6b6b80}',
      '.kuro-chart-bar{width:min(34px,80%);min-height:4px;background:#4f46e5;border-radius:7px 7px 2px 2px}',
      '.kuro-achievements{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:8px 16px 20px}',
      '.kuro-achievement{border:1px solid #e6e6ef;border-radius:13px;padding:12px;display:grid;grid-template-columns:28px 1fr;gap:4px 8px;background:#fff}',
      '.kuro-achievement.unlocked{border-color:#c8bff5;background:#f7f5ff}',
      '.kuro-achievement-icon{grid-row:span 3;font-size:22px;color:#8b85aa}',
      '.kuro-achievement.unlocked .kuro-achievement-icon{color:#4f46e5}',
      '.kuro-achievement div{font-size:13px;font-weight:800}',
      '.kuro-achievement small,.kuro-achievement b{font-size:10px;color:#6b6b80}',
      '.kuro-safety-row,.kuro-safety-report,.kuro-draft-row{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #e6e6ef;flex-wrap:wrap}',
      '.kuro-safety-row b,.kuro-draft-row b,.kuro-safety-report b{flex:1;min-width:100px;font-size:13px}',
      '.kuro-safety-row small,.kuro-safety-report small,.kuro-draft-row small{color:#6b6b80;font-size:11px}',
      '.kuro-safety-report span{font-size:12px}',
      '.kuro-post-safety-trigger{margin-left:auto;font-size:14px;color:#6b6b80;padding:4px 10px;border-radius:12px}',
      '.kuro-post-safety-menu{position:relative;z-index:4;display:flex;gap:5px;justify-content:flex-end;flex-wrap:wrap;padding:7px;border:1px solid #e6e6ef;border-radius:12px;background:#fff;box-shadow:0 6px 20px #14142b15}',
      '.kuro-post-safety-menu button{font-size:11px;padding:7px 9px;border-radius:9px;background:#f4f4fa}',
      '.kuro-post-safety-menu button.danger{color:#c33}',
      '.kuro-save-collection{margin-left:auto;color:#4f46e5}',
      '.kuro-article-open{margin-top:10px;border:1px solid #e6e6ef;border-radius:10px;padding:10px 13px;color:#4f46e5;font-size:12px;font-weight:800}',
      '.kuro-article-content{font-size:14px;line-height:1.9;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.kuro-post-visibility{max-width:155px;height:32px;border:1px solid var(--line);border-radius:16px;padding:0 9px;background:#fff;color:var(--ink);font-size:11px;font-weight:700}',
      '.kuro-edit-visibility{display:flex;align-items:center;gap:10px;margin:12px 0;font-size:12px;color:var(--muted)}',
      '.kuro-edit-visibility .kuro-post-visibility{margin-left:auto}',
      '.kuro-edit-media,.kuro-advanced-media{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}',
      '.kuro-edit-media>span,.kuro-advanced-media>span{display:flex;align-items:center;gap:5px;border:1px solid var(--line);border-radius:10px;padding:5px}',
      '.kuro-edit-media img,.kuro-advanced-media img{width:76px;height:76px;object-fit:cover;border-radius:7px}',
      '.kuro-edit-media button,.kuro-advanced-media button{font-size:11px;color:#c33;padding:5px}',
      '.kuro-platform-poll{border:1px solid var(--line);border-radius:12px;padding:10px;margin:10px 0}',
      '.kuro-platform-poll-fields{display:grid;gap:7px}',
      '.kuro-platform-poll-fields input{width:100%;height:38px;border:1px solid var(--line);border-radius:9px;padding:0 10px;font:inherit}',
      '.kuro-platform-poll>button{margin-top:8px;color:var(--accent);font-size:12px;font-weight:700}',
      '.kuro-composer-tools{display:flex;gap:7px;flex-wrap:wrap;align-items:center}',
      '.kuro-composer-tools .btn{height:34px;padding:0 11px;font-size:11px}',
      '.kuro-group-chat-button{border:1px solid #e6e6ef;border-radius:17px;padding:7px 10px;font-size:11px;font-weight:700;color:#4f46e5;white-space:nowrap}',
      '.kuro-group-help{padding:0 18px 10px;color:#6b6b80;font-size:10px}',
      '@media(max-width:680px){.kuro-platform-overlay{padding:8px;align-items:flex-end}.kuro-platform-dialog{max-height:94vh;border-radius:18px 18px 8px 8px;padding:16px}.kuro-activity-grid{grid-template-columns:repeat(2,minmax(0,1fr));padding:12px}.kuro-achievements{grid-template-columns:1fr;padding:8px 12px 18px}.kuro-composer-tools{width:100%}.kuro-post-safety-menu{justify-content:flex-start}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function installProfile() {
    createProfileActions();
    const button=$('#editbtn');
    if(button&&!button.dataset.kuroToolsWrapped){
      button.dataset.kuroToolsWrapped='1';
      const open=()=>{setTimeout(createProfileActions,100);};
      button.addEventListener('click',open);
    }
  }
  function install() {
    installStyles();ensureCustomViews();addPlatformControls();installCustomNavigation();installModeration();
    installObservers();installProfile();enhancePostCards();publishDuePosts();
    ensureScheduledTimer();
  }
  window.addEventListener('kuro-sns-ready',install);
  window.addEventListener('kuro-sns-api-ready',install);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)publishDuePosts();});
  window.addEventListener('focus',publishDuePosts);
  document.addEventListener('click',event=>{
    const activity=event.target.closest('#kuro-platform-profile-tools button');
    if(activity&&activity.textContent.includes('実績')){event.preventDefault();event.stopImmediatePropagation();navigateCustom('activity');}
    const safe=event.target.closest('#kuro-platform-profile-tools button');
    if(safe&&safe.textContent.includes('安全設定')){event.preventDefault();event.stopImmediatePropagation();navigateCustom('safety');}
  },true);
  install();
})();
/* KURO SNS experience features: local-only prototype, no remote data connections. */
(() => {
  'use strict';
  const KEY = 'kuro-sns-experience-v1';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const uid = () => 'exp-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const app = () => window.Kuro && window.Kuro.api && window.Kuro.remote === false ? window.Kuro : null;
  const api = () => { const x = app(); return x && x.api; };
  const me = () => { const x = app(); return x && x.me; };
  const toast = message => {
    const n = $('#toast');
    if (!n) return;
    n.textContent = message;
    n.classList.add('show');
    clearTimeout(n.__expTimer);
    n.__expTimer = setTimeout(() => n.classList.remove('show'), 2500);
  };
  let installed = false, feedBase = null, feedObserver = null, chatObserver = null, impressionObserver = null;
  let activePage = 'home', eventFilter = 'all';
  const seen = new Set(), reasons = new Map();

  const games = [
    {id:'unon',name:'UNON',kind:'カードゲーム',desc:'友達やCPUと楽しめるカードゲーム。',tags:['対戦','カード'],icon:'🃏',status:'公開中'},
    {id:'number-guess',name:'数字当て',kind:'パズル',desc:'ヒントを頼りに正解の数字を探すゲーム。',tags:['パズル','タイムアタック'],icon:'🔢',status:'公開中'},
    {id:'shichinarabe',name:'七ならべ',kind:'カードゲーム',desc:'カードを順番につないでいく定番ゲーム。',tags:['カード','対戦'],icon:'♠️',status:'公開中'},
    {id:'daifugo',name:'大富豪',kind:'カードゲーム',desc:'手札を出し切る順番を競うゲーム。',tags:['カード','対戦'],icon:'👑',status:'公開中'},
    {id:'block-fps',name:'ブロックFPS',kind:'アクション',desc:'ブロックの世界を舞台にしたアクションゲーム。',tags:['アクション','3D'],icon:'🧱',status:'開発中'},
    {id:'prime-factor',name:'素因数分解',kind:'パズル',desc:'数字を分解していく学習パズル。',tags:['学習','パズル'],icon:'➗',status:'公開中'}
  ];

  function freshStore() {
    const now = Date.now();
    return {
      interests:['ゲーム開発','デザイン'], mutedTags:[], mutedUsers:[], hiddenPosts:[], pinnedPosts:[],
      postMeta:{}, impressions:{}, chatPins:{}, chatReactions:{}, groupSettings:{},
      events:[
        {id:'demo-event-1',title:'KURO ゲーム制作交流会',description:'制作中のゲームやアイデアを紹介し合うオンライン交流会です。',category:'開発',startsAt:now+2*86400000,capacity:30,host:'KURO Lab',attendees:[]},
        {id:'demo-event-2',title:'ドット絵・UI作品発表会',description:'イラストやUIデザインの作品を持ち寄る発表イベントです。',category:'デザイン',startsAt:now+5*86400000,capacity:20,host:'ピクセル工房',attendees:[]},
        {id:'demo-event-3',title:'ゲーム好き雑談会',description:'好きなゲームや遊び方について話す気軽な会です。',category:'交流',startsAt:now+8*86400000,capacity:40,host:'KURO Community',attendees:[]}
      ],
      gameLibrary:[], gameActivity:[], gameReviews:{}, developerLogs:[]
    };
  }
  function readStore() {
    const user = me();
    if (!user) return freshStore();
    const key = KEY + ':' + String(user.id || 'guest');
    try {
      const value = JSON.parse(localStorage.getItem(key) || 'null') || freshStore();
      const defaults = freshStore();
      Object.keys(defaults).forEach(k => { if (value[k] === undefined || value[k] === null) value[k] = defaults[k]; });
      return value;
    } catch (_) { return freshStore(); }
  }
  function writeStore(value) {
    const user = me();
    if (!user) return;
    try { localStorage.setItem(KEY + ':' + String(user.id || 'guest'), JSON.stringify(value)); }
    catch (_) { toast('ブラウザの保存容量が不足しています'); }
  }
  function mutate(fn) { const value = readStore(); const result = fn(value); writeStore(value); return result; }

  function btn(parent, label, callback, className = 'btn ghost') {
    const b = el('button', className, label);
    b.type = 'button';
    b.addEventListener('click', callback);
    parent.appendChild(b);
    return b;
  }
  function field(parent, label, value = '', options = {}) {
    const wrap = el('label', 'kuro-exp-field');
    wrap.appendChild(el('span', '', label));
    const input = el(options.multiline ? 'textarea' : 'input');
    if (!options.multiline) input.type = options.type || 'text';
    input.value = value || '';
    if (options.max) input.maxLength = options.max;
    if (options.rows) input.rows = options.rows;
    if (options.min) input.min = options.min;
    if (options.placeholder) input.placeholder = options.placeholder;
    wrap.appendChild(input);
    parent.appendChild(wrap);
    return input;
  }
  function modal(title, builder, wide = false) {
    const overlay = el('div', 'kuro-exp-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const panel = el('section', 'kuro-exp-modal' + (wide ? ' wide' : ''));
    const head = el('div', 'kuro-exp-modal-head');
    head.appendChild(el('h2', '', title));
    btn(head, '閉じる', () => overlay.remove(), 'kuro-exp-close');
    panel.appendChild(head);
    builder(panel, () => overlay.remove());
    overlay.appendChild(panel);
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.body.appendChild(overlay);
    return overlay;
  }

  function addPage(name, title, label, icon) {
    const nav = $('.nav'), main = $('.main');
    if (!nav || !main) return;
    if (!$('#kuro-exp-nav-' + name)) {
      const item = el('button', 'navitem');
      item.type = 'button';
      item.id = 'kuro-exp-nav-' + name;
      item.dataset.experienceView = name;
      item.append(el('span', 'kuro-exp-nav-icon', icon), el('span', 'l', label));
      const anchor = $('#setbtn') || $('#kuro-nav-safety');
      if (anchor) nav.insertBefore(item, anchor); else nav.appendChild(item);
    }
    if (!$('#view-' + name)) {
      const section = el('section', 'view');
      section.id = 'view-' + name;
      const col = el('div', 'feedcol kuro-exp-page');
      const head = el('div', 'feedhead kuro-exp-page-head');
      head.append(el('h1', '', title), el('p', 'kuro-exp-note', 'テスト環境内のローカル試作です。サーバー・Supabase・本番データには接続していません。'));
      const scroll = el('div', 'feedscroll');
      scroll.id = 'kuro-exp-' + name + '-content';
      col.append(head, scroll);
      section.appendChild(col);
      main.appendChild(section);
    }
  }
  function navigate(name) {
    activePage = name;
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
    $$('.navitem[data-experience-view]').forEach(v => v.classList.toggle('active', v.dataset.experienceView === name));
    $$('.navitem[data-go]').forEach(v => v.classList.remove('active'));
    if (name === 'analytics') renderAnalytics();
    if (name === 'events') renderEvents();
    if (name === 'games') renderGames();
  }
  function addPages() {
    addPage('analytics', 'クリエイター分析', '分析', '▥');
    addPage('events', 'コミュニティイベント', 'イベント', '▦');
    addPage('games', 'KURO Games', 'Games', '🎮');
    document.addEventListener('click', e => {
      const item = e.target.closest('[data-experience-view]');
      if (!item) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      navigate(item.dataset.experienceView);
    }, true);
  }

  function postTags(post) {
    const text = String(post && post.text || '').toLowerCase();
    return [...new Set((text.match(/#[^\s#@.,!?。、]+/g) || []).map(x => x.slice(1)))];
  }
  function postScore(post, state) {
    const text = String(post.text || '').toLowerCase();
    const matches = state.interests.filter(tag => text.includes(tag.toLowerCase()) || postTags(post).includes(tag.toLowerCase()));
    const age = Math.max(0, (Date.now() - (post.ts || Date.now())) / 3600000);
    const score = matches.length * 8 + Math.max(0, 8 - age / 24) +
      (Number(post.likes) || 0) * 0.35 + (Number(post.reposts) || 0) * 0.6 +
      (Number(post.replies) || 0) * 0.25 + (state.pinnedPosts.includes(String(post.id)) ? 20 : 0);
    return {score, reason:matches.length ? '興味のあるテーマ：' + matches.slice(0,2).join('・') : age < 48 ? '新しい投稿' : 'おすすめ投稿'};
  }
  function patchFeed() {
    const a = api();
    if (!a || a.__kuroExperienceFeed || typeof a.feed !== 'function') return;
    feedBase = a.feed.bind(a);
    a.feed = async options => {
      const opts = options || {};
      const result = await feedBase(opts);
      const state = readStore();
      let items = Array.isArray(result.items) ? result.items.slice() : [];
      items = items.filter(p => !state.hiddenPosts.includes(String(p.id)) &&
        !state.mutedUsers.includes(String(p.uid)) &&
        !postTags(p).some(tag => state.mutedTags.includes(tag)));
      if (opts.tab === 'popular') {
        items.sort((x,y) => ((y.likes||0)*2+(y.reposts||0)*3+(y.replies||0)) - ((x.likes||0)*2+(x.reposts||0)*3+(x.replies||0)));
      } else if (!opts.tab || opts.tab === 'recommended') {
        items = items.map(post => ({post, ...postScore(post,state)})).sort((x,y) => y.score-x.score).map(item => {
          reasons.set(String(item.post.id), item.reason);
          return item.post;
        });
      }
      return {...result, items};
    };
    a.__kuroExperienceFeed = true;
  }
  function recommendationSettings() {
    const state = readStore();
    const options = ['ゲーム開発','ゲーム','イラスト','デザイン','プログラミング','日常','音楽','学習','動画'];
    const selected = new Set(state.interests);
    modal('おすすめフィード設定', (box, close) => {
      box.appendChild(el('p','kuro-exp-note','興味のあるテーマを上位表示し、ミュートしたタグやユーザーをおすすめから除外します。'));
      const chips = el('div','kuro-exp-chips');
      options.forEach(value => {
        const chip = el('button','kuro-exp-chip' + (selected.has(value) ? ' on' : ''),value);
        chip.type = 'button';
        chip.onclick = () => {
          if (selected.has(value)) { selected.delete(value); chip.classList.remove('on'); }
          else { selected.add(value); chip.classList.add('on'); }
        };
        chips.appendChild(chip);
      });
      box.append(el('h3','kuro-exp-subhead','興味のあるテーマ'),chips);
      const tags = field(box,'ミュートするタグ（カンマ区切り）',state.mutedTags.join(', '),{placeholder:'例：ネタバレ, 宣伝'});
      const users = field(box,'ミュートするユーザーID（カンマ区切り）',state.mutedUsers.join(', '));
      btn(box,'設定を保存',() => {
        mutate(s => {
          s.interests = Array.from(selected);
          s.mutedTags = tags.value.split(',').map(x => x.trim().replace(/^#/,'').toLowerCase()).filter(Boolean);
          s.mutedUsers = users.value.split(',').map(x => x.trim()).filter(Boolean);
        });
        close();
        if (window.Kuro && window.Kuro.refresh) window.Kuro.refresh();
        toast('おすすめ設定を保存しました');
      },'btn');
    },true);
  }
  function addFeedTools() {
    const head = $('.feedhead'), tabs = $('#feedtabs');
    if (!head || $('#kuro-exp-feed-tools')) return;
    const tools = el('div','kuro-exp-feed-tools');
    btn(tools,'おすすめを調整',recommendationSettings,'btn ghost');
    btn(tools,'シリーズ投稿',openSeriesComposer,'btn ghost');
    if (tabs) tabs.after(tools); else head.appendChild(tools);
  }
  function observeImpression(card, postId) {
    if (seen.has(postId)) return;
    if (!impressionObserver && 'IntersectionObserver' in window) {
      impressionObserver = new IntersectionObserver(entries => entries.forEach(entry => {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.45) return;
        const key = entry.target.dataset.postId;
        if (!key || seen.has(key)) return;
        seen.add(key);
        mutate(s => { s.impressions[key] = (s.impressions[key] || 0) + 1; });
        impressionObserver.unobserve(entry.target);
      }), {threshold:[0.45]});
    }
    if (impressionObserver) impressionObserver.observe(card);
    else {
      seen.add(postId);
      mutate(s => { s.impressions[postId] = (s.impressions[postId] || 0) + 1; });
    }
  }
  function decoratePost(card) {
    if (!card || card.dataset.kuroExpDone) return;
    const postId = String(card.dataset.postId || '');
    if (!postId) return;
    card.dataset.kuroExpDone = '1';
    const state = readStore(), body = $('.body',card), meta = state.postMeta[postId] || {};
    const reason = reasons.get(postId);
    if (body && reason) body.after(el('div','kuro-exp-reason',reason));
    if (body && meta.series) body.after(el('div','kuro-exp-series-label','シリーズ：'+meta.series+' ・ '+meta.part+'話'));
    if (body && meta.alt) {
      $$('.pimg,.kuro-gallery img',card).forEach((img,index) => {
        if (!img.alt || img.alt === '添付画像') img.alt = meta.alt + (index ? ' '+(index+1) : '');
      });
    }
    const actions = $('.actions',card);
    if (actions) {
      btn(actions,'興味なし',() => {
        mutate(s => { if (!s.hiddenPosts.includes(postId)) s.hiddenPosts.push(postId); });
        card.remove();
        toast('この投稿をおすすめから外しました');
      },'kuro-exp-inline');
      if (String(card.dataset.postUid || '') === String((me() || {}).id || '')) {
        const pinned = state.pinnedPosts.includes(postId);
        const pinButton = btn(actions,pinned?'固定解除':'プロフィールに固定',() => {
          mutate(s => {
            s.pinnedPosts = s.pinnedPosts.filter(x => x !== postId);
            if (!pinned) s.pinnedPosts.unshift(postId);
            s.pinnedPosts = s.pinnedPosts.slice(0,3);
          });
          pinButton.textContent = pinned ? 'プロフィールに固定' : '固定解除';
          toast(pinned?'固定を解除しました':'プロフィールに固定しました');
        },'kuro-exp-inline');
      }
    }
    observeImpression(card,postId);
  }
  function scanFeedPosts(root) {
    if (!root) return;
    const cards = [];
    if (root.matches && root.matches('.post[data-post-id]')) cards.push(root);
    if (root.querySelectorAll) root.querySelectorAll('.post[data-post-id]').forEach(card => cards.push(card));
    cards.forEach(decoratePost);
  }
  function watchFeed() {
    const target = $('#posts');
    if (!target || feedObserver) return;
    feedObserver = new MutationObserver(records => {
      records.forEach(record => record.addedNodes.forEach(added => {
        if (added.nodeType === 1) scanFeedPosts(added);
      }));
    });
    feedObserver.observe(target,{childList:true,subtree:true});
    scanFeedPosts(target);
  }
  function openSeriesComposer() {
    const a = api();
    if (!a) return;
    modal('シリーズ投稿',(box,close) => {
      box.appendChild(el('p','kuro-exp-note','本文を「---」で区切ると複数話の投稿を作成します。最大10話。'));
      const title = field(box,'シリーズ名','',{max:60});
      const text = field(box,'各話の本文','',{multiline:true,rows:10,max:6000,placeholder:'第1話\n---\n第2話'});
      btn(box,'シリーズを投稿',async() => {
        const parts = text.value.split(/^\s*---\s*$/m).map(x => x.trim()).filter(Boolean);
        if (!title.value.trim() || !parts.length) return toast('シリーズ名と本文を入力してください');
        if (parts.length > 10) return toast('一度に作成できるのは10話までです');
        close();
        const ids = [];
        try {
          for (let i=0;i<parts.length;i++) {
            const value = title.value.trim()+'（'+(i+1)+'/'+parts.length+'）\n'+parts[i];
            await a.createPost({text:value,img:''});
            const recent = await a.feed({author:(me() || {}).id});
            const found = (recent.items || []).find(p => p.text === value);
            if (found) ids.push(String(found.id));
          }
          mutate(s => ids.forEach((postId,index) => {
            s.postMeta[postId] = {...(s.postMeta[postId] || {}),series:title.value.trim(),part:index+1,total:parts.length};
          }));
          if (window.Kuro && window.Kuro.refresh) window.Kuro.refresh();
          toast(parts.length+'話のシリーズを投稿しました（ローカルのみ）');
        } catch (error) { toast(error.message || '投稿できませんでした'); }
      },'btn');
    },true);
  }

  async function renderAnalytics() {
    const box = $('#kuro-exp-analytics-content'), a = api(), user = me();
    if (!box || !a || !user) return;
    box.replaceChildren(el('p','kuro-exp-note','表示記録はこのブラウザで投稿カードが表示された回数です。サーバー集計ではありません。'));
    try {
      const results = await Promise.all([a.feed({author:user.id}),a.user(user.handle)]);
      const posts = results[0].items || [], profile = results[1], state = readStore();
      const likes = posts.reduce((n,p) => n+(Number(p.likes)||0),0);
      const replies = posts.reduce((n,p) => n+(Number(p.replies)||0),0);
      const views = posts.reduce((n,p) => n+(state.impressions[String(p.id)]||0),0);
      const grid = el('div','kuro-exp-stats');
      [['投稿数',profile.posts == null ? posts.length : profile.posts],['フォロワー',profile.followers||0],
       ['いいね',likes],['返信',replies],['表示記録',views],['保存投稿',posts.filter(p=>p.saved).length]
      ].forEach(([label,value]) => {
        const card = el('div','kuro-exp-stat');
        card.append(el('small','',label),el('b','',value));
        grid.appendChild(card);
      });
      box.appendChild(grid);
      box.appendChild(el('h2','kuro-exp-subhead','過去7日間の投稿'));
      const today = new Date(), days = [];
      for (let i=6;i>=0;i--) {
        const d = new Date(today);
        d.setDate(today.getDate()-i);
        d.setHours(0,0,0,0);
        const end = d.getTime()+86400000;
        days.push({label:(d.getMonth()+1)+'/'+d.getDate(),count:posts.filter(p=>(p.ts||0)>=d.getTime()&&(p.ts||0)<end).length});
      }
      const chart = el('div','kuro-exp-chart'), max = Math.max(1,...days.map(x=>x.count));
      days.forEach(day => {
        const col = el('div','kuro-exp-chart-col'), bar = el('div','kuro-exp-chart-bar');
        bar.style.height = Math.max(4,day.count/max*100)+'px';
        bar.title = day.count+'件';
        col.append(bar,el('small','',day.label),el('b','',day.count));
        chart.appendChild(col);
      });
      box.appendChild(chart);
      box.appendChild(el('h2','kuro-exp-subhead','反応の多い投稿'));
      const top = posts.slice().sort((x,y) => ((y.likes||0)+(y.replies||0)*2)-((x.likes||0)+(x.replies||0)*2)).slice(0,5);
      if (!top.length) box.appendChild(el('div','kuro-exp-empty','投稿すると分析が表示されます。'));
      top.forEach(post => {
        const row = el('article','kuro-exp-top-post');
        row.append(el('b','',String(post.text||'').slice(0,100)),
          el('small','',(post.likes||0)+' いいね ・ '+(post.replies||0)+' 返信 ・ '+(state.impressions[String(post.id)]||0)+' 表示記録'));
        box.appendChild(row);
      });
      btn(box,'更新',renderAnalytics,'btn ghost');
    } catch (_) { box.appendChild(el('div','kuro-exp-empty','分析を読み込めませんでした。')); }
  }

  function renderEvents() {
    const box = $('#kuro-exp-events-content');
    if (!box) return;
    box.replaceChildren();
    const toolbar = el('div','kuro-exp-toolbar');
    [['all','すべて'],['開発','開発'],['デザイン','デザイン'],['交流','交流'],['ゲーム','ゲーム']].forEach(([value,label]) => {
      const b = el('button','kuro-exp-filter'+(eventFilter===value?' on':''),label);
      b.type = 'button';
      b.onclick = () => { eventFilter = value; renderEvents(); };
      toolbar.appendChild(b);
    });
    btn(toolbar,'＋ イベント作成',openEventComposer,'btn');
    box.appendChild(toolbar);
    const currentUser = String((me() || {}).id || 'guest');
    const events = readStore().events.filter(x => eventFilter==='all' || x.category===eventFilter).sort((a,b)=>a.startsAt-b.startsAt);
    if (!events.length) box.appendChild(el('div','kuro-exp-empty','イベントがありません。'));
    events.forEach(event => {
      const card = el('article','kuro-exp-event-card'), date = new Date(event.startsAt);
      const dateBox = el('div','kuro-exp-date');
      dateBox.append(el('b','',date.getDate()),el('small','',date.toLocaleDateString('ja-JP',{month:'short'})));
      const main = el('div','kuro-exp-event-main'), top = el('div','kuro-exp-event-top');
      top.append(el('span','kuro-exp-category',event.category),
        el('small','',date.toLocaleString('ja-JP',{weekday:'short',hour:'2-digit',minute:'2-digit'})));
      main.append(top,el('h3','',event.title),el('p','',event.description),el('small','kuro-exp-host','主催：'+event.host));
      const foot = el('div','kuro-exp-event-foot'), joined = (event.attendees||[]).includes(currentUser);
      foot.appendChild(el('small','',event.attendees.length+'/'+event.capacity+' 人参加'));
      if (joined) btn(foot,'参加を取り消す',() => {
        mutate(s => { const target=s.events.find(x=>x.id===event.id); target.attendees=target.attendees.filter(x=>x!==currentUser); });
        renderEvents();
      },'btn ghost');
      else btn(foot,'参加する',() => {
        mutate(s => { const target=s.events.find(x=>x.id===event.id); if(target.attendees.length<target.capacity&&!target.attendees.includes(currentUser))target.attendees.push(currentUser); });
        renderEvents();
      },'btn');
      if (event.ownerId===currentUser) btn(foot,'削除',() => {
        mutate(s => { s.events=s.events.filter(x=>x.id!==event.id); });
        renderEvents();
      },'kuro-exp-danger');
      main.appendChild(foot);
      card.append(dateBox,main);
      box.appendChild(card);
    });
  }
  function openEventComposer() {
    modal('イベント作成',(box,close) => {
      const title=field(box,'イベント名','',{max:80});
      const description=field(box,'説明','',{multiline:true,rows:4,max:500});
      const category=el('select','kuro-exp-select');
      ['開発','デザイン','交流','ゲーム','学習','その他'].forEach(x => { const o=el('option','',x);o.value=x;category.appendChild(o); });
      const wrap=el('label','kuro-exp-field');
      wrap.append(el('span','','カテゴリ'),category);
      box.appendChild(wrap);
      const when=field(box,'開催日時','',{type:'datetime-local'});
      const capacity=field(box,'定員','20',{type:'number',min:2});
      btn(box,'イベントを作成',() => {
        const startsAt=new Date(when.value).getTime(),limit=Math.max(2,Math.min(500,Number(capacity.value)||20));
        if(!title.value.trim()||!description.value.trim())return toast('イベント名と説明を入力してください');
        if(!Number.isFinite(startsAt)||startsAt<Date.now()+60000)return toast('開催日時は1分後以降にしてください');
        mutate(s => s.events.push({id:uid(),title:title.value.trim(),description:description.value.trim(),category:category.value,
          startsAt,capacity:limit,host:(me()||{}).name||'自分',ownerId:String((me()||{}).id||'guest'),attendees:[]}));
        close();renderEvents();toast('イベントを作成しました（ローカルのみ）');
      },'btn');
    });
  }

  function renderGames() {
    const box=$('#kuro-exp-games-content');
    if(!box)return;
    box.replaceChildren(el('p','kuro-exp-note','KURO Gamesとの実通信は行いません。ゲーム一覧・プレイ記録・レビューを試せる画面です。'));
    const state=readStore(),library=new Set(state.gameLibrary),filters=el('div','kuro-exp-game-filters');
    ['すべて','カードゲーム','パズル','アクション'].forEach((name,index) => {
      const b=el('button','kuro-exp-filter'+(index===0?' on':''),name);
      b.type='button';
      b.onclick=() => {
        $$('.kuro-exp-game-filters button').forEach(x=>x.classList.toggle('on',x===b));
        $$('.kuro-exp-game-card').forEach(card=>{card.hidden=name!=='すべて'&&card.dataset.kind!==name;});
      };
      filters.appendChild(b);
    });
    box.appendChild(filters);
    const grid=el('div','kuro-exp-games-grid');
    games.forEach(game => {
      const card=el('article','kuro-exp-game-card');
      card.dataset.kind=game.kind;
      const art=el('div','kuro-exp-game-art',game.icon),main=el('div','kuro-exp-game-main'),head=el('div','kuro-exp-game-title');
      head.append(el('h3','',game.name),el('span','kuro-exp-category',game.status));
      main.append(head,el('small','',game.kind),el('p','',game.desc));
      const tags=el('div','kuro-exp-game-tags');
      game.tags.forEach(tag=>tags.appendChild(el('span','','#'+tag)));
      main.appendChild(tags);
      const actions=el('div','kuro-exp-game-actions');
      btn(actions,library.has(game.id)?'登録済み':'ライブラリに追加',() => {
        mutate(s=>{if(!s.gameLibrary.includes(game.id))s.gameLibrary.push(game.id);});
        toast('ライブラリを更新しました');renderGames();
      },'btn ghost');
      btn(actions,'プレイ記録',() => {
        mutate(s=>s.gameActivity.unshift({id:uid(),gameId:game.id,ts:Date.now()}));
        renderGames();toast('デモ記録を追加しました');
      },'btn');
      btn(actions,'レビュー',()=>openGameReview(game),'kuro-exp-text-action');
      main.appendChild(actions);card.append(art,main);grid.appendChild(card);
    });
    box.appendChild(grid);
    const columns=el('div','kuro-exp-two-col'),history=el('section','kuro-exp-panel'),dev=el('section','kuro-exp-panel');
    history.appendChild(el('h2','','最近のプレイ記録'));
    const recent=state.gameActivity.slice(0,6);
    if(!recent.length)history.appendChild(el('p','kuro-exp-empty','記録はまだありません。'));
    recent.forEach(item=>{
      const game=games.find(x=>x.id===item.gameId);
      history.appendChild(el('div','kuro-exp-history-row',(game?game.name:item.gameId)+' ・ '+new Date(item.ts).toLocaleString('ja-JP')));
    });
    dev.appendChild(el('h2','','開発ノート・ロードマップ'));
    btn(dev,'＋ ノートを追加',openDeveloperLog,'btn ghost');
    if(!state.developerLogs.length)dev.appendChild(el('p','kuro-exp-empty','ノートはまだありません。'));
    state.developerLogs.slice(0,5).forEach(item=>{
      const row=el('div','kuro-exp-devlog');
      row.append(el('b','',item.title),el('p','',item.body),el('small','',new Date(item.ts).toLocaleDateString('ja-JP')));
      dev.appendChild(row);
    });
    columns.append(history,dev);box.appendChild(columns);
  }
  function openGameReview(game) {
    const old=readStore().gameReviews[game.id]||{};
    modal(game.name+' のレビュー',(box,close)=>{
      const rating=el('select','kuro-exp-select');
      [5,4,3,2,1].forEach(n=>{const o=el('option','',n+' / 5');o.value=String(n);rating.appendChild(o);});
      if(old.rating)rating.value=String(old.rating);
      const wrap=el('label','kuro-exp-field');wrap.append(el('span','','評価'),rating);box.appendChild(wrap);
      const note=field(box,'感想',old.text||'',{multiline:true,rows:4,max:500});
      btn(box,'保存',()=>{mutate(s=>{s.gameReviews[game.id]={rating:Number(rating.value),text:note.value.trim(),updatedAt:Date.now()};});close();toast('レビューを保存しました（ローカルのみ）');});
    });
  }
  function openDeveloperLog() {
    modal('開発ノートを追加',(box,close)=>{
      const title=field(box,'タイトル','',{max:80});
      const text=field(box,'内容','',{multiline:true,rows:5,max:1200});
      btn(box,'追加',()=>{
        if(!title.value.trim()||!text.value.trim())return toast('タイトルと内容を入力してください');
        mutate(s=>s.developerLogs.unshift({id:uid(),title:title.value.trim(),body:text.value.trim(),ts:Date.now()}));
        close();renderGames();toast('開発ノートを追加しました（ローカルのみ）');
      },'btn');
    });
  }

  function activeConversationId() {
    const selected=$('.conv.sel');
    return selected&&selected.dataset.conversationId||'';
  }
  async function groupSettings() {
    const a=api(),conversationId=activeConversationId();
    if(!a||!conversationId)return toast('先にトークを選択してください');
    try {
      const convs=await a.convs(),conv=convs.find(x=>String(x.id)===String(conversationId));
      if(!conv||conv.kind!=='group')return toast('グループチャットを開いてください');
      const old=readStore().groupSettings[conversationId]||{};
      modal('グループ情報',(box,close)=>{
        const name=field(box,'グループ名',old.name||conv.name,{max:40});
        const description=field(box,'説明',old.description||'',{max:160});
        box.appendChild(el('h3','kuro-exp-subhead','メンバー'));
        (conv.memberNames||[]).forEach(member=>box.appendChild(el('div','kuro-exp-history-row','● '+member)));
        box.appendChild(el('p','kuro-exp-note','権限や招待の表示は試作です。実際のアクセス制御には反映されません。'));
        btn(box,'保存',()=>{
          mutate(s=>{s.groupSettings[conversationId]={name:name.value.trim()||conv.name,description:description.value.trim()};});
          if($('#chname'))$('#chname').textContent=name.value.trim()||conv.name;
          close();toast('グループ情報を保存しました（ローカルのみ）');
        });
      });
    } catch (_) { toast('グループ情報を読み込めませんでした'); }
  }
  function renderChatPins(conversationId, pins) {
    const body=$('#chatbody');
    if(!body)return;
    let bar=$('#kuro-exp-chat-pins');
    if(!bar){bar=el('div','kuro-exp-chat-pins');bar.id='kuro-exp-chat-pins';body.before(bar);}
    const visible=pins.slice(-3);
    const signature=visible.map(pin=>String(pin.id)+':'+String(pin.text||'').slice(0,90)).join('|');
    if(bar.dataset.pinSignature===signature)return;
    bar.dataset.pinSignature=signature;
    bar.replaceChildren(...visible.map(pin=>el('div','kuro-exp-chat-pin','📌 '+String(pin.text||'').slice(0,90))));
  }
  function decorateChat(root=$('#chatbody'), refreshPins=false) {
    const conversationId=activeConversationId();
    if(!conversationId||!root)return;
    const state=readStore(),pins=state.chatPins[conversationId]||[];
    if(refreshPins)renderChatPins(conversationId,pins);
    const rows=[];
    if(root.matches&&root.matches('.msg[data-message-id]'))rows.push(root);
    if(root.querySelectorAll)root.querySelectorAll('.msg[data-message-id]').forEach(row=>rows.push(row));
    rows.forEach(row=>{
      if(row.dataset.kuroExpChatReady)return;
      const messageId=String(row.dataset.messageId),bubble=$('.bubble',row);
      if(!bubble)return;
      row.dataset.kuroExpChatReady='1';
      const tools=el('div','kuro-exp-message-tools');
      const pinned=pins.some(x=>String(x.id)===messageId);
      const refreshRow = () => {
        row.dataset.kuroExpChatReady = '';
        $$('.kuro-exp-message-tools,.kuro-exp-reaction-summary',row).forEach(node=>node.remove());
        decorateChat(row,true);
      };
      btn(tools,pinned?'固定解除':'固定',()=>{
        mutate(s=>{
          const list=s.chatPins[conversationId]||[];
          s.chatPins[conversationId]=list.filter(x=>String(x.id)!==messageId);
          if(!pinned)s.chatPins[conversationId].push({id:messageId,text:($('.bubble',row)||{}).textContent||''});
        });
        refreshRow();toast(pinned?'固定を解除しました':'メッセージを固定しました');
      },'kuro-exp-chat-tool');
      ['👍','❤️','⭐'].forEach(emoji=>{
        const key=conversationId+':'+messageId,active=(state.chatReactions[key]||[]).includes(emoji);
        btn(tools,(active?'✓ ':'')+emoji,()=>{
          mutate(s=>{
            const old=s.chatReactions[key]||[];
            s.chatReactions[key]=old.includes(emoji)?old.filter(x=>x!==emoji):[...old,emoji];
          });
          refreshRow();
        },'kuro-exp-chat-tool');
      });
      bubble.appendChild(tools);
      const reactions=state.chatReactions[conversationId+':'+messageId]||[];
      if(reactions.length)bubble.appendChild(el('small','kuro-exp-reaction-summary',reactions.join(' ')));
    });
  }
  function addChatTools() {
    const head=$('.chathead');
    if(head&&!$('#kuro-exp-group-settings')){
      const b=el('button','chat-head-action','グループ情報');
      b.id='kuro-exp-group-settings';b.type='button';b.onclick=groupSettings;head.appendChild(b);
    }
    const body=$('#chatbody');
    if(body&&!chatObserver){
      chatObserver=new MutationObserver(records=>{
        records.forEach(record=>record.addedNodes.forEach(added=>{
          if(added.nodeType===1)decorateChat(added,false);
        }));
      });
      chatObserver.observe(body,{childList:true,subtree:true});
    }
    if(body)decorateChat(body,true);
  }

  function injectStyles() {
    if($('#kuro-exp-style'))return;
    const style=el('style');style.id='kuro-exp-style';
    style.textContent=[
      '.kuro-exp-overlay{position:fixed;inset:0;z-index:190;background:#14142b99;display:flex;align-items:center;justify-content:center;padding:14px}',
      '.kuro-exp-modal{width:min(560px,96vw);max-height:92vh;overflow:auto;background:#fff;color:#14142b;border-radius:18px;padding:20px;display:flex;flex-direction:column;gap:12px;box-shadow:0 18px 60px #14142b33}.kuro-exp-modal.wide{width:min(820px,96vw)}',
      '.kuro-exp-modal-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.kuro-exp-modal-head h2{margin:0;font-size:19px}.kuro-exp-close{border:1px solid #e6e6ef;border-radius:16px;padding:7px 12px;font-size:12px}',
      '.kuro-exp-field{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:700}.kuro-exp-field input,.kuro-exp-field textarea,.kuro-exp-modal select{width:100%;min-height:40px;border:1px solid #e6e6ef;border-radius:10px;padding:9px 11px;font:inherit;font-weight:400;background:#fff;color:#14142b}.kuro-exp-field textarea{min-height:100px;resize:vertical;line-height:1.65}',
      '.kuro-exp-note{font-size:12px;line-height:1.7;color:#6b6b80;margin:0}.kuro-exp-subhead{font-size:14px;font-weight:900;margin:12px 0 2px}.kuro-exp-nav-icon{width:20px;text-align:center;font-size:15px}',
      '.kuro-exp-page{max-width:850px}.kuro-exp-page-head{display:flex;flex-direction:column;gap:8px;padding:16px 20px}.kuro-exp-page-head h1{padding:0}.kuro-exp-page .feedscroll{padding-bottom:30px}',
      '.kuro-exp-feed-tools{display:flex;gap:8px;flex-wrap:wrap;padding:8px 16px}.kuro-exp-feed-tools .btn{height:34px;padding:0 12px;font-size:12px}.kuro-exp-chips{display:flex;gap:7px;flex-wrap:wrap}.kuro-exp-chip,.kuro-exp-filter{border:1px solid #e6e6ef;border-radius:18px;background:#fff;padding:8px 12px;font-size:12px}.kuro-exp-chip.on,.kuro-exp-filter.on{background:#eeeeFB;border-color:#4f46e5;color:#4f46e5;font-weight:800}',
      '.kuro-exp-reason,.kuro-exp-series-label{display:block;margin-top:6px;font-size:11px;color:#6b6b80}.kuro-exp-series-label{color:#4f46e5;font-weight:700}.kuro-exp-inline{font-size:11px!important;border:1px solid #e6e6ef!important;border-radius:12px;padding:5px 8px!important;color:#6b6b80!important;margin-left:3px}',
      '.kuro-exp-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;padding:15px}.kuro-exp-stat{border:1px solid #e6e6ef;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:7px;background:#fff}.kuro-exp-stat small,.kuro-exp-top-post small{font-size:11px;color:#6b6b80}.kuro-exp-stat b{font-size:24px}',
      '.kuro-exp-chart{display:flex;align-items:flex-end;justify-content:space-around;gap:8px;margin:0 16px;padding:16px 10px;border:1px solid #e6e6ef;border-radius:14px;min-height:145px}.kuro-exp-chart-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:5px;font-size:10px;color:#6b6b80}.kuro-exp-chart-bar{width:min(34px,80%);min-height:4px;background:#4f46e5;border-radius:7px 7px 2px 2px}',
      '.kuro-exp-top-post,.kuro-exp-history-row,.kuro-exp-devlog{padding:12px 15px;border-bottom:1px solid #e6e6ef;display:flex;flex-direction:column;gap:5px;font-size:13px}.kuro-exp-top-post b{font-size:13px;line-height:1.6}.kuro-exp-empty{padding:28px 16px;text-align:center;color:#6b6b80;font-size:13px;line-height:1.7}',
      '.kuro-exp-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px}.kuro-exp-event-card{display:flex;gap:14px;background:#fff;border:1px solid #e6e6ef;border-radius:16px;margin:12px 16px;padding:14px}.kuro-exp-date{width:58px;height:66px;flex:none;border-radius:12px;background:#eeeeFB;color:#4f46e5;display:flex;flex-direction:column;align-items:center;justify-content:center}.kuro-exp-date b{font-size:23px}.kuro-exp-date small{font-size:11px}.kuro-exp-event-main{flex:1;min-width:0}.kuro-exp-event-top,.kuro-exp-event-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.kuro-exp-category{font-size:10px;color:#4f46e5;background:#eeeeFB;border-radius:12px;padding:4px 8px;font-weight:800}.kuro-exp-event-main h3{font-size:15px;margin:8px 0 5px}.kuro-exp-event-main p{font-size:12px;line-height:1.7;margin:0 0 8px;color:#55556c}.kuro-exp-host,.kuro-exp-event-foot small{font-size:10px;color:#6b6b80}.kuro-exp-event-foot{margin-top:12px}.kuro-exp-event-foot .btn{height:34px;padding:0 12px;font-size:11px}.kuro-exp-danger{font-size:11px;color:#c33;border:1px solid #e6e6ef;border-radius:18px;padding:7px 10px}',
      '.kuro-exp-game-filters{display:flex;gap:7px;overflow-x:auto;padding:12px 16px}.kuro-exp-games-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:0 16px 16px}.kuro-exp-game-card{border:1px solid #e6e6ef;border-radius:16px;overflow:hidden;background:#fff}.kuro-exp-game-card[hidden]{display:none}.kuro-exp-game-art{height:94px;background:linear-gradient(135deg,#eeeeFB,#d9dcfa);display:flex;align-items:center;justify-content:center;font-size:44px}.kuro-exp-game-main{padding:13px}.kuro-exp-game-title{display:flex;align-items:center;justify-content:space-between;gap:6px}.kuro-exp-game-title h3{margin:0;font-size:15px}.kuro-exp-game-main>small,.kuro-exp-game-tags span{font-size:10px;color:#6b6b80}.kuro-exp-game-main p{font-size:12px;line-height:1.6;min-height:38px}.kuro-exp-game-tags{display:flex;gap:5px;flex-wrap:wrap}.kuro-exp-game-actions{display:flex;gap:5px;flex-wrap:wrap;margin-top:10px}.kuro-exp-game-actions .btn{height:32px;padding:0 9px;font-size:10px}.kuro-exp-text-action{font-size:11px;color:#4f46e5;padding:6px}.kuro-exp-two-col{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:0 16px}.kuro-exp-panel{border:1px solid #e6e6ef;border-radius:14px;background:#fff;overflow:hidden}.kuro-exp-panel h2{font-size:14px;margin:0;padding:13px}.kuro-exp-devlog p{font-size:12px;line-height:1.7;white-space:pre-wrap;margin:0}',
      '.kuro-exp-chat-pins{display:flex;flex-direction:column;gap:5px;padding:6px 16px;background:#f7f7fc;border-bottom:1px solid #e6e6ef}.kuro-exp-chat-pins:empty{display:none}.kuro-exp-chat-pin{font-size:11px;color:#55556c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.kuro-exp-message-tools{display:flex;gap:5px;flex-wrap:wrap;margin-top:7px}.kuro-exp-chat-tool{border:1px solid #e6e6ef;border-radius:12px;background:#fff;padding:4px 7px;font-size:10px;color:#55556c}.kuro-exp-reaction-summary{display:block;margin-top:4px;font-size:11px}',
      '@media(max-width:760px){.nav{overflow-x:auto;justify-content:flex-start}.navitem{flex:0 0 52px;min-width:52px}.kuro-exp-stats{grid-template-columns:repeat(2,minmax(0,1fr));padding:12px}.kuro-exp-games-grid,.kuro-exp-two-col{grid-template-columns:1fr}.kuro-exp-event-card{margin:10px 8px;padding:10px}.kuro-exp-feed-tools{padding:8px 12px}.kuro-exp-modal{max-height:94vh;padding:15px}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function install() {
    if (installed || !app()) return;
    installed = true;
    injectStyles();
    addPages();
    addFeedTools();
    patchFeed();
    watchFeed();
    addChatTools();
    const home=$('#view-home');
    if (home && !window.__kuroExpHomeWatch) {
      window.__kuroExpHomeWatch=true;
      new MutationObserver(() => { addFeedTools(); watchFeed(); }).observe(home,{childList:true,subtree:true});
    }
    // Chat messages are enhanced by the focused #chatbody observer above.
    // Avoid watching the entire chat view: pin-bar updates used to retrigger
    // addChatTools() and rebuild the same nodes repeatedly.
  }
  document.addEventListener('kuro-sns-ready',()=>{installed=false;install();});
  document.addEventListener('kuro-sns-api-ready',install);
  window.addEventListener('focus',()=>{if(installed&&activePage==='events')renderEvents();});
  install();
})();
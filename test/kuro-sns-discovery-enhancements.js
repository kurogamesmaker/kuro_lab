/* KURO SNS discovery/search/notification enhancements.
   Local-only browser prototype. No network calls and no production data changes. */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, value) => { const n=document.createElement(tag); if(cls)n.className=cls; if(value!==undefined)n.textContent=String(value); return n; };
  const api = () => window.Kuro && window.Kuro.api;
  const userKey = () => String(window.Kuro?.me?.id || 'guest');
  const scoped = key => key + ':' + userKey();
  const read = (key, fallback) => { try { const v=JSON.parse(localStorage.getItem(key)||'null'); return v===null?fallback:v; } catch (_) { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {} };
  const PREF='kuro-sns-notification-prefs-v1', READ='kuro-sns-notification-read-v1', HISTORY='kuro-sns-search-history-v1';
  const filters=[['all','すべて'],['unread','未読'],['follow','フォロー'],['reactions','リアクション'],['replies','返信'],['mentions','メンション'],['other','その他']];
  let currentFilter='all', searchType='all', searchDialog=null, trendDialog=null, searchRun=0;

  function category(n) {
    const k=String(n.kind||n.type||n.event||'').toLowerCase(), t=String(n.text||'');
    if(k.includes('follow')||/フォロー/.test(t))return 'follow';
    if(k.includes('reply')||k.includes('comment')||/返信|コメント/.test(t))return 'replies';
    if(k.includes('mention')||/メンション|名前を呼び/.test(t))return 'mentions';
    if(/like|reaction|favorite|repost/.test(k)||/いいね|リアクション|リポスト/.test(t))return 'reactions';
    return 'other';
  }
  const prefs=()=>read(scoped(PREF),{});
  const readIds=()=>new Set((Array.isArray(read(scoped(READ),[]))?read(scoped(READ),[]):[]).map(String));
  const isRead=(n,ids)=>!!n.read||ids.has(String(n.id));
  function updateBadge(items) {
    const ids=readIds(), p=prefs();
    const count=(items||[]).filter(n=>!isRead(n,ids)&&!p[category(n)]).length;
    const badge=$('#navnotif');
    if(badge){badge.textContent=count>99?'99+':String(count);badge.style.display=count?'':'none';}
  }
  function notificationToolbar() {
    const list=$('#nlist'); if(!list)return;
    let toolbar=$('#kuro-notif-toolbar');
    if(!toolbar){toolbar=el('div','kuro-notif-toolbar');toolbar.id='kuro-notif-toolbar';list.before(toolbar);}
    toolbar.replaceChildren();
    const row=el('div','kuro-notif-filter-row');
    filters.forEach(([value,label])=>{
      const b=el('button','kuro-notif-filter'+(currentFilter===value?' active':''),label);
      b.type='button';b.setAttribute('aria-pressed',String(currentFilter===value));
      b.onclick=()=>{currentFilter=value;notificationToolbar();renderNotifications();};
      row.appendChild(b);
    });
    const settings=el('button','kuro-notif-settings-button','通知設定');settings.type='button';settings.onclick=openNotificationSettings;
    toolbar.append(row,settings);
  }
  async function renderNotifications() {
    const box=$('#nlist'), a=api(); if(!box||!a)return;
    try {
      const items=await a.notifs(), ids=readIds(), p=prefs();
      updateBadge(items);notificationToolbar();box.replaceChildren();
      const visible=items.filter(n=>{
        const c=category(n), unread=!isRead(n,ids);
        if(p[c])return false;
        if(currentFilter==='unread')return unread;
        return currentFilter==='all'||currentFilter===c;
      });
      if(!visible.length){box.appendChild(el('div','kuro-notif-empty',currentFilter==='unread'?'未読の通知はありません':'この種類の通知はありません'));return;}
      visible.forEach(n=>{
        const c=category(n), done=isRead(n,ids);
        const card=el('article','notif kuro-notif-card'+(done?'':' unread'));
        card.dataset.id=String(n.id);
        const glyph=({follow:'＋',reactions:'♥',replies:'↩',mentions:'@',other:'●'})[c];
        const icon=el('div','kuro-notif-icon',glyph);
        const body=el('div','kuro-notif-body');
        body.append(el('div','kuro-notif-message',n.text||'新しい通知があります'));
        const ts=Number(n.ts)||Date.now();
        body.append(el('small','kuro-notif-meta',new Date(ts).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+' ・ '+c));
        const mark=el('button','kuro-notif-mark',done?'既読':'未読にする');mark.type='button';mark.disabled=done;
        mark.onclick=e=>{
          e.stopPropagation();const next=readIds();next.add(String(n.id));write(scoped(READ),[...next]);
          card.classList.remove('unread');mark.textContent='既読';mark.disabled=true;updateBadge(items);
          if(currentFilter==='unread')card.remove();
          if(!box.children.length)box.appendChild(el('div','kuro-notif-empty','未読の通知はありません'));
        };
        card.append(icon,body,mark);
        card.onclick=()=>{
          if(!done){const next=readIds();next.add(String(n.id));write(scoped(READ),[...next]);card.classList.remove('unread');mark.textContent='既読';mark.disabled=true;updateBadge(items);}
          if(n.postId&&typeof window.openThread==='function')window.openThread(n.postId);
          else if(n.handle&&window.Kuro?.openProfile)window.Kuro.openProfile(n.handle);
        };
        box.appendChild(card);
      });
    } catch(_){box.replaceChildren(el('div','kuro-notif-empty','通知を読み込めませんでした'));}
  }
  function openNotificationSettings() {
    const p=prefs(), overlay=el('div','kuro-explore-overlay open'), panel=el('section','kuro-explore-dialog kuro-notif-settings-dialog');
    overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');
    const head=el('div','kuro-explore-head');head.append(el('h2','','通知設定'));
    const close=el('button','kuro-explore-close','閉じる');close.type='button';close.onclick=()=>overlay.remove();head.appendChild(close);
    panel.append(head,el('p','kuro-explore-note','通知カテゴリごとの表示を、このブラウザ内で切り替えます。サーバー側の通知配信設定ではありません。'));
    [['follow','フォロー通知'],['reactions','いいね・リアクション'],['replies','返信・コメント'],['mentions','メンション'],['other','その他のお知らせ']].forEach(([key,label])=>{
      const row=el('label','kuro-notif-setting-row');row.append(el('span','',label));
      const input=el('input');input.type='checkbox';input.checked=!!p[key];input.onchange=()=>p[key]=input.checked;row.appendChild(input);panel.appendChild(row);
    });
    const save=el('button','btn','保存する');save.type='button';save.onclick=()=>{write(scoped(PREF),p);overlay.remove();renderNotifications();};
    panel.appendChild(save);overlay.appendChild(panel);overlay.onclick=e=>{if(e.target===overlay)overlay.remove();};document.body.appendChild(overlay);close.focus();
  }

  function history(){const h=read(scoped(HISTORY),[]);return Array.isArray(h)?h.filter(x=>typeof x==='string').slice(0,8):[];}
  function saveHistory(q){if(q)write(scoped(HISTORY),[q,...history().filter(x=>x!==q)].slice(0,8));}
  function buildSearchDialog(){
    if(searchDialog)return searchDialog;
    const overlay=el('div','kuro-explore-overlay');overlay.id='kuro-sns-search-overlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');
    const panel=el('section','kuro-explore-dialog kuro-search-dialog'),head=el('div','kuro-explore-head');
    head.append(el('h2','','KURO SNS 検索'));
    const close=el('button','kuro-explore-close','閉じる');close.type='button';close.onclick=()=>overlay.classList.remove('open');head.appendChild(close);
    const form=el('form','kuro-search-form'),input=el('input','kuro-search-input');input.type='search';input.maxLength=80;input.placeholder='投稿・ユーザー・タグ・コミュニティを検索';input.setAttribute('aria-label','検索キーワード');
    const submit=el('button','btn','検索');submit.type='submit';form.append(input,submit);
    const tabs=el('div','kuro-search-tabs');
    [['all','すべて'],['posts','投稿'],['users','ユーザー'],['tags','ハッシュタグ'],['communities','コミュニティ']].forEach(([key,label])=>{
      const b=el('button','kuro-search-tab'+(key==='all'?' active':''),label);b.type='button';b.dataset.type=key;
      b.onclick=()=>{searchType=key;tabs.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x.dataset.type===key));runSearch(input.value);};tabs.appendChild(b);
    });
    const results=el('div','kuro-search-results');results.id='kuro-search-results';
    form.onsubmit=e=>{e.preventDefault();runSearch(input.value);};
    input.onkeydown=e=>{if(e.key==='Escape')overlay.classList.remove('open');};
    panel.append(head,form,tabs,el('p','kuro-explore-note','試作データを横断検索します。履歴はこのブラウザに保存されます。'),results);
    overlay.appendChild(panel);overlay.onclick=e=>{if(e.target===overlay)overlay.classList.remove('open');};
    document.body.appendChild(overlay);overlay.input=input;searchDialog=overlay;return overlay;
  }
  function openSearch(q=''){
    const d=buildSearchDialog();d.classList.add('open');d.input.value=q;searchType='all';
    d.querySelectorAll('[data-type]').forEach(b=>b.classList.toggle('active',b.dataset.type==='all'));
    if(q)runSearch(q);else renderSearchWelcome();setTimeout(()=>d.input.focus(),0);
  }
  function section(box,title,items,renderer){
    if(!items.length)return;
    const part=el('section','kuro-search-section');part.append(el('h3','kuro-search-section-title',title+'（'+items.length+'）'));
    items.forEach(item=>part.appendChild(renderer(item)));box.appendChild(part);
  }
  function postCard(p){
    const card=el('article','kuro-search-card'),info=el('small','kuro-search-meta',(p.name||'ユーザー')+'  @'+(p.handle||''));
    card.append(info,el('p','kuro-search-text',p.text|| (p.img?'画像を投稿しました':'')));
    const b=el('button','kuro-search-action','投稿を開く');b.type='button';b.onclick=()=>{
      searchDialog.classList.remove('open');
      if(typeof window.openThread==='function')window.openThread(p.id);
      else {const q=$('#q');if(q){q.value=searchDialog.input.value;q.dispatchEvent(new Event('input',{bubbles:true}));} $('[data-go="home"]')?.click();}
    };card.appendChild(b);return card;
  }
  function userCard(u){
    const card=el('article','kuro-search-card kuro-search-user'),avatar=el('div','avatar c2',String(u.name||'?').slice(0,1));
    avatar.style.cssText='width:42px;height:42px;flex:none;overflow:hidden';
    const info=el('div','kuro-search-user-info');info.append(el('b','',''+(u.name||'ユーザー')),el('small','','@'+(u.handle||'')));
    const b=el('button','kuro-search-action','プロフィール');b.type='button';b.onclick=()=>{searchDialog.classList.remove('open');window.Kuro?.openProfile(u.handle);};
    card.append(avatar,info,b);return card;
  }
  function simpleCard(title,desc,click){
    const card=el('article','kuro-search-card');card.append(el('b','',title),el('p','kuro-search-text',desc||''));
    const b=el('button','kuro-search-action','検索する');b.type='button';b.onclick=click;card.appendChild(b);return card;
  }
  async function renderSearchWelcome(){
    const box=$('#kuro-search-results');if(!box)return;box.replaceChildren();
    const h=history();box.append(el('h3','kuro-search-section-title','最近の検索'));
    if(h.length){
      const row=el('div','kuro-search-history');
      h.forEach(q=>{const b=el('button','kuro-search-history-item','↗ '+q);b.type='button';b.onclick=()=>{searchDialog.input.value=q;runSearch(q);};row.appendChild(b);});
      const clear=el('button','kuro-search-clear','履歴を消去');clear.type='button';clear.onclick=()=>{write(scoped(HISTORY),[]);renderSearchWelcome();};box.append(row,clear);
    } else box.append(el('p','kuro-explore-note','検索すると投稿・ユーザー・タグ・コミュニティを探せます。'));
    const a=api();if(!a)return;
    try{
      const tags=await a.trends();if(tags.length){box.append(el('h3','kuro-search-section-title','注目のハッシュタグ（直近7日）'));const row=el('div','kuro-search-history');
        tags.forEach(t=>{const b=el('button','kuro-search-history-item',t.tag+' ・ '+t.count+'件');b.type='button';b.onclick=()=>{searchDialog.input.value=t.tag;runSearch(t.tag);};row.appendChild(b);});box.appendChild(row);}
    }catch(_){}
  }
  async function runSearch(raw){
    const q=String(raw||'').trim().slice(0,80),box=$('#kuro-search-results'),a=api();if(!box||!a)return;
    if(!q){renderSearchWelcome();return;}
    saveHistory(q);const seq=++searchRun;box.replaceChildren(el('p','kuro-explore-note','「'+q+'」を検索しています…'));
    const needle=q.replace(/^[#@]/,'');
    const settled=await Promise.allSettled([a.feed({q:q.replace(/^@/,''),cursor:null,tab:''}),a.users(needle),a.communities(),a.trends()]);
    if(seq!==searchRun||!$('#kuro-search-results'))return;
    box.replaceChildren();
    const posts=settled[0].status==='fulfilled'?(settled[0].value.items||[]):[];
    const users=settled[1].status==='fulfilled'&&Array.isArray(settled[1].value)?settled[1].value:[];
    const allCommunities=settled[2].status==='fulfilled'&&Array.isArray(settled[2].value)?settled[2].value:[];
    const communities=allCommunities.filter(c=>(c.name||'').toLowerCase().includes(needle.toLowerCase())||(c.desc||'').toLowerCase().includes(needle.toLowerCase()));
    const tags=settled[3].status==='fulfilled'?(settled[3].value||[]).filter(t=>String(t.tag||'').toLowerCase().includes(q.toLowerCase())||String(t.tag||'').toLowerCase().includes(needle.toLowerCase())):[];
    if(searchType==='all'||searchType==='posts')section(box,'投稿',posts,postCard);
    if(searchType==='all'||searchType==='users')section(box,'ユーザー',users,userCard);
    if(searchType==='all'||searchType==='tags')section(box,'ハッシュタグ',tags,t=>simpleCard(t.tag,t.count+'件（直近7日）',()=>{searchType='posts';searchDialog.input.value=t.tag;runSearch(t.tag);}));
    if(searchType==='all'||searchType==='communities')section(box,'コミュニティ',communities,c=>simpleCard(c.name,c.desc||'参加中のコミュニティ',()=>{searchDialog.classList.remove('open');$('[data-go="community"]')?.click();}));
    if(searchType==='all'&&typeof a.searchComm==='function'){
      const found=await Promise.allSettled(allCommunities.map(c=>a.searchComm(c.id,needle)));
      if(seq!==searchRun)return;
      const messages=found.filter(x=>x.status==='fulfilled').flatMap(x=>x.value||[]).slice(0,10);
      section(box,'コミュニティ内メッセージ',messages,m=>simpleCard('#'+m.channel+' ・ '+m.name,m.text,()=>{searchDialog.classList.remove('open');$('[data-go="community"]')?.click();}));
    }
    if(!box.children.length)box.append(el('p','kuro-explore-note','一致する結果がありませんでした。'));
  }

  async function openTrends(){
    const a=api();if(!a)return;
    if(trendDialog)trendDialog.remove();
    trendDialog=el('div','kuro-explore-overlay open');trendDialog.setAttribute('role','dialog');trendDialog.setAttribute('aria-modal','true');
    const panel=el('section','kuro-explore-dialog kuro-trend-dialog'),head=el('div','kuro-explore-head');head.append(el('h2','','トレンド'));
    const close=el('button','kuro-explore-close','閉じる');close.type='button';close.onclick=()=>trendDialog.remove();head.appendChild(close);
    panel.append(head,el('p','kuro-explore-note','投稿のハッシュタグ集計です。対象期間は直近7日間です。'));
    const list=el('div','kuro-trend-list');panel.appendChild(list);trendDialog.appendChild(panel);
    trendDialog.onclick=e=>{if(e.target===trendDialog)trendDialog.remove();};document.body.appendChild(trendDialog);
    try{
      const items=await a.trends();if(!trendDialog.isConnected)return;
      if(!items.length)list.append(el('p','kuro-explore-note','まだトレンドはありません。'));
      items.forEach((t,i)=>{const b=el('button','kuro-trend-row');b.type='button';b.append(el('span','kuro-trend-rank',i+1),el('b','',t.tag),el('small','',t.count+'件の投稿'));b.onclick=()=>{trendDialog.remove();openSearch(t.tag);};list.appendChild(b);});
    }catch(_){list.append(el('p','kuro-explore-note','トレンドを読み込めませんでした。'));}
  }
  function installSearch(){
    const field=$('#q');if(field&&!field.dataset.kuroGlobalSearch){
      field.dataset.kuroGlobalSearch='1';const label=field.closest('.search');
      if(label&&!$('#kuro-search-open')){const b=el('button','kuro-search-open','検索');b.id='kuro-search-open';b.type='button';b.onclick=()=>openSearch(field.value);label.appendChild(b);}
      field.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();openSearch(field.value);}});
    }
    const trends=$('#trends');
    if(trends&&!$('#kuro-trend-more')){const b=el('button','kuro-trend-more','トレンドをもっと見る');b.id='kuro-trend-more';b.type='button';b.onclick=openTrends;trends.parentElement.appendChild(b);}
    if(trends&&!trends.dataset.kuroTrendBound){trends.dataset.kuroTrendBound='1';trends.addEventListener('click',e=>{
      const b=e.target.closest('button.trend');if(!b)return;e.preventDefault();e.stopImmediatePropagation();openSearch((b.firstChild?.textContent||b.textContent).trim());
    },true);}
  }
  function installNotifications(){
    const readAll=$('#readall');
    if(readAll&&!readAll.dataset.kuroBound){
      readAll.dataset.kuroBound='1';readAll.onclick=async()=>{
        const a=api();if(!a)return;await a.readNotifs();const items=await a.notifs();
        write(scoped(READ),items.map(n=>String(n.id)));currentFilter='all';await renderNotifications();updateBadge(items);
      };
    }
    if(window.loadNotifs&&!window.loadNotifs.__kuroEnhanced){renderNotifications.__kuroEnhanced=true;window.loadNotifs=renderNotifications;}
    if(window.badges&&!window.badges.__kuroEnhanced){
      const original=window.badges;
      const wrapped=async()=>{await original();const a=api();if(a)updateBadge(await a.notifs());};
      wrapped.__kuroEnhanced=true;window.badges=wrapped;
    }
    const a=api();if(a)a.notifs().then(updateBadge).catch(()=>{});
  }
  function installStyles(){
    if($('#kuro-sns-discovery-style'))return;
    const s=el('style');s.id='kuro-sns-discovery-style';
    s.textContent='.kuro-explore-overlay{display:none;position:fixed;inset:0;z-index:120;background:rgba(20,20,43,.58);padding:20px;align-items:center;justify-content:center}.kuro-explore-overlay.open{display:flex}.kuro-explore-dialog{width:min(760px,100%);max-height:90vh;overflow:auto;background:var(--card,#fff);color:var(--ink,#14142b);border:1px solid var(--line,#e6e6ef);border-radius:20px;box-shadow:0 20px 70px rgba(0,0,0,.22);padding:20px}.kuro-explore-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.kuro-explore-head h2{margin:0;font-size:20px;font-weight:900}.kuro-explore-close{border:1px solid var(--line);border-radius:18px;padding:8px 13px;font-size:12px;font-weight:700}.kuro-explore-note{font-size:12px;line-height:1.7;color:var(--muted);margin:8px 0 14px}.kuro-search-form{display:flex;gap:8px}.kuro-search-input{flex:1;min-width:0;height:46px;border:1px solid var(--line);border-radius:12px;padding:0 14px;background:var(--bg);color:var(--ink);font:inherit}.kuro-search-form .btn{height:46px;border-radius:12px}.kuro-search-tabs{display:flex;gap:6px;overflow:auto;margin:14px 0 8px}.kuro-search-tab{flex:none;border:1px solid var(--line);border-radius:18px;padding:8px 13px;font-size:12px;font-weight:700}.kuro-search-tab.active{background:var(--accent-soft);color:var(--accent);border-color:var(--accent)}.kuro-search-section{margin-top:14px}.kuro-search-section-title{font-size:14px;font-weight:900;margin:12px 0 8px}.kuro-search-card{display:flex;align-items:center;gap:12px;padding:12px 4px;border-bottom:1px solid var(--line)}.kuro-search-meta{font-size:12px;font-weight:700;color:var(--muted);flex:1;min-width:0}.kuro-search-text{font-size:13px;line-height:1.6;margin:4px 0;overflow-wrap:anywhere;white-space:pre-wrap;flex:1;min-width:0}.kuro-search-action{flex:none;border:1px solid var(--line);border-radius:16px;padding:7px 11px;color:var(--accent);font-size:11px;font-weight:700}.kuro-search-user-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}.kuro-search-user-info small{color:var(--muted);font-size:12px}.kuro-search-history{display:flex;flex-wrap:wrap;gap:8px}.kuro-search-history-item{border:1px solid var(--line);border-radius:18px;padding:8px 12px;font-size:12px}.kuro-search-clear{margin-top:10px;color:var(--accent);font-size:12px}.kuro-search-open{height:32px;border-radius:16px;background:var(--accent);color:#fff;padding:0 12px;font-size:11px;font-weight:700}.kuro-trend-more{width:100%;padding:11px 16px;color:var(--accent);font-size:12px;font-weight:700;border-top:1px solid var(--line);text-align:left}.kuro-notif-toolbar{padding:10px 14px;background:#fff;border-bottom:1px solid var(--line)}.kuro-notif-filter-row{display:flex;gap:6px;overflow-x:auto;padding-bottom:7px}.kuro-notif-filter{flex:none;border:1px solid var(--line);border-radius:16px;padding:7px 11px;font-size:11px;color:var(--muted)}.kuro-notif-filter.active{background:var(--accent-soft);border-color:var(--accent);color:var(--accent);font-weight:800}.kuro-notif-settings-button{color:var(--accent);font-size:12px;font-weight:700;padding:5px 2px}.kuro-notif-card{display:flex;align-items:center;gap:12px;padding:14px 18px;cursor:pointer}.kuro-notif-card.unread{background:#f6f6ff}.kuro-notif-icon{width:42px;height:42px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--accent-soft);color:var(--accent);font-weight:900}.kuro-notif-body{flex:1;min-width:0}.kuro-notif-message{font-size:13px;line-height:1.55;overflow-wrap:anywhere}.kuro-notif-meta{display:block;color:var(--muted);font-size:10px;margin-top:5px}.kuro-notif-mark{flex:none;border:1px solid var(--line);border-radius:14px;padding:6px 9px;font-size:10px;color:var(--accent)}.kuro-notif-mark:disabled{color:var(--muted);opacity:.6}.kuro-notif-empty{padding:38px 16px;text-align:center;color:var(--muted);font-size:13px}.kuro-notif-settings-dialog{width:min(520px,100%)}.kuro-notif-setting-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:13px 2px;border-bottom:1px solid var(--line);font-size:13px}.kuro-notif-setting-row input{width:18px;height:18px;accent-color:var(--accent)}.kuro-trend-dialog{width:min(560px,100%)}.kuro-trend-row{display:flex;align-items:center;gap:14px;width:100%;padding:14px 8px;border-bottom:1px solid var(--line);text-align:left}.kuro-trend-rank{width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:9px;background:var(--accent-soft);color:var(--accent);font-weight:900}.kuro-trend-row b{flex:1;font-size:15px}.kuro-trend-row small{font-size:11px;color:var(--muted)}@media(max-width:680px){.kuro-explore-overlay{padding:8px;align-items:flex-end}.kuro-explore-dialog{max-height:92vh;border-radius:18px 18px 8px 8px;padding:16px}.kuro-notif-card{padding:12px 10px;gap:8px}.kuro-notif-mark{padding:6px;font-size:9px}.kuro-search-card{align-items:flex-start;flex-wrap:wrap}.kuro-search-action{margin-left:auto}.kuro-search-form .btn{padding:0 14px}}';
    document.head.appendChild(s);
  }
  function install(){
    installStyles();installSearch();installNotifications();
  }
  document.addEventListener('kuro-sns-ready',install);
  document.addEventListener('kuro-sns-api-ready',install);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){if(searchDialog?.classList.contains('open'))searchDialog.classList.remove('open');if(trendDialog?.isConnected)trendDialog.remove();}
  });
  install();
})();
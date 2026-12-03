(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const session = { pinned: new Set(), blocked: new Set(), deleted: new Set(), typingTimer: null };
  const key = id => String(id || '');
  const toast = msg => { const t=$('#toast'); if(t){t.textContent=msg;t.classList.add('show');clearTimeout(t.__timer);t.__timer=setTimeout(()=>t.classList.remove('show'),2200);} };
  const safeHandle = () => (window.Kuro && window.Kuro.currentConversation && window.Kuro.currentConversation.handle) || (window.Kuro && window.Kuro.conversation && window.Kuro.conversation.handle) || '';
  function style(){
    if($('#kuro-chat-system-style')) return;
    const s=document.createElement('style');s.id='kuro-chat-system-style';s.textContent=`
      .kuro-chat-settings-wrap{position:relative}
      .kuro-chat-settings-menu{position:absolute;right:0;top:42px;z-index:80;background:#fff;border:1px solid var(--line);box-shadow:0 8px 28px #14142b22;border-radius:14px;padding:6px;min-width:210px}
      .kuro-chat-settings-menu button{display:block;width:100%;padding:11px 12px;border-radius:9px;font-size:13px}
      .kuro-chat-settings-menu button:hover{background:var(--bg)}
      .kuro-chat-settings-menu button.danger{color:var(--danger)}
      .kuro-chat-pin{font-size:10px;color:var(--accent);font-weight:700;margin-left:5px}
      .kuro-chat-message-tools{display:flex;gap:4px;margin-top:4px;opacity:.85}
      .kuro-chat-message-tools button{font-size:10px;color:var(--accent);padding:3px 6px;border-radius:8px;background:#fff;border:1px solid var(--line)}
      .kuro-chat-message-tools button:hover{background:var(--accent-soft)}
      .kuro-chat-typing{padding:0 22px 8px;font-size:12px;color:var(--muted)}
      .kuro-chat-block-note{padding:12px;margin:8px 14px;border:1px solid var(--line);border-radius:12px;background:#fff;font-size:13px}
    `;document.head.appendChild(s);
  }
  function settingsMenu(){
    const head=$('.chathead'); if(!head||$('#kuro-chat-settings-wrap'))return;
    const wrap=document.createElement('span');wrap.className='kuro-chat-settings-wrap';wrap.id='kuro-chat-settings-wrap';
    const btn=document.createElement('button');btn.type='button';btn.className='chat-head-action';btn.textContent='設定 ⚙';btn.setAttribute('aria-label','トーク設定');wrap.appendChild(btn);
    btn.onclick=()=>{
      const old=wrap.querySelector('.kuro-chat-settings-menu');if(old){old.remove();return;}
      const menu=document.createElement('div');menu.className='kuro-chat-settings-menu';
      const item=(label,action,danger=false)=>{const b=document.createElement('button');b.type='button';b.textContent=label;if(danger)b.className='danger';b.onclick=()=>{menu.remove();action();};menu.appendChild(b);};
      const id=$('.conv.sel')?.dataset.conversationId;
      item(session.pinned.has(key(id))?'ピン留めを解除':'トークをピン留め',()=>{if(!id)return;session.pinned.has(key(id))?session.pinned.delete(key(id)):session.pinned.add(key(id));sortConversations();toast(session.pinned.has(key(id))?'ピン留めしました':'ピン留めを解除しました');});
      item('通知をミュート / 解除',()=>$('#chatmutebtn')?.click());
      item('メッセージ検索',()=>$('#chatsearchtoggle')?.click());
      item('ブロック / ブロック解除',()=>toggleBlock());
      item('ブロック中ユーザーを管理',()=>manageBlocks());
      wrap.appendChild(menu);
    };
    head.appendChild(wrap);
    document.addEventListener('click',e=>{if(!wrap.contains(e.target))wrap.querySelector('.kuro-chat-settings-menu')?.remove();});
  }
  function activeHandle(){return ($('#chname')?.textContent||'').trim();}
  function toggleBlock(){
    const handle=activeHandle();if(!handle||handle==='トークを選んでください')return toast('先にトークを選択してください');
    const isBlocked=session.blocked.has(handle);
    if(!isBlocked&&!confirm(handle+' をブロックしますか？試作ではこのブラウザ内の表示・送信を制限します。'))return;
    isBlocked?session.blocked.delete(handle):session.blocked.add(handle);
    refreshBlockedUI();toast(isBlocked?'ブロックを解除しました':'ブロックしました（試作・ローカル）');
  }
  function manageBlocks(){
    const list=[...session.blocked];const text=list.length?list.join('\\n'):'ブロック中のユーザーはいません';
    const handle=prompt('ブロック中：\\n'+text+'\\n\\n解除する表示名を入力してください（キャンセルで終了）');
    if(handle&&session.blocked.has(handle)){session.blocked.delete(handle);refreshBlockedUI();toast('ブロックを解除しました');}
  }
  function refreshBlockedUI(){
    const head=$('.chathead'),handle=activeHandle(),blocked=session.blocked.has(handle);
    let note=$('#kuro-chat-block-note');if(blocked&&!note){note=document.createElement('div');note.id='kuro-chat-block-note';note.className='kuro-chat-block-note';note.textContent='このユーザーをブロック中です。試作では送信と会話表示を制限しています。';head.after(note);}
    if(!blocked&&note)note.remove();
    const input=$('#msg'),send=$('#chatform button[type="submit"]');if(input)input.disabled=blocked;
    if(send)send.disabled=blocked;
    if(blocked){const body=$('#chatbody');if(body)body.replaceChildren();}
  }
  let sorting=false;
  function sortConversations(){
    const list=$('#convs');if(!list||sorting)return;sorting=true;
    [...list.querySelectorAll('.conv')].sort((a,b)=>{
      const ap=session.pinned.has(a.dataset.conversationId),bp=session.pinned.has(b.dataset.conversationId);
      return Number(bp)-Number(ap);
    }).forEach(node=>list.appendChild(node));
    list.querySelectorAll('.conv').forEach(row=>{
      const id=row.dataset.conversationId;if(!id)return;
      let pin=row.querySelector('.kuro-chat-pin');if(session.pinned.has(id)){if(!pin){pin=document.createElement('small');pin.className='kuro-chat-pin';pin.textContent='📌';row.querySelector('.t b')?.appendChild(pin);}}else if(pin)pin.remove();
    });
    sorting=false;
  }
  function enhanceRows(root = $('#chatbody')){
    if(!root)return;
    const rows=[];
    if(root.matches&&root.matches('.msg[data-message-id]'))rows.push(root);
    if(root.querySelectorAll)root.querySelectorAll('.msg[data-message-id]').forEach(row=>rows.push(row));
    rows.forEach(row=>{
      const id=row.dataset.messageId;if(session.deleted.has(id)){row.remove();return;}
      if(row.querySelector('.kuro-chat-message-tools'))return;
      const bubble=row.querySelector('.bubble');if(!bubble)return;
      const tools=document.createElement('div');tools.className='kuro-chat-message-tools';
      const reply=document.createElement('button');reply.textContent='返信';reply.onclick=()=>row.querySelector('.msg-reply-button')?.click();tools.appendChild(reply);
      if(row.classList.contains('me')){
        const undo=document.createElement('button');undo.textContent='送信取消';undo.onclick=()=>{if(!confirm('このメッセージを試作画面から取り消しますか？'))return;session.deleted.add(id);row.remove();toast('画面上で送信取消しました（ローカルのみ）');};tools.appendChild(undo);
      }
      bubble.appendChild(tools);
    });
  }
  function addTyping(){
    const input=$('#msg'),body=$('#chatbody');if(!input||!body)return;
    let label=$('#kuro-chat-typing');
    if(!label){label=document.createElement('div');label.id='kuro-chat-typing';label.className='kuro-chat-typing';label.textContent='入力中…（表示テスト）';body.before(label);}
    if(!input.dataset.kuroTypingBound){
      input.dataset.kuroTypingBound='1';
      input.addEventListener('input',()=>{label.hidden=!input.value;clearTimeout(session.typingTimer);session.typingTimer=setTimeout(()=>label.hidden=true,1200);});
    }
  }
  function boot(){
    style();settingsMenu();addTyping();enhanceRows();sortConversations();refreshBlockedUI();
    const body=$('#chatbody'),list=$('#convs');
    if(body&&!body.dataset.kuroChatObserver){
      body.dataset.kuroChatObserver='1';
      new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(added=>{
        if(added.nodeType===1)enhanceRows(added);
      }))).observe(body,{childList:true,subtree:true});
    }
    if(list&&!list.dataset.kuroChatObserver){
      list.dataset.kuroChatObserver='1';
      let count=list.children.length;
      new MutationObserver(()=>{const next=list.children.length;if(next!==count){count=next;if(!sorting)sortConversations();}}).observe(list,{childList:true});
    }
  }
  window.addEventListener('kuro-sns-ready',boot);window.addEventListener('kuro-sns-api-ready',boot);boot();
})();
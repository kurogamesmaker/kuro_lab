(() => {
  'use strict';

  // Content tools remain browser-local, but their data now survives page reloads.
  // The account ID scopes private interaction data when demo accounts are switched.
  const CONTENT_STATE_PREFIX = 'kuro-sns-content-v2:';
  const LOCAL_DATABASE_KEY = 'kuro-sns-v1';
  const state = {
    images: [],
    pollDraft: null,
    quoteDraft: null,
    visibilityDraft: 'public',
    extraByPost: new Map(),
    textByPost: new Map(),
    editHistoryByPost: new Map(),
    votesByPost: new Map(),
    blocked: new Map(),
    muted: new Map(),
    reports: []
  };
  let loadedAccountKey = '';

  function accountKey() {
    const user = currentUser();
    return CONTENT_STATE_PREFIX + String(user && user.id || 'guest');
  }

  function readLocalDatabase() {
    try {
      const value = window.KuroLocalDB && typeof window.KuroLocalDB.read === 'function'
        ? window.KuroLocalDB.read()
        : JSON.parse(localStorage.getItem(LOCAL_DATABASE_KEY) || 'null');
      return value && typeof value === 'object' ? value : null;
    } catch (_) { return null; }
  }

  function platformSafetyHandles(kind) {
    const database = readLocalDatabase();
    if (!database) return [];
    const ids = new Set((database[kind === 'block' ? 'blockedUsers' : 'mutedUsers'] || []).map(String));
    return [database.user, ...(database.users || [])]
      .filter(user => user && ids.has(String(user.id)) && user.handle)
      .map(user => String(user.handle));
  }

  function effectiveSafetyHandles(kind) {
    const database = readLocalDatabase();
    const key = kind === 'block' ? 'blockedUsers' : 'mutedUsers';
    if (database && Array.isArray(database[key])) return platformSafetyHandles(kind);
    const values = kind === 'block' ? state.blocked : state.muted;
    return Array.from(values.keys());
  }

  function restorePersistentState() {
    const key = accountKey();
    if (loadedAccountKey === key) return;
    state.images = [];
    state.pollDraft = null;
    state.quoteDraft = null;
    state.visibilityDraft = 'public';
    state.extraByPost = new Map();
    state.textByPost = new Map();
    state.editHistoryByPost = new Map();
    state.votesByPost = new Map();
    state.blocked = new Map();
    state.muted = new Map();
    state.reports = [];
    loadedAccountKey = key;
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (saved && saved.version === 2) {
        state.extraByPost = new Map(Array.isArray(saved.extraByPost) ? saved.extraByPost : []);
        state.textByPost = new Map(Array.isArray(saved.textByPost) ? saved.textByPost : []);
        state.editHistoryByPost = new Map(Array.isArray(saved.editHistoryByPost) ? saved.editHistoryByPost : []);
        state.votesByPost = new Map(Array.isArray(saved.votesByPost) ? saved.votesByPost : []);
        state.blocked = new Map(Array.isArray(saved.blocked) ? saved.blocked : []);
        state.muted = new Map(Array.isArray(saved.muted) ? saved.muted : []);
        state.reports = Array.isArray(saved.reports) ? saved.reports.slice(-200) : [];
      }
    } catch (_) {}
  }

  function persistState() {
    restorePersistentState();
    try {
      localStorage.setItem(accountKey(), JSON.stringify({
        version: 2,
        extraByPost: Array.from(state.extraByPost.entries()),
        textByPost: Array.from(state.textByPost.entries()),
        editHistoryByPost: Array.from(state.editHistoryByPost.entries()),
        votesByPost: Array.from(state.votesByPost.entries()),
        blocked: Array.from(state.blocked.entries()),
        muted: Array.from(state.muted.entries()),
        reports: state.reports.slice(-200)
      }));
      return true;
    } catch (error) {
      console.warn('[KURO SNS] browser-local content save failed', error);
      toast('保存できませんでした。ブラウザの保存容量を確認してください');
      return false;
    }
  }

  function updatePlatformSafety(kind, handle, enabled) {
    const database = readLocalDatabase();
    if (!database) return;
    const person = [database.user, ...(database.users || [])]
      .find(user => user && String(user.handle || '').toLowerCase() === String(handle).toLowerCase());
    if (!person) return;
    const key = kind === 'block' ? 'blockedUsers' : 'mutedUsers';
    const id = String(person.id);
    const current = Array.isArray(database[key]) ? database[key].map(String) : [];
    database[key] = enabled
      ? Array.from(new Set([...current, id]))
      : current.filter(value => value !== id);
    try { if(window.KuroLocalDB&&typeof window.KuroLocalDB.write==='function')window.KuroLocalDB.write(database);else localStorage.setItem(LOCAL_DATABASE_KEY,JSON.stringify(database)); }
    catch (_) {}
  }

  const $ = (selector, root = document) => root.querySelector(selector);
  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const safeImage = value => typeof value === 'string' && /^(https?:\/\/|data:image\/|blob:|\/)/.test(value);
  const app = () => window.Kuro;
  const api = () => app() && app().api;
  const currentUser = () => app() && app().me;
  const toast = message => {
    const node = $('#toast');
    if (!node) return;
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('show'), 2600);
  };

  function showModal(title, build) {
    const overlay = make('div', 'kuro-modal');
    const panel = make('section', 'kuro-modal-card');
    panel.appendChild(make('h2', '', title));
    const close = () => overlay.remove();
    build(panel, close);
    overlay.addEventListener('click', event => {
      if (event.target === overlay) close();
    });
    document.addEventListener('keydown', function onKey(event) {
      if (event.key === 'Escape' && overlay.isConnected) {
        close();
        document.removeEventListener('keydown', onKey);
      }
    });
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    return close;
  }

  function actionRow(panel, close, onSave, label) {
    const row = make('div', 'kuro-modal-actions');
    const cancel = make('button', 'btn ghost', 'キャンセル');
    const save = make('button', 'btn', label || '保存');
    cancel.type = save.type = 'button';
    cancel.onclick = close;
    save.onclick = onSave;
    row.append(cancel, save);
    panel.appendChild(row);
  }

  function getExtra(postId) {
    restorePersistentState();
    return state.extraByPost.get(String(postId)) || {};
  }

  function canViewPost(post) {
    if (!post) return false;
    const visibility = getExtra(post.id).visibility || post.visibility || 'public';
    if (visibility === 'public') return true;
    const database = readLocalDatabase();
    const viewer = currentUser() || (database && database.user);
    if (!database || !viewer || !database.user) return false;
    if (String(post.uid) === String(viewer.id)) return true;
    if (visibility === 'followers') {
      const followers = database.followedByUser && database.followedByUser[String(post.uid)];
      return Array.isArray(followers) && followers.map(String).includes(String(viewer.id));
    }
    return false;
  }

  function decoratePost(post) {
    restorePersistentState();
    if (!post) return post;
    const id = String(post.id);
    const extra = getExtra(id);
    const images = extra.images || post.imgs || (post.img ? [post.img] : []);
    const vote = state.votesByPost.get(id);
    let poll = extra.poll || post.poll || null;
    if (poll) {
      const counts = (poll.options || []).map((_, index) => {
        const initial = Number((poll.counts || [])[index]) || 0;
        return initial + (vote && vote.option === index ? 1 : 0);
      });
      poll = {
        options: poll.options || [],
        counts,
        myVote: vote ? vote.option : poll.myVote
      };
    }
    return {
      ...post,
      text: state.textByPost.has(id) ? state.textByPost.get(id) : post.text,
      imgs: images,
      quoteId: extra.quoteId || post.quoteId || null,
      visibility: extra.visibility || post.visibility || 'public',
      poll,
      editHistory: (state.editHistoryByPost.get(id) || []).slice(),
      edited: state.textByPost.has(id) || !!post.edited || (state.editHistoryByPost.get(id) || []).length > 0
    };
  }

  function enhanceApi() {
    const a = api();
    if (!a || a.__kuroUiEnhancements) return;
    a.__kuroUiEnhancements = true;

    const baseFeed = a.feed && a.feed.bind(a);
    const basePost = a.post && a.post.bind(a);
    const baseCreatePost = a.createPost && a.createPost.bind(a);
    const baseDeletePost = a.deletePost && a.deletePost.bind(a);

    if (baseFeed) {
      a.feed = async options => {
        const result = await baseFeed(options || {});
        if (!result || !Array.isArray(result.items)) return result;
        let items = result.items.map(decoratePost).filter(canViewPost);
        restorePersistentState();
        const hidden = new Set([
          ...effectiveSafetyHandles('block'),
          ...effectiveSafetyHandles('mute')
        ]);
        items = items.filter(post => !hidden.has(post.handle));
        if (options && options.tab === 'popular') {
          items.sort((left, right) =>
            ((right.likes || 0) + (right.reposts || 0) * 2) -
            ((left.likes || 0) + (left.reposts || 0) * 2) ||
            right.ts - left.ts
          );
        }
        return { ...result, items };
      };
    }

    if (basePost) {
      a.post = async id => {
        const result = await basePost(id);
        if (!result) return result;
        if (result.post && !canViewPost(result.post)) {
          return {
            ...result,
            post: {
              id: result.post.id, uid: '', name: '非公開の投稿', handle: '',
              text: 'この投稿は閲覧できません', img: '', imgs: [], poll: null,
              quoteId: null, visibility: 'private', mine: false, ts: 0
            },
            replies: []
          };
        }
        return {
          ...result,
          post: decoratePost(result.post),
          replies: Array.isArray(result.replies) ? result.replies.filter(canViewPost).map(decoratePost) : []
        };
      };
    }

    if (baseCreatePost) {
      a.createPost = async payload => {
        const images = state.images.slice(0, 4);
        const poll = state.pollDraft ? { options: state.pollDraft.options.slice(0, 4) } : null;
        const quoteId = state.quoteDraft;
        const explicitVisibility = payload && ['public', 'followers', 'private'].includes(payload.visibility) ? payload.visibility : null;
        const visibility = explicitVisibility || (payload && payload.parent ? 'public' : state.visibilityDraft || 'public');
        const result = await baseCreatePost({
          ...payload,
          img: images[0] || payload.img || '',
          visibility
        });
        let id = result && result.id;
        if (!id && a.feed) {
          const user = currentUser();
          const own = await baseFeed({ author: user && user.id });
          const candidate = own && own.items && own.items.find(item =>
            item.text === (payload.text || '') && Math.abs(Date.now() - item.ts) < 15000
          );
          id = candidate && candidate.id;
        }
        restorePersistentState();
        if (id && (images.length || poll || quoteId || visibility !== 'public')) {
          state.extraByPost.set(String(id), { images, poll, quoteId, visibility });
        }
        if (id) persistState();
        state.images = [];
        state.pollDraft = null;
        state.quoteDraft = null;
        state.visibilityDraft = 'public';
        renderComposerState();
        return result;
      };
    }

    if (baseDeletePost) {
      a.deletePost = async id => {
        const result = await baseDeletePost(id);
        restorePersistentState();
        const key = String(id);
        state.extraByPost.delete(key);
        state.textByPost.delete(key);
        state.editHistoryByPost.delete(key);
        state.votesByPost.delete(key);
        persistState();
        return result;
      };
    }

    a.updatePost = async (id, text, updates = {}) => {
      restorePersistentState();
      const key = String(id);
      let previous = state.textByPost.has(key) ? state.textByPost.get(key) : '';
      try {
        const response = basePost ? await basePost(id) : null;
        if (!state.textByPost.has(key) && response && response.post) previous = response.post.text || '';
      } catch (_) {}
      if (previous !== text) {
        const history = state.editHistoryByPost.get(key) || [];
        history.push({ text: previous, editedAt: Date.now() });
        state.editHistoryByPost.set(key, history.slice(-50));
      }
      state.textByPost.set(key, text);
      const extra = { ...getExtra(key) };
      if (Array.isArray(updates.images)) extra.images = updates.images.slice(0, 4);
      if (['public', 'followers', 'private'].includes(updates.visibility)) extra.visibility = updates.visibility;
      state.extraByPost.set(key, extra);
      persistState();
      return true;
    };
    a.votePoll = async (id, option) => {
      restorePersistentState();
      const post = await a.post(id);
      const poll = post && post.post && post.post.poll;
      if (!poll || option < 0 || option >= poll.options.length) throw new Error('投票を確認できません');
      state.votesByPost.set(String(id), { option, ts: Date.now() });
      persistState();
      return true;
    };
    a.setSafety = async (kind, handle, enabled) => {
      restorePersistentState();
      const target = kind === 'block' ? state.blocked : state.muted;
      const normalized = String(handle || '').replace(/^@/, '').trim();
      if (!normalized) throw new Error('ユーザーを確認できません');
      if (enabled) target.set(normalized, { handle: normalized, ts: Date.now() });
      else target.delete(normalized);
      updatePlatformSafety(kind, normalized, !!enabled);
      persistState();
      return true;
    };
    a.safety = async () => {
      restorePersistentState();
      const collect = kind => {
        return effectiveSafetyHandles(kind).map(handle => ({ handle, ts: 0 }));
      };
      return { blocked: collect('block'), muted: collect('mute') };
    };
    a.reportPost = async (postId, reason) => {
      restorePersistentState();
      const timestamp = Date.now();
      const database = readLocalDatabase();
      const post = database && (database.posts || []).find(item => String(item.id) === String(postId));
      const report = { postId: String(postId), reason: String(reason || 'other'), ts: timestamp };
      state.reports.push(report);
      state.reports = state.reports.slice(-200);
      if (database && post) {
        database.safetyReports = Array.isArray(database.safetyReports) ? database.safetyReports : [];
        database.safetyReports.push({
          id: 'post-report-' + timestamp.toString(36) + '-' + Math.random().toString(36).slice(2, 7),
          targetId: String(post.uid),
          postId: String(postId),
          reason: report.reason,
          ts: timestamp
        });
        try { if(window.KuroLocalDB&&typeof window.KuroLocalDB.write==='function')window.KuroLocalDB.write(database);else localStorage.setItem(LOCAL_DATABASE_KEY,JSON.stringify(database)); } catch (_) {}
      }
      persistState();
      return { accepted: true };
    };
  }

  const filePicker = make('input');
  filePicker.type = 'file';
  filePicker.accept = 'image/png,image/jpeg,image/gif,image/webp';
  filePicker.multiple = true;
  filePicker.hidden = true;
  document.body.appendChild(filePicker);

  function renderComposerState() {
    const preview = $('#prev');
    if (!preview) return;
    preview.replaceChildren();
    preview.classList.add('kuro-compose-preview');

    state.images.forEach((url, index) => {
      if (!safeImage(url)) return;
      const item = make('span');
      const image = make('img');
      image.src = url;
      image.alt = '添付画像 ' + (index + 1);
      const remove = make('button', '', '削除');
      remove.type = 'button';
      remove.onclick = () => {
        state.images.splice(index, 1);
        renderComposerState();
      };
      item.append(image, remove);
      preview.appendChild(item);
    });

    let quotePreview = $('#kuro-quote-preview');
    if (state.quoteDraft) {
      if (!quotePreview) {
        quotePreview = make('div', 'kuro-quote');
        quotePreview.id = 'kuro-quote-preview';
        preview.after(quotePreview);
      }
      quotePreview.replaceChildren(
        make('strong', '', '引用する投稿'),
        make('span', '', 'この投稿を引用して投稿します')
      );
      const cancel = make('button', '', '解除');
      cancel.type = 'button';
      cancel.style.marginLeft = '12px';
      cancel.onclick = () => {
        state.quoteDraft = null;
        renderComposerState();
      };
      quotePreview.appendChild(cancel);
    } else if (quotePreview) {
      quotePreview.remove();
    }

    const text = $('#composer');
    const button = $('#postbtn');
    if (visibilitySelect) visibilitySelect.value = state.visibilityDraft || 'public';
    if (text && button) button.disabled = !(text.value.trim() || state.images.length || state.quoteDraft);
  }

  const imageButton = $('#imgbtn');
  if (imageButton) {
    imageButton.title = '画像を最大4枚添付';
    imageButton.setAttribute('aria-label', '画像を最大4枚添付');
    imageButton.onclick = () => filePicker.click();
  }

  filePicker.addEventListener('change', async () => {
    const files = Array.from(filePicker.files || []);
    filePicker.value = '';
    if (!files.length) return;
    if (state.images.length + files.length > 4) return toast('画像は合計4枚までです');
    if (files.some(file => !/^image\/(png|jpeg|gif|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024)) {
      return toast('PNG・JPG・GIF・WebP、1枚5MB以下の画像を選んでください');
    }
    const a = api();
    if (!a || typeof a.upload !== 'function') return toast('画像機能を利用できません');
    try {
      const uploads = await Promise.all(files.map(file => a.upload(file)));
      state.images.push(...uploads.filter(safeImage));
      renderComposerState();
    } catch (error) {
      console.error('[KURO SNS test] upload failed', error);
      toast('画像を追加できませんでした');
    }
  });

  const tools = imageButton && imageButton.parentElement;
  if (tools && !$('#kuro-poll-button')) {
    const pollButton = make('button', 'iconbtn', '投票');
    pollButton.type = 'button';
    pollButton.id = 'kuro-poll-button';
    pollButton.title = '投票を追加';
    pollButton.style.cssText = 'width:auto;padding:0 12px;font-size:13px;font-weight:700';
    tools.appendChild(pollButton);
    pollButton.onclick = () => {
      const old = $('#kuro-poll-editor');
      if (old) {
        old.remove();
        state.pollDraft = null;
        pollButton.classList.remove('on');
        return renderComposerState();
      }
      const editor = make('div', 'kuro-compose-extra');
      editor.id = 'kuro-poll-editor';
      editor.appendChild(make('strong', '', '投票の選択肢（質問は投稿本文に入力）'));
      const fields = make('div');
      const update = () => {
        const options = Array.from(fields.querySelectorAll('input'))
          .map(input => input.value.trim()).filter(Boolean);
        state.pollDraft = options.length >= 2 ? { options } : null;
        pollButton.classList.toggle('on', !!state.pollDraft);
        renderComposerState();
      };
      const addField = () => {
        if (fields.children.length >= 4) return toast('選択肢は4つまでです');
        const input = make('input');
        input.type = 'text';
        input.maxLength = 40;
        input.placeholder = '選択肢 ' + (fields.children.length + 1);
        input.addEventListener('input', update);
        fields.appendChild(input);
      };
      addField();
      addField();
      const add = make('button', '', '＋ 選択肢を追加');
      add.type = 'button';
      add.onclick = () => { addField(); update(); };
      editor.append(fields, add, make('small', '', '2〜4個の選択肢を設定できます。'));
      editor.lastChild.style.cssText = 'display:block;color:var(--muted);margin-top:8px';
      const composer = $('#composer');
      composer.parentElement.insertBefore(editor, composer.parentElement.querySelector('.bar'));
      pollButton.classList.add('on');
      update();
    };
  }

  const visibilitySelect = make('select', 'kuro-post-visibility');
  visibilitySelect.setAttribute('aria-label', '投稿の公開範囲');
  [['public', '全体公開'], ['followers', 'フォロワー限定'], ['private', '自分のみ']].forEach(([value, label]) => {
    const option = make('option', '', label); option.value = value; visibilitySelect.appendChild(option);
  });
  visibilitySelect.value = state.visibilityDraft || 'public';
  visibilitySelect.addEventListener('change', () => { state.visibilityDraft = visibilitySelect.value; });
  if (tools) tools.appendChild(visibilitySelect);

  const composer = $('#composer');
  if (composer) composer.addEventListener('input', renderComposerState);

  const postButton = $('#postbtn');
  if (postButton) {
    postButton.onclick = async () => {
      const text = composer ? composer.value.trim() : '';
      if (!text && !state.images.length && !state.quoteDraft) return;
      postButton.disabled = true;
      try {
        await api().createPost({ text, img: state.images[0] || '' });
        if (composer) composer.value = '';
        const editor = $('#kuro-poll-editor');
        if (editor) editor.remove();
        const pollButton = $('#kuro-poll-button');
        if (pollButton) pollButton.classList.remove('on');
        renderComposerState();
        toast('投稿しました');
        app().refresh();
        const feed = $('#feed');
        if (feed) feed.scrollTop = 0;
      } catch (error) {
        console.error('[KURO SNS test] create post failed', error);
        toast(error.message || '投稿できませんでした');
      } finally {
        renderComposerState();
      }
    };
  }

  function beginQuote(id) {
    state.quoteDraft = String(id);
    document.querySelector('[data-go="home"]')?.click();
    renderComposerState();
    setTimeout(() => $('#composer') && $('#composer').focus(), 0);
  }

  async function editPost(id, text) {
    let post = null;
    try { const response = await api().post(id); post = response && response.post; } catch (_) {}
    if (!post) return toast('投稿を読み込めませんでした');
    const images = (post.imgs || (post.img ? [post.img] : [])).filter(safeImage).slice(0, 4);
    showModal('投稿を編集', (panel, close) => {
      const input = make('textarea'); input.maxLength = 200; input.value = text || ''; panel.appendChild(input);
      const visibility = make('select', 'kuro-post-visibility');
      [['public','全体公開'],['followers','フォロワー限定'],['private','自分のみ']].forEach(([value,label])=>{const option=make('option','',label);option.value=value;visibility.appendChild(option);});
      visibility.value=post.visibility||'public';
      const label=make('label','kuro-edit-visibility');label.append(make('span','','公開範囲'),visibility);panel.appendChild(label);
      const preview=make('div','kuro-edit-media');
      const renderImages=()=>{preview.replaceChildren();images.forEach((url,index)=>{const item=make('span'),image=make('img'),remove=make('button','','削除');image.src=url;image.alt='添付画像 '+(index+1);remove.type='button';remove.onclick=()=>{images.splice(index,1);renderImages();};item.append(image,remove);preview.appendChild(item);});};
      renderImages();
      const picker=make('input');picker.type='file';picker.accept='image/png,image/jpeg,image/gif,image/webp';picker.multiple=true;
      picker.addEventListener('change',async()=>{
        const files=Array.from(picker.files||[]);picker.value='';if(!files.length)return;
        if(images.length+files.length>4)return toast('画像は合計4枚までです');
        if(files.some(file=>!/^image\/(png|jpeg|gif|webp)$/.test(file.type)||file.size>5*1024*1024))return toast('PNG・JPG・GIF・WebP、1枚5MB以下の画像を選んでください');
        try{const uploaded=await Promise.all(files.map(file=>api().upload(file)));images.push(...uploaded.filter(safeImage));renderImages();}
        catch(error){toast(error.message||'画像を追加できませんでした');}
      });
      panel.append(preview,picker);
      actionRow(panel,close,async()=>{
        const value=input.value.trim();if(!value)return toast('投稿本文を入力してください');
        try{await api().updatePost(id,value,{images,visibility:visibility.value});close();toast('投稿を編集しました。変更履歴もこのブラウザに保存しました');app().refresh();}
        catch(error){toast(error.message||'投稿を更新できませんでした');}
      },'更新');
      input.focus();
    });
  }

  async function changeSafety(kind, handle, enabled) {
    const label = kind === 'block' ? 'ブロック' : 'ミュート';
    try {
      await api().setSafety(kind, handle, enabled);
      toast(enabled ? label + 'しました' : label + 'を解除しました');
      app().refresh();
    } catch (error) {
      toast(error.message || label + 'を変更できませんでした');
    }
  }

  async function showRelationships(handle, kind) {
    if (!api() || typeof api().relationships !== 'function') {
      toast('この接続方式ではフォロー一覧をまだ取得できません');
      return;
    }
    try {
      const result = await api().relationships(handle);
      const isFollowers = kind === 'followers';
      const people = isFollowers ? result.followers : result.following;
      showModal(isFollowers ? 'フォロワー' : 'フォロー中', (panel, close) => {
        panel.appendChild(make('p', 'kuro-poll-meta', '@' + handle + ' の' + (isFollowers ? 'フォロワー' : 'フォロー中のユーザー')));
        if (!people.length) {
          panel.appendChild(make('p', 'kuro-poll-meta', 'まだユーザーはいません'));
        }
        people.forEach(person => {
          const row = make('div', 'kuro-relationship-row');
          const avatar = make('span', 'kuro-relationship-avatar', Array.from(person.name || '?')[0] || '?');
          const details = make('span', 'kuro-relationship-details');
          details.append(make('strong', '', person.name), make('small', '', '@' + person.handle));
          if (person.isMutual) details.append(make('small', 'kuro-relationship-mutual', '相互フォロー'));
          const open = make('button', 'btn ghost', 'プロフィール');
          open.type = 'button';
          open.onclick = () => {
            close();
            app().openProfile(person.handle);
          };
          row.append(avatar, details, open);
          panel.appendChild(row);
        });
        const done = make('button', 'btn', '閉じる');
        done.type = 'button';
        done.style.marginTop = '12px';
        done.onclick = close;
        panel.appendChild(done);
      });
    } catch (error) {
      toast(error.message || 'フォロー一覧を読み込めませんでした');
    }
  }

  function safetySettingsButton(container) {
    const button = make('button', 'btn ghost', 'ブロック・ミュート管理');
    button.type = 'button';
    button.onclick = async () => {
      try {
        const data = await api().safety();
        showModal('ブロック・ミュート管理', (panel, close) => {
          panel.appendChild(make('div', 'kuro-prototype-note',
            'ブロック・ミュート設定はこのブラウザ内に保存されます。'));
          const addList = (title, kind, items) => {
            panel.appendChild(make('h3', '', title));
            if (!items.length) {
              panel.appendChild(make('p', 'kuro-poll-meta', '登録はありません'));
              return;
            }
            items.forEach(item => {
              const row = make('div', 'kuro-safety-row');
              const label = make('span', '', '@' + item.handle);
              const remove = make('button', 'btn ghost', '解除');
              remove.type = 'button';
              remove.onclick = async () => {
                await changeSafety(kind, item.handle, false);
                row.remove();
              };
              row.append(label, remove);
              panel.appendChild(row);
            });
          };
          addList('ブロック中', 'block', data.blocked);
          addList('ミュート中', 'mute', data.muted);
          const done = make('button', 'btn', '閉じる');
          done.type = 'button';
          done.style.marginTop = '14px';
          done.onclick = close;
          panel.appendChild(done);
        });
      } catch (error) {
        toast(error.message || '安全設定を読み込めませんでした');
      }
    };
    container.appendChild(button);
  }

  function renderPoll(post, card, actions) {
    if (!post.poll || !Array.isArray(post.poll.options) || card.querySelector('.kuro-poll')) return;
    const options = post.poll.options;
    const counts = post.poll.counts || options.map(() => 0);
    const myVote = post.poll.myVote;
    const total = counts.reduce((sum, number) => sum + (Number(number) || 0), 0);
    const box = make('div', 'kuro-poll');
    box.appendChild(make('strong', '', '投票'));
    options.forEach((option, index) => {
      const count = Number(counts[index]) || 0;
      const percent = total ? Math.round(count / total * 100) : 0;
      const button = make('button', 'kuro-poll-option');
      button.type = 'button';
      const meter = make('i', 'kuro-meter');
      meter.style.width = percent + '%';
      button.append(meter, make('span', '', option), make('b', '', percent + '%'));
      if (myVote === undefined || myVote === null) {
        button.onclick = async () => {
          try {
            await api().votePoll(post.id, index);
            app().refresh();
          } catch (error) {
            toast(error.message || '投票できませんでした');
          }
        };
      } else {
        button.disabled = true;
        button.style.cursor = 'default';
      }
      box.appendChild(button);
    });
    box.appendChild(make('div', 'kuro-poll-meta',
      total + '票' + (myVote !== undefined && myVote !== null ? ' ・投票済み' : ' ・選択して投票')));
    actions.parentElement.insertBefore(box, actions);
  }

  async function decorateCard(card) {
    if (!card || card.dataset.kuroEnhancing === '1' || card.dataset.kuroEnhanced === '1') return;
    const id = card.dataset.postId;
    if (!id || !api() || !api().post) return;
    card.dataset.kuroEnhancing = '1';
    try {
      const cachedPost = window.KuroPostCache && window.KuroPostCache.get(String(id));
      const response = cachedPost ? {post:cachedPost} : await api().post(id);
      const post = response && response.post;
      if (!post || !card.isConnected) return;
      const actions = card.querySelector('.actions');
      if (!actions) return;
      const meta = card.querySelector('.meta');
      if (post.edited && meta && !meta.querySelector('.kuro-edited-label')) {
        meta.appendChild(make('span', 'kuro-edited-label', ' · 編集済み'));
      }
      const content = card.children[1];
      const images = (post.imgs || (post.img ? [post.img] : [])).filter(safeImage);
      card.querySelectorAll('.pimg,.kuro-gallery').forEach(node => node.remove());
      if (images.length > 1) {
        const gallery = make('div', 'kuro-gallery');
        images.slice(0, 4).forEach((url, index) => {
          const image = make('img');
          image.src = url;
          image.alt = '投稿画像 ' + (index + 1);
          image.loading = 'lazy';
          image.onclick = () => {
            const lightbox = $('#lb'), target = $('#lbi');
            if (lightbox && target) { target.src = url; lightbox.hidden = false; }
          };
          gallery.appendChild(image);
        });
        actions.parentElement.insertBefore(gallery, actions);
      } else if (images.length === 1 && !content.querySelector('.pimg')) {
        const image = make('img', 'pimg');
        image.src = images[0];
        image.alt = '投稿画像';
        image.loading = 'lazy';
        content.appendChild(image);
      }

      if (post.quoteId && !card.querySelector('.kuro-quote')) {
        let quoted = null;
        try {
          const quoteResponse = await api().post(post.quoteId);
          quoted = quoteResponse && quoteResponse.post;
        } catch (_) {}
        if (quoted) {
          const quote = make('div', 'kuro-quote');
          quote.appendChild(make('strong', '', '引用 · ' + quoted.name + ' (@' + quoted.handle + ')'));
          quote.appendChild(make('div', '', quoted.text || '投稿を引用しました'));
          actions.parentElement.insertBefore(quote, actions);
        }
      }

      renderPoll(post, card, actions);

      if (!actions.querySelector('.kuro-quote-action')) {
        const quote = make('button', 'act kuro-action kuro-quote-action', '引用');
        quote.type = 'button';
        quote.onclick = () => beginQuote(id);
        actions.appendChild(quote);
      }

      const me = currentUser();
      if (me && String(post.uid) === String(me.id) && !actions.querySelector('.kuro-edit-action')) {
        const edit = make('button', 'act kuro-action kuro-edit-action', '編集');
        edit.type = 'button';
        edit.onclick = () => editPost(id, post.text || '');
        actions.appendChild(edit);
      }

      if (!actions.querySelector('.kuro-more-wrap')) {
        const wrap = make('span', 'kuro-more-wrap');
        const more = make('button', 'act kuro-action', 'その他');
        more.type = 'button';
        more.onclick = () => {
          const existing = wrap.querySelector('.kuro-menu');
          if (existing) { existing.remove(); return; }
          const menu = make('div', 'kuro-menu');
          const add = (label, callback) => {
            const button = make('button', '', label);
            button.type = 'button';
            button.onclick = async () => {
              menu.remove();
              await callback();
            };
            menu.appendChild(button);
          };
          if (me && String(post.uid) === String(me.id)) {
            add('投稿を削除', async () => {
              if (!confirm('この投稿を削除しますか？返信も一緒に削除されます。')) return;
              await api().deletePost(id);
              toast('投稿を削除しました');
              app().refresh();
            });
          }
          if (!me || String(post.uid) !== String(me.id)) {
            add('このユーザーをミュート', () => changeSafety('mute', post.handle, true));
            add('このユーザーをブロック', () => changeSafety('block', post.handle, true));
            add('投稿を通報', () => showModal('投稿を通報', (panel, close) => {
              panel.appendChild(make('p', '', '通報理由を選択してください。'));
              [
                ['spam', 'スパム・宣伝'],
                ['harassment', '嫌がらせ・攻撃的な内容'],
                ['impersonation', 'なりすまし'],
                ['unsafe', '危険・不適切な内容'],
                ['other', 'その他']
              ].forEach(([value, label]) => {
                const button = make('button', 'kuro-poll-option', label);
                button.type = 'button';
                button.onclick = async () => {
                  await api().reportPost(id, value);
                  close();
                  toast('通報を記録しました（試作・画面内のみ）');
                };
                panel.appendChild(button);
              });
            }));
          } else {
            add('編集履歴を見る', () => showModal('投稿の編集履歴', (panel, close) => {
              const history = post.editHistory || [];
              panel.appendChild(make('p', 'kuro-poll-meta', 'このブラウザに保存された過去の本文です。'));
              if (!history.length) panel.appendChild(make('p', 'kuro-poll-meta', '編集履歴はありません。'));
              history.forEach((entry, index) => {
                const item = make('section', 'kuro-history-item');
                item.appendChild(make('small', '', '変更前 · ' + new Date(entry.editedAt).toLocaleString('ja-JP')));
                item.appendChild(make('p', '', entry.text || '（本文なし）'));
                panel.appendChild(item);
              });
              const button = make('button', 'btn', '閉じる');
              button.type = 'button';
              button.onclick = close;
              panel.appendChild(button);
            }));
          }
          wrap.appendChild(menu);
        };
        wrap.appendChild(more);
        actions.appendChild(wrap);
      }
      card.dataset.kuroEnhanced = '1';
    } catch (error) {
      console.warn('[KURO SNS test] card enhancement failed', error);
    } finally {
      delete card.dataset.kuroEnhancing;
    }
  }

  function scanCards(root) {
    const target = root || document;
    if (target.matches && target.matches('.post[data-post-id]')) decorateCard(target);
    if (target.querySelectorAll) target.querySelectorAll('.post[data-post-id]').forEach(decorateCard);
  }

  const observer = new MutationObserver(records => {
    records.forEach(record => record.addedNodes.forEach(node => {
      if (node.nodeType === 1) scanCards(node);
    }));
  });
  observer.observe(document.body, { childList: true, subtree: true });

  window.KuroFeatures = {
    renderSafetySettings: safetySettingsButton,
    showRelationships,
    renderComposerState,
    state
  };

  window.addEventListener('kuro-sns-api-ready', () => {
    restorePersistentState();
    enhanceApi();
  });
  window.addEventListener('kuro-sns-ready', () => {
    restorePersistentState();
    enhanceApi();
    scanCards(document);
    renderComposerState();
  });
  enhanceApi();
  scanCards(document);
  renderComposerState();
})();
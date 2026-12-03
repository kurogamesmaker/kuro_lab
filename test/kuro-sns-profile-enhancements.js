(() => {
  'use strict';
  const STORE_KEY = 'kuro-sns-v1';
  const $ = (s, r = document) => r.querySelector(s);
  const node = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const safeImage = value => /^(https?:\/\/|data:image\/|\/)/.test(value || '') ? value : '';
  const safeColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
  const cleanUrl = value => {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
      const parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw);
      return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : '';
    } catch (_) { return ''; }
  };
  const toast = message => {
    const t = $('#toast');
    if (!t) return;
    t.textContent = message;
    t.classList.add('show');
    clearTimeout(t.__profileTimer);
    t.__profileTimer = setTimeout(() => t.classList.remove('show'), 2400);
  };
  let viewedUser = null;
  let customTab = '';
  let started = false;

  function localData() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); }
    catch (_) { return null; }
  }

  function addStyles() {
    if ($('#kuro-profile-enhancement-style')) return;
    const style = node('style');
    style.id = 'kuro-profile-enhancement-style';
    style.textContent = [
      '#view-profile .banner.kuro-has-cover{background-size:cover;background-position:center}',
      '#view-profile .banner.kuro-has-cover>i{display:none}',
      '.kuro-profile-extra{display:flex;flex-wrap:wrap;align-items:center;gap:7px;margin-top:10px}',
      '.kuro-profile-extra:empty{display:none}',
      '.kuro-profile-chip{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:16px;background:var(--accent-soft);color:var(--accent);font-size:12px;font-weight:700;max-width:100%;overflow-wrap:anywhere}',
      '.kuro-profile-chip.location{background:var(--bg);color:var(--muted);font-weight:500}',
      '.kuro-profile-status{font-size:13px;line-height:1.55;color:var(--muted);margin-top:7px;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.kuro-profile-tab-content{padding:14px 18px;display:grid;gap:10px}',
      '.kuro-profile-tab-content[hidden]{display:none}',
      '.kuro-profile-mini-post{padding:14px;border:1px solid var(--line);border-radius:14px;background:var(--card);min-width:0}',
      '.kuro-profile-mini-post small{display:block;color:var(--muted);font-size:11px;margin-bottom:5px}',
      '.kuro-profile-mini-post p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.7}',
      '.kuro-profile-mini-post img{display:block;max-width:100%;max-height:260px;object-fit:cover;border-radius:10px;margin-top:9px}',
      '.kuro-profile-empty{padding:30px 16px;text-align:center;color:var(--muted);font-size:13px}',
      '#kuro-profile-editor{z-index:130}',
      '#kuro-profile-editor .kuro-profile-dialog{width:min(660px,94vw);max-height:92vh;overflow:auto;background:#fff;border:1px solid var(--line);border-radius:20px;padding:22px;box-shadow:0 18px 60px #14142b33;display:flex;flex-direction:column;gap:13px}',
      '#kuro-profile-editor h2{margin:0;font-size:20px}',
      '#kuro-profile-editor .kuro-profile-note{font-size:12px;color:var(--muted);line-height:1.6}',
      '#kuro-profile-editor .kuro-profile-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}',
      '#kuro-profile-editor .kuro-profile-field{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:700;min-width:0}',
      '#kuro-profile-editor input:not([type=file]),#kuro-profile-editor textarea,#kuro-profile-editor select{width:100%;min-width:0;border:1px solid var(--line);border-radius:11px;padding:10px 12px;font:inherit;font-weight:400;color:var(--ink);background:#fff}',
      '#kuro-profile-editor input:not([type=file]),#kuro-profile-editor select{height:42px}',
      '#kuro-profile-editor textarea{min-height:82px;resize:vertical}',
      '#kuro-profile-editor input[type=color]{width:56px;height:38px;padding:3px}',
      '#kuro-profile-editor .kuro-profile-section{font-size:12px;font-weight:900;color:var(--muted);border-top:1px solid var(--line);padding-top:12px;margin-top:2px}',
      '#kuro-profile-editor .kuro-profile-upload-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '#kuro-profile-editor .kuro-profile-preview{width:58px;height:58px;border-radius:50%;object-fit:cover;background:var(--bg);border:1px solid var(--line)}',
      '#kuro-profile-editor .kuro-profile-preview.banner{width:112px;height:58px;border-radius:10px}',
      '#kuro-profile-editor .kuro-profile-upload-row button{font-size:12px;color:var(--accent);font-weight:700;padding:8px 10px;border:1px solid var(--line);border-radius:10px}',
      '#kuro-profile-editor .kuro-profile-actions{display:flex;justify-content:flex-end;gap:8px;position:sticky;bottom:-22px;background:#fff;padding:12px 0 0}',
      '#kuro-profile-editor button:disabled{opacity:.55;cursor:wait}',
      '@media(max-width:620px){#kuro-profile-editor .kuro-profile-dialog{padding:16px}#kuro-profile-editor .kuro-profile-grid{grid-template-columns:1fr}}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function allowed(setting, user) {
    if (user && user.isMe) return true;
    if (setting === 'public') return true;
    if (setting === 'followers') return !!(user && (user.isFollowing || user.isMutual));
    return false;
  }

  function enhanceProfile() {
    const profile = $('#view-profile');
    const main = $('.pmain', profile);
    const banner = $('.banner', profile);
    const bio = $('#pbio');
    const links = $('#plink');
    if (!profile || !main || !banner || !bio || !links) return;
    const user = viewedUser || (window.Kuro && window.Kuro.me) || {};
    const visibility = user.fieldVisibility && typeof user.fieldVisibility === 'object' ? user.fieldVisibility : {};
    const accent = safeColor(user.accentColor, '#4F46E5');
    profile.style.setProperty('--accent', accent);
    profile.style.setProperty('--accent-soft', accent + '18');
    banner.style.backgroundColor = safeColor(user.coverColor, '#C9D2FF');
    const cover = safeImage(user.bannerImage);
    banner.classList.toggle('kuro-has-cover', !!cover);
    banner.style.backgroundImage = cover ? 'url("' + cover + '")' : '';
    const showBio = allowed(visibility.bio || 'public', user);
    bio.hidden = !showBio;
    bio.style.display = showBio ? '' : 'none';
    const showWebsite = allowed(visibility.website || 'public', user);
    links.hidden = !showWebsite;
    links.style.display = showWebsite ? '' : 'none';

    let extra = $('#kuro-profile-extra');
    if (!extra) {
      extra = node('div', 'kuro-profile-extra');
      extra.id = 'kuro-profile-extra';
      links.after(extra);
    }
    extra.replaceChildren();
    if (user.category) extra.appendChild(node('span', 'kuro-profile-chip', user.category));
    if (user.location && allowed(visibility.location || 'private', user)) {
      extra.appendChild(node('span', 'kuro-profile-chip location', '⌖ ' + user.location));
    }

    let status = $('#kuro-profile-status');
    if (!status) {
      status = node('div', 'kuro-profile-status');
      status.id = 'kuro-profile-status';
      extra.after(status);
    }
    status.textContent = showBio ? (user.statusText || '') : '';
    status.hidden = !status.textContent;
    status.style.display = status.hidden ? 'none' : '';
    const avatar = $('.pav .avatar', profile);
    if (avatar) avatar.style.borderColor = accent;
    const likesTab = [...($('#ptabs')?.querySelectorAll('button') || [])].find(tab => tab.textContent.trim() === 'いいね');
    if (likesTab) likesTab.hidden = !user.isMe;
  }

  function field(labelText, control, parent) {
    const label = node('label', 'kuro-profile-field');
    label.append(document.createTextNode(labelText), control);
    parent.appendChild(label);
    return control;
  }
  function makeInput(type, value, max, placeholder) {
    const e = node('input');
    e.type = type || 'text';
    e.value = value || '';
    if (max) e.maxLength = max;
    if (placeholder) e.placeholder = placeholder;
    return e;
  }
  function makeSelect(value, options) {
    const e = node('select');
    options.forEach(pair => {
      const opt = node('option', null, pair[1]);
      opt.value = pair[0];
      opt.selected = pair[0] === value;
      e.appendChild(opt);
    });
    return e;
  }
  async function uploadImage(file) {
    if (!file) return '';
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type || '')) throw new Error('PNG・JPG・WebP・GIF画像を選択してください');
    if (file.size > 8 * 1024 * 1024) throw new Error('画像は8MB以下にしてください');
    const api = window.Kuro && window.Kuro.api;
    if (!api || typeof api.upload !== 'function') throw new Error('ローカル画像保存を利用できません');
    return api.upload(file);
  }

  function openEditor() {
    if (!window.Kuro || !window.Kuro.api) return;
    const me = window.Kuro.me || {};
    const socials = me.socials || {};
    const visibility = me.fieldVisibility || {};
    const imageState = { avatar: safeImage(me.avatar), bannerImage: safeImage(me.bannerImage) };
    const overlay = node('div', 'modal');
    overlay.id = 'kuro-profile-editor';
    const dialog = node('div', 'kuro-profile-dialog');
    overlay.appendChild(dialog);
    dialog.append(
      node('h2', null, 'プロフィールを編集'),
      node('div', 'kuro-profile-note', 'この試作では変更内容と画像をこのブラウザ内に保存します。ユーザーIDは変更できません。')
    );
    const name = field('表示名', makeInput('text', me.name, 20, '表示名'), dialog);
    const handle = makeInput('text', '@' + (me.handle || ''), 30);
    handle.disabled = true;
    field('ユーザーID（変更不可）', handle, dialog);
    const bio = node('textarea');
    bio.maxLength = 160;
    bio.value = me.bio || '';
    field('自己紹介（160文字まで）', bio, dialog);
    const status = field('ひとこと（40文字まで）', makeInput('text', me.statusText, 40, '例：新しいゲームを制作中'), dialog);
    const category = makeSelect(me.category || '', [
      ['', 'カテゴリを選択'], ['ゲーム', 'ゲーム'], ['開発', '開発'], ['デザイン', 'デザイン'],
      ['日常', '日常'], ['学習', '学習'], ['創作', '創作'], ['その他', 'その他']
    ]);
    field('カテゴリ', category, dialog);
    const location = field('場所（任意）', makeInput('text', me.location, 40, '例：東京 / オンライン'), dialog);
    const website = field('ウェブサイト', makeInput('url', me.link, 200, 'https://example.com'), dialog);

    dialog.appendChild(node('div', 'kuro-profile-section', '外部SNSリンク'));
    const socialGrid = node('div', 'kuro-profile-grid');
    const sx = makeInput('url', socials.x, 200, 'https://x.com/username');
    const instagram = makeInput('url', socials.instagram, 200, 'https://instagram.com/username');
    const discord = makeInput('url', socials.discord, 200, 'https://discord.com/...');
    const line = makeInput('url', socials.line, 200, 'https://line.me/...');
    field('X', sx, socialGrid);
    field('Instagram', instagram, socialGrid);
    field('Discord', discord, socialGrid);
    field('LINE', line, socialGrid);
    dialog.appendChild(socialGrid);

    dialog.appendChild(node('div', 'kuro-profile-section', '画像・デザイン'));
    function imageControl(labelText, key, isBanner) {
      const wrap = node('div', 'kuro-profile-upload-row');
      const preview = node('img', 'kuro-profile-preview' + (isBanner ? ' banner' : ''));
      preview.alt = labelText + 'プレビュー';
      if (imageState[key]) preview.src = imageState[key];
      preview.hidden = !imageState[key];
      const file = makeInput('file');
      file.accept = 'image/png,image/jpeg,image/webp,image/gif';
      file.hidden = true;
      const choose = node('button', null, labelText + 'を選ぶ');
      choose.type = 'button';
      const remove = node('button', null, '画像を外す');
      remove.type = 'button';
      choose.onclick = () => file.click();
      remove.onclick = () => { imageState[key] = ''; preview.removeAttribute('src'); preview.hidden = true; };
      file.onchange = async () => {
        const selected = file.files && file.files[0];
        if (!selected) return;
        choose.disabled = true;
        try {
          imageState[key] = await uploadImage(selected);
          preview.src = imageState[key];
          preview.hidden = false;
          toast('画像を読み込みました');
        } catch (error) { toast(error.message || '画像を読み込めませんでした'); }
        finally { choose.disabled = false; file.value = ''; }
      };
      wrap.append(preview, choose, remove, file);
      const row = node('div', 'kuro-profile-field');
      row.append(node('span', null, labelText), wrap);
      dialog.appendChild(row);
    }
    imageControl('アイコン画像', 'avatar', false);
    imageControl('ヘッダー画像', 'bannerImage', true);
    const colors = node('div', 'kuro-profile-grid');
    const accent = field('アクセントカラー', makeInput('color', safeColor(me.accentColor, '#4F46E5')), colors);
    const cover = field('ヘッダー背景色', makeInput('color', safeColor(me.coverColor, '#C9D2FF')), colors);
    dialog.appendChild(colors);

    dialog.appendChild(node('div', 'kuro-profile-section', '公開範囲'));
    dialog.appendChild(node('div', 'kuro-profile-note', '「フォロワー」はフォロー関係が確認できる相手に表示する設定です。試作中の表示判定です。'));
    const visibilityGrid = node('div', 'kuro-profile-grid');
    const visibilityOptions = [['public', '全体に公開'], ['followers', 'フォロワー'], ['private', '非公開']];
    const bioVisibility = field('自己紹介・ひとこと', makeSelect(visibility.bio || 'public', visibilityOptions), visibilityGrid);
    const websiteVisibility = field('ウェブサイト・SNSリンク', makeSelect(visibility.website || 'public', visibilityOptions), visibilityGrid);
    const locationVisibility = field('場所', makeSelect(visibility.location || 'private', visibilityOptions), visibilityGrid);
    dialog.appendChild(visibilityGrid);

    const actions = node('div', 'kuro-profile-actions');
    const cancel = node('button', 'btn ghost', 'キャンセル');
    cancel.type = 'button';
    const save = node('button', 'btn', '保存する');
    save.type = 'button';
    actions.append(cancel, save);
    dialog.appendChild(actions);
    const close = () => overlay.remove();
    cancel.onclick = close;
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    overlay.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });

    save.onclick = async () => {
      const displayName = name.value.trim();
      if (!displayName) return toast('表示名を入力してください');
      const websiteUrl = cleanUrl(website.value);
      const socialInputs = [sx, instagram, discord, line];
      if ((website.value.trim() && !websiteUrl) || socialInputs.some(input => input.value.trim() && !cleanUrl(input.value))) {
        return toast('URLは http:// または https:// で始まる有効なURLを入力してください');
      }
      save.disabled = true;
      save.textContent = '保存中…';
      try {
        const payload = {
          name: displayName,
          bio: bio.value.trim(),
          link: websiteUrl,
          socials: {
            x: cleanUrl(sx.value), instagram: cleanUrl(instagram.value),
            discord: cleanUrl(discord.value), line: cleanUrl(line.value)
          },
          avatar: imageState.avatar,
          bannerImage: imageState.bannerImage,
          statusText: status.value.trim(),
          category: category.value,
          location: location.value.trim(),
          accentColor: accent.value,
          coverColor: cover.value,
          fieldVisibility: {
            bio: bioVisibility.value,
            website: websiteVisibility.value,
            location: locationVisibility.value
          }
        };
        await window.Kuro.api.updateMe(payload);
        try {
          const data = localData();
          if (data && data.user) {
            (data.stories || []).forEach(story => {
              if (String(story.uid) === String(data.user.id)) {
                story.name = displayName;
                story.avatar = imageState.avatar;
              }
            });
            if(window.KuroLocalDB&&typeof window.KuroLocalDB.write==='function')window.KuroLocalDB.write(data);else localStorage.setItem(STORE_KEY,JSON.stringify(data));
          }
        } catch (_) {}
        close();
        toast('プロフィールを保存しました');
        window.Kuro.openProfile((window.Kuro.me || {}).handle);
      } catch (error) {
        toast(error && error.message ? error.message : '保存できませんでした');
        save.disabled = false;
        save.textContent = '保存する';
      }
    };
    document.body.appendChild(overlay);
    name.focus();
  }

  function miniPost(post, userMap) {
    const card = node('article', 'kuro-profile-mini-post');
    const user = userMap.get(String(post.uid)) || {};
    card.appendChild(node('small', null, (post.name || user.name || 'ユーザー') +
      ((post.handle || user.handle) ? '  @' + (post.handle || user.handle) : '') +
      (post.parent ? ' ・返信' : '')));
    card.appendChild(node('p', null, post.text || (post.img ? '画像を投稿しました' : '')));
    const imageUrl = safeImage(post.img);
    if (imageUrl) {
      const image = node('img');
      image.src = imageUrl;
      image.alt = '投稿画像';
      image.loading = 'lazy';
      card.appendChild(image);
    }
    return card;
  }

  function showExtraTab(kind, button) {
    const tabs = $('#ptabs');
    const body = $('#pbody');
    const grid = $('#grid');
    const content = $('#kuro-profile-tab-content');
    if (!tabs || !body || !grid || !content) return;
    tabs.querySelectorAll('button').forEach(tab => tab.classList.toggle('on', tab === button));
    body.style.display = 'none';
    grid.style.display = 'none';
    content.hidden = false;
    content.replaceChildren();
    customTab = kind;
    const data = localData();
    if (!data || !data.user) {
      content.appendChild(node('div', 'kuro-profile-empty', 'プロフィールのローカルデータがありません'));
      return;
    }
    const selectedUser = viewedUser || window.Kuro.me || data.user;
    const userId = selectedUser.id || data.user.id;
    const userMap = new Map([data.user, ...(data.users || [])].map(user => [String(user.id), user]));
    const items = (data.posts || []).filter(post => kind === 'replies'
      ? String(post.uid) === String(userId) && !!post.parent
      : !!selectedUser.isMe && !!post.liked && !post.parent);
    items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    items.forEach(post => content.appendChild(miniPost(post, userMap)));
    if (!items.length) content.appendChild(node('div', 'kuro-profile-empty',
      kind === 'replies' ? '返信はまだありません' : (selectedUser.isMe ? 'いいねした投稿はまだありません' : 'このプロフィールのいいねは表示できません')));
  }

  function setupTabs() {
    const tabs = $('#ptabs');
    if (!tabs || tabs.dataset.kuroProfileTabs === '1') return;
    const original = [...tabs.querySelectorAll('button')];
    if (original.length < 2) return;
    tabs.dataset.kuroProfileTabs = '1';
    const replies = node('button', null, '返信');
    replies.type = 'button';
    replies.addEventListener('click', () => showExtraTab('replies', replies));
    tabs.insertBefore(replies, original[1]);
    const likes = node('button', null, 'いいね');
    likes.type = 'button';
    likes.addEventListener('click', () => showExtraTab('likes', likes));
    tabs.appendChild(likes);
    const content = node('div', 'kuro-profile-tab-content');
    content.id = 'kuro-profile-tab-content';
    content.hidden = true;
    $('#grid')?.after(content);
    original.forEach(button => button.addEventListener('click', () => { customTab = ''; content.hidden = true; }));
  }

  function connectApi() {
    const api = window.Kuro && window.Kuro.api;
    if (!api || typeof api.user !== 'function' || api.user.__kuroProfileWrapped) return;
    const original = api.user.bind(api);
    const wrapped = async handle => {
      const user = await original(handle);
      viewedUser = user || null;
      return user;
    };
    wrapped.__kuroProfileWrapped = true;
    api.user = wrapped;
  }

  function boot() {
    if (started) return;
    started = true;
    addStyles();
    connectApi();
    setupTabs();
    document.addEventListener('click', event => {
      const target = event.target && event.target.closest ? event.target.closest('#editbtn') : null;
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openEditor();
    }, true);
    const profile = $('#view-profile');
    if (profile) {
      const targets = ['#pname', '#pid', '#pbio', '#plink', '#pavatar'];
      const profileObserver = new MutationObserver(() => requestAnimationFrame(enhanceProfile));
      targets.forEach(selector => {
        const target = $(selector, profile);
        if (target) profileObserver.observe(target, { childList: true, subtree: true, characterData: true });
      });
      enhanceProfile();
    }
    window.addEventListener('kuro-sns-ready', () => {
      connectApi();
      setupTabs();
      enhanceProfile();
    });
    window.addEventListener('kuro-sns-api-ready', connectApi);
  }
  boot();
})();
/* KURO SNS shared engagement, story and saved-post UI. */
(function () {
  "use strict";

  const db = () => window.kuroSNSDB || null;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  const toast = message => {
    if (typeof window.showToast === "function") window.showToast(message);
    else console.info("[KURO SNS]", message);
  };

  async function request(path, action, payload, method) {
    const client = db();
    if (!client) throw new Error("ログイン機能の準備ができていません。ページを再読み込みしてください。");
    const session = await client.auth.getSession();
    if (session?.error) throw session.error;
    const token = session?.data?.session?.access_token;
    if (!token) throw new Error("この操作にはKUROアカウントでのログインが必要です。");
    const headers = { accept: "application/json", Authorization: "Bearer " + token };
    let url = path;
    const options = { method: method || "GET", credentials: "same-origin", cache: "no-store", headers };
    if (options.method === "GET") {
      const params = new URLSearchParams({ action: String(action || "") });
      Object.entries(payload || {}).forEach(([key, value]) => {
        if (value !== undefined && value !== null) params.set(key, String(value));
      });
      url += "?" + params.toString();
    } else {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify({ ...(payload || {}), action: String(action || "") });
    }
    const response = await fetch(url, options);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result?.error || "KURO SNSの処理に失敗しました。");
    return result;
  }

  let stories = [];
  let storyIndex = 0;
  let storyGroups = [];
  let isBookmarksView = false;
  let activePreviewUrl = "";

  function ensureStoryRail() {
    if (document.getElementById("kuroStoriesSection")) return;
    const feed = document.getElementById("postFeed");
    if (!feed) return;
    const header = feed.parentElement?.querySelector(":scope > .flex.justify-between.items-center.mb-5");
    const section = document.createElement("section");
    section.id = "kuroStoriesSection";
    section.className = "kuro-stories-section";
    section.innerHTML =
      '<div class="kuro-stories-heading"><div><h2>ストーリー</h2><p>投稿から24時間で自動的に消えます</p></div>' +
      '<button type="button" class="kuro-story-create" data-kuro-story-create>＋ 作成</button></div>' +
      '<div id="kuroStoriesRail" class="kuro-stories-rail" aria-label="ストーリー一覧"></div>';
    if (header?.parentNode) header.parentNode.insertBefore(section, header);
    else feed.parentNode.insertBefore(section, feed);
    ensureStoryModals();
  }

  function ensureStoryModals() {
    if (!document.getElementById("kuroStoryComposeModal")) {
      const compose = document.createElement("div");
      compose.id = "kuroStoryComposeModal";
      compose.className = "kuro-feature-modal hidden";
      compose.innerHTML =
        '<section class="kuro-feature-dialog" role="dialog" aria-modal="true" aria-labelledby="kuroStoryComposeTitle">' +
          '<header><h2 id="kuroStoryComposeTitle">ストーリーを作成</h2><button type="button" data-kuro-modal-close aria-label="閉じる">×</button></header>' +
          '<label for="kuroStoryText">テキスト（160文字まで）</label>' +
          '<textarea id="kuroStoryText" maxlength="160" rows="4" placeholder="今の気分や出来事をシェアしよう"></textarea>' +
          '<label for="kuroStoryImage">画像（1枚・任意）</label>' +
          '<input id="kuroStoryImage" type="file" accept="image/jpeg,image/png,image/webp">' +
          '<div id="kuroStoryImagePreview" class="kuro-story-image-preview"></div>' +
          '<p class="kuro-feature-help">ストーリーは作成から24時間後に表示されなくなります。</p>' +
          '<div class="kuro-feature-actions"><button type="button" data-kuro-modal-close>キャンセル</button><button type="button" data-kuro-story-submit>投稿する</button></div>' +
        '</section>';
      document.body.appendChild(compose);
      compose.addEventListener("click", event => {
        if (event.target === compose || event.target.closest("[data-kuro-modal-close]")) closeCompose();
      });
      compose.querySelector("[data-kuro-story-submit]").addEventListener("click", createStory);
      compose.querySelector("#kuroStoryImage").addEventListener("change", previewStoryImage);
    }
    if (!document.getElementById("kuroStoryViewerModal")) {
      const viewer = document.createElement("div");
      viewer.id = "kuroStoryViewerModal";
      viewer.className = "kuro-feature-modal hidden";
      viewer.innerHTML =
        '<section class="kuro-feature-dialog kuro-story-viewer" role="dialog" aria-modal="true" aria-label="ストーリー">' +
          '<header><div><strong data-kuro-story-owner></strong><small data-kuro-story-date></small></div><button type="button" data-kuro-modal-close aria-label="閉じる">×</button></header>' +
          '<div class="kuro-story-viewer-content"><div data-kuro-story-media></div><p data-kuro-story-content></p></div>' +
          '<footer><button type="button" data-kuro-story-prev>前へ</button><button type="button" data-kuro-story-delete>削除</button><button type="button" data-kuro-story-next>次へ</button></footer>' +
        '</section>';
      document.body.appendChild(viewer);
      viewer.addEventListener("click", event => {
        if (event.target === viewer || event.target.closest("[data-kuro-modal-close]")) closeStoryViewer();
      });
      viewer.querySelector("[data-kuro-story-prev]").addEventListener("click", () => showStory(storyIndex - 1));
      viewer.querySelector("[data-kuro-story-next]").addEventListener("click", () => showStory(storyIndex + 1));
      viewer.querySelector("[data-kuro-story-delete]").addEventListener("click", deleteCurrentStory);
    }
    if (!document.getElementById("kuroBookmarksButton")) {
      const feed = document.getElementById("postFeed");
      const header = feed?.parentElement?.querySelector(":scope > .flex.justify-between.items-center.mb-5");
      if (header) {
        const button = document.createElement("button");
        button.id = "kuroBookmarksButton";
        button.type = "button";
        button.className = "kuro-bookmarks-view";
        button.textContent = "▣ 保存した投稿";
        button.addEventListener("click", toggleBookmarksView);
        const controls = header.querySelector("button");
        if (controls?.parentNode) controls.parentNode.insertBefore(button, controls);
        else header.appendChild(button);
      }
    }
  }

  function openCompose() {
    const client = db();
    if (!client) return;
    client.auth.getUser().then(({ data, error }) => {
      if (error || !data?.user) {
        toast("ストーリーを作成するにはログインしてください。");
        window.openAuthModal?.("signin");
        return;
      }
      ensureStoryModals();
      const modal = document.getElementById("kuroStoryComposeModal");
      modal?.classList.remove("hidden");
      document.getElementById("kuroStoryText").value = "";
      document.getElementById("kuroStoryImage").value = "";
      document.getElementById("kuroStoryImagePreview").innerHTML = "";
      if (activePreviewUrl) URL.revokeObjectURL(activePreviewUrl);
      activePreviewUrl = "";
    }).catch(error => toast(error.message || "ログイン状態を確認できません。"));
  }

  function closeCompose() {
    const modal = document.getElementById("kuroStoryComposeModal");
    modal?.classList.add("hidden");
    const input = document.getElementById("kuroStoryImage");
    if (input) input.value = "";
    const preview = document.getElementById("kuroStoryImagePreview");
    if (preview) preview.innerHTML = "";
    if (activePreviewUrl) URL.revokeObjectURL(activePreviewUrl);
    activePreviewUrl = "";
  }

  function previewStoryImage() {
    const input = document.getElementById("kuroStoryImage");
    const box = document.getElementById("kuroStoryImagePreview");
    if (activePreviewUrl) URL.revokeObjectURL(activePreviewUrl);
    activePreviewUrl = "";
    box.innerHTML = "";
    const file = input?.files?.[0];
    if (!file) return;
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      input.value = "";
      toast("JPEG・PNG・WebP形式で、12MB以下の画像を選択してください。");
      return;
    }
    activePreviewUrl = URL.createObjectURL(file);
    const image = document.createElement("img");
    image.src = activePreviewUrl;
    image.alt = "ストーリー画像のプレビュー";
    box.appendChild(image);
  }

  async function createStory(event) {
    const button = event.currentTarget;
    const content = document.getElementById("kuroStoryText").value.trim();
    const file = document.getElementById("kuroStoryImage").files?.[0] || null;
    if (!content && !file) {
      toast("テキストか画像を追加してください。");
      return;
    }
    button.disabled = true;
    button.textContent = "投稿中…";
    let uploaded = [];
    try {
      if (file) {
        if (!window.KuroSNSMedia?.upload) throw new Error("画像機能を読み込めません。ページを再読み込みしてください。");
        uploaded = await window.KuroSNSMedia.upload(db(), "post", "", [file]);
      }
      await request("/api/kuro-d1/social", "create-story", { content, media: uploaded }, "POST");
      closeCompose();
      await loadStories();
      toast("ストーリーを投稿しました。");
    } catch (error) {
      if (uploaded.length) await window.KuroSNSMedia?.remove?.(db(), uploaded);
      toast(error.message || "ストーリーを投稿できませんでした。");
    } finally {
      button.disabled = false;
      button.textContent = "投稿する";
    }
  }

  async function loadStories() {
    ensureStoryRail();
    const rail = document.getElementById("kuroStoriesRail");
    if (!rail) return;
    try {
      const client = db();
      const auth = await client?.auth.getUser();
      if (auth?.error || !auth?.data?.user) {
        stories = [];
        renderStories();
        return;
      }
      const result = await request("/api/kuro-d1/social", "stories", {}, "GET");
      stories = Array.isArray(result.stories) ? result.stories : [];
      renderStories();
    } catch (error) {
      rail.innerHTML = '<span class="kuro-stories-empty">ストーリーを読み込めませんでした。更新してください。</span>';
      console.warn("KURO SNS story load failed", error);
    }
  }

  function renderStories() {
    const rail = document.getElementById("kuroStoriesRail");
    if (!rail) return;
    const map = new Map();
    stories.forEach((story, index) => {
      const id = String(story.user_id || "");
      if (!map.has(id)) map.set(id, { user: story, index, count: 0 });
      map.get(id).count++;
    });
    storyGroups = Array.from(map.values());
    if (!storyGroups.length) {
      rail.innerHTML = '<span class="kuro-stories-empty">まだストーリーはありません。最初の投稿をしてみよう。</span>';
      return;
    }
    rail.innerHTML = storyGroups.map(group => {
      const story = group.user;
      const name = story.display_name || story.username || "KUROユーザー";
      const avatar = safeImage(story.avatar_url);
      return '<button type="button" class="kuro-story-person" data-kuro-story-index="' + group.index + '">' +
        '<span class="kuro-story-avatar">' + (avatar ? '<img src="' + esc(avatar) + '" alt="">' : '<span>♙</span>') + '</span>' +
        '<span class="kuro-story-name">' + esc(name) + '</span>' +
        (group.count > 1 ? '<span class="kuro-story-count">' + group.count + '</span>' : '') +
        '</button>';
    }).join("");
    rail.querySelectorAll("[data-kuro-story-index]").forEach(button => {
      button.addEventListener("click", () => openStory(Number(button.dataset.kuroStoryIndex)));
    });
  }

  function safeImage(value) {
    try {
      const url = new URL(String(value || ""), location.href);
      return url.protocol === "https:" || url.origin === location.origin ? url.href : "";
    } catch (_) { return ""; }
  }

  function openStory(index) {
    if (!stories.length) return;
    storyIndex = Math.max(0, Math.min(stories.length - 1, index));
    document.getElementById("kuroStoryViewerModal")?.classList.remove("hidden");
    showStory(storyIndex);
  }

  function showStory(index) {
    if (!stories.length) return closeStoryViewer();
    storyIndex = Math.max(0, Math.min(stories.length - 1, index));
    const story = stories[storyIndex];
    const viewer = document.getElementById("kuroStoryViewerModal");
    const name = story.display_name || story.username || "KUROユーザー";
    const date = new Date(story.created_at);
    viewer.querySelector("[data-kuro-story-owner]").textContent = name;
    viewer.querySelector("[data-kuro-story-date]").textContent =
      Number.isNaN(date.getTime()) ? "" : date.toLocaleString("ja-JP");
    viewer.querySelector("[data-kuro-story-content]").textContent = story.content || "";
    const media = viewer.querySelector("[data-kuro-story-media]");
    media.innerHTML = window.KuroSNSMedia?.renderPublic(story.media, "story") || "";
    viewer.querySelector("[data-kuro-story-prev]").disabled = storyIndex <= 0;
    viewer.querySelector("[data-kuro-story-next]").disabled = storyIndex >= stories.length - 1;
    const deleteButton = viewer.querySelector("[data-kuro-story-delete]");
    db()?.auth.getUser().then(({ data }) => {
      deleteButton.hidden = String(data?.user?.id || "") !== String(story.user_id || "");
    }).catch(() => { deleteButton.hidden = true; });
  }

  function closeStoryViewer() {
    document.getElementById("kuroStoryViewerModal")?.classList.add("hidden");
  }

  async function deleteCurrentStory() {
    const story = stories[storyIndex];
    if (!story) return;
    if (!window.confirm("このストーリーを削除しますか？")) return;
    try {
      await request("/api/kuro-d1/social", "delete-story", { storyId: story.id }, "POST");
      stories.splice(storyIndex, 1);
      renderStories();
      if (!stories.length) closeStoryViewer();
      else showStory(Math.min(storyIndex, stories.length - 1));
      toast("ストーリーを削除しました。");
    } catch (error) {
      toast(error.message || "ストーリーを削除できませんでした。");
    }
  }

  function attachPostActions() {
    const feed = document.getElementById("postFeed");
    if (!feed) return;
    feed.querySelectorAll("article[data-post-card]").forEach(card => {
      if (card.dataset.kuroFeatureReady === "1") return;
      const bar = card.querySelector("[data-like-post-id]")?.parentElement;
      if (!bar) return;
      const postId = String(card.getAttribute("data-post-card") || "");
      const bookmark = document.createElement("button");
      bookmark.type = "button";
      bookmark.className = "kuro-post-feature-button";
      bookmark.dataset.kuroBookmarkId = postId;
      bookmark.setAttribute("aria-pressed", card.dataset.kuroBookmarked === "true" ? "true" : "false");
      const repost = document.createElement("button");
      repost.type = "button";
      repost.className = "kuro-post-feature-button";
      repost.dataset.kuroRepostId = postId;
      repost.setAttribute("aria-pressed", card.dataset.kuroReposted === "true" ? "true" : "false");
      bar.append(bookmark, repost);
      card.dataset.kuroFeatureReady = "1";
      syncPostButtons(card);
    });
  }

  function syncPostButtons(card) {
    if (!card) return;
    const saved = card.dataset.kuroBookmarked === "true";
    const reposted = card.dataset.kuroReposted === "true";
    const bookmark = card.querySelector("[data-kuro-bookmark-id]");
    const repost = card.querySelector("[data-kuro-repost-id]");
    if (bookmark) {
      bookmark.textContent = saved ? "▣ 保存済み" : "▢ 保存";
      bookmark.setAttribute("aria-pressed", String(saved));
      bookmark.classList.toggle("is-active", saved);
    }
    if (repost) {
      const count = Number(card.dataset.kuroRepostCount || 0);
      repost.textContent = (reposted ? "↻ リポスト済み" : "↻ リポスト") + (count ? " " + count : "");
      repost.setAttribute("aria-pressed", String(reposted));
      repost.classList.toggle("is-active", reposted);
    }
  }

  async function toggleBookmark(button) {
    const card = button.closest("[data-post-card]");
    if (!card) return;
    const next = card.dataset.kuroBookmarked !== "true";
    button.disabled = true;
    try {
      const result = await request("/api/kuro-d1/sns-posts", "toggle-bookmark",
        { postId: button.dataset.kuroBookmarkId, bookmarked: next }, "POST");
      card.dataset.kuroBookmarked = String(!!result.bookmarked);
      syncPostButtons(card);
      toast(result.bookmarked ? "投稿を保存しました。" : "保存を解除しました。");
      if (isBookmarksView && !result.bookmarked) card.remove();
    } catch (error) {
      toast(error.message || "保存状態を変更できませんでした。");
    } finally { button.disabled = false; }
  }

  async function toggleRepost(button) {
    const card = button.closest("[data-post-card]");
    if (!card) return;
    const next = card.dataset.kuroReposted !== "true";
    button.disabled = true;
    try {
      const result = await request("/api/kuro-d1/sns-posts", "toggle-repost",
        { postId: button.dataset.kuroRepostId, reposted: next }, "POST");
      card.dataset.kuroReposted = String(!!result.reposted);
      card.dataset.kuroRepostCount = String(Number(result.repost_count || 0));
      syncPostButtons(card);
      toast(result.reposted ? "リポストしました。" : "リポストを取り消しました。");
    } catch (error) {
      toast(error.message || "リポストできませんでした。");
    } finally { button.disabled = false; }
  }

  async function toggleBookmarksView() {
    const button = document.getElementById("kuroBookmarksButton");
    if (!button) return;
    if (isBookmarksView) {
      isBookmarksView = false;
      button.textContent = "▣ 保存した投稿";
      window.loadPostsFromSupabase?.();
      return;
    }
    button.disabled = true;
    try {
      const result = await request("/api/kuro-d1/sns-posts", "bookmarks", {}, "GET");
      isBookmarksView = true;
      button.textContent = "← みんなの投稿へ戻る";
      window.renderPosts?.(Array.isArray(result.posts) ? result.posts : []);
      const empty = document.getElementById("postEmptyState");
      if (empty && (!result.posts || !result.posts.length)) {
        empty.querySelector("p")?.replaceChildren(document.createTextNode("保存した投稿はまだありません。"));
        empty.classList.remove("hidden");
      }
    } catch (error) {
      toast(error.message || "保存した投稿を読み込めませんでした。");
    } finally { button.disabled = false; }
  }

  function init() {
    ensureStoryRail();
    attachPostActions();
    const feed = document.getElementById("postFeed");
    if (feed && !feed.dataset.kuroFeatureObserver) {
      feed.dataset.kuroFeatureObserver = "1";
      new MutationObserver(attachPostActions).observe(feed, { childList: true, subtree: true });
      feed.addEventListener("click", event => {
        const save = event.target.closest("[data-kuro-bookmark-id]");
        if (save && feed.contains(save)) { event.preventDefault(); event.stopPropagation(); toggleBookmark(save); return; }
        const repost = event.target.closest("[data-kuro-repost-id]");
        if (repost && feed.contains(repost)) { event.preventDefault(); event.stopPropagation(); toggleRepost(repost); }
      });
    }
    document.addEventListener("click", event => {
      if (event.target.closest("[data-kuro-story-create]")) openCompose();
    });
    const client = db();
    if (client?.auth?.onAuthStateChange) {
      client.auth.onAuthStateChange(() => window.setTimeout(loadStories, 0));
    }
    loadStories();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
  window.KuroSNSFeatures = { loadStories, openCompose, toggleBookmarksView };
})();

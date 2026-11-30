(() => {
  "use strict";

  const GAME_ID = "d5cb7d40-5c7e-4b41-a2a6-f0db55a87b7d";
  const ctx = window.KURO_WORLD_CONTEXT;
  if (!ctx || !window.KuroGames) return;

  const others = window.KURO_WORLD_OTHERS instanceof Map
    ? window.KURO_WORLD_OTHERS
    : new Map();
  window.KURO_WORLD_OTHERS = others;

  let room = null;
  let worldId = "";
  let ownUserId = "";
  let ready = false;
  let loading = false;
  let capturing = false;
  let flushPromise = null;
  let flushTimer = 0;
  let noteTimer = 0;
  let lastPresenceAt = 0;
  let lastSentPosition = null;
  let lastFrameAt = 0;
  const pendingBlocks = new Map();
  const queuedRemoteBlocks = [];

  function showNote(message, duration = 1900) {
    const element = document.getElementById("note");
    if (!element) return;
    element.textContent = String(message || "");
    element.hidden = false;
    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      element.hidden = true;
      noteTimer = 0;
    }, Math.max(600, Number(duration) || 1900));
  }

  function blockKey(x, y, z) {
    return x + ctx.N * (z + ctx.N * y);
  }

  function decodeBlockKey(key) {
    const y = Math.floor(key / (ctx.N * ctx.N));
    const rest = key - y * ctx.N * ctx.N;
    const z = Math.floor(rest / ctx.N);
    return { x: rest - z * ctx.N, y, z };
  }

  function applyBlocks(changes) {
    if (!Array.isArray(changes)) return;
    window.KURO_WORLD_APPLYING = true;
    try {
      for (const change of changes) {
        const key = Number(change && change.key);
        const value = Number(change && change.value);
        if (!Number.isSafeInteger(key) || key < 0 || key >= ctx.N * ctx.N * ctx.TOP ||
            !Number.isInteger(value) || value < 0 || value > 255) continue;
        const point = decodeBlockKey(key);
        if (!ctx.isInside(point.x, point.y, point.z)) continue;
        ctx.applyBlock(point.x, point.y, point.z, value);
      }
    } finally {
      window.KURO_WORLD_APPLYING = false;
    }
  }

  function scheduleFlush() {
    if (flushTimer || !ready || !pendingBlocks.size) return;
    flushTimer = setTimeout(() => {
      flushTimer = 0;
      void flushBlocks();
    }, 400);
  }

  async function flushBlocks() {
    if (!ready || !room || !worldId || !pendingBlocks.size) return;
    if (flushPromise) return flushPromise;
    const batch = Array.from(pendingBlocks.entries()).slice(0, 120);
    batch.forEach(([key]) => pendingBlocks.delete(key));
    const changes = batch.map(([key, value]) => ({ key, value }));
    const task = (async () => {
      try {
        await KuroGames.world.saveBlocks(changes, { worldId });
        await room.send("world-blocks", { changes }).catch(error => {
          console.warn("[KURO world] block broadcast failed after save", error);
        });
      } catch (error) {
        batch.forEach(([key, value]) => pendingBlocks.set(key, value));
        showNote("地形データを再保存中…");
        console.warn("[KURO world] block save failed", error);
      }
    })();
    flushPromise = task;
    try {
      await task;
    } finally {
      if (flushPromise === task) flushPromise = null;
      if (pendingBlocks.size) scheduleFlush();
    }
  }

  async function flushAllBlocks() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = 0;
    }
    while (pendingBlocks.size && ready && room) {
      if (flushPromise) await flushPromise;
      if (!pendingBlocks.size) break;
      const before = pendingBlocks.size;
      await flushBlocks();
      if (pendingBlocks.size >= before && !flushPromise) break;
    }
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = 0;
    }
  }

  window.KURO_WORLD_ON_BLOCK_CHANGE = (x, y, z, value) => {
    if (!capturing || window.KURO_WORLD_APPLYING || !ctx.isInside(x, y, z)) return;
    if (ctx.shouldSyncBlockValue && !ctx.shouldSyncBlockValue(value)) return;
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < 0 || numeric > 255) return;
    pendingBlocks.set(blockKey(x, y, z), numeric);
    scheduleFlush();
  };

  function removeRemotePlayer(id) {
    const player = others.get(id);
    if (!player) return;
    ctx.scene.remove(player.g);
    ctx.scene.remove(player.tag);
    if (player.tag && player.tag.material && player.tag.material.map) player.tag.material.map.dispose();
    if (player.tag && player.tag.material) player.tag.material.dispose();
    others.delete(id);
  }

  function ensureRemotePlayer(member) {
    const id = String(member && member.userId || "");
    if (!id || id === ownUserId) return null;
    const name = String(member.displayName || member.username || "プレイヤー").slice(0, 24);
    let player = others.get(id);
    if (!player) {
      const avatar = ctx.makeAvatar();
      const tag = ctx.makeNameTag(name);
      avatar.visible = false;
      tag.visible = false;
      player = {
        g: avatar,
        tag,
        nm: name,
        body: { p: avatar.position, h: 1.7 },
        t: null,
        r: 0,
        dimension: 0,
        hasPosition: false,
        skinApplied: false
      };
      ctx.scene.add(avatar);
      ctx.scene.add(tag);
      others.set(id, player);
    } else if (player.nm !== name) {
      ctx.scene.remove(player.tag);
      if (player.tag.material && player.tag.material.map) player.tag.material.map.dispose();
      if (player.tag.material) player.tag.material.dispose();
      player.tag = ctx.makeNameTag(name);
      player.nm = name;
      ctx.scene.add(player.tag);
    }
    return player;
  }

  function updateRoster(players) {
    const active = new Set();
    (players || []).forEach(member => {
      const id = String(member && member.userId || "");
      if (!id || id === ownUserId) return;
      active.add(id);
      ensureRemotePlayer(member);
    });
    Array.from(others.keys()).forEach(id => {
      if (!active.has(id)) removeRemotePlayer(id);
    });
    showNote("共有ワールド · " + ((players || []).length) + "/35人");
    lastSentPosition = null;
  }

  function receivePresence(event) {
    if (!event || event.from === ownUserId || !event.data) return;
    const data = event.data;
    const x = Number(data.x), y = Number(data.y), z = Number(data.z);
    if (![x, y, z].every(Number.isFinite) ||
        x < 0 || x >= ctx.N || z < 0 || z >= ctx.N ||
        y < 0 || y >= ctx.TOP + 8) return;
    const player = others.get(String(event.from));
    if (!player) return;

    if (!player.skinApplied && data.skin && ctx.makeAvatar) {
      const replacement = ctx.makeAvatar(data.skin);
      replacement.visible = player.g.visible;
      ctx.scene.remove(player.g);
      player.g = replacement;
      player.body = { p: replacement.position, h: 1.7 };
      ctx.scene.add(replacement);
      player.skinApplied = true;
    }
    player.t = { x, y, z };
    player.r = Number(data.yaw) || 0;
    player.dimension = Number(data.dimension) === 1 ? 1 : 0;
    player.hasPosition = true;
  }

  function showRemoteChat(event) {
    const text = String(event && event.data && event.data.text || "").trim().slice(0, 100);
    if (!text || text.startsWith("/")) return;
    const sender = room && room.getPlayers().find(player => player.userId === String(event.from || ""));
    const name = String(sender && sender.displayName || "プレイヤー").slice(0, 24);
    const log = document.getElementById("chatlog");
    if (!log) return;
    const line = document.createElement("div");
    line.textContent = name + ": " + text;
    log.appendChild(line);
    while (log.children.length > 6) log.firstChild.remove();
    setTimeout(() => line.remove(), 9000);
  }

  document.addEventListener("submit", event => {
    if (!event.target || event.target.id !== "chatform") return;
    const input = document.getElementById("chatText");
    const text = String(input && input.value || "").trim().slice(0, 100);
    if (!room || !text || text.startsWith("/")) return;
    room.send("world-chat", { text }).catch(error => {
      console.warn("[KURO world] chat send failed", error);
    });
  }, true);

  function tick(now) {
    const dt = lastFrameAt ? Math.min(0.05, (now - lastFrameAt) / 1000) : 0.016;
    lastFrameAt = now;
    others.forEach(player => {
      if (!player.hasPosition || player.dimension !== ctx.dimension || !player.t) {
        player.g.visible = false;
        player.tag.visible = false;
        return;
      }
      player.g.visible = true;
      player.tag.visible = true;
      player.g.position.x += (player.t.x - player.g.position.x) * Math.min(1, dt * 8);
      player.g.position.y += (player.t.y - player.g.position.y) * Math.min(1, dt * 8);
      player.g.position.z += (player.t.z - player.g.position.z) * Math.min(1, dt * 8);
      player.g.rotation.y += Math.atan2(
        Math.sin(player.r - player.g.rotation.y),
        Math.cos(player.r - player.g.rotation.y)
      ) * Math.min(1, dt * 9);
      player.tag.position.set(
        player.g.position.x,
        player.g.position.y + 2.25,
        player.g.position.z
      );
    });

    if (room && !ctx.titleOpen && now - lastPresenceAt >= 450) {
      const p = ctx.player;
      const skin = ctx.skin || {};
      const current = {
        x: p.p.x, y: p.p.y, z: p.p.z,
        yaw: p.g.rotation.y || 0, dimension: ctx.dimension,
        skin: {
          skin: skin.skin, hat: skin.hat, shirt: skin.shirt,
          pants: skin.pants, style: skin.style, face: skin.face, cape: skin.cape
        }
      };
      const old = lastSentPosition;
      const moved = !old ||
        Math.hypot(current.x - old.x, current.y - old.y, current.z - old.z) > 0.045 ||
        Math.abs(Math.atan2(Math.sin(current.yaw - old.yaw), Math.cos(current.yaw - old.yaw))) > 0.035 ||
        old.dimension !== current.dimension;
      if (moved) {
        lastPresenceAt = now;
        lastSentPosition = current;
        room.send("world-player", current).catch(() => {});
      }
    }
    requestAnimationFrame(tick);
  }

  async function connect(nextWorldId, nextRoom) {
    const selectedId = String(nextWorldId || "");
    if (!selectedId || !nextRoom || !nextRoom.room || !nextRoom.room.id) {
      throw new Error("参加するワールド情報を確認できません。");
    }
    if (worldId === selectedId && room === nextRoom) return;
    room = nextRoom;
    worldId = selectedId;
    ready = false;
    capturing = true;
    loading = true;
    pendingBlocks.clear();
    queuedRemoteBlocks.length = 0;
    const authUser = await KuroGames.auth.getUser();
    const profile = await KuroGames.auth.getProfile();
    ownUserId = String(authUser && authUser.id || "");
    if (!ownUserId) throw new Error("KUROアカウントを確認できません。");
    const username = String(profile && profile.username || "").trim();
    if (username && ctx.setUsername) ctx.setUsername(username.slice(0, 24));

    room.onPlayersChange(updateRoster);
    room.onMessage(event => {
      if (!event || !event.data) return;
      if (event.type === "world-player") receivePresence(event);
      else if (event.type === "world-blocks" && Array.isArray(event.data.changes)) {
        if (loading) queuedRemoteBlocks.push(event.data.changes);
        else applyBlocks(event.data.changes);
      } else if (event.type === "world-chat") showRemoteChat(event);
    });

    const saved = await KuroGames.world.getBlocks({ worldId, limit: 5000 });
    applyBlocks(saved);
    applyBlocks(Array.from(pendingBlocks.entries()).map(([key, value]) => ({ key, value })));
    queuedRemoteBlocks.forEach(applyBlocks);
    queuedRemoteBlocks.length = 0;
    loading = false;
    ready = true;
    scheduleFlush();
    updateRoster(room.getPlayers());
    const p = ctx.player;
    room.send("world-player", {
      x: p.p.x, y: p.p.y, z: p.p.z,
      yaw: p.g.rotation.y || 0, dimension: ctx.dimension,
      skin: {
        skin: ctx.skin && ctx.skin.skin, hat: ctx.skin && ctx.skin.hat, shirt: ctx.skin && ctx.skin.shirt,
        pants: ctx.skin && ctx.skin.pants, style: ctx.skin && ctx.skin.style,
        face: ctx.skin && ctx.skin.face, cape: ctx.skin && ctx.skin.cape
      }
    }).catch(() => {});
    showNote("「" + String((room.room && room.room.game_data && room.room.game_data.name) || "ワールド") + "」に接続しました");
  }

  window.KURO_WORLD_CONNECT = connect;
  requestAnimationFrame(tick);
  window.addEventListener("pagehide", () => {
    capturing = false;
    const wasReady = ready;
    ready = false;
    void (async () => {
      if (wasReady) {
        ready = true;
        await flushAllBlocks();
        ready = false;
      }
      if (room) await room.leave();
    })();
  });
})();

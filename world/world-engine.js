import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js";

const $ = (selector) => document.querySelector(selector);
const CONFIG = window.KURO_WORLD_CONFIG || {};
const WORLD_SOCKET_PROTOCOL = "kuro-world";

let scene, camera, renderer, clock, localAvatar, socket, currentUser;
let socketPlayerId = "";
let yaw = 0, pitch = 0.22, cameraDistance = 7.5, lastSend = 0, lastSent = null;
let firstPerson = false;
let flying = false;
let lastSpaceTap = 0;
let connected = false, animationFrame = 0, disposed = false;
const keys = new Set();
const remotes = new Map();
const remoteTargets = new Map();
const movement = new THREE.Vector3();
const cameraTarget = new THREE.Vector3();
const lookTarget = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const held = new Set();
const clockDelta = { value: 0 };
const statusEl = $("#worldStatus");
const countEl = $("#onlineCount");
const rosterEl = $("#worldRoster");
const toastEl = $("#worldToast");
const chatList = $("#worldChatList");
const chatInput = $("#worldChatInput");

function setStatus(message, state = "neutral") {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.dataset.state = state;
}
function toast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}
function showUpdateNotice(message) {
  let notice = document.getElementById("worldUpdateNotice");
  if (!notice) {
    notice = document.createElement("div");
    notice.id = "worldUpdateNotice";
    notice.setAttribute("role", "status");
    notice.style.cssText = "position:fixed;z-index:10000;top:16px;left:50%;transform:translateX(-50%);width:min(560px,calc(100vw - 28px));display:flex;align-items:center;gap:12px;padding:13px 15px;border:1px solid rgba(147,164,255,.55);border-radius:14px;background:rgba(18,25,45,.96);color:#fff;box-shadow:0 12px 36px rgba(0,0,0,.3);font:600 14px/1.5 system-ui,sans-serif;";
    const label = document.createElement("span");
    label.className = "world-update-message";
    label.style.cssText = "flex:1;min-width:0;";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "再接続する";
    button.style.cssText = "flex:none;border:0;border-radius:9px;padding:9px 12px;background:#7787ff;color:#fff;font-weight:700;cursor:pointer;";
    button.addEventListener("click", () => window.location.reload());
    notice.append(label, button);
    document.body.append(notice);
  }
  const label = notice.querySelector(".world-update-message");
  if (label) label.textContent = message;
  notice.hidden = false;
}
function randomColor(seed) {
  const palette = [0x7c83ff, 0x43b9a4, 0xf3a65b, 0xd77aa8, 0x65a9e8, 0x9b83d8];
  return palette[Math.abs(Number(seed) || 0) % palette.length];
}
function makeMaterial(color, roughness = 0.8) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
}
function box(parent, x, y, z, w, h, d, color, opts = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), makeMaterial(color, opts.roughness ?? 0.85));
  mesh.position.set(x, y, z);
  mesh.castShadow = !!opts.shadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function cylinder(parent, x, y, z, rt, rb, h, color, segments = 12) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segments), makeMaterial(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function sphere(parent, x, y, z, radius, color, segments = 12) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, segments, Math.max(8, segments - 2)), makeMaterial(color));
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function makeNameTag(name, accent = "#dbeafe") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(13,20,36,.78)";
  ctx.beginPath();
  ctx.roundRect(12, 12, 488, 104, 48);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = "700 42px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(name || "KURO USER").slice(0, 18), 256, 65);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(2.35, 0.59, 1);
  sprite.position.y = 2.45;
  return sprite;
}
function makeAvatar(name, color, isLocal = false) {
  const group = new THREE.Group();
  const mainColor = color || randomColor(name?.length || 0);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.78, 4, 8), makeMaterial(mainColor));
  body.position.y = 0.9;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);
  const head = sphere(group, 0, 1.72, 0, 0.31, 0xffd9b5, 14);
  head.material.roughness = 0.92;
  const hair = sphere(group, 0, 1.91, -0.035, 0.315, isLocal ? 0x27344d : 0x35405c, 12);
  hair.scale.set(1, 0.52, 1);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.045, 0.025), makeMaterial(0x27344d));
  face.position.set(0, 1.69, 0.29);
  group.add(face);
  group.add(makeNameTag(name, isLocal ? "#9ba3ff" : "#83d8c7"));
  group.userData.body = body;
  group.userData.name = name;
  return group;
}
function addTree(x, z, scale = 1) {
  const g = new THREE.Group();
  cylinder(g, 0, 0.65 * scale, 0, 0.12 * scale, 0.17 * scale, 1.3 * scale, 0x8d6549, 8);
  sphere(g, 0, 1.55 * scale, 0, 0.82 * scale, 0x4e987c, 9);
  sphere(g, -0.38 * scale, 1.36 * scale, 0.08 * scale, 0.55 * scale, 0x69ad86, 9);
  sphere(g, 0.35 * scale, 1.43 * scale, -0.08 * scale, 0.58 * scale, 0x397f6a, 9);
  g.position.set(x, 0, z);
  scene.add(g);
}
function addBuilding(x, z, width, depth, height, color, roofColor) {
  const g = new THREE.Group();
  box(g, 0, height / 2, 0, width, height, depth, color, { shadow: true });
  box(g, 0, height + 0.12, 0, width + 0.3, 0.24, depth + 0.3, roofColor, { shadow: true });
  box(g, 0, 1.35, depth / 2 + 0.012, width * 0.55, 1.7, 0.08, 0x9bd5dc);
  box(g, -width * 0.28, height * 0.55, depth / 2 + 0.07, 0.09, 0.95, 0.08, 0x4a5b72);
  box(g, width * 0.28, height * 0.55, depth / 2 + 0.07, 0.09, 0.95, 0.08, 0x4a5b72);
  g.position.set(x, 0, z);
  scene.add(g);
}
function createWorld() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9bc9dc);
  scene.fog = new THREE.Fog(0x9bc9dc, 36, 105);
  camera = new THREE.PerspectiveCamera(58, 1, 0.1, 180);
  renderer = new THREE.WebGLRenderer({ canvas: $("#worldCanvas"), antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia("(max-width: 760px)").matches ? 1.35 : 1.8));
  renderer.shadowMap.enabled = !matchMedia("(max-width: 760px)").matches;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  clock = new THREE.Clock();

  scene.add(new THREE.HemisphereLight(0xe6f6ff, 0x54705e, 2.05));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.25);
  sun.position.set(-18, 32, 12);
  sun.castShadow = renderer.shadowMap.enabled;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -34;
  sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 34;
  sun.shadow.camera.bottom = -34;
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), makeMaterial(0x8eb99b));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Central plaza and paths.
  cylinder(scene, 0, 0.07, 0, 17, 17, 0.14, 0xd6d5c7, 48);
  cylinder(scene, 0, 0.13, 0, 8.5, 8.5, 0.12, 0xe8e2cf, 40);
  box(scene, 0, 0.08, -23, 7, 0.16, 30, 0xd8d4c7);
  box(scene, 0, 0.08, 23, 7, 0.16, 30, 0xd8d4c7);
  box(scene, -23, 0.08, 0, 30, 0.16, 7, 0xd8d4c7);
  box(scene, 23, 0.08, 0, 30, 0.16, 7, 0xd8d4c7);

  // Fountain.
  cylinder(scene, 0, 0.28, 0, 3.4, 3.7, 0.42, 0x9daeb0, 32);
  cylinder(scene, 0, 0.51, 0, 2.8, 2.8, 0.08, 0x6db9d0, 32);
  cylinder(scene, 0, 0.9, 0, 0.48, 0.68, 0.82, 0xd8d5c9, 16);
  sphere(scene, 0, 1.48, 0, 0.38, 0x77cbe0, 12);

  // Low-poly civic buildings around the plaza.
  addBuilding(-21, -21, 10, 8, 7, 0xe7d6bd, 0x8d9da2);
  addBuilding(21, -21, 10, 8, 9, 0xd7e2e4, 0x697f96);
  addBuilding(-21, 21, 10, 8, 6, 0xf0d2c4, 0xb47d75);
  addBuilding(21, 21, 10, 8, 8, 0xe4e3ce, 0x779b83);
  addBuilding(0, -34, 14, 8, 8, 0xe6e4d9, 0x647d9a);

  // Gardens, lamps and benches.
  for (const [x, z] of [[-12,-12],[12,-12],[-12,12],[12,12],[-30,0],[30,0],[0,30]]) {
    addTree(x, z, 0.9 + (Math.abs(x + z) % 3) * 0.06);
    cylinder(scene, x + 2.3, 1.5, z + 1.8, 0.08, 0.1, 3, 0x59677a, 8);
    sphere(scene, x + 2.3, 3.05, z + 1.8, 0.22, 0xffe7a3, 10);
  }
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const x = Math.cos(a) * 13.4, z = Math.sin(a) * 13.4;
    const bench = new THREE.Group();
    box(bench, 0, 0.55, 0, 2.2, 0.18, 0.65, 0x8a6349);
    box(bench, 0, 0.93, -0.25, 2.2, 0.65, 0.16, 0x8a6349);
    box(bench, -0.8, 0.28, 0, 0.14, 0.55, 0.14, 0x465367);
    box(bench, 0.8, 0.28, 0, 0.14, 0.55, 0.14, 0x465367);
    bench.position.set(x, 0, z);
    bench.rotation.y = -a;
    scene.add(bench);
  }

  // Soft cloud-like sky decorations.
  for (let i = 0; i < 9; i++) {
    const cloud = new THREE.Group();
    const x = ((i * 19) % 70) - 35;
    const z = ((i * 27) % 70) - 35;
    sphere(cloud, 0, 0, 0, 2.3, 0xf3fbff, 10);
    sphere(cloud, 1.6, 0.2, 0.3, 1.55, 0xf3fbff, 10);
    sphere(cloud, -1.5, 0.1, -0.2, 1.45, 0xf3fbff, 10);
    cloud.position.set(x, 20 + (i % 3) * 2, z);
    scene.add(cloud);
  }

  localAvatar = makeAvatar(currentUser?.name || "YOU", 0x6875ef, true);
  localAvatar.position.set(0, 0, 8);
  scene.add(localAvatar);
  resize();
  window.addEventListener("resize", resize, { passive: true });
  bindControls();
  animate();
}
function resize() {
  if (!renderer || !camera) return;
  const canvas = renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
function toggleFlight() {
  flying = !flying;
  localAvatar.userData.jumpVelocity = 0;
  if (!flying) localAvatar.position.y = Math.max(0, localAvatar.position.y);
  updateFlightControls();
  toast(flying ? "飛行モード ON ・ Spaceで上昇 / Shiftで下降" : "飛行モード OFF");
}
function updateFlightControls() {
  const button = document.getElementById("worldFlyToggle");
  const up = document.getElementById("worldFlyUp");
  const down = document.getElementById("worldFlyDown");
  if (button) {
    button.textContent = flying ? "飛行をやめる" : "✈ 飛行する";
    button.style.background = flying ? "#278b69" : "#5367d8";
    button.setAttribute("aria-pressed", String(flying));
  }
  // 上下操作は飛行モード中だけ表示する。
  if (up) up.hidden = !flying;
  if (down) down.hidden = !flying;
}
function bindControls() {
  window.addEventListener("keydown", (e) => {
    if (["KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space","ShiftLeft","ShiftRight"].includes(e.code)) {
      if (!/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) e.preventDefault();
      if (e.code === "Space" && !e.repeat) {
        const now = performance.now();
        if (now - lastSpaceTap < 320) {
          toggleFlight();
          lastSpaceTap = 0;
        } else {
          lastSpaceTap = now;
          if (!flying && localAvatar.position.y < 0.05) localAvatar.userData.jumpVelocity = 5.4;
        }
      }
      keys.add(e.code);
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => { keys.clear(); held.clear(); });
  const canvas = renderer.domElement;
  let dragging = false, lastX = 0, lastY = 0;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") return;
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    yaw -= (e.clientX - lastX) * 0.006;
    pitch = THREE.MathUtils.clamp(pitch + (e.clientY - lastY) * 0.003, -0.08, 0.75);
    lastX = e.clientX; lastY = e.clientY;
  });
  canvas.addEventListener("pointerup", () => dragging = false);
  canvas.addEventListener("pointercancel", () => dragging = false);

  document.querySelectorAll("[data-move]").forEach((button) => {
    const key = button.dataset.move;
    const start = (e) => { e.preventDefault(); held.add(key); button.classList.add("pressed"); };
    const stop = (e) => { e.preventDefault(); held.delete(key); button.classList.remove("pressed"); };
    button.addEventListener("pointerdown", start);
    button.addEventListener("pointerup", stop);
    button.addEventListener("pointerleave", stop);
    button.addEventListener("pointercancel", stop);
  });
  const lookPad = $("#lookPad");
  if (lookPad) {
    let last = null;
    lookPad.addEventListener("pointerdown", (e) => { last = {x:e.clientX,y:e.clientY}; lookPad.setPointerCapture?.(e.pointerId); });
    lookPad.addEventListener("pointermove", (e) => {
      if (!last) return;
      yaw -= (e.clientX-last.x)*0.009;
      pitch = THREE.MathUtils.clamp(pitch+(e.clientY-last.y)*0.005,-0.08,0.75);
      last = {x:e.clientX,y:e.clientY};
    });
    ["pointerup","pointercancel","pointerleave"].forEach(type=>lookPad.addEventListener(type,()=>last=null));
  }
  $("#jumpButton")?.addEventListener("click", () => {
    const now = performance.now();
    if (now - lastSpaceTap < 320) { toggleFlight(); lastSpaceTap = 0; }
    else { lastSpaceTap = now; if (!flying && localAvatar.position.y < 0.05) localAvatar.userData.jumpVelocity = 5.4; }
  });
  // Touch-friendly creative flight controls for phones and tablets.
  if (!document.getElementById("worldFlightControls")) {
    const panel = document.createElement("div");
    panel.id = "worldFlightControls";
    panel.style.cssText = "position:fixed;z-index:40;right:max(14px,env(safe-area-inset-right));bottom:calc(max(18px,env(safe-area-inset-bottom)) + 72px);display:flex;flex-direction:column;align-items:stretch;gap:7px;";
    const makeButton = (id, label, background) => {
      const button = document.createElement("button");
      button.id = id; button.type = "button"; button.textContent = label;
      button.style.cssText = "border:0;border-radius:12px;padding:10px 13px;background:" + background + ";color:#fff;font:700 13px system-ui,sans-serif;box-shadow:0 4px 14px #0004;touch-action:none;";
      button.style.minWidth = "112px";
      button.style.cursor = "pointer";
      panel.append(button); return button;
    };
    const toggle = makeButton("worldFlyToggle", "飛行する", "#5367d8");
    toggle.addEventListener("click", toggleFlight);
    const up = makeButton("worldFlyUp", "▲ 上昇", "#34445f");
    const down = makeButton("worldFlyDown", "▼ 下降", "#34445f");
    up.hidden = true;
    down.hidden = true;
    const bindHold = (button, key) => {
      const start = (event) => { event.preventDefault(); held.add(key); };
      const stop = (event) => { event.preventDefault(); held.delete(key); };
      button.addEventListener("pointerdown", start);
      ["pointerup","pointercancel","pointerleave"].forEach(type => button.addEventListener(type, stop));
    };
    bindHold(up, "flyUp"); bindHold(down, "flyDown");
    document.body.append(panel);
    updateFlightControls();
  }
  $("#viewModeToggle")?.addEventListener("click", () => {
    firstPerson = !firstPerson;
    localAvatar.visible = !firstPerson;
    const button = $("#viewModeToggle");
    if (button) button.textContent = firstPerson ? "三人称へ" : "一人称へ";
    toast(firstPerson ? "一人称視点" : "三人称視点");
  });
  $("#emoteButton")?.addEventListener("click", () => toast("エモート機能は次の段階で追加します"));
  $("#worldExit")?.addEventListener("click", leaveWorld);
  $("#worldChatForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = String(chatInput?.value || "").trim().slice(0, 120);
    if (!text) return;
    if (!connected || !socket || socket.readyState !== WebSocket.OPEN) { addChatLine("SYSTEM", "ワールドに接続してからチャットできます。"); return; }
    socket.send(JSON.stringify({ type: "chat", text }));
    addChatLine(currentUser.name, text, true);
    chatInput.value = "";
  });
  $("#chatToggle")?.addEventListener("click", () => $("#worldChat")?.classList.toggle("open"));
}
function addChatLine(name, text, own = false) {
  if (!chatList) return;
  const line = document.createElement("div");
  line.className = "chat-line" + (own ? " own" : "");
  const label = document.createElement("b"); label.textContent = name;
  const body = document.createElement("span"); body.textContent = text;
  line.append(label, body); chatList.append(line);
  while (chatList.children.length > 40) chatList.firstElementChild.remove();
  chatList.scrollTop = chatList.scrollHeight;
}
function spawnRemote(number, data = {}) {
  if (remotes.has(number)) {
    const old = remotes.get(number);
    if (data.name && old.userData.name !== data.name) {
      scene.remove(old);
      remotes.delete(number);
    } else return old;
  }
  const name = String(data.name || ("Player " + number)).slice(0, 18);
  const avatar = makeAvatar(name, Number(data.color) || randomColor(number));
  avatar.position.set(Number(data.x) || 0, 0, Number(data.z) || 0);
  avatar.rotation.y = Number(data.yaw) || 0;
  scene.add(avatar);
  remotes.set(number, avatar);
  remoteTargets.set(number, {x:avatar.position.x,z:avatar.position.z,yaw:avatar.rotation.y,updated:performance.now()});
  renderRoster();
  return avatar;
}
function renderRoster() {
  if (!rosterEl) return;
  const people = [{name:currentUser?.name || "YOU", self:true}, ...[...remotes.values()].map(a=>({name:a.userData.name}))];
  rosterEl.replaceChildren();
  people.slice(0, 12).forEach(person => {
    const row = document.createElement("div");
    row.className = "roster-person";
    const dot = document.createElement("i");
    const name = document.createElement("span");
    name.textContent = person.name;
    row.append(dot,name);
    if (person.self) { const you=document.createElement("small"); you.textContent="YOU"; row.append(you); }
    rosterEl.append(row);
  });
  if (people.length > 12) {
    const more = document.createElement("small"); more.textContent = "ほか " + (people.length - 12) + " 人"; rosterEl.append(more);
  }
}
function updateCount() {
  const count = connected ? remotes.size + 1 : 0;
  if (countEl) countEl.textContent = String(count);
  const mirror = $("#onlineCountMirror");
  if (mirror) mirror.textContent = String(count);
}
function updateRemotePlayer(player) {
  const sessionId = String(player?.id || "");
  if (!sessionId || sessionId === socketPlayerId) return;
  spawnRemote(sessionId, {
    name: player.name,
    color: randomColor(player.userId?.length || sessionId.length),
    x: player.x,
    z: player.z,
    yaw: player.yaw
  });
  const target = remoteTargets.get(sessionId);
  if (target) {
    target.x = Number(player.x) || 0;
    target.z = Number(player.z) || 0;
    target.yaw = Number(player.yaw) || 0;
    target.updated = performance.now();
  }
}
function removeRemotePlayer(playerId) {
  const id = String(playerId || "");
  const avatar = remotes.get(id);
  if (avatar) scene.remove(avatar);
  remotes.delete(id);
  remoteTargets.delete(id);
  updateCount();
  renderRoster();
}
function handleRealtimeMessage(raw) {
  let message;
  try { message = JSON.parse(raw); } catch (_) { return; }
  if (!message || typeof message.type !== "string") return;
  if (message.type === "welcome") {
    socketPlayerId = String(message.playerId || "");
    updateCount();
  } else if (message.type === "snapshot") {
    (Array.isArray(message.players) ? message.players : []).forEach(updateRemotePlayer);
    updateCount();
    renderRoster();
  } else if (message.type === "player:joined" || message.type === "player:update") {
    updateRemotePlayer(message.player);
    updateCount();
    renderRoster();
  } else if (message.type === "player:left") {
    removeRemotePlayer(message.playerId);
  } else if (message.type === "chat") {
    if (message.senderId !== socketPlayerId && typeof message.text === "string") {
      addChatLine(String(message.name || "KURO USER"), message.text.slice(0, 120));
    }
  } else if (message.type === "server:update") {
    showUpdateNotice(String(message.message || "ワールドが更新されました。再接続すると最新版が適用されます。"));
  } else if (message.type === "error") {
    toast(String(message.message || "ワールド通信エラー"));
  }
}
async function connectRealtime() {
  const endpoint = String(CONFIG.realtimeEndpoint || "").trim();
  if (!endpoint) {
    setStatus("Cloudflareリアルタイム通信のURLが未設定です", "warn");
    addChatLine("KURO WORLD", "リアルタイム通信の接続先を設定してください。");
    return;
  }
  try {
    const wsUrl = new URL(endpoint);
    const httpUrl = new URL(endpoint);
    if (wsUrl.protocol === "https:") wsUrl.protocol = "wss:";
    if (wsUrl.protocol === "http:") wsUrl.protocol = "ws:";
    if (httpUrl.protocol === "wss:") httpUrl.protocol = "https:";
    if (httpUrl.protocol === "ws:") httpUrl.protocol = "http:";
    const basePath = wsUrl.pathname.endsWith("/") ? wsUrl.pathname.slice(0, -1) : wsUrl.pathname;
    wsUrl.pathname = basePath + "/ws";
    wsUrl.searchParams.set("room", CONFIG.roomName || "kuro_world");

    setStatus("Cloudflare認証ゲートで接続を確認中…", "pending");
    const ticketResponse = await fetch(new URL(basePath + "/ticket", httpUrl.origin), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken: currentUser.accessToken }),
      cache: "no-store"
    });
    const ticketData = await ticketResponse.json().catch(() => ({}));
    if (!ticketResponse.ok || !/^[a-f0-9]{64}$/.test(String(ticketData.ticket || ""))) {
      throw new Error(ticketData.error || "Cloudflare認証チケットを発行できませんでした。");
    }
    wsUrl.searchParams.set("ticket", ticketData.ticket);

    setStatus("Cloudflare Durable Objectsに接続中…", "pending");
    // The long-lived Supabase access token is never sent in WebSocket headers or URLs.
    socket = new WebSocket(wsUrl.toString(), WORLD_SOCKET_PROTOCOL);
    socket.addEventListener("open", () => {
      connected = true;
      setStatus("Cloudflareリアルタイム接続中・KURO PLAZA", "success");
      renderRoster();
      updateCount();
      addChatLine("KURO WORLD", "ワールドに参加しました。");
    });
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string") handleRealtimeMessage(event.data);
    });
    socket.addEventListener("error", () => {
      if (!disposed) setStatus("Cloudflareワールド通信でエラーが発生しました", "error");
    });
    socket.addEventListener("close", (event) => {
      connected = false;
      socketPlayerId = "";
      remotes.forEach((avatar) => scene.remove(avatar));
      remotes.clear();
      remoteTargets.clear();
      renderRoster();
      updateCount();
      if (!disposed) setStatus("ワールド通信: " + (event.code === 1000 ? "切断されました" : "接続が終了しました"), "warn");
    });
  } catch (error) {
    console.error("Cloudflare realtime connection failed:", error);
    setStatus("ワールド接続に失敗: " + (error?.message || error), "error");
    addChatLine("SYSTEM", "KURO SNSログイン状態とCloudflareワールド通信の稼働状態を確認してください。");
  }
}
function sendPosition(now) {
  if (!connected || !socket || socket.readyState !== WebSocket.OPEN || now - lastSend < 50) return;
  const x = localAvatar.position.x, z = localAvatar.position.z, r = localAvatar.rotation.y;
  if (lastSent && Math.abs(x-lastSent.x)<0.012 && Math.abs(z-lastSent.z)<0.012 && Math.abs(r-lastSent.r)<0.018) return;
  lastSend = now; lastSent = {x,z,r};
  socket.send(JSON.stringify({ type: "move", x, z, yaw: r }));
}
function updateLocal(dt) {
  const forward = (keys.has("KeyW") || keys.has("ArrowUp") || held.has("forward") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") || held.has("back") ? 1 : 0);
  const side = (keys.has("KeyD") || keys.has("ArrowRight") || held.has("right") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") || held.has("left") ? 1 : 0);
  movement.set(side,0,forward);
  if (movement.lengthSq() > 0) {
    movement.normalize();
    const side = movement.x, forward = movement.z;
    const worldX = Math.cos(yaw) * side - Math.sin(yaw) * forward;
    const worldZ = -Math.sin(yaw) * side - Math.cos(yaw) * forward;
    const angle = Math.atan2(worldX, worldZ);
    const sprinting = keys.has("ShiftLeft") || keys.has("ShiftRight");
    const speed = flying ? 5.6 : (sprinting ? 5.6 : 4.3);
    localAvatar.position.x += worldX * speed * dt;
    localAvatar.position.z += worldZ * speed * dt;
    localAvatar.rotation.y = angle;
    localAvatar.userData.body.position.y = 0.9 + Math.sin(performance.now()*0.012)*0.035;
  } else {
    localAvatar.userData.body.position.y = THREE.MathUtils.damp(localAvatar.userData.body.position.y,0.9,10,dt);
  }
  localAvatar.position.x = THREE.MathUtils.clamp(localAvatar.position.x,-38,38);
  localAvatar.position.z = THREE.MathUtils.clamp(localAvatar.position.z,-38,38);
  if (flying) {
    const vertical = (keys.has("Space") || held.has("flyUp") ? 1 : 0) - (keys.has("ShiftLeft") || keys.has("ShiftRight") || held.has("flyDown") ? 1 : 0);
    localAvatar.position.y = THREE.MathUtils.clamp(localAvatar.position.y + vertical * 5.6 * dt, 0, 36);
    localAvatar.userData.jumpVelocity = 0;
  } else if (localAvatar.userData.jumpVelocity) {
    localAvatar.position.y += localAvatar.userData.jumpVelocity * dt;
    localAvatar.userData.jumpVelocity -= 14 * dt;
    if (localAvatar.position.y <= 0) { localAvatar.position.y = 0; localAvatar.userData.jumpVelocity = 0; }
  }
}
function updateCamera(dt) {
  const focus = localAvatar.position.clone().add(new THREE.Vector3(0, firstPerson ? 1.62 : 1.35, 0));
  if (firstPerson) {
    const direction = new THREE.Vector3(
      -Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch)
    );
    const desired = focus.clone();
    camera.position.lerp(desired, 1 - Math.exp(-14 * dt));
    camera.lookAt(focus.clone().add(direction.multiplyScalar(12)));
    return;
  }
  const horizontal = Math.cos(pitch) * cameraDistance;
  const desired = new THREE.Vector3(
    focus.x + Math.sin(yaw) * horizontal,
    focus.y + Math.sin(pitch) * cameraDistance + 1.1,
    focus.z + Math.cos(yaw) * horizontal
  );
  camera.position.lerp(desired, 1 - Math.exp(-7.5 * dt));
  camera.lookAt(focus);
}
function animate() {
  if (disposed) return;
  animationFrame = requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();
  updateLocal(dt);
  for (const [number, avatar] of remotes) {
    const target = remoteTargets.get(number);
    if (!target) continue;
    const alpha = 1 - Math.exp(-18 * dt);
    avatar.position.x = THREE.MathUtils.lerp(avatar.position.x,target.x,alpha);
    avatar.position.z = THREE.MathUtils.lerp(avatar.position.z,target.z,alpha);
    const delta = THREE.MathUtils.euclideanModulo(target.yaw-avatar.rotation.y+Math.PI,Math.PI*2)-Math.PI;
    avatar.rotation.y += delta * alpha;
    if (now - target.updated > 8000) {
      scene.remove(avatar); remotes.delete(number); remoteTargets.delete(number); renderRoster();
    }
  }
  updateCamera(dt);
  sendPosition(now);
  updateCount();
  renderer.render(scene,camera);
}
async function initAuth() {
  const configScript = document.createElement("script");
  configScript.src = "/kurosns/kuro-sns-config.js?v=20261207-sameorigin1";
  document.head.append(configScript);
  await new Promise((resolve,reject)=>{configScript.onload=resolve;configScript.onerror=reject;});
  await new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0";
    script.onload=resolve;script.onerror=reject;document.head.append(script);
  });
  const cfg = window.KURO_SNS_CONFIG;
  if (!cfg?.supabaseUrl || !cfg?.supabaseAnonKey) throw new Error("KURO SNSの認証設定を読み込めません。");
  const supabaseProxyFetch = async (input, init) => {
    const source = new Request(input, init);
    const sourceUrl = new URL(source.url);
    const proxyBase = new URL(cfg.supabaseUrl).pathname.replace(/\/$/, "");
    const relativePath = sourceUrl.pathname.startsWith(proxyBase) ? sourceUrl.pathname.slice(proxyBase.length) : sourceUrl.pathname;
    const target = cfg.apiBase + "/supabase-proxy" + relativePath + sourceUrl.search;
    const headers = new Headers(source.headers);
    const body = ["GET","HEAD"].includes(source.method) ? undefined : await source.arrayBuffer();
    return fetch(target,{method:source.method,headers,body,redirect:"manual"});
  };
  const db = window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{
    global:{fetch:supabaseProxyFetch},
    auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
  });
  const {data,error} = await db.auth.getSession();
  if (error) throw error;
  const user = data?.session?.user;
  if (!user || user.is_anonymous) {
    $("#worldLoginGate")?.classList.add("show");
    setStatus("ログインが必要です","warn");
    return null;
  }
  let profile = null;
  try {
    const result = await db.from("profiles").select("username,display_name,avatar_url").eq("id",user.id).maybeSingle();
    if (!result.error) profile = result.data;
  } catch (_) {}
  return {
    id:user.id,
    accessToken:data.session.access_token,
    handle:profile?.username || user.user_metadata?.handle || "",
    name:String(profile?.display_name || user.user_metadata?.display_name || user.user_metadata?.name || profile?.username || "KURO USER").slice(0,18)
  };
}
async function leaveWorld() {
  if (socket && socket.readyState < WebSocket.CLOSING) {
    try { socket.close(1000, "leave"); } catch (_) {}
  }
  socket = null;
  connected = false;
  window.location.href = "/kurosns/";
}
async function start() {
  try {
    setStatus("KURO SNSアカウントを確認中…","pending");
    currentUser = await initAuth();
    if (!currentUser) return;
    const userNameEl = $("#worldUserName");
    if (userNameEl) userNameEl.textContent = currentUser.name;
    createWorld();
    await connectRealtime();
    renderRoster();
  } catch (error) {
    console.error(error);
    setStatus("初期化エラー: " + (error?.message || error),"error");
    toast("KURO WORLDを初期化できませんでした。");
  }
}
window.addEventListener("pagehide", () => {
  disposed = true;
  cancelAnimationFrame(animationFrame);
  if (socket && socket.readyState < WebSocket.CLOSING) { try { socket.close(1000, "pagehide"); } catch (_) {} }
});
start();

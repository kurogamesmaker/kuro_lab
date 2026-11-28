(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  var gameEl = $('game'), canvas = $('c'), overlay = $('overlay'), hud = $('hud');

  function fail(msg) {
    $('ovTitle').textContent = '起動できませんでした';
    $('ovText').textContent = msg;
    $('go').hidden = true;
  }
  if (typeof THREE === 'undefined') { fail('3Dライブラリを読み込めませんでした。ページを再読み込みしてください。'); return; }
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  } catch (err) { fail('このブラウザでは3D表示(WebGL)が使えません。'); return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  var TAU = Math.PI * 2;
  var ARENA = 48, EYE = 1.7, S = 0.85;
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lerpAngle(a, b, t) { var d = b - a; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return a + d * t; }
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---------- scene, light, sky ---------- */
  var FOG = 0xcfe3f0;
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG);
  scene.fog = new THREE.Fog(FOG, 55, 210);
  var camera = new THREE.PerspectiveCamera(75, 1, 0.05, 450);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xdfeeff, 0x8d8a7a, 0.82));
  var sun = new THREE.DirectionalLight(0xfff1d6, 0.75);
  sun.position.set(30, 60, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -75; sun.shadow.camera.right = 75; sun.shadow.camera.top = 75; sun.shadow.camera.bottom = -75;
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 200;
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  var flashLight = new THREE.PointLight(0xffc880, 0, 10);
  flashLight.position.set(0.2, -0.1, -1);
  camera.add(flashLight);

  /* ---------- procedural textures ---------- */
  function canvasTex(w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  }
  function speckle(g, w, h, n, colors, max) {
    for (var i = 0; i < n; i++) {
      g.fillStyle = colors[Math.floor(Math.random() * colors.length)];
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * max, 1 + Math.random() * max);
    }
  }
  var asphaltTex = canvasTex(256, 256, function (g, w, h) {
    g.fillStyle = '#43464b'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 5500, ['rgba(255,255,255,0.07)', 'rgba(0,0,0,0.12)', 'rgba(200,200,215,0.05)'], 2);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
    for (var k = 0; k < 4; k++) {
      var x = Math.random() * w, y = Math.random() * h;
      g.beginPath(); g.moveTo(x, y);
      for (var j = 0; j < 6; j++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.2) * 30; g.lineTo(x, y); }
      g.stroke();
    }
  });
  asphaltTex.repeat.set(ARENA * 2 / 6, ARENA * 2 / 6);
  var grassTex = canvasTex(128, 128, function (g, w, h) {
    g.fillStyle = '#5c9552'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 1800, ['rgba(30,70,30,0.35)', 'rgba(150,200,110,0.30)', 'rgba(70,110,50,0.3)'], 2);
  });
  grassTex.repeat.set(120, 120);
  var concreteTex = canvasTex(256, 256, function (g, w, h) {
    g.fillStyle = '#a3a6a8'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 3500, ['rgba(255,255,255,0.10)', 'rgba(0,0,0,0.10)'], 2);
    for (var i = 0; i < 6; i++) {
      var gr = g.createRadialGradient(Math.random() * w, Math.random() * h, 2, Math.random() * w, Math.random() * h, 50);
      gr.addColorStop(0, 'rgba(60,55,45,0.18)'); gr.addColorStop(1, 'rgba(60,55,45,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 0, w, 3); g.fillRect(0, 0, 3, h);
    g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(0, 3, w, 2); g.fillRect(3, 0, 2, h);
  });
  function containerTex(color) {
    return canvasTex(256, 256, function (g, w, h) {
      g.fillStyle = color; g.fillRect(0, 0, w, h);
      for (var x = 0; x < w; x += 16) {
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, 0, 5, h);
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 5, 0, 3, h);
      }
      g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12);
      speckle(g, w, h, 1400, ['rgba(120,60,20,0.30)', 'rgba(0,0,0,0.18)', 'rgba(255,255,255,0.08)'], 3);
      for (var i = 0; i < 7; i++) {
        var gx = Math.random() * w, gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, 'rgba(30,20,10,0.30)'); gr.addColorStop(1, 'rgba(30,20,10,0)');
        g.fillStyle = gr; g.fillRect(gx, 0, 3 + Math.random() * 5, h);
      }
    });
  }
  var crateTex = canvasTex(128, 128, function (g, w, h) {
    g.fillStyle = '#b8864b'; g.fillRect(0, 0, w, h);
    for (var y = 0; y < h; y += 32) {
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y, w, 3);
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, y + 3, w, 2);
    }
    g.strokeStyle = 'rgba(70,40,15,0.30)'; g.lineWidth = 1;
    for (var i = 0; i < 40; i++) { var yy = Math.random() * h, xx = Math.random() * w; g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx + 20 + Math.random() * 30, yy + (Math.random() - 0.5) * 3); g.stroke(); }
    g.fillStyle = '#8d6232'; g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12); g.fillRect(0, 0, 12, h); g.fillRect(w - 12, 0, 12, h);
    g.strokeStyle = '#8d6232'; g.lineWidth = 12; g.beginPath(); g.moveTo(6, 6); g.lineTo(w - 6, h - 6); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
  });
  function barrelTex(color) {
    return canvasTex(128, 64, function (g, w, h) {
      g.fillStyle = color; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 10, w, 4); g.fillRect(0, h - 14, w, 4);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(w * 0.2, 0, 8, h);
      speckle(g, w, h, 300, ['rgba(0,0,0,0.2)', 'rgba(120,60,20,0.25)'], 2);
    });
  }
  var buildingTex = canvasTex(256, 256, function (g, w, h) {
    g.fillStyle = '#6f7d8b'; g.fillRect(0, 0, w, h);
    for (var y = 12; y < h; y += 32) for (var x = 12; x < w; x += 32) {
      g.fillStyle = Math.random() < 0.28 ? '#f6e3a1' : '#2e3a47'; g.fillRect(x, y, 18, 22);
    }
  });
  var barkTex = canvasTex(64, 64, function (g, w, h) {
    g.fillStyle = '#6b4a2b'; g.fillRect(0, 0, w, h);
    for (var x = 0; x < w; x += 8) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, 0, 2, h); }
  });
  var leafTex = canvasTex(64, 64, function (g, w, h) {
    g.fillStyle = '#3f8a3c'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 500, ['rgba(20,70,20,0.45)', 'rgba(140,210,100,0.35)'], 3);
  });
  var skyTex = canvasTex(1024, 512, function (g, w, h) {
    var gr = g.createLinearGradient(0, 0, 0, h * 0.5);
    gr.addColorStop(0, '#3d7fcf'); gr.addColorStop(0.55, '#86bff0'); gr.addColorStop(1, '#d5e8f2');
    g.fillStyle = gr; g.fillRect(0, 0, w, h * 0.5);
    g.fillStyle = '#cfe3f0'; g.fillRect(0, h * 0.5, w, h * 0.5);
    var sx = 0.405 * w, sy = 0.17 * h, sg = g.createRadialGradient(sx, sy, 2, sx, sy, 140);
    sg.addColorStop(0, 'rgba(255,255,240,1)'); sg.addColorStop(0.12, 'rgba(255,248,210,0.9)'); sg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = sg; g.fillRect(0, 0, w, h * 0.5);
  });
  skyTex.wrapS = THREE.ClampToEdgeWrapping; skyTex.wrapT = THREE.ClampToEdgeWrapping;
  var skyDome = new THREE.Mesh(new THREE.SphereGeometry(380, 28, 16), new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }));
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  function boxUV(geo, w, h, d, s) {
    var uv = geo.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (var f = 0; f < 6; f++) for (var v = 0; v < 4; v++) {
      var i = f * 4 + v; uv.setXY(i, uv.getX(i) * dims[f][0] / s, uv.getY(i) * dims[f][1] / s);
    }
    uv.needsUpdate = true; return geo;
  }

  /* ---------- ground ---------- */
  var ground = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2, ARENA * 2), new THREE.MeshLambertMaterial({ map: asphaltTex }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);
  var outer = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshLambertMaterial({ map: grassTex }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05; outer.receiveShadow = true;
  scene.add(outer);
  (function paintMarkings() {
    var px = 1024 / (ARENA * 2);
    var tex = canvasTex(1024, 1024, function (g, w, h) {
      g.clearRect(0, 0, w, h);
      for (var i = 0; i < 14; i++) {
        var x = Math.random() * w, y = Math.random() * h, r = 22 + Math.random() * 50, gr = g.createRadialGradient(x, y, 2, x, y, r);
        gr.addColorStop(0, 'rgba(10,10,12,0.30)'); gr.addColorStop(1, 'rgba(10,10,12,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
      g.strokeStyle = 'rgba(15,15,18,0.16)'; g.lineWidth = 9; g.lineCap = 'round';
      for (var s = 0; s < 6; s++) {
        var sx = Math.random() * w, sy = Math.random() * h, a = Math.random() * TAU;
        g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + Math.cos(a) * 160, sy + Math.sin(a) * 160, sx + Math.cos(a + 0.6) * 320, sy + Math.sin(a + 0.6) * 320); g.stroke();
      }
      g.strokeStyle = 'rgba(245,215,80,0.85)'; g.lineWidth = 6; g.setLineDash([]);
      g.strokeRect(2.2 * px, 2.2 * px, w - 4.4 * px, h - 4.4 * px);
      g.strokeStyle = 'rgba(245,245,240,0.8)'; g.lineWidth = 5; g.setLineDash([34, 26]);
      g.beginPath(); g.moveTo(w / 2, 4 * px); g.lineTo(w / 2, h - 4 * px); g.moveTo(4 * px, h / 2); g.lineTo(w - 4 * px, h / 2); g.stroke();
      g.setLineDash([]); g.strokeStyle = 'rgba(245,215,80,0.9)'; g.lineWidth = 8;
      g.beginPath(); g.arc(w / 2, h / 2, 9.5 * px, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(245,245,240,0.7)'; g.lineWidth = 4; g.beginPath(); g.arc(w / 2, h / 2, 8.4 * px, 0, TAU); g.stroke();
    });
    tex.repeat.set(1, 1); tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    var m = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2, ARENA * 2), new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.02; m.receiveShadow = true;
    scene.add(m);
  })();

  /* ---------- solids & props ---------- */
  var solids = [], placed = [];
  function reg(cx, cz, w, h, d) {
    solids.push({ minx: cx - w / 2, maxx: cx + w / 2, minz: cz - d / 2, maxz: cz + d / 2, miny: 0, maxy: h });
  }
  function shadowed(m, cast, receive) { m.castShadow = cast !== false; m.receiveShadow = receive !== false; return m; }
  function texBox(w, h, d, tex, tile, x, y, z) {
    var m = new THREE.Mesh(boxUV(new THREE.BoxGeometry(w, h, d), w, h, d, tile), new THREE.MeshLambertMaterial({ map: tex }));
    m.position.set(x, y, z); shadowed(m); scene.add(m); return m;
  }
  function free(cx, cz, hw, hd, margin) {
    if (Math.abs(cx) > ARENA - 6 - hw || Math.abs(cz) > ARENA - 6 - hd) return false;
    if (Math.hypot(cx, cz) - Math.max(hw, hd) < 12) return false;
    for (var i = 0; i < placed.length; i++) {
      var p = placed[i];
      if (Math.abs(cx - p.cx) < hw + p.hw + margin && Math.abs(cz - p.cz) < hd + p.hd + margin) return false;
    }
    return true;
  }
  function claim(cx, cz, hw, hd) { placed.push({ cx: cx, cz: cz, hw: hw, hd: hd }); }

  // perimeter walls
  var wallH = 6;
  function wall(cx, cz, w, d) { texBox(w, wallH, d, concreteTex, 4, cx, wallH / 2, cz); reg(cx, cz, w, wallH, d); }
  wall(0, -ARENA - 1, ARENA * 2 + 4, 2); wall(0, ARENA + 1, ARENA * 2 + 4, 2);
  wall(-ARENA - 1, 0, 2, ARENA * 2); wall(ARENA + 1, 0, 2, ARENA * 2);

  var containerColors = ['#b0382e', '#2f5f9e', '#3d7a4a', '#c9822b', '#6b6f77'];
  var containerTexes = containerColors.map(containerTex);
  function addContainer(cx, cz, alongX, ci, stack) {
    var w = alongX ? 6 : 2.4, d = alongX ? 2.4 : 6, h = 2.6;
    texBox(w, h, d, containerTexes[ci], 2.6, cx, h / 2, cz);
    if (stack) texBox(w, h, d, containerTexes[(ci + 2) % containerTexes.length], 2.6, cx + (Math.random() - 0.5) * 0.3, h * 1.5 + 0.01, cz);
    reg(cx, cz, w, stack ? h * 2 : h, d);
    claim(cx, cz, w / 2, d / 2);
  }
  function addCrate(cx, cz, stack) {
    var s = 1.2;
    texBox(s, s, s, crateTex, s, cx, s / 2, cz);
    if (stack) texBox(s, s, s, crateTex, s, cx + 0.05, s * 1.5, cz - 0.04);
    reg(cx, cz, s, stack ? s * 2 : s, s);
    claim(cx, cz, 0.6, 0.6);
  }
  function addBarrier(cx, cz, alongX) {
    var w = alongX ? 3 : 0.8, d = alongX ? 0.8 : 3, h = 1;
    texBox(w, h, d, concreteTex, 3, cx, h / 2, cz);
    reg(cx, cz, w, h, d);
    claim(cx, cz, w / 2, d / 2);
  }
  var barrelMats = ['#c0392b', '#2f6fb3', '#6b7078'].map(function (c) { return new THREE.MeshLambertMaterial({ map: barrelTex(c) }); });
  function addBarrel(cx, cz, mi) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 14), barrelMats[mi % barrelMats.length]);
    m.position.set(cx, 0.55, cz); shadowed(m); scene.add(m);
    reg(cx, cz, 0.84, 1.1, 0.84);
  }
  var barkMat = new THREE.MeshLambertMaterial({ map: barkTex }), leafMat = new THREE.MeshLambertMaterial({ map: leafTex });
  function addTree(x, z, sc, collide) {
    var g = new THREE.Group();
    var t = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.2, 0.5), barkMat); t.position.y = 1.6; g.add(t); if (collide) shadowed(t);
    var layers = [[4, 1.6, 2.4], [3.2, 1.5, 3.7], [2.2, 1.4, 4.9]];
    for (var i = 0; i < layers.length; i++) {
      var l = new THREE.Mesh(new THREE.BoxGeometry(layers[i][0], layers[i][1], layers[i][0]), leafMat);
      l.position.y = layers[i][2]; l.rotation.y = i * 0.5; g.add(l); if (collide) shadowed(l);
    }
    g.position.set(x, 0, z); g.scale.setScalar(sc); scene.add(g);
    if (collide) { reg(x, z, 0.6, 3.2, 0.6); claim(x, z, 0.5, 0.5); }
  }
  function addLamp(x, z) {
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 9, 8), new THREE.MeshLambertMaterial({ color: 0x59616c }));
    pole.position.set(x, 4.5, z); shadowed(pole); scene.add(pole);
    var arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.15, 0.2), new THREE.MeshLambertMaterial({ color: 0x59616c }));
    arm.position.set(x + (x > 0 ? -0.6 : 0.6), 9, z); scene.add(arm);
    var lamp = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.15, 0.35), new THREE.MeshBasicMaterial({ color: 0xfff2c0 }));
    lamp.position.set(x + (x > 0 ? -1.2 : 1.2), 8.9, z); scene.add(lamp);
    reg(x, z, 0.5, 9, 0.5); claim(x, z, 0.5, 0.5);
  }

  (function buildYard() {
    var R = rng(20261127), i, tries, cx, cz, alongX;
    addLamp(26, 26); addLamp(-26, 26); addLamp(26, -26); addLamp(-26, -26);
    var plan = [['container', 4], ['stack', 3], ['crate', 10], ['barrier', 7], ['barrels', 5], ['tree', 7]];
    for (var p = 0; p < plan.length; p++) {
      var kind = plan[p][0], count = plan[p][1], n = 0;
      tries = 0;
      while (n < count && tries < 300) {
        tries++;
        cx = (R() * 2 - 1) * (ARENA - 8); cz = (R() * 2 - 1) * (ARENA - 8); alongX = R() < 0.5;
        if (kind === 'container' || kind === 'stack') {
          if (!free(cx, cz, alongX ? 3 : 1.2, alongX ? 1.2 : 3, 3.5)) continue;
          addContainer(cx, cz, alongX, Math.floor(R() * containerColors.length), kind === 'stack');
        } else if (kind === 'crate') {
          if (!free(cx, cz, 0.8, 0.8, 2.5)) continue;
          addCrate(cx, cz, R() < 0.3);
          if (R() < 0.6 && free(cx + 1.4, cz, 0.6, 0.6, 0.2)) addCrate(cx + 1.4, cz, false);
        } else if (kind === 'barrier') {
          if (!free(cx, cz, alongX ? 1.6 : 0.6, alongX ? 0.6 : 1.6, 3)) continue;
          addBarrier(cx, cz, alongX);
        } else if (kind === 'barrels') {
          if (!free(cx, cz, 1.2, 1.2, 3)) continue;
          addBarrel(cx, cz, Math.floor(R() * 3)); addBarrel(cx + 0.9, cz + 0.1, Math.floor(R() * 3)); addBarrel(cx + 0.4, cz + 0.85, Math.floor(R() * 3));
          claim(cx, cz, 1.2, 1.2);
        } else if (kind === 'tree') {
          if (!free(cx, cz, 0.6, 0.6, 3)) continue;
          addTree(cx, cz, 1.3 + R() * 0.5, true);
        }
        n++;
      }
    }
    // skyline: trees outside the walls and distant buildings
    for (i = 0; i < 40; i++) {
      var ang = R() * TAU, rad = ARENA + 6 + R() * 50;
      addTree(Math.cos(ang) * rad, Math.sin(ang) * rad, 2.2 + R() * 1.6, false);
    }
    for (i = 0; i < 14; i++) {
      var a2 = (i / 14) * TAU + R() * 0.3, r2 = 105 + R() * 40;
      var bw = 14 + R() * 18, bh = 22 + R() * 34, bd = 14 + R() * 18;
      var b = new THREE.Mesh(boxUV(new THREE.BoxGeometry(bw, bh, bd), bw, bh, bd, 12), new THREE.MeshLambertMaterial({ map: buildingTex }));
      b.position.set(Math.cos(a2) * r2, bh / 2, Math.sin(a2) * r2); scene.add(b);
    }
  })();

  var clouds = [];
  (function buildClouds() {
    var R = rng(77), mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.9 });
    for (var i = 0; i < 14; i++) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(14 + R() * 18, 3, 7 + R() * 9), mat);
      m.position.set((R() * 2 - 1) * 200, 52 + R() * 16, (R() * 2 - 1) * 200);
      scene.add(m); clouds.push(m);
    }
  })();

  /* ---------- blocky characters ---------- */
  var faceCache = {};
  function faceTex(kind) {
    if (faceCache[kind]) return faceCache[kind];
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d');
    g.fillStyle = '#f2c23c'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#14181f'; g.strokeStyle = '#14181f'; g.lineCap = 'round';
    if (kind === 'angry') {
      g.fillRect(17, 26, 9, 10); g.fillRect(38, 26, 9, 10);
      g.lineWidth = 5; g.beginPath(); g.moveTo(12, 18); g.lineTo(28, 25); g.moveTo(52, 18); g.lineTo(36, 25); g.stroke();
      g.lineWidth = 4; g.beginPath(); g.arc(32, 54, 10, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    } else {
      g.fillRect(18, 20, 8, 12); g.fillRect(38, 20, 8, 12);
      g.lineWidth = 5; g.beginPath(); g.arc(32, 34, 17, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    }
    var t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    faceCache[kind] = t;
    return t;
  }

  function makeBlocky(o) {
    var mats = [], meshes = [];
    function M(c) { var m = new THREE.MeshLambertMaterial({ color: c }); mats.push(m); return m; }
    function box(w, h, d, m, part) {
      var me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      me.userData.part = part; me.castShadow = true; meshes.push(me); return me;
    }
    var skin = 0xf2c23c;
    var legH = 0.8 * S, legW = 0.38 * S, torsoH = 0.9 * S, torsoW = 0.8 * S, torsoD = 0.42 * S;
    var armW = 0.34 * S, armH = 0.9 * S, headS = 0.56 * S;
    var g = new THREE.Group();

    var torso = box(torsoW, torsoH, torsoD, M(o.shirt), 'body');
    torso.position.y = legH + torsoH / 2; g.add(torso);
    var vest = box(torsoW + 0.05, torsoH * 0.62, torsoD + 0.05, M(o.vest), 'body');
    vest.position.y = legH + torsoH * 0.6; g.add(vest);
    var belt = box(torsoW + 0.05, 0.09 * S, torsoD + 0.05, M(0x3b2f24), 'body');
    belt.position.y = legH + 0.07 * S; g.add(belt);

    var sm = M(skin);
    var fm = new THREE.MeshLambertMaterial({ map: faceTex(o.face) }); mats.push(fm);
    var head = box(headS, headS, headS, [sm, sm, sm, sm, fm, sm], 'head');
    head.position.y = legH + torsoH + headS / 2 + 0.02; g.add(head);
    if (o.helmet !== undefined) {
      var cap = box(headS * 1.1, headS * 0.3, headS * 1.1, M(o.helmet), 'head');
      cap.position.y = head.position.y + headS / 2 - headS * 0.11; g.add(cap);
      if (o.brim) { var br = box(headS * 1.1, headS * 0.06, headS * 0.35, M(o.helmet), 'head'); br.position.set(0, cap.position.y - headS * 0.12, headS * 0.62); g.add(br); }
    }

    function limb(x, y, w, h, colorTop, colorEnd, topFrac) {
      var piv = new THREE.Group(); piv.position.set(x, y, 0);
      var th = h * topFrac;
      var a = box(w, th, w, M(colorTop), 'body'); a.position.y = -th / 2; piv.add(a);
      if (topFrac < 1) { var b = box(w, h - th, w, M(colorEnd), 'body'); b.position.y = -th - (h - th) / 2; piv.add(b); }
      g.add(piv); return piv;
    }
    var legL = limb(-(legW / 2 + 0.01), legH, legW, legH, o.pants, o.pants, 1);
    var legR = limb((legW / 2 + 0.01), legH, legW, legH, o.pants, o.pants, 1);
    var sy = legH + torsoH - 0.04;
    var armL = limb(-(torsoW / 2 + armW / 2 + 0.01), sy, armW, armH, o.shirt, skin, 0.7);
    var armR = limb((torsoW / 2 + armW / 2 + 0.01), sy, armW, armH, o.shirt, skin, 0.7);

    var gun = new THREE.Group();
    var gb = new THREE.Mesh(new THREE.BoxGeometry(0.12 * S, 0.62 * S, 0.14 * S), new THREE.MeshLambertMaterial({ color: 0x2a2f3a }));
    gb.castShadow = true; gun.add(gb);
    var gm = new THREE.Mesh(new THREE.BoxGeometry(0.1 * S, 0.12 * S, 0.1 * S), new THREE.MeshLambertMaterial({ color: 0xf2c23c }));
    gm.position.set(0, 0.05 * S, 0.12 * S); gun.add(gm);
    gun.position.set(0, -armH - 0.12 * S, 0);
    armR.add(gun);

    return { group: g, head: head, torso: torso, legL: legL, legR: legR, armL: armL, armR: armR, mats: mats, meshes: meshes };
  }
  function setEmissive(ch, hex) { for (var i = 0; i < ch.mats.length; i++) ch.mats[i].emissive.setHex(hex); }
  function animateWalker(ch, walk, mv) {
    var sw = Math.sin(walk) * 0.9 * mv;
    ch.legL.rotation.x = sw; ch.legR.rotation.x = -sw; ch.armL.rotation.x = -sw * 0.8;
  }

  var avatar = makeBlocky({ shirt: 0x2f7de1, pants: 0x3a3f4b, face: 'smile', vest: 0xd9dde3, helmet: 0x1d4f94, brim: true });
  avatar.group.visible = false;
  scene.add(avatar.group);

  /* ---------- weapons ---------- */
  var WEAPONS = [
    { id: 'rifle', name: 'ブロックライフル', short: 'ライフル', mag: 30, reserve: 150, rate: 0.095, auto: true, dmg: 34, head: 3, pellets: 1, spread: 0.006, reload: 1.5,
      kick: 0.5, kickUp: 0.004, adsFov: 56, pickup: 40, hip: [0.3, -0.28, -0.55], ads: [0, -0.125, -0.45] },
    { id: 'pistol', name: 'ピストル', short: 'ピストル', mag: 12, reserve: Infinity, rate: 0.2, auto: false, dmg: 45, head: 3, pellets: 1, spread: 0.003, reload: 1.1,
      kick: 0.7, kickUp: 0.011, adsFov: 62, pickup: 0, hip: [0.26, -0.24, -0.5], ads: [0, -0.1, -0.42] },
    { id: 'shotgun', name: 'ショットガン', short: 'ショットガン', mag: 6, reserve: 36, rate: 0.85, auto: false, dmg: 15, head: 2, pellets: 9, spread: 0.05, reload: 2.1,
      kick: 1.3, kickUp: 0.028, adsFov: 64, pickup: 12, hip: [0.3, -0.28, -0.55], ads: [0, -0.12, -0.5] },
    { id: 'sniper', name: 'スナイパー', short: 'スナイパー', mag: 5, reserve: 25, rate: 1.2, auto: false, dmg: 140, head: 3, pellets: 1, spread: 0.0015, reload: 2.4,
      kick: 1.4, kickUp: 0.045, adsFov: 16, pickup: 5, scope: true, hip: [0.3, -0.28, -0.55], ads: [0, -0.15, -0.5] },
    { id: 'rocket', name: 'ロケットランチャー', short: 'ロケット', mag: 1, reserve: 9, rate: 1.0, auto: false, dmg: 0, head: 1, pellets: 1, spread: 0.0, reload: 2.2, rocket: true,
      kick: 1.6, kickUp: 0.05, adsFov: 62, pickup: 2, hip: [0.28, -0.24, -0.5], ads: [0.0, -0.15, -0.5] }
  ];

  var view = new THREE.Group();
  camera.add(view);
  var viewModels = [];
  (function buildViewModels() {
    var skin = 0xf2c23c, sleeve = 0x2f7de1;
    function make() { var g = new THREE.Group(); g.visible = false; view.add(g); return g; }
    function vb(g, w, h, d, c, x, y, z, rx, ry) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: c }));
      m.position.set(x, y, z); if (rx) m.rotation.x = rx; if (ry) m.rotation.y = ry; g.add(m); return m;
    }
    function vc(g, r, len, c, x, y, z) {
      var m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), new THREE.MeshLambertMaterial({ color: c }));
      m.rotation.x = Math.PI / 2; m.position.set(x, y, z); g.add(m); return m;
    }
    function hands(g, rx, ry, rz, lx, ly, lz) {
      vb(g, 0.13, 0.13, 0.5, sleeve, rx + 0.03, ry - 0.04, rz + 0.27, 0.2);
      vb(g, 0.12, 0.12, 0.12, skin, rx, ry, rz);
      vb(g, 0.12, 0.12, 0.5, sleeve, lx - 0.12, ly - 0.05, lz + 0.28, 0.1, 0.5);
      vb(g, 0.12, 0.12, 0.12, skin, lx, ly, lz);
    }
    function finish(g, mx, my, mz, size) {
      var mz2 = new THREE.Object3D(); mz2.position.set(mx, my, mz); g.add(mz2); g.muzzle = mz2;
      var fl = new THREE.Mesh(new THREE.BoxGeometry(size, size, 0.05), new THREE.MeshBasicMaterial({ color: 0xffe27a }));
      fl.position.set(mx, my, mz - 0.03); fl.visible = false; g.add(fl); g.flash = fl;
      viewModels.push(g);
    }
    var g;
    // rifle
    g = make();
    vb(g, 0.09, 0.13, 0.5, 0x2a2f3a, 0, 0, 0);
    vb(g, 0.05, 0.03, 0.42, 0x3a404d, 0, 0.08, -0.02);
    vb(g, 0.1, 0.1, 0.28, 0x3a404d, 0, -0.005, -0.28);
    vb(g, 0.04, 0.04, 0.2, 0x555c6b, 0, 0.02, -0.5);
    vb(g, 0.03, 0.05, 0.04, 0x14161b, 0, 0.12, -0.2);
    vb(g, 0.03, 0.05, 0.04, 0x14161b, 0, 0.12, 0.12);
    vb(g, 0.07, 0.2, 0.1, 0xd48a2c, 0, -0.15, 0.04, 0.15);
    vb(g, 0.07, 0.14, 0.3, 0x2a2f3a, 0, -0.02, 0.38);
    vb(g, 0.07, 0.14, 0.07, 0x2a2f3a, 0, -0.12, 0.2, 0.25);
    hands(g, 0.02, -0.09, 0.2, 0.0, -0.09, -0.3);
    finish(g, 0, 0.02, -0.62, 0.16);
    // pistol
    g = make();
    vb(g, 0.065, 0.08, 0.3, 0x555c6b, 0, 0.03, -0.05);
    vb(g, 0.06, 0.06, 0.28, 0x2a2f3a, 0, -0.03, -0.04);
    vb(g, 0.06, 0.16, 0.08, 0x2a2f3a, 0, -0.12, 0.08, 0.25);
    vb(g, 0.035, 0.035, 0.06, 0x111318, 0, 0.03, -0.22);
    vb(g, 0.02, 0.025, 0.02, 0x111318, 0, 0.085, -0.17);
    vb(g, 0.02, 0.025, 0.02, 0x111318, 0, 0.085, 0.08);
    hands(g, 0.0, -0.13, 0.09, 0.04, -0.14, 0.1);
    finish(g, 0, 0.03, -0.25, 0.11);
    // shotgun
    g = make();
    vc(g, 0.03, 0.8, 0x2a2f3a, 0, 0.03, -0.35);
    vc(g, 0.028, 0.6, 0x3a404d, 0, -0.025, -0.25);
    vb(g, 0.08, 0.12, 0.25, 0x2a2f3a, 0, 0, 0.12);
    vb(g, 0.09, 0.08, 0.22, 0x7a4a24, 0, -0.03, -0.32);
    vb(g, 0.07, 0.14, 0.35, 0x7a4a24, 0, -0.04, 0.4);
    vb(g, 0.02, 0.03, 0.02, 0xf2c23c, 0, 0.07, -0.74);
    hands(g, 0.0, -0.1, 0.2, 0.0, -0.06, -0.32);
    finish(g, 0, 0.03, -0.78, 0.22);
    // sniper
    g = make();
    vb(g, 0.07, 0.11, 0.8, 0x23272f, 0, 0, 0);
    vc(g, 0.022, 0.5, 0x2a2f3a, 0, 0.02, -0.62);
    vb(g, 0.05, 0.05, 0.08, 0x14161b, 0, 0.02, -0.9);
    vc(g, 0.04, 0.32, 0x15171c, 0, 0.13, -0.05);
    vc(g, 0.05, 0.04, 0x15171c, 0, 0.13, -0.22);
    vb(g, 0.02, 0.05, 0.04, 0x15171c, 0, 0.09, -0.12);
    vb(g, 0.02, 0.05, 0.04, 0x15171c, 0, 0.09, 0.06);
    vb(g, 0.03, 0.03, 0.08, 0xb8bcc4, 0.06, 0.03, 0.12);
    vb(g, 0.07, 0.15, 0.4, 0x3b4a3a, 0, -0.03, 0.5);
    vb(g, 0.06, 0.12, 0.1, 0x14161b, 0, -0.1, 0.05);
    hands(g, 0.0, -0.1, 0.26, 0.0, -0.07, -0.2);
    finish(g, 0, 0.02, -0.95, 0.2);
    // rocket launcher
    g = make();
    vc(g, 0.09, 0.9, 0x4b5a3a, 0, 0.02, -0.2);
    vb(g, 0.2, 0.2, 0.1, 0x2a2f3a, 0, 0.02, -0.68);
    vb(g, 0.16, 0.16, 0.08, 0x2a2f3a, 0, 0.02, 0.28);
    vb(g, 0.03, 0.08, 0.05, 0x14161b, 0, 0.14, -0.2);
    vb(g, 0.05, 0.14, 0.05, 0x2a2f3a, 0, -0.1, -0.15);
    vb(g, 0.05, 0.14, 0.05, 0x2a2f3a, 0, -0.1, 0.1);
    g.warhead = vb(g, 0.12, 0.12, 0.16, 0xff8a3d, 0, 0.02, -0.82);
    hands(g, 0.0, -0.17, 0.1, 0.0, -0.17, -0.15);
    finish(g, 0, 0.02, -0.92, 0.3);
  })();

  /* ---------- state ---------- */
  var state = 'menu', ovMode = 'menu', lockGranted = false, muted = false, thirdPerson = false;
  var keys = {}, mouse = { down: false, right: false };
  var P = {}, G = {}, ws = [];
  var enemies = [], pickups = [], debris = [], tracers = [], rockets = [], explosions = [];
  var score = 0, best = 0, vigA = 0, hitT = 0, bannerT = 0, flashT = 0, orbitA = 0, time = 0, last = performance.now(), shake = 0, stepAcc = 0, sprintNow = false;
  try { best = parseInt(localStorage.getItem('blockfps-best') || '0', 10) || 0; } catch (e) {}

  function resetWeapons() {
    ws = WEAPONS.map(function (w) { return { mag: w.mag, reserve: w.reserve }; });
  }
  function resetGame() {
    var i;
    for (i = 0; i < enemies.length; i++) scene.remove(enemies[i].ch.group);
    for (i = 0; i < pickups.length; i++) scene.remove(pickups[i].g);
    for (i = 0; i < debris.length; i++) scene.remove(debris[i].m);
    for (i = 0; i < tracers.length; i++) scene.remove(tracers[i].m);
    for (i = 0; i < rockets.length; i++) scene.remove(rockets[i].m);
    for (i = 0; i < explosions.length; i++) scene.remove(explosions[i].m);
    enemies = []; pickups = []; debris = []; tracers = []; rockets = []; explosions = [];
    resetWeapons();
    P = { x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, yaw: 0, pitch: 0, hp: 100, cool: 0, reload: 0, w: 0, swap: 0, ads: 0, fireLatch: false,
      onGround: true, heat: 0, bob: 0, walk: 0, mv: 0, speed: 0, recoil: 0 };
    G = { wave: 0, toSpawn: 0, spawnT: 0, nextWaveT: 1.2, waveActive: false };
    score = 0; vigA = 0; hitT = 0; bannerT = 0; shake = 0;
  }
  resetGame();

  /* ---------- collision & rays ---------- */
  function pushOut(o, r, feet) {
    for (var i = 0; i < solids.length; i++) {
      var b = solids[i];
      if (feet >= b.maxy - 0.1) continue;
      var cx = Math.max(b.minx, Math.min(o.x, b.maxx)), cz = Math.max(b.minz, Math.min(o.z, b.maxz));
      var dx = o.x - cx, dz = o.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          var d = Math.sqrt(d2); o.x += dx / d * (r - d); o.z += dz / d * (r - d);
        } else {
          var l = o.x - b.minx, rr = b.maxx - o.x, t = o.z - b.minz, bt = b.maxz - o.z, m = Math.min(l, rr, t, bt);
          if (m === l) o.x = b.minx - r; else if (m === rr) o.x = b.maxx + r; else if (m === t) o.z = b.minz - r; else o.z = b.maxz + r;
        }
      }
    }
  }
  function groundAt(x, z, y) {
    var h = 0;
    for (var i = 0; i < solids.length; i++) {
      var b = solids[i];
      if (x > b.minx - 0.1 && x < b.maxx + 0.1 && z > b.minz - 0.1 && z < b.maxz + 0.1 && b.maxy <= y + 0.15 && b.maxy > h) h = b.maxy;
    }
    return h;
  }
  function rayBoxes(ox, oy, oz, dx, dy, dz, maxT) {
    var best = maxT;
    for (var i = 0; i < solids.length; i++) {
      var b = solids[i], tmin = 0, tmax = best, t1, t2, s;
      if (Math.abs(dx) < 1e-9) { if (ox < b.minx || ox > b.maxx) continue; }
      else { t1 = (b.minx - ox) / dx; t2 = (b.maxx - ox) / dx; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) continue; }
      if (Math.abs(dy) < 1e-9) { if (oy < b.miny || oy > b.maxy) continue; }
      else { t1 = (b.miny - oy) / dy; t2 = (b.maxy - oy) / dy; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) continue; }
      if (Math.abs(dz) < 1e-9) { if (oz < b.minz || oz > b.maxz) continue; }
      else { t1 = (b.minz - oz) / dz; t2 = (b.maxz - oz) / dz; if (t1 > t2) { s = t1; t1 = t2; t2 = s; } if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) continue; }
      if (tmin < best) best = tmin;
    }
    return best;
  }

  /* ---------- audio ---------- */
  var AC = null, noiseBuf = null;
  function initAudio() {
    if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.25, AC.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    } catch (e) { AC = null; }
  }
  function tone(f0, f1, dur, type, vol) {
    if (!AC || muted) return;
    try {
      var t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  function noise(vol, cutoff) {
    if (!AC || muted || !noiseBuf) return;
    try {
      var s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter();
      s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.value = cutoff || 2400; g.gain.value = vol;
      s.connect(f); f.connect(g); g.connect(AC.destination); s.start();
    } catch (e) {}
  }
  function sfxWeapon(id) {
    if (id === 'rifle') { noise(0.22); tone(190, 50, 0.07, 'square', 0.07); }
    else if (id === 'pistol') { noise(0.18, 3200); tone(260, 70, 0.06, 'square', 0.06); }
    else if (id === 'shotgun') { noise(0.5, 1800); tone(120, 40, 0.22, 'sawtooth', 0.14); }
    else if (id === 'sniper') { noise(0.42, 3600); tone(120, 30, 0.38, 'sawtooth', 0.18); tone(2200, 500, 0.05, 'square', 0.04); }
    else { tone(170, 60, 0.45, 'sawtooth', 0.14); noise(0.3, 900); }
  }
  function sfxEnemyShot(dist) { var v = Math.max(0.015, 0.09 * (1 - dist / 50)); tone(150, 60, 0.1, 'square', v); }
  var lastHitSfx = 0;
  function sfxHit() { if (time - lastHitSfx < 0.04) return; lastHitSfx = time; tone(900, 600, 0.04, 'square', 0.05); }
  function sfxKill() { tone(430, 130, 0.3, 'square', 0.11); }
  function sfxHurt() { tone(130, 60, 0.16, 'sawtooth', 0.18); }
  function sfxPickup() { tone(600, 1200, 0.14, 'triangle', 0.1); }
  function sfxReload() { tone(300, 200, 0.05, 'square', 0.05); setTimeout(function () { tone(240, 360, 0.06, 'square', 0.05); }, 700); }
  function sfxExplosion(vol) { noise(vol, 700); tone(90, 28, 0.55, 'sawtooth', vol * 0.9); }
  function sfxStep() { noise(0.03, 500); tone(95, 55, 0.05, 'sine', 0.04); }

  /* ---------- effects ---------- */
  var tracerGeo = new THREE.BoxGeometry(1, 1, 1), tracerMats = {};
  function addTracer(a, b, color) {
    var mat = tracerMats[color] || (tracerMats[color] = new THREE.MeshBasicMaterial({ color: color }));
    var len = a.distanceTo(b); if (len < 0.01) return;
    var m = new THREE.Mesh(tracerGeo, mat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.lookAt(b); m.scale.set(0.03, 0.03, len);
    scene.add(m); tracers.push({ m: m, t: 0.06 });
  }
  var debGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2), debMats = {};
  function debMat(hex) { return debMats[hex] || (debMats[hex] = new THREE.MeshLambertMaterial({ color: hex })); }
  var sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06), sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd35a });
  var fireMat = new THREE.MeshBasicMaterial({ color: 0xff9a2e }), smokeMat = new THREE.MeshLambertMaterial({ color: 0x777b82 });
  var casGeo = new THREE.BoxGeometry(0.06, 0.025, 0.025), casMat = new THREE.MeshLambertMaterial({ color: 0xd4a93a });
  function pushDebris(m, vx, vy, vz, life, floor, grav) {
    scene.add(m);
    debris.push({ m: m, vx: vx, vy: vy, vz: vz, rx: (Math.random() - 0.5) * 12, ry: (Math.random() - 0.5) * 12, life: life, floor: floor, grav: grav });
  }
  function burst(ch) {
    ch.group.updateMatrixWorld(true);
    var v = new THREE.Vector3();
    for (var k = 0; k < ch.meshes.length; k++) {
      var me = ch.meshes[k], mm = Array.isArray(me.material) ? me.material[0] : me.material, hex = mm.color.getHex();
      me.getWorldPosition(v);
      for (var i = 0; i < 2; i++) {
        var d = new THREE.Mesh(debGeo, debMat(hex)); d.castShadow = true;
        d.position.set(v.x + (Math.random() - 0.5) * 0.3, v.y + (Math.random() - 0.5) * 0.3, v.z + (Math.random() - 0.5) * 0.3);
        pushDebris(d, (Math.random() - 0.5) * 7, 2 + Math.random() * 5, (Math.random() - 0.5) * 7, 1.2, 0.1, 18);
      }
    }
  }
  function impact(p) {
    for (var i = 0; i < 5; i++) {
      var s = new THREE.Mesh(sparkGeo, sparkMat);
      s.position.copy(p);
      pushDebris(s, (Math.random() - 0.5) * 5, 1 + Math.random() * 4, (Math.random() - 0.5) * 5, 0.35, 0.02, 14);
    }
  }
  function ejectCasing() {
    var m = new THREE.Mesh(casGeo, casMat), v = new THREE.Vector3(0.08, 0.04, -0.05);
    viewModels[P.w].localToWorld(v); m.position.copy(v);
    var dir = new THREE.Vector3(1.8 + Math.random(), 1.6 + Math.random(), 0.4).applyQuaternion(camera.quaternion);
    pushDebris(m, dir.x, dir.y, dir.z, 1.6, 0.02, 16);
  }
  function updateFx(dt) {
    var i, t;
    for (i = tracers.length - 1; i >= 0; i--) {
      tracers[i].t -= dt;
      if (tracers[i].t <= 0) { scene.remove(tracers[i].m); tracers.splice(i, 1); }
    }
    for (i = debris.length - 1; i >= 0; i--) {
      t = debris[i];
      t.vy -= t.grav * dt; t.m.position.x += t.vx * dt; t.m.position.y += t.vy * dt; t.m.position.z += t.vz * dt;
      t.m.rotation.x += t.rx * dt; t.m.rotation.y += t.ry * dt;
      if (t.m.position.y < t.floor) { t.m.position.y = t.floor; t.vy *= -0.35; t.vx *= 0.7; t.vz *= 0.7; }
      t.life -= dt;
      if (t.life < 0.3) t.m.scale.setScalar(Math.max(0.01, t.life / 0.3));
      if (t.life <= 0) { scene.remove(t.m); debris.splice(i, 1); }
    }
    for (i = explosions.length - 1; i >= 0; i--) {
      t = explosions[i]; t.t += dt;
      var k = t.t / 0.4;
      t.m.scale.setScalar(0.6 + k * 3.6); t.m.material.opacity = Math.max(0, 0.95 * (1 - k));
      if (k >= 1) { scene.remove(t.m); t.m.material.dispose(); explosions.splice(i, 1); }
    }
    shake = Math.max(0, shake - dt * 2.4);
  }

  /* ---------- rockets & explosions ---------- */
  var rocketGeo = new THREE.BoxGeometry(0.14, 0.14, 0.5), flameGeo = new THREE.BoxGeometry(0.1, 0.1, 0.2), expGeo = new THREE.SphereGeometry(1, 14, 10);
  var rocketMat = new THREE.MeshLambertMaterial({ color: 0x2a2f3a });
  function fireRocket(origin, dir) {
    var target = origin.clone().add(dir.clone().multiplyScalar(40));
    var start = new THREE.Vector3(); viewModels[P.w].muzzle.getWorldPosition(start);
    if (thirdPerson) start.set(P.x, P.y + 1.4, P.z).add(dir.clone().multiplyScalar(0.8));
    var d = target.sub(start).normalize();
    var g = new THREE.Group();
    g.add(new THREE.Mesh(rocketGeo, rocketMat));
    var fl = new THREE.Mesh(flameGeo, fireMat); fl.position.z = 0.34; g.add(fl);
    g.position.copy(start); g.lookAt(start.clone().add(d)); scene.add(g);
    rockets.push({ m: g, p: start.clone(), d: d, life: 3, smokeT: 0 });
  }
  function explode(x, y, z) {
    var m = new THREE.Mesh(expGeo, new THREE.MeshBasicMaterial({ color: 0xffa42e, transparent: true, opacity: 0.95, fog: false }));
    m.position.set(x, y, z); scene.add(m); explosions.push({ m: m, t: 0 });
    for (var i = 0; i < 22; i++) {
      var s = new THREE.Mesh(sparkGeo, i % 3 === 0 ? sparkMat : fireMat); s.scale.setScalar(2.2); s.position.set(x, y, z);
      pushDebris(s, (Math.random() - 0.5) * 16, 2 + Math.random() * 9, (Math.random() - 0.5) * 16, 0.8, 0.05, 16);
    }
    for (var j = 0; j < 8; j++) {
      var sm = new THREE.Mesh(debGeo, smokeMat); sm.position.set(x + (Math.random() - 0.5), y + Math.random(), z + (Math.random() - 0.5));
      pushDebris(sm, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 1.0, 0.2, -1.5);
    }
    var list = enemies.slice(), R = 6.5;
    for (var k = 0; k < list.length; k++) {
      var e = list[k], d = Math.sqrt((e.x - x) * (e.x - x) + (1 - y) * (1 - y) + (e.z - z) * (e.z - z));
      if (d < R) damageEnemy(e, 200 * (1 - d / R) + 20, false, new THREE.Vector3(e.x, 1.6, e.z));
    }
    var pd = Math.sqrt((P.x - x) * (P.x - x) + (P.y + 1 - y) * (P.y + 1 - y) + (P.z - z) * (P.z - z));
    if (pd < 5) damagePlayer(Math.round(55 * (1 - pd / 5)) + 5);
    shake = Math.max(shake, clamp(1.2 - pd / 40, 0.15, 1.2));
    sfxExplosion(clamp(0.7 - pd / 90, 0.15, 0.7));
  }
  function updateRockets(dt) {
    for (var i = rockets.length - 1; i >= 0; i--) {
      var r = rockets[i], hitAt = null, sub = 3, stepLen = 48 * dt / sub;
      r.life -= dt;
      for (var s = 0; s < sub && !hitAt; s++) {
        var t = rayBoxes(r.p.x, r.p.y, r.p.z, r.d.x, r.d.y, r.d.z, stepLen);
        if (t < stepLen) { hitAt = r.p.clone().addScaledVector(r.d, Math.max(0, t - 0.05)); break; }
        r.p.addScaledVector(r.d, stepLen);
        if (r.p.y <= 0.1) { hitAt = r.p.clone(); hitAt.y = 0.1; break; }
        for (var e = 0; e < enemies.length; e++) {
          var en = enemies[e];
          if (Math.abs(en.x - r.p.x) < 0.7 && Math.abs(en.z - r.p.z) < 0.7 && r.p.y > 0 && r.p.y < 2.1) { hitAt = r.p.clone(); break; }
        }
      }
      if (!hitAt && r.life <= 0) hitAt = r.p.clone();
      r.m.position.copy(r.p);
      r.smokeT -= dt;
      if (r.smokeT <= 0 && !hitAt) {
        r.smokeT = 0.03;
        var sm = new THREE.Mesh(debGeo, smokeMat); sm.scale.setScalar(0.7); sm.position.copy(r.p).addScaledVector(r.d, -0.4);
        pushDebris(sm, (Math.random() - 0.5) * 0.6, 0.3, (Math.random() - 0.5) * 0.6, 0.6, 0.1, -1);
      }
      if (hitAt) { scene.remove(r.m); rockets.splice(i, 1); explode(hitAt.x, hitAt.y, hitAt.z); }
    }
  }

  /* ---------- HUD ---------- */
  var el = { wave: $('wave'), left: $('left'), score: $('score'), ammo: $('ammo'), reserve: $('reserve'), wname: $('wname'), reload: $('reloadtxt'),
    hpfill: $('hpfill'), hpnum: $('hpnum'), vig: $('vig'), hitm: $('hitm'), banner: $('banner'), pops: $('pops'), cross: $('cross'), scope: $('scope'), hint: $('lockhint') };
  (function buildWeaponBar() {
    var wb = $('wb');
    WEAPONS.forEach(function (w, i) {
      var d = document.createElement('div'); d.className = 'slot'; d.innerHTML = '<b>' + (i + 1) + '</b><span>' + w.short + '</span>';
      wb.appendChild(d); w.slot = d;
    });
  })();
  function setT(node, v) { if (node._v !== v) { node._v = v; node.textContent = v; } }
  var rctx = $('radar').getContext('2d');
  function drawRadar() {
    var w = 120, c = 60, scale = 56 / 45;
    rctx.clearRect(0, 0, w, w);
    rctx.fillStyle = 'rgba(20,24,31,0.82)'; rctx.fillRect(0, 0, w, w);
    rctx.strokeStyle = 'rgba(246,244,238,0.22)'; rctx.lineWidth = 1;
    rctx.beginPath(); rctx.arc(c, c, 28, 0, TAU); rctx.stroke();
    rctx.beginPath(); rctx.moveTo(c, 0); rctx.lineTo(c, w); rctx.moveTo(0, c); rctx.lineTo(w, c); rctx.stroke();
    var sy = Math.sin(P.yaw), cy = Math.cos(P.yaw), i, dx, dz, rx, ry, px, py, m;
    function dot(list, color, size) {
      for (i = 0; i < list.length; i++) {
        dx = list[i].x - P.x; dz = list[i].z - P.z;
        rx = dx * cy - dz * sy; ry = -dx * sy - dz * cy;
        px = rx * scale; py = -ry * scale; m = Math.hypot(px, py);
        if (m > 54) { px = px / m * 54; py = py / m * 54; }
        rctx.fillStyle = color; rctx.fillRect(c + px - size / 2, c + py - size / 2, size, size);
      }
    }
    dot(pickups.filter(function (p) { return p.type === 'health'; }), '#4fb35c', 5);
    dot(pickups.filter(function (p) { return p.type === 'ammo'; }), '#f2c23c', 5);
    dot(enemies, '#e8453c', 6);
    rctx.fillStyle = '#f2c23c'; rctx.fillRect(c - 3, c - 3, 6, 6);
    rctx.fillStyle = '#f6f4ee'; rctx.fillRect(c - 1, c - 10, 2, 6);
  }
  function showBanner(text) {
    el.banner.textContent = text; el.banner.classList.remove('on'); void el.banner.offsetWidth;
    el.banner.classList.add('on'); bannerT = 2.3;
  }
  var lastPop = 0;
  function addPop(text, pos, cls) {
    camera.updateMatrixWorld(true);
    var v = pos.clone().project(camera);
    if (v.z > 1) return;
    var d = document.createElement('div');
    d.className = 'pop ' + (cls || ''); d.textContent = text;
    d.style.left = ((v.x * 0.5 + 0.5) * gameEl.clientWidth) + 'px';
    d.style.top = ((-v.y * 0.5 + 0.5) * gameEl.clientHeight) + 'px';
    el.pops.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 900);
  }
  var shownW = -1;
  function updateHud(dt) {
    var w = WEAPONS[P.w], s = ws[P.w];
    setT(el.wave, String(Math.max(1, G.wave)));
    setT(el.left, '敵 ' + (G.toSpawn + enemies.length));
    setT(el.score, String(score));
    setT(el.wname, w.name);
    setT(el.ammo, String(s.mag));
    setT(el.reserve, s.reserve === Infinity ? '∞' : String(s.reserve));
    setT(el.reload, P.reload > 0 ? 'リロード中' : (s.mag <= 0 && s.reserve <= 0 ? '弾切れ' : ''));
    if (shownW !== P.w) { shownW = P.w; WEAPONS.forEach(function (x, i) { x.slot.className = 'slot' + (i === P.w ? ' on' : ''); }); }
    var hp = Math.max(0, Math.round(P.hp));
    setT(el.hpnum, String(hp));
    el.hpfill.style.width = hp + '%';
    el.hpfill.className = hp <= 30 ? 'low' : '';
    vigA = Math.max(0, vigA - dt * 1.6); el.vig.style.opacity = vigA;
    if (hitT > 0) { hitT -= dt; if (hitT <= 0) el.hitm.className = ''; }
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) el.banner.classList.remove('on'); }
    el.cross.style.opacity = String(1 - P.ads);
    el.scope.hidden = !(w.scope && P.ads > 0.85 && !thirdPerson);
    el.hint.hidden = document.pointerLockElement === canvas;
    drawRadar();
  }

  /* ---------- enemies ---------- */
  var shirts = [0xe8453c, 0xff8a3d, 0xd94f8a, 0x9b59d6, 0xc0392b];
  var pantsCol = [0x2b2f3a, 0x3a3f4b, 0x40372f];
  var vestCol = [0x2d3340, 0x3a4a35, 0x4a3f33];
  var helmetCol = [0x4a5240, 0x2d3340, 0x5a5f66];
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function makeEnemy(x, z) {
    var opts = { shirt: pick(shirts), pants: pick(pantsCol), face: 'angry', vest: pick(vestCol) };
    if (Math.random() < 0.6) opts.helmet = pick(helmetCol);
    var ch = makeBlocky(opts);
    ch.group.position.set(x, 0, z); ch.group.scale.setScalar(0.3);
    scene.add(ch.group);
    var e = { ch: ch, x: x, z: z, rot: Math.random() * TAU, hp: 100 + Math.min(G.wave, 10) * 6, cool: 1 + Math.random() * 2, strafeDir: 1, strafeT: 1,
      walk: Math.random() * 6, mv: 0, flash: 0, stuckT: 0, lx: x, lz: z, detour: 0, detourDir: 1, born: 0,
      speed: 3.0 + Math.min(G.wave, 10) * 0.22 + Math.random() * 0.6 };
    for (var i = 0; i < ch.meshes.length; i++) ch.meshes[i].userData.enemy = e;
    ch.group.updateMatrixWorld(true);
    enemies.push(e);
  }
  function spawnEnemy() {
    for (var k = 0; k < 40; k++) {
      var x = (Math.random() * 2 - 1) * (ARENA - 4), z = (Math.random() * 2 - 1) * (ARENA - 4);
      if (Math.hypot(x - P.x, z - P.z) < 24) continue;
      var o = { x: x, z: z };
      pushOut(o, 0.8, 0);
      if (Math.abs(o.x - x) + Math.abs(o.z - z) > 0.01) continue;
      makeEnemy(x, z); return true;
    }
    return false;
  }
  function enemyShoot(e, dist, eyeY) {
    var sx = e.x + Math.sin(e.rot) * 0.9, sy = 1.35, sz = e.z + Math.cos(e.rot) * 0.9;
    var hit = Math.random() < clamp(0.5 - dist * 0.008, 0.18, 0.5);
    var ex = P.x, ey = eyeY - 0.3, ez = P.z;
    if (!hit) { ex += (Math.random() - 0.5) * 3; ey += (Math.random() - 0.5) * 1.6; ez += (Math.random() - 0.5) * 3; }
    addTracer(new THREE.Vector3(sx, sy, sz), new THREE.Vector3(ex, ey, ez), 0xff6a5e);
    sfxEnemyShot(dist);
    if (hit) damagePlayer(6 + Math.min(G.wave, 8));
  }
  function updateEnemy(e, dt) {
    var g = e.ch.group;
    if (e.born < 1) { e.born = Math.min(1, e.born + dt * 3); g.scale.setScalar(0.3 + 0.7 * e.born); }
    var eyeY = P.y + EYE;
    var dx = P.x - e.x, dz = P.z - e.z, dist = Math.hypot(dx, dz) || 0.001;
    var sees = false;
    if (dist < 48) {
      var tx = P.x - e.x, ty = eyeY - 1.4, tz = P.z - e.z, len = Math.sqrt(tx * tx + ty * ty + tz * tz);
      sees = rayBoxes(e.x, 1.4, e.z, tx / len, ty / len, tz / len, len) >= len - 0.01;
    }
    var nx = dx / dist, nz = dz / dist, mx = 0, mz = 0, sp = 0;
    if (e.detour > 0) { e.detour -= dt; mx = -nz * e.detourDir; mz = nx * e.detourDir; sp = e.speed; }
    else if (sees) {
      if (dist > 16) { mx = nx; mz = nz; sp = e.speed; }
      else if (dist < 7) { mx = -nx; mz = -nz; sp = e.speed * 0.7; }
      else {
        e.strafeT -= dt;
        if (e.strafeT <= 0) { e.strafeDir = Math.random() < 0.5 ? -1 : 1; e.strafeT = 1 + Math.random() * 2; }
        mx = -nz * e.strafeDir; mz = nx * e.strafeDir; sp = e.speed * 0.6;
      }
    } else { mx = nx; mz = nz; sp = e.speed; }
    e.x += mx * sp * dt; e.z += mz * sp * dt;
    pushOut(e, 0.55, 0); pushOut(e, 0.55, 0);
    e.x = clamp(e.x, -ARENA + 1, ARENA - 1); e.z = clamp(e.z, -ARENA + 1, ARENA - 1);
    e.stuckT += dt;
    if (e.stuckT >= 0.6) {
      var moved = Math.hypot(e.x - e.lx, e.z - e.lz);
      if (sp > 0 && e.detour <= 0 && moved < sp * e.stuckT * 0.3) { e.detour = 1 + Math.random() * 1.2; e.detourDir = Math.random() < 0.5 ? -1 : 1; }
      e.lx = e.x; e.lz = e.z; e.stuckT = 0;
    }
    var want = sees ? Math.atan2(dx, dz) : (sp > 0 ? Math.atan2(mx, mz) : e.rot);
    e.rot = lerpAngle(e.rot, want, Math.min(1, dt * 9));
    g.position.set(e.x, 0, e.z); g.rotation.y = e.rot;
    e.mv += ((sp > 0 ? 1 : 0) - e.mv) * Math.min(1, dt * 8); e.walk += dt * sp * 2.6;
    animateWalker(e.ch, e.walk, e.mv);
    if (sees) e.ch.armR.rotation.x = -Math.PI / 2 - Math.atan2(eyeY - 1.3, dist); else e.ch.armR.rotation.x = -1.1;
    e.cool -= dt;
    if (sees && dist < 42 && e.cool <= 0 && e.born >= 1) {
      e.cool = Math.max(0.7, 1.8 - G.wave * 0.08) + Math.random() * 1.1;
      enemyShoot(e, dist, eyeY);
    }
    if (e.flash > 0) { e.flash -= dt; if (e.flash <= 0) setEmissive(e.ch, 0x000000); }
    g.updateMatrixWorld(true);
  }
  function separateEnemies() {
    for (var i = 0; i < enemies.length; i++) {
      for (var j = i + 1; j < enemies.length; j++) {
        var a = enemies[i], b = enemies[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d < 0.9 && d > 0.001) { var p = (0.9 - d) / 2; a.x -= dx / d * p; a.z -= dz / d * p; b.x += dx / d * p; b.z += dz / d * p; }
      }
    }
  }
  function damageEnemy(e, dmg, head, point) {
    if (e.hp <= 0 || enemies.indexOf(e) < 0) return;
    e.hp -= dmg; e.flash = 0.09; setEmissive(e.ch, 0x992222);
    sfxHit();
    el.hitm.className = 'on' + (e.hp <= 0 ? ' kill' : ''); hitT = 0.14;
    if (e.hp <= 0) killEnemy(e, head, point);
    else if (head && time - lastPop > 0.1) { lastPop = time; addPop('ヘッドショット', point, 'head'); }
  }
  function killEnemy(e, head, point) {
    var idx = enemies.indexOf(e);
    if (idx >= 0) enemies.splice(idx, 1);
    var gain = 100 + (head ? 50 : 0);
    score += gain;
    addPop((head ? 'ヘッドショット ' : '') + '+' + gain, point, head ? 'head' : 'kill');
    burst(e.ch);
    scene.remove(e.ch.group);
    sfxKill();
    var r = Math.random();
    if (r < 0.2) dropPickup(e.x, e.z, 'health'); else if (r < 0.5) dropPickup(e.x, e.z, 'ammo');
  }

  /* ---------- pickups ---------- */
  var whiteMat = new THREE.MeshLambertMaterial({ color: 0xf6f4ee }), redMat = new THREE.MeshLambertMaterial({ color: 0xe8453c });
  var oliveMat = new THREE.MeshLambertMaterial({ color: 0x5a6b3f }), yellowMat = new THREE.MeshLambertMaterial({ color: 0xf2c23c });
  function dropPickup(x, z, type) {
    var g = new THREE.Group();
    if (type === 'health') {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), whiteMat));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.54), redMat));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.54, 0.54), redMat));
    } else {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.4, 0.42), oliveMat));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.1, 0.44), yellowMat));
    }
    g.position.set(x, 0.6, z); scene.add(g);
    pickups.push({ g: g, x: x, z: z, t: Math.random() * 6, life: 25, type: type });
  }
  function updatePickups(dt) {
    for (var i = pickups.length - 1; i >= 0; i--) {
      var p = pickups[i];
      p.t += dt; p.life -= dt; p.g.rotation.y += dt * 2; p.g.position.y = 0.6 + Math.sin(p.t * 3) * 0.12;
      if (Math.hypot(P.x - p.x, P.z - p.z) < 1.4 && P.y < 1.6) {
        if (p.type === 'health') { P.hp = Math.min(100, P.hp + 30); addPop('+30', new THREE.Vector3(p.x, 1.2, p.z), 'head'); }
        else {
          for (var k = 0; k < WEAPONS.length; k++) {
            if (WEAPONS[k].reserve !== Infinity) ws[k].reserve = Math.min(Math.round(WEAPONS[k].reserve * 1.5), ws[k].reserve + WEAPONS[k].pickup);
          }
          addPop('弾薬', new THREE.Vector3(p.x, 1.2, p.z), 'head');
        }
        sfxPickup();
        scene.remove(p.g); pickups.splice(i, 1);
      } else if (p.life <= 0) { scene.remove(p.g); pickups.splice(i, 1); }
    }
  }

  /* ---------- player ---------- */
  function damagePlayer(d) {
    if (state !== 'playing') return;
    P.hp -= d; vigA = 1; sfxHurt(); shake = Math.max(shake, 0.25);
    if (P.hp <= 0) { P.hp = 0; gameOver(); }
  }
  function startReload() {
    var w = WEAPONS[P.w], s = ws[P.w];
    if (P.reload > 0 || s.mag >= w.mag || s.reserve <= 0) return;
    P.reload = w.reload; sfxReload();
  }
  function switchWeapon(i) {
    i = (i + WEAPONS.length) % WEAPONS.length;
    if (i === P.w) return;
    P.w = i; P.reload = 0; P.swap = 0.35; P.cool = 0.2; P.fireLatch = true;
    tone(500, 700, 0.05, 'square', 0.04);
  }
  var raycaster = new THREE.Raycaster(); raycaster.far = 200;
  var tmpD = new THREE.Vector3(), tmpO = new THREE.Vector3();
  function playerShoot() {
    var w = WEAPONS[P.w], s = ws[P.w];
    if (P.reload > 0 || P.cool > 0 || P.swap > 0.15) return false;
    if (s.mag <= 0) { startReload(); return false; }
    s.mag--; P.cool = w.rate; P.recoil = w.kick;
    camera.updateMatrixWorld(true);
    camera.getWorldPosition(tmpO);
    var origin = tmpO.clone();
    var spread = w.spread * (1 - 0.55 * P.ads) + (w.pellets === 1 ? Math.min(P.heat, 1) * 0.03 * (1 - 0.6 * P.ads) : 0) + (P.onGround ? 0 : 0.02) + (P.speed > 6 ? 0.008 : 0);
    P.heat = Math.min(1.2, P.heat + (w.auto ? 0.18 : 0.3));
    P.pitch = clamp(P.pitch + w.kickUp * (0.7 + Math.random() * 0.6) * (1 - 0.4 * P.ads), -1.5, 1.5);
    P.yaw += (Math.random() - 0.5) * w.kickUp * 0.6;
    var start = new THREE.Vector3();
    if (thirdPerson) start.set(P.x, P.y + 1.4, P.z);
    else { viewModels[P.w].muzzle.getWorldPosition(start); viewModels[P.w].flash.visible = true; flashT = 0.045; flashLight.intensity = 2; }
    if (w.rocket) {
      tmpD.set(0, 0, -1).applyQuaternion(camera.quaternion);
      fireRocket(origin, tmpD.clone());
      if (viewModels[P.w].warhead) viewModels[P.w].warhead.visible = false;
    } else {
      var list = [];
      for (var i = 0; i < enemies.length; i++) for (var j = 0; j < enemies[i].ch.meshes.length; j++) list.push(enemies[i].ch.meshes[j]);
      for (var p = 0; p < w.pellets; p++) {
        tmpD.set((Math.random() * 2 - 1) * spread, (Math.random() * 2 - 1) * spread, -1).normalize().applyQuaternion(camera.quaternion);
        raycaster.set(origin, tmpD);
        var hits = raycaster.intersectObjects(list, false);
        var tWall = rayBoxes(origin.x, origin.y, origin.z, tmpD.x, tmpD.y, tmpD.z, 200);
        var end = tmpD.clone().multiplyScalar(Math.min(tWall, 200)).add(origin);
        if (hits.length && hits[0].distance < tWall) {
          var h = hits[0], isHead = h.object.userData.part === 'head';
          end.copy(h.point);
          damageEnemy(h.object.userData.enemy, w.dmg * (isHead ? w.head : 1), isHead, h.point.clone());
        } else if (tWall < 200) {
          impact(end);
        }
        addTracer(start, end, 0xffe27a);
      }
      if (!thirdPerson && w.id !== 'shotgun') ejectCasing();
    }
    sfxWeapon(w.id);
    return true;
  }
  function updatePlayer(dt) {
    var f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    var sprint = (keys.ShiftLeft || keys.ShiftRight) && P.ads < 0.3;
    var sp = sprint ? 10.5 : (P.ads > 0.5 ? 4.5 : 7), len = Math.hypot(f, s);
    if (len > 0) { f /= len; s /= len; }
    var sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
    var tx = (-sy * f + cy * s) * sp, tz = (-cy * f - sy * s) * sp;
    var k = Math.min(1, dt * (P.onGround ? 12 : 3));
    P.vx += (tx - P.vx) * k; P.vz += (tz - P.vz) * k;
    P.x += P.vx * dt; P.z += P.vz * dt;
    pushOut(P, 0.4, P.y); pushOut(P, 0.4, P.y);
    P.x = clamp(P.x, -ARENA + 0.6, ARENA - 0.6); P.z = clamp(P.z, -ARENA + 0.6, ARENA - 0.6);
    P.speed = Math.hypot(P.vx, P.vz);
    if (keys.Space && P.onGround) { P.vy = 7.8; P.onGround = false; }
    P.vy -= 22 * dt;
    var prevY = P.y;
    P.y += P.vy * dt;
    var gh = groundAt(P.x, P.z, prevY);
    if (P.y <= gh) { if (!P.onGround && P.vy < -6) { tone(80, 40, 0.1, 'sine', 0.08); } P.y = gh; P.vy = 0; P.onGround = true; } else P.onGround = false;
    if (P.onGround) {
      P.bob += dt * P.speed * 1.4;
      stepAcc += P.speed * dt;
      if (stepAcc > (sprint ? 3.2 : 2.4)) { stepAcc = 0; sfxStep(); }
    }
    P.walk += dt * P.speed * 0.9;
    P.mv += (Math.min(1, P.speed / 6) - P.mv) * Math.min(1, dt * 8);
    sprintNow = !!sprint && P.speed > 6;
  }
  function placeCamera(dt) {
    var w = WEAPONS[P.w], s = ws[P.w];
    var adsTarget = (mouse.right && !thirdPerson && P.reload <= 0 && P.swap <= 0.1) ? 1 : 0;
    P.ads += (adsTarget - P.ads) * Math.min(1, dt * 11);
    var bob = Math.sin(P.bob) * 0.035 * Math.min(1, P.speed / 7) * (1 - 0.8 * P.ads);
    camera.rotation.set(P.pitch, P.yaw, 0);
    camera.position.set(P.x, P.y + EYE + (thirdPerson ? 0 : bob), P.z);
    if (thirdPerson) {
      var hx = P.x, hy = P.y + EYE, hz = P.z;
      camera.translateZ(3.8); camera.translateX(0.8); camera.translateY(0.25);
      var dx = camera.position.x - hx, dy = camera.position.y - hy, dz = camera.position.z - hz, l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var t = rayBoxes(hx, hy, hz, dx / l, dy / l, dz / l, l);
      if (t < l) { var c = Math.max(0.4, t - 0.25); camera.position.set(hx + dx / l * c, hy + dy / l * c, hz + dz / l * c); }
    }
    if (shake > 0) {
      camera.rotation.x += (Math.random() - 0.5) * shake * 0.05; camera.rotation.y += (Math.random() - 0.5) * shake * 0.05;
      camera.position.x += (Math.random() - 0.5) * shake * 0.08; camera.position.y += (Math.random() - 0.5) * shake * 0.08;
    }
    var tf = lerp(75 + (sprintNow ? 6 : 0), w.adsFov, P.ads);
    if (Math.abs(camera.fov - tf) > 0.05) { camera.fov += (tf - camera.fov) * Math.min(1, dt * 14); camera.updateProjectionMatrix(); }
    // view models
    for (var i = 0; i < viewModels.length; i++) viewModels[i].visible = (i === P.w) && !thirdPerson && !(w.scope && P.ads > 0.85);
    avatar.group.visible = thirdPerson;
    if (viewModels[4].warhead) viewModels[4].warhead.visible = ws[4].mag > 0;
    P.recoil = Math.max(0, P.recoil - dt * 9);
    P.swap = Math.max(0, P.swap - dt);
    var prog = P.reload > 0 ? 1 - P.reload / w.reload : 0, rl = P.reload > 0 ? Math.sin(Math.PI * prog) : 0;
    var vm = viewModels[P.w], hip = w.hip, ads = w.ads, a = P.ads;
    vm.parent.position.set(0, 0, 0);
    view.position.set(lerp(hip[0], ads[0], a) + Math.cos(P.bob * 0.5) * 0.012 * Math.min(1, P.speed / 7) * (1 - a),
      lerp(hip[1], ads[1], a) + bob * 0.8 - rl * 0.2 - P.swap * 0.5, lerp(hip[2], ads[2], a) + P.recoil * 0.06 * (1 - 0.5 * a));
    view.rotation.set(P.recoil * 0.07 + rl * 0.6 + P.swap * 0.8, 0, rl * -0.25);
    if (flashT > 0) { flashT -= dt; if (flashT <= 0) { for (var j = 0; j < viewModels.length; j++) viewModels[j].flash.visible = false; flashLight.intensity = 0; } }
    // avatar
    var av = avatar;
    av.group.position.set(P.x, P.y, P.z); av.group.rotation.y = P.yaw + Math.PI;
    animateWalker(av, P.walk, P.mv);
    av.armR.rotation.x = -Math.PI / 2 - P.pitch;
  }

  /* ---------- waves & loop ---------- */
  function waves(dt) {
    if (!G.waveActive) {
      G.nextWaveT -= dt;
      if (G.nextWaveT <= 0) { G.wave++; G.toSpawn = 5 + G.wave * 2; G.waveActive = true; G.spawnT = 0; showBanner('ウェーブ ' + G.wave); }
      return;
    }
    G.spawnT -= dt;
    var cap = Math.min(4 + G.wave, 10);
    if (G.toSpawn > 0 && enemies.length < cap && G.spawnT <= 0) {
      if (spawnEnemy()) { G.toSpawn--; G.spawnT = 0.7; } else G.spawnT = 0.2;
    }
    if (G.toSpawn === 0 && enemies.length === 0) {
      G.waveActive = false; G.nextWaveT = 3.2;
      score += 100 * G.wave; P.hp = Math.min(100, P.hp + 15);
      for (var k = 0; k < WEAPONS.length; k++) if (WEAPONS[k].reserve !== Infinity) ws[k].reserve = Math.min(Math.round(WEAPONS[k].reserve * 1.5), ws[k].reserve + Math.ceil(WEAPONS[k].pickup / 2));
      showBanner('ウェーブクリア!');
    }
  }
  function step(dt) {
    var lk = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0), pk = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
    P.yaw += lk * 2.2 * dt; P.pitch = clamp(P.pitch + pk * 1.6 * dt, -1.5, 1.5);
    updatePlayer(dt);
    placeCamera(dt);
    P.cool = Math.max(0, P.cool - dt); P.heat = Math.max(0, P.heat - dt * 1.8);
    if (P.reload > 0) {
      P.reload -= dt;
      if (P.reload <= 0) {
        P.reload = 0;
        var w = WEAPONS[P.w], s = ws[P.w], take = Math.min(w.mag - s.mag, s.reserve);
        s.mag += take; if (s.reserve !== Infinity) s.reserve -= take;
      }
    }
    var wantFire = mouse.down || keys.KeyF || keys.Enter;
    if (wantFire) { if (WEAPONS[P.w].auto || !P.fireLatch) { if (playerShoot()) P.fireLatch = true; } }
    else P.fireLatch = false;
    if (ws[P.w].mag <= 0 && P.reload <= 0) startReload();
    if (state !== 'playing') return;
    waves(dt);
    for (var i = 0; i < enemies.length; i++) updateEnemy(enemies[i], dt);
    separateEnemies();
    updateRockets(dt);
    updatePickups(dt);
    updateFx(dt);
    updateHud(dt);
  }
  function orbit(dt) {
    orbitA += dt * 0.25;
    camera.position.set(Math.sin(orbitA) * 9, 3.4, Math.cos(orbitA) * 9);
    camera.lookAt(0, 1.2, 0);
    for (var i = 0; i < viewModels.length; i++) viewModels[i].visible = false;
    avatar.group.visible = true;
    avatar.group.position.set(0, 0, 0); avatar.group.rotation.y = orbitA * 0.6 + 0.5;
    avatar.legL.rotation.x = 0; avatar.legR.rotation.x = 0; avatar.armL.rotation.x = 0; avatar.armR.rotation.x = -1.3;
    updateFx(dt);
  }
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000); last = now; time += dt;
    for (var i = 0; i < clouds.length; i++) { clouds[i].position.x += dt * 1.2; if (clouds[i].position.x > 220) clouds[i].position.x = -220; }
    if (state === 'playing') step(dt);
    else if (state === 'menu' || state === 'over') orbit(dt);
    skyDome.position.copy(camera.position);
    renderer.render(scene, camera);
  }

  /* ---------- flow ---------- */
  function lockPointer() {
    try {
      var r = canvas.requestPointerLock({ unadjustedMovement: true });
      if (r && r.catch) r.catch(function () { try { canvas.requestPointerLock(); } catch (e2) {} });
    } catch (e) { try { canvas.requestPointerLock(); } catch (e3) {} }
  }
  function unlockPointer() { try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) {} }
  function showOverlay(mode, title, text, stats, btn) {
    ovMode = mode;
    $('ovTitle').textContent = title; $('ovText').textContent = text; $('ovStats').textContent = stats; $('go').textContent = btn;
    overlay.hidden = false;
  }
  function startGame() {
    initAudio(); resetGame();
    state = 'playing'; overlay.hidden = true; hud.hidden = false;
    thirdPerson = false; camera.fov = 75; camera.updateProjectionMatrix(); shownW = -1;
    lockPointer(); last = performance.now();
  }
  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused'; mouse.down = false; mouse.right = false;
    showOverlay('paused', 'ポーズ中', '準備ができたらボタンを押して再開。', '', 'つづける');
    unlockPointer();
  }
  function resumeGame() {
    state = 'playing'; overlay.hidden = true; lockPointer(); last = performance.now();
  }
  function gameOver() {
    state = 'over'; mouse.down = false; mouse.right = false; hud.hidden = true;
    flashLight.intensity = 0;
    if (score > best) { best = score; try { localStorage.setItem('blockfps-best', String(best)); } catch (e) {} }
    unlockPointer();
    showOverlay('over', 'ゲームオーバー', 'ウェーブ ' + Math.max(1, G.wave) + ' までたどり着いた。もう一回いける?', 'スコア ' + score + '  ハイスコア ' + best, 'もういちど');
  }
  $('ovStats').textContent = best > 0 ? 'ハイスコア ' + best : '';
  $('go').addEventListener('click', function () { if (ovMode === 'paused') resumeGame(); else startGame(); });

  document.addEventListener('pointerlockchange', function () {
    if (document.pointerLockElement === canvas) { lockGranted = true; if (state === 'paused') resumeGame(); }
    else { if (lockGranted && state === 'playing') pauseGame(); lockGranted = false; }
  });
  document.addEventListener('keydown', function (e) {
    if (e.code === 'KeyM') { muted = !muted; return; }
    if (state !== 'playing') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0) e.preventDefault();
    keys[e.code] = true;
    if (e.code === 'KeyR') startReload();
    if (e.code === 'KeyV') thirdPerson = !thirdPerson;
    if (e.code === 'KeyP') pauseGame();
    var m = /^Digit([1-5])$/.exec(e.code);
    if (m) switchWeapon(parseInt(m[1], 10) - 1);
  });
  document.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () { keys = {}; mouse.down = false; mouse.right = false; pauseGame(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) pauseGame(); });
  document.addEventListener('mousemove', function (e) {
    if (state !== 'playing') return;
    if (document.pointerLockElement !== canvas && !mouse.down) return;
    var sens = 0.0022 * (camera.fov / 75);
    P.yaw -= (e.movementX || 0) * sens;
    P.pitch = clamp(P.pitch - (e.movementY || 0) * sens, -1.5, 1.5);
  });
  canvas.addEventListener('mousedown', function (e) {
    if (state !== 'playing') return;
    e.preventDefault();
    if (document.pointerLockElement !== canvas) lockPointer();
    if (e.button === 0) mouse.down = true;
    if (e.button === 2) mouse.right = true;
  });
  window.addEventListener('mouseup', function (e) { if (e.button === 0) mouse.down = false; if (e.button === 2) mouse.right = false; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('wheel', function (e) {
    if (state !== 'playing') return;
    e.preventDefault();
    if (e.deltaY > 0) switchWeapon(P.w + 1); else if (e.deltaY < 0) switchWeapon(P.w - 1);
  }, { passive: false });

  function resize() {
    var w = gameEl.clientWidth, h = gameEl.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(resize).observe(gameEl);
  resize();
  requestAnimationFrame(frame);
})();
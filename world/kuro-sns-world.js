/* KURO SNS — world-anchored personal window */
(function () {
  'use strict';
  if (window.__KURO_SNS_PERSONAL_WINDOW__) return;
  window.__KURO_SNS_PERSONAL_WINDOW__ = true;

  var world = window.KuroWorld3D;
  if (!world || !world.camera || !window.THREE || !THREE.CSS3DRenderer || !THREE.CSS3DObject) {
    console.error('[KURO SNS] World window could not start: world or CSS3DRenderer unavailable.');
    return;
  }

  var snsUrl = new URL('../kurosns/', document.currentScript.src).href;
  var cssScene = new THREE.Scene();
  var cssRenderer = new THREE.CSS3DRenderer();
  cssRenderer.setSize(window.innerWidth, window.innerHeight);
  cssRenderer.domElement.id = 'kuroSnsWorldLayer';
  cssRenderer.domElement.style.cssText =
    'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:25;';
  document.body.appendChild(cssRenderer.domElement);

  var style = document.createElement('style');
  style.textContent = [
    '#kuroSnsWorldButton{position:fixed;right:max(16px,env(safe-area-inset-right,0px));top:calc(env(safe-area-inset-top,0px) + 94px);z-index:31;display:flex;align-items:center;gap:8px;border:1px solid rgba(255,255,255,.95);border-radius:999px;padding:11px 17px;background:linear-gradient(135deg,#087ec2,#22b8df);color:#fff;box-shadow:0 6px 22px rgba(0,75,130,.26);font:700 13px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}',
    '#kuroSnsWorldButton[aria-pressed="true"]{background:linear-gradient(135deg,#183653,#087ec2)}',
    '#kuroSnsWorldWrap{width:1000px;height:660px;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;border:1px solid rgba(255,255,255,.88);border-radius:14px;background:#fff;box-shadow:0 22px 80px rgba(0,0,0,.42),0 0 0 1px rgba(10,95,150,.2);pointer-events:auto;transform:translateZ(0);user-select:none}',
    '#kuroSnsWorldBar{height:40px;min-height:40px;box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:0 10px 0 14px;color:#eaf7ff;background:linear-gradient(100deg,#102a45,#14547a);font:600 12px/1 system-ui,sans-serif;cursor:grab;touch-action:none}',
    '#kuroSnsWorldBar:active{cursor:grabbing}',
    '#kuroSnsWorldMark{width:8px;height:8px;flex:none;border-radius:50%;background:#29d5ff;box-shadow:0 0 9px #29d5ff}',
    '#kuroSnsWorldTitle{font-weight:800;letter-spacing:.09em}',
    '#kuroSnsWorldHint{margin-left:4px;color:rgba(234,247,255,.66);font-size:10px;font-weight:500}',
    '#kuroSnsWorldTools{display:flex;align-items:center;gap:6px;margin-left:auto}',
    '#kuroSnsWorldTools button{width:25px;height:25px;border:1px solid rgba(255,255,255,.24);border-radius:7px;background:rgba(255,255,255,.1);color:#fff;font:700 15px/1 system-ui,sans-serif;cursor:pointer}',
    '#kuroSnsWorldTools button:hover{background:rgba(255,255,255,.22)}',
    '#kuroSnsWorldClose{background:rgba(255,80,100,.2)!important}',
    '#kuroSnsWorldFrame{display:block;width:1000px;height:620px;flex:none;border:0;background:#fff;pointer-events:auto}',
    '#kuroSnsWorldLayer iframe,#kuroSnsWorldLayer button{pointer-events:auto}'
  ].join('');
  document.head.appendChild(style);

  var launchButton = document.createElement('button');
  launchButton.id = 'kuroSnsWorldButton';
  launchButton.type = 'button';
  launchButton.textContent = '▣  KURO SNS';
  launchButton.setAttribute('aria-pressed', 'false');
  launchButton.setAttribute('aria-label', 'ワールド内にKURO SNSウィンドウを表示');
  document.body.appendChild(launchButton);

  var wrap = document.createElement('div');
  wrap.id = 'kuroSnsWorldWrap';
  wrap.style.visibility = 'hidden';

  var titleBar = document.createElement('div');
  titleBar.id = 'kuroSnsWorldBar';
  var mark = document.createElement('span');
  mark.id = 'kuroSnsWorldMark';
  var title = document.createElement('span');
  title.id = 'kuroSnsWorldTitle';
  title.textContent = 'KURO SNS';
  var hint = document.createElement('span');
  hint.id = 'kuroSnsWorldHint';
  hint.textContent = 'WORLD WINDOW';
  var tools = document.createElement('div');
  tools.id = 'kuroSnsWorldTools';

  var smaller = document.createElement('button');
  smaller.type = 'button'; smaller.textContent = '−'; smaller.title = '小さくする';
  var larger = document.createElement('button');
  larger.type = 'button'; larger.textContent = '+'; larger.title = '大きくする';
  var closeButton = document.createElement('button');
  closeButton.id = 'kuroSnsWorldClose'; closeButton.type = 'button';
  closeButton.textContent = '×'; closeButton.title = '閉じる';
  tools.appendChild(smaller); tools.appendChild(larger); tools.appendChild(closeButton);
  titleBar.appendChild(mark); titleBar.appendChild(title); titleBar.appendChild(hint); titleBar.appendChild(tools);

  var iframe = document.createElement('iframe');
  iframe.id = 'kuroSnsWorldFrame';
  iframe.title = 'KURO SNS';
  iframe.loading = 'eager';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'camera; microphone; autoplay; clipboard-read; clipboard-write; encrypted-media; fullscreen; display-capture; notifications';
  iframe.setAttribute('allowfullscreen', '');
  wrap.appendChild(titleBar); wrap.appendChild(iframe);

  var screen = new THREE.CSS3DObject(wrap);
  var open = false, hasLoaded = false, alive = true;
  var width = 4.8, minWidth = 2.65, maxWidth = 5.4, distance = 5.4;
  var dragging = false, dragX = 0, dragY = 0;
  var dragOffset = new THREE.Vector3();
  var forward = new THREE.Vector3();
  var right = new THREE.Vector3();
  var up = new THREE.Vector3();

  function fitWindow() {
    var aspect = Math.max(0.35, window.innerWidth / Math.max(1, window.innerHeight));
    width = Math.max(minWidth, Math.min(maxWidth, aspect * 3.05));
    screen.scale.setScalar(width / 1000);
  }

  function placeInWorld() {
    var camera = world.camera;
    camera.updateMatrixWorld(true);
    forward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    screen.position.copy(camera.position).addScaledVector(forward, distance);
    screen.quaternion.copy(camera.quaternion);
    screen.position.add(dragOffset);
    screen.updateMatrixWorld(true);
  }

  function setOpen(next) {
    open = !!next;
    window.KuroSnsWindowOpen = open;
    launchButton.setAttribute('aria-pressed', open ? 'true' : 'false');
    launchButton.textContent = open ? '×  SNSを閉じる' : '▣  KURO SNS';
    launchButton.setAttribute('aria-label', open ? 'KURO SNSウィンドウを閉じる' : 'ワールド内にKURO SNSウィンドウを表示');
    if (open) {
      if (!hasLoaded) { iframe.src = snsUrl; hasLoaded = true; }
      wrap.style.visibility = 'visible';
      dragOffset.set(0, 0, 0);
      placeInWorld();
      if (screen.parent !== cssScene) cssScene.add(screen);
    } else {
      dragging = false;
      wrap.style.visibility = 'hidden';
      cssScene.remove(screen);
      launchButton.focus({ preventScroll: true });
    }
  }

  launchButton.addEventListener('click', function () { setOpen(!open); });
  closeButton.addEventListener('click', function (event) { event.stopPropagation(); setOpen(false); });
  smaller.addEventListener('click', function (event) {
    event.stopPropagation(); width = Math.max(minWidth, width - 0.35);
    screen.scale.setScalar(width / 1000);
  });
  larger.addEventListener('click', function (event) {
    event.stopPropagation(); width = Math.min(maxWidth, width + 0.35);
    screen.scale.setScalar(width / 1000);
  });

  titleBar.addEventListener('pointerdown', function (event) {
    if (event.target === closeButton || event.target === smaller || event.target === larger) return;
    dragging = true; dragX = event.clientX; dragY = event.clientY;
    try { titleBar.setPointerCapture(event.pointerId); } catch (_) {}
    event.preventDefault();
  });
  titleBar.addEventListener('pointermove', function (event) {
    if (!dragging || !open) return;
    var dx = event.clientX - dragX, dy = event.clientY - dragY;
    dragX = event.clientX; dragY = event.clientY;
    var camera = world.camera;
    right.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
    up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    dragOffset.addScaledVector(right, dx * width / 1000);
    dragOffset.addScaledVector(up, -dy * width / 1000);
    placeInWorld();
  });
  function endDrag() { dragging = false; }
  titleBar.addEventListener('pointerup', endDrag);
  titleBar.addEventListener('pointercancel', endDrag);
  titleBar.addEventListener('lostpointercapture', endDrag);

  function resize() { cssRenderer.setSize(window.innerWidth, window.innerHeight); }
  window.addEventListener('resize', resize);
  fitWindow();

  function renderWindow() {
    if (!alive) return;
    requestAnimationFrame(renderWindow);
    if (open) cssRenderer.render(cssScene, world.camera);
  }
  renderWindow();

  window.KuroSnsWorldWindow = {
    iframe: iframe, object: screen,
    open: function () { setOpen(true); },
    close: function () { setOpen(false); },
    toggle: function () { setOpen(!open); },
    get isOpen() { return open; },
    destroy: function () {
      alive = false; setOpen(false);
      window.removeEventListener('resize', resize);
      launchButton.remove(); style.remove(); cssRenderer.domElement.remove();
      delete window.KuroSnsWindowOpen; delete window.KuroSnsWorldWindow;
      delete window.__KURO_SNS_PERSONAL_WINDOW__;
    }
  };
})();
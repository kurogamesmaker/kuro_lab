/* KURO SNS — personal floating window for the 3D world */
(function () {
  'use strict';
  if (window.__KURO_SNS_PERSONAL_WINDOW__) return;
  window.__KURO_SNS_PERSONAL_WINDOW__ = true;

  var world = window.KuroWorld3D;
  if (!world || !world.camera || !window.THREE || !THREE.CSS3DRenderer || !THREE.CSS3DObject) {
    console.error('[KURO SNS] Floating window could not start: world or CSS3DRenderer unavailable.');
    return;
  }

  var snsUrl = new URL('../kurosns/', document.currentScript.src).href;
  var cssScene = new THREE.Scene();
  var cssRenderer = new THREE.CSS3DRenderer();
  cssRenderer.setSize(window.innerWidth, window.innerHeight);
  cssRenderer.domElement.id = 'kuroSnsWindowLayer';
  cssRenderer.domElement.style.cssText =
    'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:25;';
  document.body.appendChild(cssRenderer.domElement);

  var style = document.createElement('style');
  style.textContent = [
    '#kuroSnsWindowButton{position:fixed;right:max(16px,env(safe-area-inset-right,0px));top:calc(env(safe-area-inset-top,0px) + 94px);z-index:31;display:flex;align-items:center;gap:8px;border:1px solid rgba(255,255,255,.95);border-radius:999px;padding:11px 17px;background:linear-gradient(135deg,#087ec2,#22b8df);color:#fff;box-shadow:0 6px 22px rgba(0,75,130,.26);font:700 13px/1 system-ui,sans-serif;letter-spacing:.04em;cursor:pointer;touch-action:manipulation}',
    '#kuroSnsWindowButton[aria-pressed="true"]{background:linear-gradient(135deg,#183653,#087ec2)}',
    '#kuroSnsWindowBackdrop{position:fixed;inset:0;z-index:20;border:0;padding:0;background:rgba(3,12,26,.30);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);cursor:default}',
    '#kuroSnsWindowBackdrop[hidden]{display:none}',
    '#kuroSnsWindowWrap{width:1000px;height:660px;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;border:1px solid rgba(255,255,255,.88);border-radius:14px;background:#fff;box-shadow:0 22px 80px rgba(0,0,0,.42),0 0 0 1px rgba(10,95,150,.2);pointer-events:auto;transform:translateZ(0);user-select:none}',
    '#kuroSnsWindowBar{height:40px;min-height:40px;box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:0 10px 0 14px;color:#eaf7ff;background:linear-gradient(100deg,#102a45,#14547a);font:600 12px/1 system-ui,sans-serif;cursor:grab;touch-action:none}',
    '#kuroSnsWindowBar:active{cursor:grabbing}',
    '#kuroSnsWindowMark{width:8px;height:8px;flex:none;border-radius:50%;background:#29d5ff;box-shadow:0 0 9px #29d5ff}',
    '#kuroSnsWindowTitle{font-weight:800;letter-spacing:.09em}',
    '#kuroSnsWindowHint{margin-left:4px;color:rgba(234,247,255,.66);font-size:10px;font-weight:500}',
    '#kuroSnsWindowTools{display:flex;align-items:center;gap:6px;margin-left:auto}',
    '#kuroSnsWindowTools button{width:25px;height:25px;border:1px solid rgba(255,255,255,.24);border-radius:7px;background:rgba(255,255,255,.1);color:#fff;font:700 15px/1 system-ui,sans-serif;cursor:pointer}',
    '#kuroSnsWindowTools button:hover{background:rgba(255,255,255,.22)}',
    '#kuroSnsWindowClose{background:rgba(255,80,100,.2)!important}',
    '#kuroSnsWindowFrame{display:block;width:1000px;height:620px;flex:none;border:0;background:#fff;pointer-events:auto}',
    '#kuroSnsWindowLayer iframe,#kuroSnsWindowLayer button{pointer-events:auto}',
    '@media(max-width:600px){#kuroSnsWindowButton{top:calc(env(safe-area-inset-top,0px) + 94px);right:12px;padding:10px 14px}}'
  ].join('');
  document.head.appendChild(style);

  var launchButton = document.createElement('button');
  launchButton.id = 'kuroSnsWindowButton';
  launchButton.type = 'button';
  launchButton.textContent = '▣  KURO SNS';
  launchButton.setAttribute('aria-pressed', 'false');
  launchButton.setAttribute('aria-label', 'KURO SNSウィンドウを開く');
  document.body.appendChild(launchButton);

  var backdrop = document.createElement('button');
  backdrop.id = 'kuroSnsWindowBackdrop';
  backdrop.type = 'button';
  backdrop.hidden = true;
  backdrop.setAttribute('aria-label', 'SNSウィンドウを閉じてワールドに戻る');
  document.body.appendChild(backdrop);

  var wrap = document.createElement('div');
  wrap.id = 'kuroSnsWindowWrap';
  wrap.style.visibility = 'hidden';

  var titleBar = document.createElement('div');
  titleBar.id = 'kuroSnsWindowBar';
  var mark = document.createElement('span');
  mark.id = 'kuroSnsWindowMark';
  var title = document.createElement('span');
  title.id = 'kuroSnsWindowTitle';
  title.textContent = 'KURO SNS';
  var hint = document.createElement('span');
  hint.id = 'kuroSnsWindowHint';
  hint.textContent = 'PERSONAL WINDOW';
  var tools = document.createElement('div');
  tools.id = 'kuroSnsWindowTools';

  var smaller = document.createElement('button');
  smaller.type = 'button';
  smaller.textContent = '−';
  smaller.title = 'ウィンドウを小さくする';
  smaller.setAttribute('aria-label', 'ウィンドウを小さくする');
  var larger = document.createElement('button');
  larger.type = 'button';
  larger.textContent = '+';
  larger.title = 'ウィンドウを大きくする';
  larger.setAttribute('aria-label', 'ウィンドウを大きくする');
  var closeButton = document.createElement('button');
  closeButton.id = 'kuroSnsWindowClose';
  closeButton.type = 'button';
  closeButton.textContent = '×';
  closeButton.title = '閉じる';
  closeButton.setAttribute('aria-label', 'KURO SNSウィンドウを閉じる');
  tools.appendChild(smaller);
  tools.appendChild(larger);
  tools.appendChild(closeButton);
  titleBar.appendChild(mark);
  titleBar.appendChild(title);
  titleBar.appendChild(hint);
  titleBar.appendChild(tools);

  var iframe = document.createElement('iframe');
  iframe.id = 'kuroSnsWindowFrame';
  iframe.title = 'KURO SNS';
  iframe.loading = 'eager';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'camera; microphone; autoplay; clipboard-read; clipboard-write; encrypted-media; fullscreen; display-capture; notifications';
  iframe.setAttribute('allowfullscreen', '');
  wrap.appendChild(titleBar);
  wrap.appendChild(iframe);

  var screen = new THREE.CSS3DObject(wrap);
  cssScene.add(screen);

  var open = false;
  var hasLoaded = false;
  var worldWidth = 4.8;
  var minWidth = 2.65;
  var maxWidth = 5.4;
  var offsetX = 0;
  var offsetY = 0;
  var distance = 5.4;
  var dragging = false;
  var dragX = 0;
  var dragY = 0;
  var forward = new THREE.Vector3();
  var right = new THREE.Vector3();
  var up = new THREE.Vector3();

  function fitWindow() {
    var aspect = Math.max(0.35, window.innerWidth / Math.max(1, window.innerHeight));
    worldWidth = Math.max(minWidth, Math.min(maxWidth, aspect * 3.05));
    screen.scale.setScalar(worldWidth / 1000);
  }

  function setOpen(next) {
    open = !!next;
    window.KuroSnsWindowOpen = open;
    backdrop.hidden = !open;
    wrap.style.visibility = open ? 'visible' : 'hidden';
    launchButton.setAttribute('aria-pressed', open ? 'true' : 'false');
    launchButton.textContent = open ? '×  SNSを閉じる' : '▣  KURO SNS';
    launchButton.setAttribute('aria-label', open ? 'KURO SNSウィンドウを閉じる' : 'KURO SNSウィンドウを開く');
    if (open && !hasLoaded) {
      iframe.src = snsUrl;
      hasLoaded = true;
    }
    if (!open) {
      dragging = false;
      offsetX = 0;
      offsetY = 0;
      launchButton.focus({ preventScroll: true });
    }
  }

  launchButton.addEventListener('click', function () { setOpen(!open); });
  backdrop.addEventListener('click', function () { setOpen(false); });
  closeButton.addEventListener('click', function (event) {
    event.stopPropagation();
    setOpen(false);
  });
  smaller.addEventListener('click', function (event) {
    event.stopPropagation();
    worldWidth = Math.max(minWidth, worldWidth - 0.35);
    screen.scale.setScalar(worldWidth / 1000);
  });
  larger.addEventListener('click', function (event) {
    event.stopPropagation();
    worldWidth = Math.min(maxWidth, worldWidth + 0.35);
    screen.scale.setScalar(worldWidth / 1000);
  });

  titleBar.addEventListener('pointerdown', function (event) {
    if (event.target === closeButton || event.target === smaller || event.target === larger) return;
    dragging = true;
    dragX = event.clientX;
    dragY = event.clientY;
    try { titleBar.setPointerCapture(event.pointerId); } catch (_) {}
    event.preventDefault();
  });
  titleBar.addEventListener('pointermove', function (event) {
    if (!dragging) return;
    var dx = event.clientX - dragX;
    var dy = event.clientY - dragY;
    dragX = event.clientX;
    dragY = event.clientY;
    offsetX += dx * (worldWidth / 1000);
    offsetY -= dy * (worldWidth / 1000);
    var limitX = worldWidth * 0.65;
    var limitY = worldWidth * 0.55;
    offsetX = Math.max(-limitX, Math.min(limitX, offsetX));
    offsetY = Math.max(-limitY, Math.min(limitY, offsetY));
  });
  function endDrag() { dragging = false; }
  titleBar.addEventListener('pointerup', endDrag);
  titleBar.addEventListener('pointercancel', endDrag);
  titleBar.addEventListener('lostpointercapture', endDrag);

  function resize() {
    cssRenderer.setSize(window.innerWidth, window.innerHeight);
    fitWindow();
  }
  window.addEventListener('resize', resize);
  fitWindow();

  var alive = true;
  function renderWindow() {
    if (!alive) return;
    requestAnimationFrame(renderWindow);
    if (open) {
      var camera = world.camera;
      camera.updateMatrixWorld(true);
      forward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      right.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
      up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
      screen.position.copy(camera.position)
        .addScaledVector(forward, distance)
        .addScaledVector(right, offsetX)
        .addScaledVector(up, offsetY);
      screen.quaternion.copy(camera.quaternion);
      cssRenderer.render(cssScene, camera);
    }
  }
  renderWindow();

  window.KuroSnsWorldWindow = {
    iframe: iframe,
    object: screen,
    open: function () { setOpen(true); },
    close: function () { setOpen(false); },
    toggle: function () { setOpen(!open); },
    get isOpen() { return open; },
    destroy: function () {
      alive = false;
      setOpen(false);
      window.removeEventListener('resize', resize);
      cssScene.remove(screen);
      cssRenderer.domElement.remove();
      launchButton.remove();
      backdrop.remove();
      style.remove();
      delete window.KuroSnsWindowOpen;
      delete window.KuroSnsWorldWindow;
      delete window.__KURO_SNS_PERSONAL_WINDOW__;
    }
  };
})();
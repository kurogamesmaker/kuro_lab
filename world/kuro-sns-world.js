/* KURO SNS bridge for the KURO WORLD page.
 * Keeps the existing SNS page intact and opens it in a same-origin overlay,
 * so its existing sign-in/localStorage session and layout are reused.
 */
(function () {
  'use strict';

  if (document.getElementById('kuroSnsWorldLaunch')) return;

  var currentScript = document.currentScript;
  var scriptUrl = currentScript && currentScript.src ? currentScript.src : window.location.href;
  var snsUrl = new URL('../kurosns/', scriptUrl).href;

  var style = document.createElement('style');
  style.id = 'kuroSnsWorldStyles';
  style.textContent = [
    '#kuroSnsWorldLaunch{position:fixed;left:max(16px,env(safe-area-inset-left,0px));top:calc(env(safe-area-inset-top,0px) + 62px);z-index:120;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 16px;border:1px solid rgba(255,255,255,.95);border-radius:999px;background:linear-gradient(135deg,#087ec2,#22b8df);color:#fff;font:800 12px/1 system-ui,-apple-system,sans-serif;letter-spacing:.045em;box-shadow:0 5px 18px rgba(0,70,130,.25);cursor:pointer;-webkit-tap-highlight-color:transparent}',
    '#kuroSnsWorldLaunch:hover{filter:brightness(1.06);transform:translateY(-1px)}',
    '#kuroSnsWorldLaunch:active{transform:scale(.97)}',
    '#kuroSnsWorldLaunch:focus-visible{outline:3px solid #fff;outline-offset:3px}',
    '#kuroSnsWorldOverlay{position:fixed;inset:0;z-index:2147483647;background:#fff;overflow:hidden;isolation:isolate}',
    '#kuroSnsWorldOverlay[hidden]{display:none!important}',
    '#kuroSnsWorldFrame{position:absolute;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;background:#fff}',
    '#kuroSnsWorldClose{position:absolute;top:max(10px,env(safe-area-inset-top,0px));right:max(10px,env(safe-area-inset-right,0px));z-index:2;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:42px;padding:0 14px;border:1px solid rgba(15,23,42,.14);border-radius:999px;background:rgba(255,255,255,.94);color:#172033;font:750 12px/1 system-ui,-apple-system,sans-serif;box-shadow:0 4px 18px rgba(15,23,42,.18);cursor:pointer;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}',
    '#kuroSnsWorldClose:focus-visible{outline:3px solid #0ea5e9;outline-offset:2px}',
    '@media(max-width:520px){#kuroSnsWorldLaunch{min-height:40px;padding:0 13px;font-size:11px}#kuroSnsWorldClose{min-height:40px;padding:0 12px}}',
    '@media(prefers-reduced-motion:reduce){#kuroSnsWorldLaunch{transition:none}}'
  ].join('');
  document.head.appendChild(style);

  var launch = document.createElement('button');
  launch.type = 'button';
  launch.id = 'kuroSnsWorldLaunch';
  launch.textContent = '💬  KURO SNS';
  launch.setAttribute('aria-haspopup', 'dialog');
  launch.setAttribute('aria-controls', 'kuroSnsWorldOverlay');
  launch.setAttribute('aria-expanded', 'false');
  launch.setAttribute('aria-label', 'ワールド内でKURO SNSを開く');

  var overlay = document.createElement('section');
  overlay.id = 'kuroSnsWorldOverlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'KURO SNS');
  overlay.hidden = true;

  var frame = document.createElement('iframe');
  frame.id = 'kuroSnsWorldFrame';
  frame.title = 'KURO SNS';
  frame.loading = 'eager';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.allow = 'camera; microphone; autoplay; clipboard-read; clipboard-write; encrypted-media; fullscreen; display-capture; notifications';
  frame.setAttribute('allowfullscreen', '');

  var close = document.createElement('button');
  close.type = 'button';
  close.id = 'kuroSnsWorldClose';
  close.innerHTML = '<span aria-hidden="true">←</span><span>ワールドへ戻る</span>';
  close.setAttribute('aria-label', 'KURO SNSを閉じてワールドへ戻る');

  overlay.appendChild(frame);
  overlay.appendChild(close);
  document.body.appendChild(launch);
  document.body.appendChild(overlay);

  var loaded = false;
  var returnFocus = launch;

  function releaseMovementKeys() {
    var keys = [
      ['KeyW', 'w'], ['KeyA', 'a'], ['KeyS', 's'], ['KeyD', 'd'],
      ['ArrowUp', 'ArrowUp'], ['ArrowDown', 'ArrowDown'],
      ['ArrowLeft', 'ArrowLeft'], ['ArrowRight', 'ArrowRight'],
      ['Space', ' '], ['ShiftLeft', 'Shift'], ['ShiftRight', 'Shift'],
      ['KeyE', 'e'], ['KeyT', 't']
    ];
    keys.forEach(function (item) {
      try {
        window.dispatchEvent(new KeyboardEvent('keyup', {
          key: item[1], code: item[0], bubbles: true, cancelable: true
        }));
      } catch (_) {}
    });
  }

  function openSns() {
    returnFocus = document.activeElement && document.activeElement.focus ? document.activeElement : launch;
    releaseMovementKeys();
    overlay.hidden = false;
    launch.setAttribute('aria-expanded', 'true');
    if (!loaded) {
      loaded = true;
      frame.src = snsUrl;
    } else {
      try { frame.contentWindow.focus(); } catch (_) {}
    }
  }

  function closeSns() {
    if (overlay.hidden) return;
    overlay.hidden = true;
    launch.setAttribute('aria-expanded', 'false');
    if (returnFocus && typeof returnFocus.focus === 'function') {
      try { returnFocus.focus({ preventScroll: true }); } catch (_) { returnFocus.focus(); }
    } else {
      launch.focus();
    }
  }

  function handleEscape(event) {
    if (event.key !== 'Escape' || overlay.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    closeSns();
  }

  launch.addEventListener('click', openSns);
  close.addEventListener('click', closeSns);
  document.addEventListener('keydown', handleEscape, true);
  document.addEventListener('keyup', function (event) {
    if (overlay.hidden) return;
    if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Space|ShiftLeft|ShiftRight)$/.test(event.code || '')) {
      event.stopPropagation();
      if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    }
  }, true);

  frame.addEventListener('load', function () {
    try {
      frame.contentWindow.addEventListener('keydown', handleEscape, true);
      frame.contentWindow.focus();
    } catch (_) {
      // The external login provider can temporarily navigate the frame cross-origin.
    }
  });

  // Prevent the 3D world from receiving movement keys while focus is on the parent UI.
  document.addEventListener('keydown', function (event) {
    if (overlay.hidden) return;
    if (event.key === 'Escape') return;
    if (event.target === close || event.target === launch) {
      if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Space|ShiftLeft|ShiftRight)$/.test(event.code || '')) {
        event.preventDefault();
        event.stopPropagation();
        if (event.stopImmediatePropagation) event.stopImmediatePropagation();
      }
    }
  }, true);
})();

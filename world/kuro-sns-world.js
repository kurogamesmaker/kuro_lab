/* KURO SNS — interactive 3D world display */
(function () {
  'use strict';
  if (window.__KURO_SNS_3D_SCREEN__) return;
  window.__KURO_SNS_3D_SCREEN__ = true;

  var world = window.KuroWorld3D;
  if (!world || !window.THREE || !THREE.CSS3DRenderer || !THREE.CSS3DObject) {
    console.error('[KURO SNS] 3D screen could not start: world or CSS3DRenderer unavailable.');
    return;
  }

  var snsUrl = new URL('../kurosns/', document.currentScript.src).href;
  var cssScene = new THREE.Scene();
  var cssRenderer = new THREE.CSS3DRenderer();
  cssRenderer.setSize(window.innerWidth, window.innerHeight);
  cssRenderer.domElement.id = 'kuroSns3DLayer';
  cssRenderer.domElement.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:5;';
  document.body.appendChild(cssRenderer.domElement);

  var style = document.createElement('style');
  style.textContent = [
    '#kuroSns3DFrame{display:block;width:1000px;height:640px;border:0;background:#fff;border-radius:10px;pointer-events:auto;box-shadow:0 0 0 1px rgba(255,255,255,.75),0 16px 48px rgba(4,22,46,.32)}',
    '#kuroSns3DFrameWrap{width:1000px;height:640px;overflow:hidden;border-radius:10px;background:#fff;pointer-events:auto;transform:translateZ(0)}',
    '#kuroSns3DFrameWrap:after{content:"";position:absolute;inset:0;pointer-events:none;border:1px solid rgba(255,255,255,.3);border-radius:10px}',
    '#kuroSns3DLayer iframe{pointer-events:auto}',
    '@media(prefers-reduced-motion:reduce){#kuroSns3DLayer{scroll-behavior:auto}}'
  ].join('');
  document.head.appendChild(style);

  // Physical monitor body in the WebGL world.
  var frameMat = new THREE.MeshStandardMaterial({
    color: 0x10243c, metalness: 0.72, roughness: 0.28,
    emissive: 0x06233d, emissiveIntensity: 0.5
  });
  var trimMat = new THREE.MeshStandardMaterial({
    color: 0x20bde8, metalness: 0.45, roughness: 0.25,
    emissive: 0x087eaf, emissiveIntensity: 1.2
  });
  var screenBody = new THREE.Mesh(new THREE.BoxGeometry(10.7, 7.15, 0.58), frameMat);
  screenBody.position.set(0, 5.25, 69.78);
  screenBody.castShadow = true;
  screenBody.receiveShadow = true;
  world.scene.add(screenBody);

  var topLight = new THREE.Mesh(new THREE.BoxGeometry(10.25, 0.055, 0.035), trimMat);
  topLight.position.set(0, 8.79, 70.09);
  world.scene.add(topLight);
  var bottomLight = topLight.clone();
  bottomLight.position.y = 1.71;
  world.scene.add(bottomLight);

  var stand = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 1.2, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x183653, metalness: 0.7, roughness: 0.35 })
  );
  stand.position.set(0, 1.15, 69.78);
  world.scene.add(stand);
  var base = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 0.18, 1.1),
    frameMat
  );
  base.position.set(0, 0.54, 69.78);
  world.scene.add(base);

  var wrap = document.createElement('div');
  wrap.id = 'kuroSns3DFrameWrap';
  var iframe = document.createElement('iframe');
  iframe.id = 'kuroSns3DFrame';
  iframe.title = 'KURO SNS';
  iframe.loading = 'eager';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'camera; microphone; autoplay; clipboard-read; clipboard-write; encrypted-media; fullscreen; display-capture; notifications';
  iframe.setAttribute('allowfullscreen', '');
  iframe.src = snsUrl;
  wrap.appendChild(iframe);

  var screen = new THREE.CSS3DObject(wrap);
  screen.position.set(0, 5.25, 70.09);
  screen.scale.set(0.01, 0.01, 0.01);
  cssScene.add(screen);

  // Start screen rendering with the same camera as the 3D world.
  function resize() {
    cssRenderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener('resize', resize);
  var alive = true;
  function renderScreen() {
    if (!alive) return;
    requestAnimationFrame(renderScreen);
    cssRenderer.render(cssScene, world.camera);
  }
  renderScreen();

  // Expose a tiny diagnostic handle without changing the SNS application.
  window.KuroSnsWorldScreen = {
    iframe: iframe,
    object: screen,
    close: function () { wrap.style.visibility = 'hidden'; },
    show: function () { wrap.style.visibility = 'visible'; },
    destroy: function () {
      alive = false;
      window.removeEventListener('resize', resize);
      world.scene.remove(screenBody, topLight, bottomLight, stand, base);
      cssScene.remove(screen);
      cssRenderer.domElement.remove();
      style.remove();
    }
  };
})();

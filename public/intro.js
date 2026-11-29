/**
 * intro.js —— 首屏进入动画：散落粒子汇聚成「+」，然后整层淡出
 * 只在本次会话第一次进入介绍页时播放；尊重 prefers-reduced-motion。
 */
(function () {
  'use strict';
  const KEY = 'aw-intro-played';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (sessionStorage.getItem(KEY)) return;
  sessionStorage.setItem(KEY, '1');

  const veil = document.createElement('div');
  veil.className = 'intro-veil';
  veil.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  veil.appendChild(canvas);
  document.body.appendChild(veil);

  const ctx = canvas.getContext('2d');
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.min(window.innerWidth, window.innerHeight) * 0.42;
  const W = size * 1.6, H = size * 1.6;
  canvas.width = W * DPR; canvas.height = H * DPR;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

  // 目标点：7×7 十字取格，形成加号
  const unit = size / 7, mid = 3, cells = [];
  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      if (Math.abs(c - mid) > 1 && Math.abs(r - mid) > 1) continue;
      cells.push({ x: W / 2 + (c - mid) * unit, y: H / 2 + (r - mid) * unit });
    }
  }
  const dots = cells.map((t) => ({
    x: Math.random() * W, y: Math.random() * H,
    tx: t.x, ty: t.y, r: 2 + Math.random() * 2, delay: Math.random() * 300,
  }));

  const start = performance.now();
  const DURATION = 1100;
  function frame(now) {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    dots.forEach((d) => {
      const k = Math.min(1, Math.max(0, (t - d.delay) / DURATION));
      const e = 1 - Math.pow(1 - k, 3);
      const x = d.x + (d.tx - d.x) * e;
      const y = d.y + (d.ty - d.y) * e;
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(143,163,127,${0.35 + 0.6 * e})`;
      ctx.fill();
    });
    if (t < DURATION + 500) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  setTimeout(() => {
    veil.classList.add('is-done');
    setTimeout(() => veil.remove(), 600);
  }, 1500);
})();

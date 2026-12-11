// ゲーム共通の小道具
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeInOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
export const rand = (a, b) => a + Math.random() * (b - a);

export function el(parent, tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
}

// 画面いっぱいの 2D キャンバス（CSS ピクセルで描ける）
export function canvas2d(stage) {
  const cv = document.createElement('canvas');
  stage.insertBefore(cv, stage.firstChild);
  const ctx = cv.getContext('2d');
  const o = { cv, ctx, W: 0, H: 0, dpr: 1 };
  const fit = () => {
    o.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    o.W = stage.clientWidth;
    o.H = stage.clientHeight;
    cv.width = Math.round(o.W * o.dpr);
    cv.height = Math.round(o.H * o.dpr);
    ctx.setTransform(o.dpr, 0, 0, o.dpr, 0, 0);
  };
  fit();
  window.addEventListener('resize', fit);
  o.dispose = () => { window.removeEventListener('resize', fit); cv.remove(); };
  return o;
}

// 毎フレーム呼ぶループ。fn(dt 秒, 経過秒)。止める関数を返す
export function loop(fn) {
  let id = 0;
  let last = performance.now();
  const t0 = last;
  let alive = true;
  const tick = (now) => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    fn(dt, (now - t0) / 1000);
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => { alive = false; cancelAnimationFrame(id); };
}

// 後片付けをまとめる
export function bag() {
  const fns = [];
  const add = (f) => { fns.push(f); return f; };
  add.on = (target, type, fn, opt) => { target.addEventListener(type, fn, opt); fns.push(() => target.removeEventListener(type, fn, opt)); };
  add.timer = (fn, ms) => { const id = setTimeout(fn, ms); fns.push(() => clearTimeout(id)); return id; };
  add.run = () => { while (fns.length) { try { fns.pop()(); } catch (e) { console.error(e); } } };
  return add;
}

export function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 指が要素の外に出ても追い続ける（対応していない環境では何もしない）
export function capture(target, e) {
  try { target.setPointerCapture(e.pointerId); } catch (err) { /* 合成イベントなど */ }
}

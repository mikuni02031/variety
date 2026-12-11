// 上司にお酌: スマホをお題の角度ぴったりにかたむける
import { canvas2d, loop, bag, el, clamp, lerp, easeOut, easeInOut, rand, roundRect, capture } from '../util.js';
import { sfx, tone, noise } from '../audio.js';

export function scoreFor(target, actual) {
  return Math.round(Math.max(0, 100 - 4 * Math.abs(actual - target)) * 10) / 10;
}
// 2つの重力ベクトルのなす角(度)
export function angleBetween(a, b) {
  const la = Math.hypot(a.x, a.y, a.z), lb = Math.hypot(b.x, b.y, b.z);
  if (la < 1e-6 || lb < 1e-6) return 0;
  return (Math.acos(clamp((a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb), -1, 1)) * 180) / Math.PI;
}
function mix(c1, c2, t) {
  const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const a = p(c1), b = p(c2);
  return `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], clamp(t, 0, 1)))).join(',')})`;
}

function tokkuri(g, x, y, h, ang) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  const w = h * 0.5;
  g.beginPath();
  g.moveTo(-w * 0.17, -h * 0.5);
  g.lineTo(w * 0.17, -h * 0.5);
  g.quadraticCurveTo(w * 0.09, -h * 0.38, w * 0.11, -h * 0.28);
  g.bezierCurveTo(w * 0.52, -h * 0.12, w * 0.58, h * 0.4, w * 0.34, h * 0.5);
  g.lineTo(-w * 0.34, h * 0.5);
  g.bezierCurveTo(-w * 0.58, h * 0.4, -w * 0.52, -h * 0.12, -w * 0.11, -h * 0.28);
  g.quadraticCurveTo(-w * 0.09, -h * 0.38, -w * 0.17, -h * 0.5);
  g.closePath();
  const gr = g.createLinearGradient(-w * 0.5, 0, w * 0.5, 0);
  gr.addColorStop(0, '#cfd6e4'); gr.addColorStop(0.35, '#ffffff'); gr.addColorStop(1, '#aab4c8');
  g.fillStyle = gr; g.fill();
  g.strokeStyle = '#1d3a6e'; g.lineWidth = Math.max(2, h * 0.016); g.stroke();
  g.save(); g.clip();
  g.fillStyle = '#1d4e9e'; g.fillRect(-w, h * 0.3, w * 2, h * 0.05); g.fillRect(-w, -h * 0.2, w * 2, h * 0.025);
  g.restore();
  g.fillStyle = '#1d3a6e'; g.font = `900 ${h * 0.2}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('酒', 0, h * 0.1);
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#eef2f8'; g.beginPath(); g.ellipse(0, -h * 0.5, w * 0.2, h * 0.022, 0, 0, Math.PI * 2); g.fill(); g.stroke();
  g.restore();
}

// ハゲの上司。rage 0〜1、happy なら満面の笑み
function boss(g, x, y, R, rage, t, happy, wet) {
  g.save();
  g.translate(x + (rage > 0.3 ? Math.sin(t * 55) * rage * 4 : 0), y + (rage > 0.7 ? Math.abs(Math.sin(t * 14)) * -8 : 0));
  const skin = mix('#f2c79e', '#e2402a', rage);
  // 体
  g.fillStyle = '#27324a';
  g.beginPath(); g.moveTo(-R * 1.55, R * 3); g.quadraticCurveTo(-R * 1.5, R * 1.0, -R * 0.5, R * 0.86); g.lineTo(R * 0.5, R * 0.86); g.quadraticCurveTo(R * 1.5, R * 1.0, R * 1.55, R * 3); g.closePath(); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-R * 0.4, R * 0.86); g.lineTo(0, R * 1.75); g.lineTo(R * 0.4, R * 0.86); g.closePath(); g.fill();
  g.fillStyle = '#c1121f'; g.beginPath(); g.moveTo(-R * 0.1, R * 0.95); g.lineTo(R * 0.1, R * 0.95); g.lineTo(R * 0.17, R * 1.75); g.lineTo(0, R * 1.95); g.lineTo(-R * 0.17, R * 1.75); g.closePath(); g.fill();
  // 首・耳・頭
  g.fillStyle = skin; g.fillRect(-R * 0.3, R * 0.6, R * 0.6, R * 0.36);
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * R * 0.99, R * 0.08, R * 0.17, R * 0.24, 0, 0, Math.PI * 2); g.fill(); }
  g.beginPath(); g.ellipse(0, 0, R, R * 1.06, 0, 0, Math.PI * 2); g.fill();
  // 横の毛と、てっぺんの1本
  g.fillStyle = '#4a4a4a';
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * R * 0.93, -R * 0.2, R * 0.13, R * 0.3, s * 0.25, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = '#333'; g.lineWidth = Math.max(1.5, R * 0.025); g.lineCap = 'round';
  g.beginPath(); g.moveTo(0, -R * 1.04); g.quadraticCurveTo(Math.sin(t * 3) * R * 0.15, -R * 1.4, R * 0.28 + Math.sin(t * 3) * R * 0.08, -R * 1.3); g.stroke();
  // テカリ
  g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.ellipse(-R * 0.36, -R * 0.64, R * 0.3, R * 0.11, -0.55, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(R * 0.3, -R * 0.78, R * 0.06, 0, Math.PI * 2); g.fill();
  // まゆ
  g.strokeStyle = '#2a2a2a'; g.lineWidth = R * 0.1;
  const br = happy ? -0.25 : 0.1 + rage * 0.55;
  for (const s of [-1, 1]) {
    g.save(); g.translate(s * R * 0.42, -R * 0.3); g.rotate(s * br);
    g.beginPath(); g.moveTo(-R * 0.22, 0); g.lineTo(R * 0.22, 0); g.stroke(); g.restore();
  }
  // 目
  for (const s of [-1, 1]) {
    const ex = s * R * 0.42, ey = -R * 0.06;
    if (happy) { g.lineWidth = R * 0.07; g.beginPath(); g.arc(ex, ey + R * 0.08, R * 0.16, Math.PI * 1.15, Math.PI * 1.85); g.stroke(); }
    else {
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ex, ey, R * (0.15 + rage * 0.06), 0, Math.PI * 2); g.fill();
      if (rage > 0.55) { g.strokeStyle = 'rgba(220,30,30,.8)'; g.lineWidth = 1.2; for (let i = 0; i < 4; i++) { const a = i * 1.6 + 0.4; g.beginPath(); g.moveTo(ex + Math.cos(a) * R * 0.19, ey + Math.sin(a) * R * 0.19); g.lineTo(ex + Math.cos(a) * R * 0.08, ey + Math.sin(a) * R * 0.08); g.stroke(); } g.strokeStyle = '#2a2a2a'; }
      g.fillStyle = '#111'; g.beginPath(); g.arc(ex - R * 0.03, ey + R * 0.02, R * (0.07 - rage * 0.025), 0, Math.PI * 2); g.fill();
    }
  }
  // 鼻・口
  g.fillStyle = mix('#e3ac80', '#c8301e', rage); g.beginPath(); g.ellipse(0, R * 0.2, R * 0.15, R * 0.11, 0, 0, Math.PI * 2); g.fill();
  if (happy) {
    g.fillStyle = '#7a1022'; g.beginPath(); g.moveTo(-R * 0.4, R * 0.42); g.quadraticCurveTo(0, R * 0.95, R * 0.4, R * 0.42); g.closePath(); g.fill();
    g.fillStyle = '#fff'; g.fillRect(-R * 0.3, R * 0.42, R * 0.6, R * 0.07);
  } else if (rage < 0.3) {
    g.strokeStyle = '#5a2a1a'; g.lineWidth = R * 0.06; g.beginPath(); g.moveTo(-R * 0.25, R * 0.56); g.quadraticCurveTo(0, R * (0.52 - rage * 0.3), R * 0.25, R * 0.56); g.stroke();
  } else {
    const mh = R * (0.16 + rage * 0.2) * (0.8 + Math.abs(Math.sin(t * 16)) * 0.3);
    g.fillStyle = '#5a0c18'; g.beginPath(); g.ellipse(0, R * 0.6, R * 0.4, mh, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.fillRect(-R * 0.26, R * 0.6 - mh * 0.92, R * 0.52, mh * 0.3);
    g.fillStyle = '#e8627a'; g.beginPath(); g.ellipse(0, R * 0.6 + mh * 0.55, R * 0.2, mh * 0.35, 0, 0, Math.PI * 2); g.fill();
  }
  // 青筋
  if (rage > 0.3) {
    g.strokeStyle = '#b00020'; g.lineWidth = R * 0.05;
    const vx = R * 0.56, vy = -R * 0.66, vs = R * 0.11 * (1 + Math.sin(t * 20) * 0.15);
    for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + Math.PI / 4; g.beginPath(); g.arc(vx + Math.cos(a) * vs * 1.3, vy + Math.sin(a) * vs * 1.3, vs, a + Math.PI * 0.75, a + Math.PI * 1.25); g.stroke(); }
  }
  // 湯気
  if (rage > 0.7) {
    for (let i = 0; i < 6; i++) {
      const ph = (t * 1.3 + i / 6) % 1;
      g.fillStyle = `rgba(255,255,255,${(1 - ph) * 0.75})`;
      g.beginPath(); g.arc((i % 2 ? -1 : 1) * R * (0.3 + (i % 3) * 0.25) + Math.sin(t * 6 + i) * 5, -R * (1.15 + ph * 1.0), R * (0.1 + ph * 0.14), 0, Math.PI * 2); g.fill();
    }
  }
  // 頭にかかったお酒
  if (wet > 0) {
    g.fillStyle = 'rgba(170,220,255,.85)';
    for (let i = 0; i < 5; i++) { const ph = (t * 0.8 + i * 0.23) % 1; g.beginPath(); g.ellipse((i - 2) * R * 0.3, -R * 0.8 + ph * R * 1.2, R * 0.05, R * 0.09, 0, 0, Math.PI * 2); g.fill(); }
  }
  g.restore();
}

export function start(stage, ctx) {
  const off = bag();
  const c = canvas2d(stage);
  off(c.dispose);
  const g = c.ctx;
  const target = 15 + Math.floor(Math.random() * 96); // 15〜110度
  let phase = 'task';
  let pt = 0;
  let useSensor = false;
  let lp = null; // なめらかにした重力
  let g0 = null; // スタート時の重力
  let dragAng = 0;
  let dragFrom = null;
  let actual = 0, err = 0, score = 0;
  let streamHit = false;
  const drops = [];
  const cues = [];
  const ui = [];
  const clearUi = () => { while (ui.length) ui.pop().remove(); };
  off(clearUi);
  off(() => stage.classList.remove('shake'));

  const onMotion = (e) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    if (!lp) lp = { x: a.x, y: a.y, z: a.z };
    else { lp.x += (a.x - lp.x) * 0.25; lp.y += (a.y - lp.y) * 0.25; lp.z += (a.z - lp.z) * 0.25; }
  };

  function showTask() {
    const card = el(stage, 'div', 'g-card', `<h3>上司からのお題</h3>
      <div class="q">ぴったり<b>${target}°</b>かたむけて注げ！</div>
      <p>スマホがとっくりです。スタートを押した姿勢が0度。<br>お題の角度までかたむけたら、画面をタップ。</p>
      <button class="big">スタート</button>`);
    ui.push(card);
    card.querySelector('.big').addEventListener('click', begin, { once: true });
  }

  async function begin() {
    sfx.tap();
    let ok = typeof DeviceMotionEvent !== 'undefined';
    try {
      if (ok && typeof DeviceMotionEvent.requestPermission === 'function') ok = (await DeviceMotionEvent.requestPermission()) === 'granted';
    } catch (e) { ok = false; }
    if (phase !== 'task') return;
    clearUi();
    if (ok) off.on(window, 'devicemotion', onMotion);
    phase = 'calib';
    pt = 0;
    ui.push(el(stage, 'div', 'g-top', `<span class="g-pill">お題 <b>${target}°</b></span>`));
    ui.push(el(stage, 'div', 'g-hint', '<span>0度をはかっています…そのまま動かさないで</span>'));
  }

  function toMeasure() {
    useSensor = !!lp;
    if (useSensor) g0 = { ...lp };
    phase = 'measure';
    pt = 0;
    ui[ui.length - 1].innerHTML = useSensor
      ? '<span>スマホをかたむけて…ここだと思ったら画面をタップ！</span>'
      : '<span>この端末は傾きセンサーが使えません。<br>画面を左右にドラッグしてとっくりをかたむけ、下のボタンで確定</span>';
    if (!useSensor) {
      ui[ui.length - 1].style.bottom = '110px';
      const b = el(stage, 'button', 'g-btn', 'ここで注ぐ！');
      ui.push(b);
      b.addEventListener('click', lock, { once: true });
    }
    sfx.count();
  }

  function lock() {
    if (phase !== 'measure') return;
    actual = useSensor ? angleBetween(g0, lp) : dragAng;
    actual = Math.round(actual * 10) / 10;
    err = actual - target;
    score = scoreFor(target, actual);
    clearUi();
    phase = 'result';
    pt = 0;
    sfx.tap();
    const a = Math.abs(err);
    // 場面の進み（秒）に合わせて鳴らす・終える
    cues.push([0.9, () => noise({ d: 1.3, v: a <= 3 ? 0.12 : 0.2, f: 2600, q: 0.6, type: 'bandpass', a: 0.1 })]);
    cues.push([1.5, () => {
      if (a <= 3) { sfx.good(); return; }
      const lv = clamp((a - 3) / 17, 0, 1);
      tone({ f: 180, f2: 90 + lv * 60, d: 0.7 + lv * 0.5, type: 'sawtooth', v: 0.12 + lv * 0.14 });
      noise({ d: 0.6 + lv * 0.5, v: 0.1 + lv * 0.2, f: 700, q: 2, type: 'bandpass' });
      if (lv > 0.4) { stage.classList.add('shake'); if (navigator.vibrate) navigator.vibrate([120, 60, 200]); }
    }]);
    const sub = `お題 ${target}° → ${actual.toFixed(1)}°（${err >= 0 ? '+' : '−'}${a.toFixed(1)}°）`;
    cues.push([3.9, () => { stage.classList.remove('shake'); ctx.finish({ score, text: `${score.toFixed(1)}点`, sub }); }]);
  }
  // 自動テスト・デバッグ用: 重力ベクトルを直接わたす
  window.__oshaku = { feed: (x, y, z) => onMotion({ accelerationIncludingGravity: { x, y, z } }), get phase() { return phase; } };
  off(() => { delete window.__oshaku; });

  off.on(c.cv, 'pointerdown', (e) => {
    if (phase !== 'measure') return;
    if (useSensor) { if (pt > 0.6) lock(); return; }
    dragFrom = { x: e.clientX, a: dragAng };
    capture(c.cv, e);
  });
  off.on(c.cv, 'pointermove', (e) => { if (dragFrom && phase === 'measure') dragAng = clamp(dragFrom.a + (e.clientX - dragFrom.x) * 0.5, 0, 150); });
  off.on(c.cv, 'pointerup', () => { dragFrom = null; });

  function speech(lines, x, y, w, col) {
    const lh = 24;
    const h = lines.length * lh + 22;
    g.fillStyle = '#fff'; g.strokeStyle = col; g.lineWidth = 4;
    roundRect(g, x - w / 2, y - h, w, h, 16); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(x + w * 0.2, y - 2); g.lineTo(x + w * 0.3, y + 22); g.lineTo(x + w * 0.36, y - 2); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.fillRect(x + w * 0.2 + 3, y - 6, w * 0.16 - 6, 6);
    g.fillStyle = col; g.font = '900 18px sans-serif'; g.textAlign = 'center';
    lines.forEach((s, i) => g.fillText(s, x, y - h + 30 + i * lh));
  }

  function tick(dt, t) {
    pt += dt;
    const { W, H } = c;
    // 居酒屋の壁
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#5b3a1e'); bg.addColorStop(1, '#2e1c0e');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,.18)';
    for (let x = 0; x < W; x += 64) g.fillRect(x, 0, 3, H);
    // 赤ちょうちん
    const lx = W - 54, ly = 96 + Math.sin(t * 1.5) * 3;
    g.fillStyle = '#d62828'; g.beginPath(); g.ellipse(lx, ly, 30, 40, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1b1b'; g.fillRect(lx - 16, ly - 46, 32, 8); g.fillRect(lx - 16, ly + 38, 32, 8);
    g.fillStyle = '#fff'; g.font = '900 22px serif'; g.textAlign = 'center'; g.fillText('酒', lx, ly + 8);

    if (phase === 'calib' && pt > 0.7) toMeasure();

    if (phase === 'task' || phase === 'calib' || phase === 'measure') {
      const hgt = Math.min(H * 0.5, W * 1.1);
      tokkuri(g, W / 2, H * 0.52, hgt, useSensor ? 0 : (dragAng * Math.PI) / 180);
      return;
    }

    // ---- 結果の場面 ----
    while (cues.length && cues[0][0] <= pt) cues.shift()[1]();
    const a = Math.abs(err);
    const perfect = a <= 3;
    const rageMax = perfect ? 0 : clamp(0.25 + (a - 3) / 18, 0, 1);
    const rage = rageMax * clamp((pt - 1.5) / 0.4, 0, 1);
    const happy = perfect && pt > 1.5;
    const R = Math.min(W * 0.21, H * 0.12, 96);
    const tableY = H * 0.8;
    const bx = W * 0.7, by = H * 0.5;
    const cupX = W * 0.4, cupY = H * 0.66;
    const th = Math.min(H * 0.26, 190);
    const tx = W * 0.2, ty = H * 0.3;
    // 角度の目安（まっすぐ＝0度、黄色＝お題）
    g.save(); g.translate(tx, ty + th * 0.5);
    g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 2; g.setLineDash([6, 6]);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -th * 1.25); g.stroke();
    g.strokeStyle = '#ffd23f'; g.lineWidth = 3;
    const ta = (target * Math.PI) / 180;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(ta) * th * 1.25, -Math.cos(ta) * th * 1.25); g.stroke();
    g.setLineDash([]);
    g.restore();
    boss(g, bx, by, R, rage, t, happy, streamHit && err > 14 ? 1 : 0);
    // うで・おちょこ
    g.strokeStyle = '#27324a'; g.lineWidth = R * 0.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(bx - R * 1.1, by + R * 1.5); g.quadraticCurveTo(bx - R * 1.3, cupY + R * 0.7, cupX + 26, cupY + 16); g.stroke();
    g.fillStyle = mix('#f2c79e', '#e2402a', rage); g.beginPath(); g.arc(cupX + 16, cupY + 14, R * 0.26, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f5f7fb'; g.strokeStyle = '#1d3a6e'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cupX - 24, cupY - 12); g.lineTo(cupX + 24, cupY - 12); g.lineTo(cupX + 14, cupY + 14); g.lineTo(cupX - 14, cupY + 14); g.closePath(); g.fill(); g.stroke();
    // テーブル
    g.fillStyle = '#8a5a2b'; g.fillRect(0, tableY, W, H - tableY);
    g.fillStyle = '#6e4520'; g.fillRect(0, tableY, W, 8);

    // とっくり
    const k = easeInOut(pt / 0.9);
    const ang = (actual * k * Math.PI) / 180;
    g.save(); g.translate(tx, ty + th * 0.5); g.rotate(ang); g.translate(-tx, -(ty + th * 0.5));
    tokkuri(g, tx, ty, th, 0);
    g.restore();
    // 注ぎ口はとっくりの底を軸に回る
    const px = tx + Math.sin(ang) * th, py = ty + th * 0.5 - Math.cos(ang) * th;
    g.font = '900 16px sans-serif'; g.textAlign = 'left';
    const tag = (txt, yy, bgc, fg) => { const w = g.measureText(txt).width + 18; g.fillStyle = bgc; roundRect(g, 10, yy, w, 28, 14); g.fill(); g.fillStyle = fg; g.fillText(txt, 19, yy + 20); };
    tag(`お題 ${target}°`, 64, '#ffd23f', '#3b2500');
    if (pt > 0.9) tag(`あなた ${actual.toFixed(1)}°`, 98, '#ff4d5a', '#fff');

    // お酒の流れ
    if (pt > 0.9 && pt < 2.6) {
      let lx2, ly2, wd;
      if (perfect) { lx2 = cupX; ly2 = cupY - 8; wd = 5; }
      else if (err > 0) { const q = clamp((err - 3) / 20, 0, 1); lx2 = lerp(cupX + 34, bx - R * 0.1, q); ly2 = lerp(cupY + 4, by - R * 0.9, q); wd = 6 + q * 6; }
      else { const q = clamp((-err - 3) / 20, 0, 1); lx2 = lerp(cupX - 36, px + 26, q); ly2 = tableY; wd = 5 - q * 3; }
      const u = clamp((pt - 0.9) / 0.35, 0, 1);
      g.strokeStyle = 'rgba(190,230,255,.92)'; g.lineWidth = wd; g.lineCap = 'round';
      g.beginPath(); g.moveTo(px, py);
      const n = 16;
      for (let i = 1; i <= n * u; i++) { const s = i / n; const qx = lerp(px, lx2, s); const qy = lerp(py, ly2, s * s) + Math.sin(t * 30 + i) * 0.8; g.lineTo(qx, qy); }
      g.stroke();
      if (u >= 1) {
        streamHit = true;
        if (!perfect || Math.random() < 0.3) for (let i = 0; i < (perfect ? 1 : 3); i++) drops.push({ x: lx2, y: ly2, vx: rand(-120, 120), vy: rand(-260, -80), life: 0.6 });
      }
    }
    g.fillStyle = 'rgba(190,230,255,.95)';
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.life -= dt;
      if (d.life <= 0) { drops.splice(i, 1); continue; }
      d.vy += 900 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
      g.beginPath(); g.arc(d.x, d.y, 3, 0, Math.PI * 2); g.fill();
    }
    // こぼれた水たまり
    if (streamHit && !perfect && err < 0) {
      const q = clamp((-err - 3) / 20, 0, 1);
      g.fillStyle = 'rgba(190,230,255,.7)'; g.beginPath(); g.ellipse(lerp(cupX - 36, px + 26, q), tableY + 6, 46 * clamp((pt - 1.2) / 1.2, 0, 1), 7, 0, 0, Math.PI * 2); g.fill();
    }
    // セリフ
    if (pt > 1.5) {
      let lines, col = '#b00020';
      if (perfect) { lines = ['うむ！完璧な酌だ。', '君、来期は昇進だな！']; col = '#0b7a3b'; }
      else if (err > 0) lines = a <= 8 ? ['おっとっと…', 'ちょっとこぼれたぞ'] : a <= 18 ? ['おい！！', 'こぼれとるじゃないか！'] : ['どこに注いどるんじゃ', 'ボケェェ！！減給だ！！'];
      else lines = a <= 8 ? ['…ん？', 'ちょっと足りんぞ'] : a <= 18 ? ['こぼれとる！！', 'ちゃんと狙わんか！'] : ['一滴も入っとらんわ！！', 'やる気あるのか！！'];
      const sc = easeOut((pt - 1.5) / 0.25);
      g.save(); g.translate(W * 0.52, by - R * 1.5); g.scale(sc, sc);
      speech(lines, 0, 0, Math.min(W * 0.8, 300), col);
      g.restore();
    }
  }

  off(loop(tick));
  showTask();
  return () => off.run();
}

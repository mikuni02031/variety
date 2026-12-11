// ネコナデ: 基準線からお題の長さぴったりにスワイプする
import { canvas2d, loop, bag, el, clamp, easeOut, rand, roundRect, capture } from '../util.js';
import { sfx, tone, noise } from '../audio.js';

const LS = 'variety.pxPerCm';
const CARD_CM = 5.398; // カードの短い辺

function defaultPpc() {
  // スマホの画面はおおよそ 1cm = 60 CSS px。PC は 96dpi 相当
  return window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 60.5 : 37.8;
}
function loadPpc() {
  const v = parseFloat(localStorage.getItem(LS));
  return v > 20 && v < 140 ? v : defaultPpc();
}
export function scoreFor(target, actual) {
  return Math.round(Math.max(0, 100 - (200 * Math.abs(actual - target)) / target) * 10) / 10;
}

function catFace(g, x, y, r, mood, t) {
  g.save();
  g.translate(x, y + (mood === 'angry' ? Math.sin(t * 40) * 2 : 0));
  const fur = '#f2a65a', dark = '#c9772e';
  for (const s of [-1, 1]) { // 耳
    g.save(); g.scale(s, 1);
    if (mood === 'angry') g.rotate(0.35);
    g.fillStyle = fur; g.beginPath(); g.moveTo(r * 0.35, -r * 0.75); g.lineTo(r * 0.95, -r * 1.25); g.lineTo(r * 0.98, -r * 0.3); g.closePath(); g.fill();
    g.fillStyle = '#ffb3c1'; g.beginPath(); g.moveTo(r * 0.55, -r * 0.72); g.lineTo(r * 0.86, -r * 1.02); g.lineTo(r * 0.88, -r * 0.48); g.closePath(); g.fill();
    g.restore();
  }
  g.fillStyle = fur; g.beginPath(); g.ellipse(0, 0, r * 1.08, r * 0.95, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = dark; // ひたいのしま
  for (let i = -1; i <= 1; i++) { g.beginPath(); g.ellipse(i * r * 0.22, -r * 0.7, r * 0.06, r * 0.22, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#fff5e6'; g.beginPath(); g.ellipse(0, r * 0.38, r * 0.5, r * 0.36, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2b1a10'; g.fillStyle = '#2b1a10'; g.lineWidth = r * 0.07; g.lineCap = 'round';
  for (const s of [-1, 1]) { // 目
    const ex = s * r * 0.45, ey = -r * 0.1;
    if (mood === 'happy') { g.beginPath(); g.arc(ex, ey + r * 0.06, r * 0.17, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
    else if (mood === 'angry') {
      g.fillStyle = '#ffe14d'; g.beginPath(); g.ellipse(ex, ey, r * 0.2, r * 0.15, s * 0.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#2b1a10'; g.beginPath(); g.ellipse(ex, ey, r * 0.04, r * 0.14, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.moveTo(ex - s * r * 0.28, ey - r * 0.3); g.lineTo(ex + s * r * 0.18, ey - r * 0.12); g.stroke();
    } else { g.beginPath(); g.ellipse(ex, ey, r * 0.1, r * 0.14, 0, 0, Math.PI * 2); g.fill(); }
  }
  g.fillStyle = '#ff7b93'; g.beginPath(); g.moveTo(-r * 0.09, r * 0.2); g.lineTo(r * 0.09, r * 0.2); g.lineTo(0, r * 0.31); g.closePath(); g.fill();
  g.lineWidth = r * 0.05;
  if (mood === 'angry') { // 口をあけて牙
    g.fillStyle = '#7a1022'; g.beginPath(); g.ellipse(0, r * 0.55, r * 0.26, r * 0.22, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.2, r * 0.38); g.lineTo(s * r * 0.08, r * 0.38); g.lineTo(s * r * 0.14, r * 0.58); g.closePath(); g.fill(); }
  } else {
    g.beginPath(); g.moveTo(0, r * 0.31); g.quadraticCurveTo(-r * 0.1, r * 0.5, -r * 0.24, r * 0.4); g.moveTo(0, r * 0.31); g.quadraticCurveTo(r * 0.1, r * 0.5, r * 0.24, r * 0.4); g.stroke();
  }
  g.lineWidth = r * 0.03; g.strokeStyle = 'rgba(255,255,255,.9)';
  for (const s of [-1, 1]) for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(s * r * 0.5, r * 0.36 + i * r * 0.06); g.lineTo(s * r * 1.3, r * 0.3 + i * r * 0.2); g.stroke(); }
  if (mood === 'happy') { g.font = `${r * 0.5}px sans-serif`; g.textAlign = 'center'; g.fillText('💕', r * 1.15, -r * 0.9 + Math.sin(t * 5) * 4); }
  g.restore();
}

export function start(stage, ctx) {
  const off = bag();
  const c = canvas2d(stage);
  off(c.dispose);
  const g = c.ctx;
  let ppc = loadPpc();

  const baseY = () => c.H - Math.max(110, c.H * 0.15);
  const TOPM = 150;
  let target = 5;
  function pickTarget() {
    const max = clamp(Math.floor(((baseY() - TOPM) / ppc) * 2) / 2, 2, 12);
    const min = Math.min(3, max);
    target = min + Math.round((Math.random() * (max - min)) * 2) / 2;
  }
  pickTarget();

  let phase = 'task';
  let pt = 0;
  let sx = 0, ex = 0, ey = 0; // 線の始点 x と終点
  let grab = null; // 調整中のずれ
  let actual = 0, score = 0, mood = 'meh';
  let lastPurr = 0;
  const stripes = Array.from({ length: 16 }, (_, i) => ({ y: i * 0.075 + rand(-0.02, 0.02), w: rand(8, 20), bend: rand(-18, 18), len: rand(0.5, 0.95) }));
  const cues = []; // [場面の秒, 実行すること]
  const ui = [];
  const clearUi = () => { while (ui.length) ui.pop().remove(); };
  off(clearUi);

  function showTask() {
    clearUi();
    phase = 'task';
    const card = el(stage, 'div', 'g-card', `<h3>ネコさんからのお題</h3>
      <div class="q">基準線から<b>${target.toFixed(1)}<span style="font-size:.45em"> cm</span></b>ナデろ！</div>
      <p>スタートを押したら、下の基準線に指をおいて上へスワイプ。<br>指をはなすと確認が出ます（確定前なら調整OK）。</p>
      <button class="big">スタート</button>
      <button class="ghost">📏 画面サイズを合わせる</button>`);
    ui.push(card);
    card.querySelector('.big').addEventListener('click', () => { sfx.tap(); clearUi(); phase = 'wait'; pt = 0; hintWait(); });
    card.querySelector('.ghost').addEventListener('click', () => { sfx.tap(); calibrate(); });
  }
  function hintWait() {
    ui.push(el(stage, 'div', 'g-top', `<span class="g-pill">お題 <b>${target.toFixed(1)}</b> cm</span>`));
    const h = el(stage, 'div', 'g-hint', '<span>基準線に指をおいて、上へナデる</span>');
    h.style.bottom = '8px';
    ui.push(h);
  }
  function showConfirm() {
    phase = 'confirm';
    const bar = el(stage, 'div', 'g-bar', `これで確定でよいですか？<small>画面をドラッグすると、線の先を上下に調整できます</small>
      <div class="btns"><button class="no">最初からやり直す</button><button class="yes">確定する</button></div>`);
    ui.push(bar);
    bar.querySelector('.yes').addEventListener('click', () => { sfx.tap(); judge(); });
    bar.querySelector('.no').addEventListener('click', () => { sfx.tap(); clearUi(); phase = 'wait'; pt = 0; hintWait(); });
  }
  function judge() {
    clearUi();
    actual = Math.max(0, (baseY() - ey) / ppc);
    score = scoreFor(target, actual);
    mood = score >= 80 ? 'happy' : score >= 50 ? 'meh' : 'angry';
    phase = 'result';
    pt = 0;
    const diff = actual - target;
    const sub = `お題 ${target.toFixed(1)}cm → ${actual.toFixed(1)}cm（${diff >= 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)}cm）`;
    cues.push([0.9, () => {
      if (mood === 'happy') { sfx.good(); } else if (mood === 'angry') { noise({ d: 0.5, v: 0.4, f: 5000, q: 0.6, type: 'highpass' }); tone({ f: 900, f2: 300, d: 0.4, type: 'sawtooth', v: 0.12 }); stage.classList.add('shake'); if (navigator.vibrate) navigator.vibrate(200); } else tone({ f: 520, f2: 420, d: 0.3, type: 'triangle', v: 0.15 });
    }]);
    cues.push([2.6, () => { stage.classList.remove('shake'); ctx.finish({ score, text: `${score.toFixed(1)}点`, sub }); }]);
  }
  off(() => stage.classList.remove('shake'));

  // ---- 画面サイズ合わせ ----
  function calibrate() {
    clearUi();
    phase = 'calib';
    const card = el(stage, 'div', 'g-card', `<h3>画面サイズ合わせ</h3>
      <p style="margin-bottom:8px">交通系ICカードやクレジットカードの<b>短い辺</b>を画面にあてて、黄色い枠の幅がカードと同じになるよう調整してください。</p>
      <div id="cbox" style="height:70px;margin:0 auto 12px;border:3px solid #ffd23f;border-radius:8px;background:rgba(255,210,63,.15);display:grid;place-items:center;font-size:12px">カードの短い辺</div>
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:14px">
        <button class="ghost" style="width:52px;margin:0;padding:8px" data-d="-0.4">−</button>
        <input type="range" min="30" max="95" step="0.1" style="flex:1">
        <button class="ghost" style="width:52px;margin:0;padding:8px" data-d="0.4">＋</button>
      </div>
      <button class="big">これで決定</button>`);
    card.style.width = 'min(96%, 430px)';
    ui.push(card);
    const box = card.querySelector('#cbox');
    const range = card.querySelector('input');
    let v = ppc;
    const apply = () => { box.style.width = `${v * CARD_CM}px`; range.value = v; };
    apply();
    range.addEventListener('input', () => { v = parseFloat(range.value); apply(); });
    card.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { v = clamp(v + parseFloat(b.dataset.d), 30, 95); apply(); }));
    card.querySelector('.big').addEventListener('click', () => {
      ppc = v;
      try { localStorage.setItem(LS, String(v)); } catch (e) { /* 保存できなくても今回は使う */ }
      sfx.tap();
      pickTarget();
      showTask();
    });
  }

  // ---- 入力 ----
  const pos = (e) => { const r = c.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  off.on(c.cv, 'pointerdown', (e) => {
    const p = pos(e);
    if (phase === 'wait') {
      if (Math.abs(p.y - baseY()) > 48) { sfx.bad(); return; }
      phase = 'stroke'; sx = p.x; ex = p.x; ey = Math.min(p.y, baseY());
      capture(c.cv, e);
    } else if (phase === 'confirm') {
      grab = { dx: ex - p.x, dy: ey - p.y };
      capture(c.cv, e);
    }
  });
  off.on(c.cv, 'pointermove', (e) => {
    const p = pos(e);
    if (phase === 'stroke') { ex = p.x; ey = clamp(p.y, 0, baseY()); }
    else if (phase === 'confirm' && grab) { ex = clamp(p.x + grab.dx, 10, c.W - 10); ey = clamp(p.y + grab.dy, 0, baseY()); }
    else return;
    const now = performance.now();
    if (now - lastPurr > 70) { lastPurr = now; noise({ d: 0.07, v: 0.05, f: 260, q: 1.5 }); }
  });
  const up = () => {
    if (phase === 'stroke') {
      clearUi();
      if (baseY() - ey < 6) { phase = 'wait'; hintWait(); return; }
      showConfirm();
    }
    grab = null;
  };
  off.on(c.cv, 'pointerup', up);
  off.on(c.cv, 'pointercancel', up);

  // ---- 描画 ----
  function tick(dt, t) {
    pt += dt;
    const { W, H } = c;
    const by = baseY();
    // ラグ
    g.fillStyle = '#6b4f7a'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.05)';
    for (let y = 0; y < H; y += 22) g.fillRect(0, y, W, 11);
    // ネコの長い胴体（上から見た図。頭は画面の外）
    const bw = W * 0.74, bx = (W - bw) / 2;
    const body = g.createLinearGradient(bx, 0, bx + bw, 0);
    body.addColorStop(0, '#c9772e'); body.addColorStop(0.22, '#f2a65a'); body.addColorStop(0.5, '#f9c07f'); body.addColorStop(0.78, '#f2a65a'); body.addColorStop(1, '#c9772e');
    g.fillStyle = body; roundRect(g, bx, -80, bw, by + 80 + 46, 70); g.fill();
    // しっぽ
    g.strokeStyle = '#e59448'; g.lineWidth = 30; g.lineCap = 'round';
    g.beginPath(); g.moveTo(W / 2, by + 30); g.quadraticCurveTo(W / 2 + 40 + Math.sin(t * 2) * 14, by + 80, W / 2 + 90 + Math.sin(t * 2) * 22, H + 20); g.stroke();
    // しま模様
    g.save();
    roundRect(g, bx, -80, bw, by + 80 + 46, 70); g.clip();
    g.strokeStyle = 'rgba(160,82,24,.55)';
    for (const s of stripes) {
      const y = s.y * H;
      g.lineWidth = s.w;
      for (const sg of [-1, 1]) { g.beginPath(); g.moveTo(sg > 0 ? bx + bw : bx, y); g.quadraticCurveTo(W / 2 + sg * bw * 0.3, y + s.bend, W / 2 + sg * bw * (0.5 - s.len * 0.45), y + s.bend * 0.4 - 10); g.stroke(); }
    }
    g.restore();

    // 基準線
    g.setLineDash([14, 8]); g.strokeStyle = '#fff'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, by); g.lineTo(W, by); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#fff'; g.font = '700 13px sans-serif'; g.textAlign = 'left';
    g.fillText('▲ 基準線（ここからナデる）', 12, by + 20);
    if (phase === 'wait') { // 始点の誘導
      const a = 0.4 + Math.sin(t * 6) * 0.3;
      g.fillStyle = `rgba(255,210,63,${a})`; g.beginPath(); g.arc(W / 2, by, 26 + Math.sin(t * 6) * 4, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#3b2500'; g.font = '22px sans-serif'; g.textAlign = 'center'; g.fillText('👆', W / 2, by + 8);
    }

    // ナデた線
    if (phase === 'stroke' || phase === 'confirm' || phase === 'result') {
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 34; g.lineCap = 'round';
      g.beginPath(); g.moveTo(sx, by); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = '#ff4d8d'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(sx, by); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 3; // 先端の高さ
      g.beginPath(); g.moveTo(ex - 46, ey); g.lineTo(ex + 46, ey); g.stroke();
      g.fillStyle = '#ff4d8d'; g.beginPath(); g.arc(ex, ey, 9, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    }

    if (phase === 'result') {
      while (cues.length && cues[0][0] <= pt) cues.shift()[1]();
      const a = easeOut(pt / 0.6);
      // ものさし
      const rx = W - 46;
      g.globalAlpha = a;
      g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(rx, 0, 46, by);
      g.strokeStyle = '#333'; g.fillStyle = '#333'; g.font = '700 11px sans-serif'; g.textAlign = 'right'; g.lineWidth = 1.5;
      for (let mm = 0; mm * ppc / 2 < by; mm++) {
        const y = by - (mm * ppc) / 2;
        const big = mm % 2 === 0;
        g.beginPath(); g.moveTo(rx, y); g.lineTo(rx + (big ? 16 : 9), y); g.stroke();
        if (big && mm > 0) g.fillText(String(mm / 2), W - 6, y + 4);
      }
      // お題の位置
      const ty = by - target * ppc;
      g.setLineDash([10, 6]); g.strokeStyle = '#ffd23f'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(0, ty); g.lineTo(W, ty); g.stroke(); g.setLineDash([]);
      g.font = '900 15px sans-serif'; g.textAlign = 'left';
      const lab = (txt, y, bgc, fg) => { const w = g.measureText(txt).width + 16; g.fillStyle = bgc; roundRect(g, 8, y - 13, w, 26, 13); g.fill(); g.fillStyle = fg; g.fillText(txt, 16, y + 5); };
      const near = Math.abs(ty - ey) < 30;
      lab(`お題 ${target.toFixed(1)}cm`, ty - (near && ty <= ey ? 16 : 0) + (near && ty > ey ? 16 : 0), '#ffd23f', '#3b2500');
      lab(`あなた ${actual.toFixed(1)}cm`, ey - (near && ey < ty ? 16 : 0) + (near && ey >= ty ? 16 : 0), '#ff4d8d', '#fff');
      g.globalAlpha = 1;
      if (pt > 0.9) {
        const k = easeOut((pt - 0.9) / 0.3);
        const r = Math.min(W * 0.2, 80) * k;
        catFace(g, W / 2 - 20, Math.max(150, H * 0.24), r, mood, t);
        g.font = '900 30px sans-serif'; g.textAlign = 'center'; g.lineWidth = 6; g.strokeStyle = '#000'; g.fillStyle = '#fff';
        const word = mood === 'happy' ? 'ゴロゴロ…♪' : mood === 'meh' ? 'ニャ…（微妙）' : 'シャーッ！！';
        const wy = Math.max(150, H * 0.24) + r + 44;
        g.strokeText(word, W / 2 - 20, wy); g.fillText(word, W / 2 - 20, wy);
        if (mood === 'angry') { // ひっかき傷
          g.strokeStyle = 'rgba(255,40,40,.85)'; g.lineWidth = 7; g.lineCap = 'round';
          const q = clamp((pt - 1.0) / 0.2, 0, 1);
          for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(W * 0.2 + i * 36, H * 0.42); g.lineTo(W * 0.2 + i * 36 + W * 0.3 * q, H * 0.42 + H * 0.3 * q); g.stroke(); }
        }
      }
    }
  }
  off(loop(tick));
  showTask();
  return () => off.run();
}

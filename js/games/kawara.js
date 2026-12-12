// 瓦割り: 左右に動くゲージを真ん中で止めると 100 枚割れる
import { canvas2d, loop, bag, el, clamp, lerp, easeInOut, rand, roundRect } from '../util.js';
import { sfx, tone, noise } from '../audio.js';

const N = 100;
const PITCH = 13; // 瓦1枚ぶんの高さ(px)
const TH = 11;
const SWEEP = 0.55; // ゲージが端から端まで動く秒数
const PERFECT = 0.015; // 中心からのずれ(0〜1)がこれ以下なら全部割れる（時間にして約±0.004秒）
const ZONE = 0.075; // ゲージに黄色で見せる「だいたいここ」の幅

export function tilesFor(err) {
  if (err <= PERFECT) return N;
  // 中心の近くほど1枚の差が大きい: 0.008秒ずれで約92枚、0.02秒で約82枚、0.05秒で約65枚
  return clamp(Math.floor(99.99 * (1 - Math.pow((err - PERFECT) / (1 - PERFECT), 0.62))), 0, 99);
}
function comment(n) {
  if (n >= 100) return ['完全粉砕！！', '100枚すべて割った！ど真ん中'];
  if (n >= 90) return ['お見事！', 'ほぼ真ん中。師範クラスの一撃'];
  if (n >= 75) return ['いいね！', '黒帯の一撃。あと少し'];
  if (n >= 50) return ['なかなか！', '半分以上いった。手は大丈夫？'];
  if (n >= 20) return ['うーん…', 'まだまだ修行が足りん'];
  if (n >= 1) return ['いてて…', '手が痛いだけだった'];
  return ['びくともしない！', '1枚も割れず。手が真っ赤'];
}

export function start(stage, ctx) {
  const off = bag();
  const c = canvas2d(stage);
  off(c.dispose);
  const g = c.ctx;
  const top = el(stage, 'div', 'g-top', '<span class="g-pill">瓦 <b>100</b> 枚に挑戦</span>');
  const hint = el(stage, 'div', 'g-hint', '');
  let msg = null;

  let phase = 'intro';
  let pt = 0; // フェーズ内の経過秒
  let cam = N * PITCH - 120;
  let shake = 0;
  const phase0 = Math.random() * 2;
  let aimT0 = 0; // ねらい始めた時刻(ms)。ゲージは実時間で動かす
  let offMs = 0;
  const posAt = (ms) => { const x = ((ms - aimT0) / 1000 / SWEEP + phase0) % 2; return x < 1 ? x : 2 - x; };
  let pos = 0.5;
  let result = 0;
  let broken = 0;
  let breakDur = 1;
  let lastTick = 0;
  let flash = 0;
  const tiles = Array.from({ length: N }, () => ({ a: rand(0.05, 0.15), dx: rand(2, 9), jag: rand(-10, 10), bt: -1 }));
  const parts = [];
  // 壁の木目（毎回同じ並びで描く）
  const grain = Array.from({ length: 40 }, () => Math.random());

  function setPhase(p) { phase = p; pt = 0; }

  function tap(e) {
    if (e.target.closest && e.target.closest('button')) return;
    if (phase !== 'aim' || pt < 0.25) return;
    strike(e.timeStamp > aimT0 ? e.timeStamp : performance.now());
  }
  // ms: 指が触れた時刻。描画のコマに関係なく、その瞬間のゲージ位置で判定する
  function strike(ms) {
    pos = posAt(ms);
    const err = Math.abs(pos - 0.5) * 2;
    offMs = (Math.abs(pos - 0.5) * SWEEP) * 1000;
    result = tilesFor(err);
    breakDur = 0.5 + result * 0.026;
    hint.innerHTML = '';
    sfx.whoosh(0.35);
    setPhase('swing');
  }
  off.on(stage, 'pointerdown', tap);

  function impact() {
    flash = 1;
    shake = result > 0 ? 16 : 10;
    if (result > 0) sfx.crack(0.6); else sfx.thud(0.6);
    if (navigator.vibrate) navigator.vibrate(result > 0 ? 60 : 150);
    setPhase(result > 0 ? 'break' : 'end');
    if (result === 0) finishSoon();
  }
  function finishSoon() {
    const [head, sub] = comment(result);
    msg = el(stage, 'div', 'g-msg' + (result >= 80 ? ' gold' : ''), `${head}`);
    top.innerHTML = `<span class="g-pill">割れた枚数 <b>${result}</b> 枚</span>`;
    if (result >= 100) { sfx.good(); sfx.cheer(2.2, 0.2); } else if (result < 20) sfx.bad(); else sfx.thud(0.5);
    off.timer(() => { if (msg) msg.remove(); ctx.finish({ score: result, text: `${result}枚`, sub: `${sub}（ずれ ${(offMs / 1000).toFixed(3)}秒）` }); }, 1500);
  }

  function tick(dt, t) {
    pt += dt;
    const { W, H } = c;
    const cx = W / 2;
    const TW = Math.min(W * 0.62, 250);
    const anchor = H * 0.4;

    // ---- 進行 ----
    if (phase === 'intro') {
      cam = lerp(N * PITCH - 120, -60, easeInOut(pt / 1.7));
      if (pt > 2.0) { setPhase('aim'); aimT0 = performance.now(); hint.innerHTML = '<span>ゲージが真ん中に来たらタップ！</span>'; }
    } else if (phase === 'aim') {
      pos = posAt(performance.now());
      if (pt > 9) strike(performance.now());
    } else if (phase === 'swing') {
      if (pt >= 0.16) impact();
    } else if (phase === 'break') {
      const x = clamp(pt / breakDur, 0, 1);
      const want = Math.min(result, Math.floor(result * (1 - (1 - x) * (1 - x)) + 0.0001));
      while (broken < want) {
        const tl = tiles[broken];
        tl.bt = t;
        for (let k = 0; k < 2; k++) parts.push({ x: cx + rand(-TW / 2, TW / 2), y: broken * PITCH, vx: rand(-160, 160), vy: rand(-190, -40), life: rand(0.4, 0.8), s: rand(2, 5) });
        broken++;
        if (t - lastTick > 0.035) {
          lastTick = t;
          noise({ d: 0.05, v: 0.22, f: rand(2200, 4200), q: 0.8, type: 'bandpass' });
          tone({ f: rand(110, 170), f2: 60, d: 0.06, v: 0.14 });
        }
        shake = Math.max(shake, 4);
        top.innerHTML = `<span class="g-pill">割れた枚数 <b>${broken}</b> 枚</span>`;
      }
      cam = lerp(cam, broken * PITCH - 30, Math.min(1, dt * 9));
      if (x >= 1) { setPhase('end'); shake = 10; finishSoon(); }
    }
    shake *= Math.pow(0.002, dt);
    flash = Math.max(0, flash - dt * 4);

    // ---- 描画 ----
    const Y = (wy) => wy - cam + anchor;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#4a3422');
    bg.addColorStop(1, '#22160d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(rand(-shake, shake), rand(-shake, shake));

    // 壁の板
    g.strokeStyle = 'rgba(0,0,0,.28)';
    g.lineWidth = 2;
    const board = 96;
    const first = Math.floor((cam - anchor) / board) - 1;
    for (let k = first; k < first + H / board + 3; k++) {
      const y = Y(k * board);
      g.beginPath(); g.moveTo(-20, y); g.lineTo(W + 20, y); g.stroke();
      const gr = grain[((k % 40) + 40) % 40];
      g.fillStyle = `rgba(255,220,170,${0.03 + gr * 0.04})`;
      g.fillRect(-20, y + 2, W + 40, board - 4);
    }
    // 掛け軸
    {
      const x = 22, y = Y(-330), w = 54, h = 190;
      g.fillStyle = '#e9dfc6'; g.fillRect(x, y, w, h);
      g.fillStyle = '#7a1c1c'; g.fillRect(x, y, w, 12); g.fillRect(x, y + h - 12, w, 12);
      g.fillStyle = '#1a1a1a'; g.font = '900 30px serif'; g.textAlign = 'center';
      ['一', '撃', '必', '殺'].forEach((ch, i) => g.fillText(ch, x + w / 2, y + 48 + i * 38));
    }
    // 床
    const floorY = Y(N * PITCH + 44);
    if (floorY < H + 20) {
      g.fillStyle = '#8d9a5b'; g.fillRect(-20, floorY, W + 40, H - floorY + 40);
      g.fillStyle = 'rgba(0,0,0,.18)';
      for (let x = -20; x < W + 20; x += 7) g.fillRect(x, floorY, 1, H);
      g.fillStyle = '#2d2a1a'; g.fillRect(-20, floorY, W + 40, 5);
    }
    // 支えのブロック
    for (const sgn of [-1, 1]) {
      const bx = cx + sgn * (TW / 2 - 6) - 17;
      const k0 = Math.max(0, Math.floor((cam - anchor) / 44) - 1);
      for (let k = k0; k < k0 + H / 44 + 3; k++) {
        const wy = k * 44 - 6;
        if (wy > N * PITCH + 20) break;
        const y = Y(wy);
        const hh = Math.min(42, N * PITCH + 44 - wy - 2);
        g.fillStyle = k % 2 ? '#8c8c8c' : '#9a9a9a';
        g.fillRect(bx, y, 34, hh);
        g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(bx, y + hh - 3, 34, 3);
      }
    }
    // 瓦
    const kFrom = clamp(Math.floor((cam - anchor) / PITCH) - 3, 0, N);
    const kTo = clamp(Math.ceil((cam - anchor + H) / PITCH) + 3, 0, N);
    for (let k = kFrom; k < kTo; k++) {
      const tl = tiles[k];
      const y = Y(k * PITCH);
      if (tl.bt < 0) {
        const gr = g.createLinearGradient(0, y, 0, y + TH);
        gr.addColorStop(0, '#6c7a88'); gr.addColorStop(1, '#3a434d');
        g.fillStyle = gr;
        roundRect(g, cx - TW / 2, y, TW, TH, 3); g.fill();
        g.fillStyle = 'rgba(255,255,255,.28)'; g.fillRect(cx - TW / 2 + 4, y + 1, TW - 8, 1.5);
      } else {
        const q = clamp((t - tl.bt) / 0.22, 0, 1);
        const half = TW / 2;
        g.fillStyle = '#56616d';
        g.save(); g.translate(cx - half - tl.dx * q, y + TH / 2 + 3 * q); g.rotate(tl.a * q);
        g.beginPath(); g.moveTo(0, -TH / 2); g.lineTo(half + tl.jag - 4, -TH / 2); g.lineTo(half + tl.jag - 9, 0); g.lineTo(half + tl.jag - 3, TH / 2); g.lineTo(0, TH / 2); g.closePath(); g.fill();
        g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(4, -TH / 2 + 1, half + tl.jag - 14, 1.5);
        g.restore();
        g.fillStyle = '#4c5661';
        g.save(); g.translate(cx + half + tl.dx * q, y + TH / 2 + 3 * q); g.rotate(-tl.a * q);
        g.beginPath(); g.moveTo(0, -TH / 2); g.lineTo(-(half - tl.jag - 4), -TH / 2); g.lineTo(-(half - tl.jag - 9), 0); g.lineTo(-(half - tl.jag - 3), TH / 2); g.lineTo(0, TH / 2); g.closePath(); g.fill();
        g.restore();
      }
    }
    // 腕とこぶし
    let fy;
    if (phase === 'intro' || phase === 'aim') fy = -150 + Math.sin(t * 2.2) * 7;
    else if (phase === 'swing') fy = lerp(-150, 0, Math.pow(clamp(pt / 0.16, 0, 1), 2));
    else if (result === 0) fy = -Math.abs(Math.sin(Math.min(pt, 0.5) * Math.PI * 2)) * 26 * (1 - Math.min(pt, 0.5) * 2);
    else fy = broken * PITCH - 2;
    {
      const y = Y(fy);
      g.fillStyle = '#f4f1ea'; g.fillRect(cx - 30, y - 640, 60, 600);
      g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(cx + 14, y - 640, 16, 600);
      g.fillStyle = '#1d1d1d'; g.fillRect(cx - 33, y - 62, 66, 14);
      g.fillStyle = '#e8b48a'; roundRect(g, cx - 28, y - 50, 56, 50, 14); g.fill();
      g.strokeStyle = 'rgba(120,60,30,.55)'; g.lineWidth = 2;
      for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(cx + i * 13 + 6.5, y - 4); g.lineTo(cx + i * 13 + 6.5, y - 20); g.stroke(); }
    }
    // 破片
    g.fillStyle = '#9aa7b4';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalAlpha = clamp(p.life * 2.5, 0, 1);
      g.fillRect(p.x, Y(p.y), p.s, p.s);
    }
    g.globalAlpha = 1;
    g.restore();

    if (flash > 0) { g.fillStyle = `rgba(255,255,255,${flash * 0.7})`; g.fillRect(0, 0, W, H); }

    // ゲージ
    if (phase === 'aim' || phase === 'swing' || (phase !== 'intro' && pt < 0.9 && (phase === 'break' || result === 0))) {
      const GW = Math.min(W - 48, 420);
      const gx = (W - GW) / 2;
      const gy = H - 150;
      g.fillStyle = 'rgba(0,0,0,.55)'; roundRect(g, gx - 8, gy - 34, GW + 16, 78, 16); g.fill();
      const gr = g.createLinearGradient(gx, 0, gx + GW, 0);
      gr.addColorStop(0, '#2b5fb0'); gr.addColorStop(0.35, '#45c06a'); gr.addColorStop(0.5, '#ff3b3b'); gr.addColorStop(0.65, '#45c06a'); gr.addColorStop(1, '#2b5fb0');
      g.fillStyle = gr; roundRect(g, gx, gy, GW, 28, 8); g.fill();
      g.fillStyle = 'rgba(255,225,77,.85)'; g.fillRect(gx + GW * (0.5 - ZONE / 2), gy - 3, GW * ZONE, 34);
      g.fillStyle = '#fff'; g.fillRect(gx + GW / 2 - 1, gy - 6, 2, 40); // ど真ん中
      g.fillStyle = '#fff'; g.font = '700 12px sans-serif'; g.textAlign = 'center';
      g.fillText('ここ！', gx + GW / 2, gy - 12);
      const px = gx + GW * pos;
      g.fillStyle = '#fff'; g.fillRect(px - 2, gy - 6, 4, 40);
      g.beginPath(); g.moveTo(px, gy - 6); g.lineTo(px - 9, gy - 20); g.lineTo(px + 9, gy - 20); g.closePath(); g.fill();
      g.strokeStyle = '#000'; g.lineWidth = 1; g.strokeRect(px - 2, gy - 6, 4, 40);
    }
  }

  off(loop(tick));
  off(() => { top.remove(); hint.remove(); if (msg) msg.remove(); });
  return () => off.run();
}

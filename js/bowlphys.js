// 100ピンボウリングの物理（上から見た 2D）。描画とは独立していて node でも動く
// 座標: x = レーンの左右(中央 0)、z = 奥行き(ファウルライン 0、奥が +)
export const P = {
  PIN_R: 0.06, // 立っているピンの半径
  FALL_R: 0.1, // 倒れて滑っているピンの当たり半径
  PIN_H: 0.38,
  SP: 0.305, // ピンの間隔
  BALL_R: 0.19,
  BALL_M: 12,
  PIN_M: 1.5,
  LANE_W: 3.5,
  GUTTER: 0.3,
  HEAD_Z: 13, // 先頭ピンまでの距離
  FRICTION: 2.5, // 倒れたピンの減速(m/s^2)
  TOPPLE: 0.55, // 倒れたピンがこの速さ以上でぶつかると、立っているピンが倒れる
  DOMINO: 0.82, // 将棋倒しで次のピンに伝わる速さの割合
};
P.ROWS = 19; // ひし形: 1,2,…,10,…,2,1 = 100本
P.DEPTH = (P.ROWS - 1) * P.SP * 0.866;
P.END_Z = P.HEAD_Z + P.DEPTH + 0.7; // これより奥はピット
P.WALL_X = P.LANE_W / 2 + P.GUTTER; // 左右の壁

export function layout() {
  const pins = [];
  for (let r = 0; r < P.ROWS; r++) {
    const n = r < 10 ? r + 1 : P.ROWS - r;
    for (let i = 0; i < n; i++) pins.push({ x: (i - (n - 1) / 2) * P.SP, z: P.HEAD_Z + r * P.SP * 0.866 });
  }
  return pins;
}

// standing: 立っているピンの番号一覧（省略時は100本すべて）
export function createSim(standing, rng = Math.random) {
  const base = layout();
  const idx = standing || base.map((_, i) => i);
  const pins = idx.map((i) => ({
    id: i,
    x: base[i].x + (rng() - 0.5) * 0.006,
    z: base[i].z + (rng() - 0.5) * 0.006,
    vx: 0, vz: 0,
    st: 0, // 0 立っている / 1 倒れた / 2 ピットに落ちた
    fallT: -1, dir: 0, yaw: 0, w: 0,
  }));
  return { pins, ball: null, t: 0, ev: [], hits: 0, rng };
}

export function throwBall(sim, x0, speed, angle) {
  const lim = P.LANE_W / 2 - P.BALL_R;
  sim.ball = {
    x: Math.max(-lim, Math.min(lim, x0)), z: 0,
    vx: Math.sin(angle) * speed, vz: Math.cos(angle) * speed,
    gutter: 0, alive: true, roll: 0,
  };
}

function topple(sim, p, vx, vz) {
  if (p.st !== 0) return;
  p.st = 1;
  p.fallT = sim.t;
  p.vx = vx; p.vz = vz;
  const sp = Math.hypot(vx, vz);
  p.dir = sp > 1e-4 ? Math.atan2(vx, vz) : sim.rng() * Math.PI * 2;
  p.w = (sim.rng() - 0.5) * Math.min(12, sp * 4);
  sim.hits++;
  // 倒れこむ先にピンがあれば将棋倒し
  if (sp > 0.45) sim.ev.push({ t: sim.t + 0.2, p, sp });
}

function domino(sim, e) {
  const p = e.p;
  if (p.st !== 1) return;
  const dx = Math.sin(p.dir), dz = Math.cos(p.dir);
  for (const q of sim.pins) {
    if (q.st !== 0) continue;
    const rx = q.x - p.x, rz = q.z - p.z;
    const along = rx * dx + rz * dz;
    if (along < 0.02 || along > P.PIN_H) continue;
    const side = Math.abs(rx * dz - rz * dx);
    if (side > P.PIN_R + 0.05) continue;
    const v = Math.max(0.35, e.sp * P.DOMINO);
    topple(sim, q, dx * v, dz * v);
  }
}

function collide(a, ra, ma, b, rb, mb, e) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const d = Math.hypot(dx, dz);
  const min = ra + rb;
  if (d >= min || d < 1e-6) return 0;
  const nx = dx / d, nz = dz / d;
  const ov = min - d;
  const ia = ma === Infinity ? 0 : 1 / ma, ib = mb === Infinity ? 0 : 1 / mb;
  a.x -= nx * ov * (ia / (ia + ib)); a.z -= nz * ov * (ia / (ia + ib));
  b.x += nx * ov * (ib / (ia + ib)); b.z += nz * ov * (ib / (ia + ib));
  const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
  if (rel >= 0) return 0;
  const j = (-(1 + e) * rel) / (ia + ib);
  a.vx -= j * ia * nx; a.vz -= j * ia * nz;
  b.vx += j * ib * nx; b.vz += j * ib * nz;
  return -rel;
}

export function step(sim, dt) {
  sim.t += dt;
  const b = sim.ball;
  const pins = sim.pins;
  // 予約された将棋倒し
  for (let i = sim.ev.length - 1; i >= 0; i--) if (sim.ev[i].t <= sim.t) { const e = sim.ev[i]; sim.ev.splice(i, 1); domino(sim, e); }

  if (b && b.alive) {
    b.x += b.vx * dt; b.z += b.vz * dt;
    b.roll += Math.hypot(b.vx, b.vz) * dt;
    if (!b.gutter && Math.abs(b.x) > P.LANE_W / 2 - 0.02) { // ガター
      b.gutter = Math.sign(b.x);
      b.x = b.gutter * (P.LANE_W / 2 + P.GUTTER / 2);
      b.vz = Math.max(3, Math.hypot(b.vx, b.vz) * 0.9);
      b.vx = 0;
    }
    if (b.z > P.END_Z + 0.5 || (Math.hypot(b.vx, b.vz) < 0.15 && b.z > 1)) b.alive = false;
    if (!b.gutter) {
      for (const p of pins) {
        if (p.st === 2) continue;
        if (p.st === 0) {
          const dx = p.x - b.x, dz = p.z - b.z;
          if (dx * dx + dz * dz < (P.BALL_R + P.PIN_R) ** 2) {
            const keep = { x: p.x, z: p.z, vx: 0, vz: 0 };
            collide(b, P.BALL_R, P.BALL_M, keep, P.PIN_R, P.PIN_M, 0.45);
            p.x = keep.x; p.z = keep.z;
            topple(sim, p, keep.vx, keep.vz);
          }
        } else collide(b, P.BALL_R, P.BALL_M, p, P.FALL_R, P.PIN_M, 0.4);
      }
    }
  }

  // 倒れたピンの移動
  for (const p of pins) {
    if (p.st !== 1) continue;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > 0) {
      const ns = Math.max(0, sp - P.FRICTION * dt);
      p.vx *= ns / sp; p.vz *= ns / sp;
      p.x += p.vx * dt; p.z += p.vz * dt;
    }
    p.yaw += p.w * dt;
    p.w *= Math.pow(0.12, dt);
    if (Math.abs(p.x) > P.WALL_X - P.FALL_R) { p.x = Math.sign(p.x) * (P.WALL_X - P.FALL_R); p.vx *= -0.4; }
    if (p.z > P.END_Z) { p.st = 2; p.fallT = sim.t; }
    if (p.z < P.HEAD_Z - 4 && p.vz < 0) p.vz *= -0.3;
  }
  // ピンどうし
  const n = pins.length;
  for (let i = 0; i < n; i++) {
    const a = pins[i];
    if (a.st !== 1) continue;
    const moving = a.vx * a.vx + a.vz * a.vz > 0.0004;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const q = pins[k];
      if (q.st === 2) continue;
      const dx = q.x - a.x, dz = q.z - a.z;
      if (q.st === 0) {
        if (!moving) continue;
        const min = P.FALL_R + P.PIN_R;
        if (dx * dx + dz * dz >= min * min) continue;
        const d = Math.hypot(dx, dz) || 1e-6;
        const closing = (a.vx * dx + a.vz * dz) / d;
        if (closing > P.TOPPLE) {
          const keep = { x: q.x, z: q.z, vx: 0, vz: 0 };
          collide(a, P.FALL_R, P.PIN_M, keep, P.PIN_R, P.PIN_M, 0.5);
          topple(sim, q, keep.vx, keep.vz);
        } else collide(a, P.FALL_R, P.PIN_M, q, P.PIN_R, Infinity, 0.3);
      } else if (k > i || q.st === 1) {
        if (k < i) continue;
        const min = P.FALL_R * 2;
        if (dx * dx + dz * dz < min * min) collide(a, P.FALL_R, P.PIN_M, q, P.FALL_R, P.PIN_M, 0.4);
      }
    }
  }
}

export function settled(sim) {
  if (sim.ball && sim.ball.alive) return false;
  if (sim.ev.length) return false;
  for (const p of sim.pins) if (p.st === 1 && p.vx * p.vx + p.vz * p.vz > 0.01) return false;
  return true;
}
export const downCount = (sim) => sim.pins.reduce((s, p) => s + (p.st !== 0 ? 1 : 0), 0);
export const standingIds = (sim) => sim.pins.filter((p) => p.st === 0).map((p) => p.id);

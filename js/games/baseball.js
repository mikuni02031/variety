// ホームラン競争: 1打席。ミートカーソルを合わせて、ボールがベースに来た瞬間にスイング
import { THREE, makeView, canvasTexture } from '../three-util.js';
import { bag, el, clamp, lerp, rand, loop, capture } from '../util.js';
import { sfx, tone, noise } from '../audio.js';

const SC = 1.7; // 選手の大きさ（見やすさ優先で大きめ）
const MOUND_Z = -16.5;
const FENCE_R = 105;
const STAND_D = 50;
const ZX = 0.42, ZY0 = 0.8, ZY1 = 1.8; // ストライクゾーン
const RX = 0.34, RY = 0.2; // ミートカーソルの半径（横・縦）
const T_WIN = 0.1; // 当たるタイミングの幅(±秒)
const P_WIN = 1.15; // 当たる位置の幅（カーソル半径を1として）
const PITCHES = [
  { name: 'ストレート', T: 0.75, bx: 0, by: 0.06, kmh: [150, 158] },
  { name: 'スライダー', T: 0.95, bx: 0.5, by: -0.16, kmh: [128, 136] },
  { name: 'シュート', T: 0.85, bx: -0.4, by: -0.12, kmh: [138, 146] },
];
const V3 = THREE.Vector3;

// タイミングのずれ(秒)と、カーソル中心からのずれ(カーソル半径=1)から飛距離(m)。当たらなければ null
export function distanceFor(dt, dm) {
  if (Math.abs(dt) > T_WIN || dm > P_WIN) return null;
  const q = (1 - Math.abs(dt) / T_WIN) * (1 - dm / P_WIN);
  return Math.round((20 + 165 * Math.pow(q, 0.8)) * 10) / 10;
}
function label(d, clears = d >= FENCE_R) {
  if (d >= FENCE_R && !clears) return 'フェンス直撃！';
  if (d >= FENCE_R + STAND_D) return '場外ホームラン！！';
  if (d >= 130) return '特大ホームラン！';
  if (d >= FENCE_R) return 'ホームラン！';
  if (d >= 70) return '外野フライ…';
  if (d >= 40) return '内野フライ';
  return 'ボテボテのゴロ';
}
const standH = (r) => (r < FENCE_R || r > FENCE_R + STAND_D ? 0 : 3 + (r - FENCE_R) * 0.46);

// ---- 選手（オリジナルの人形。正面は +Z） ----
function limb(len, r, mat) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 2), 4, 10), mat);
  m.position.y = -len / 2; m.castShadow = true;
  g.add(m);
  return g;
}
function faceTexture(skin, hair, fierce) {
  return canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = skin; g.fillRect(0, 0, w, h);
    g.fillStyle = hair; g.fillRect(118, 0, w - 118 + 0, 96); g.fillRect(0, 0, 10, 96); // 後ろ髪
    const cx = 64;
    for (const s of [-1, 1]) {
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx + s * 17, 64, 9, 12, 0, 0, 7); g.fill();
      g.fillStyle = '#1c1c28'; g.beginPath(); g.ellipse(cx + s * 16, 66, 6, 9, 0, 0, 7); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + s * 16 - 2, 62, 2.2, 0, 7); g.fill();
      g.strokeStyle = hair; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx + s * 27, fierce ? 44 : 48); g.lineTo(cx + s * 8, fierce ? 51 : 47); g.stroke();
    }
    g.strokeStyle = '#8a4a3a'; g.lineWidth = 3;
    g.beginPath(); if (fierce) { g.moveTo(cx - 8, 92); g.lineTo(cx + 8, 90); } else g.arc(cx, 84, 9, 0.3, Math.PI - 0.3);
    g.stroke();
  });
}
function numberTexture(num, col) {
  return canvasTexture(128, 128, (g) => { g.clearRect(0, 0, 128, 128); g.fillStyle = col; g.font = '900 100px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(num), 64, 70); });
}
function makeFigure(o) {
  const L = (c) => new THREE.MeshLambertMaterial({ color: c });
  const jersey = L(o.jersey), pants = L(o.pants), sock = L(o.sock), capM = L(o.cap), skin = L(o.skin), dark = L(0x22222a);
  const root = new THREE.Group();
  const hips = new THREE.Group(); root.add(hips);
  const add = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  const pel = add(hips, new THREE.CapsuleGeometry(0.15, 0.1, 4, 10), pants, 0, 0, 0); pel.rotation.z = Math.PI / 2;
  add(hips, new THREE.CylinderGeometry(0.175, 0.175, 0.05, 14), dark, 0, 0.1, 0).scale.set(1.12, 1, 0.82);
  const torso = new THREE.Group(); hips.add(torso);
  add(torso, new THREE.CapsuleGeometry(0.19, 0.2, 5, 14), jersey, 0, 0.28, 0).scale.set(1.15, 1, 0.8);
  const nm = new THREE.MeshBasicMaterial({ map: numberTexture(o.num, o.numCol), transparent: true, depthWrite: false });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.27), nm); back.position.set(0, 0.3, -0.162); back.rotation.y = Math.PI; torso.add(back);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), nm); front.position.set(0.09, 0.34, 0.158); torso.add(front);
  const head = new THREE.Group(); head.position.y = 0.74; torso.add(head); // 顔は +Z 向き（テクスチャ側で合わせてある）
  add(head, new THREE.SphereGeometry(0.2, 20, 14), new THREE.MeshLambertMaterial({ map: faceTexture(o.skinCss, o.hair, o.fierce) }), 0, 0, 0);
  add(head, new THREE.SphereGeometry(0.212, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), capM, 0, 0.055, 0);
  add(head, new THREE.SphereGeometry(0.14, 14, 8), capM, 0, 0.065, 0.17).scale.set(1.1, 0.14, 1);
  const pair = (x, y, parent, la, lb, r, ma, mb) => {
    const a = limb(la, r, ma); a.position.set(x, y, 0); parent.add(a);
    const b = limb(lb, r * 0.9, mb); b.position.y = -la; a.add(b);
    return [a, b];
  };
  const [armR, foreR] = pair(-0.25, 0.42, torso, 0.24, 0.24, 0.068, jersey, skin);
  const [armL, foreL] = pair(0.25, 0.42, torso, 0.24, 0.24, 0.068, jersey, skin);
  const handR = add(foreR, new THREE.SphereGeometry(0.078, 12, 8), skin, 0, -0.27, 0);
  const handL = add(foreL, new THREE.SphereGeometry(0.078, 12, 8), skin, 0, -0.27, 0);
  const [thL, shL] = pair(0.11, 0, hips, 0.36, 0.36, 0.088, pants, sock);
  const [thR, shR] = pair(-0.11, 0, hips, 0.36, 0.36, 0.088, pants, sock);
  for (const sh of [shL, shR]) add(sh, new THREE.BoxGeometry(0.13, 0.08, 0.27), dark, 0, -0.38, 0.05);
  root.scale.setScalar(SC);
  return { root, hips, torso, head, armR, foreR, armL, foreL, thL, shL, thR, shR, hand: handR, handL };
}
// ポーズ: [腰の高さ, 腰の前後, 胴rx, 胴ry, 右腕rx, 右腕rz, 右ひじ, 左腕rx, 左腕rz, 左ひじ, 左もも, 左ひざ, 右もも, 右ひざ]
function pose(f, p) {
  f.hips.position.set(0, p[0], p[1]);
  f.torso.rotation.set(p[2], p[3], 0, 'YXZ');
  f.armR.rotation.set(p[4], 0, p[5]); f.foreR.rotation.x = p[6];
  f.armL.rotation.set(p[7], 0, p[8]); f.foreL.rotation.x = p[9];
  f.thL.rotation.x = p[10]; f.shL.rotation.x = p[11];
  f.thR.rotation.x = p[12]; f.shR.rotation.x = p[13];
}
const PP = {
  set: [0.8, 0, 0, 0.2, -0.9, 0.2, -1.6, -0.9, -0.2, -1.6, 0, 0, 0, 0],
  lift: [0.8, 0, -0.05, 0.6, -0.9, 0.2, -1.6, -0.9, -0.2, -1.6, -1.5, 1.7, 0, 0],
  cock: [0.68, 0.42, 0.1, 0.9, 0.6, -1.3, -1.4, -1.3, 0.3, -0.5, -1.0, 0.6, 0.5, 0.3],
  rel: [0.64, 0.72, 0.55, -0.5, -2.5, -0.3, -0.2, 0.2, 0.3, -1.8, -0.8, 0.9, 0.7, 0.6],
  follow: [0.62, 0.8, 0.95, -0.9, -0.6, 0.7, -0.3, 0.3, 0.3, -1.6, -0.7, 0.9, 1.3, 1.0],
};
const PKEYS = [[0, PP.set], [0.35, PP.set], [0.85, PP.lift], [1.2, PP.cock], [1.38, PP.rel], [1.65, PP.follow], [2.5, PP.set]];
const RELEASE_T = 1.38;
function poseAt(f, keys, t) {
  let k = 1;
  while (k < keys.length - 1 && keys[k][0] < t) k++;
  const [t0, a] = keys[k - 1], [t1, b] = keys[k];
  let u = clamp((t - t0) / (t1 - t0), 0, 1);
  u = u * u * (3 - 2 * u);
  pose(f, a.map((v, i) => lerp(v, b[i], u)));
}
const BAT_STANCE = [0.72, 0, 0.25, 0, -1.0, 0.3, -1.9, -1.3, 0.9, -1.2, -0.3, 0.5, -0.3, 0.5];
const BAT_SWING = [0.7, 0, 0.3, 1.5, -1.3, 0.2, -0.4, -1.4, 0.5, -0.3, -0.55, 0.65, -0.1, 0.5];

export function start(stage, ctx) {
  const off = bag();
  const FOV = 36;
  const v = makeView(stage, FOV);
  off(v.dispose);
  const { scene, camera, renderer } = v;
  const cv = renderer.domElement;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // ---- 空と光（デーゲーム） ----
  const HORIZON = 0xbfe2ff;
  scene.background = new THREE.Color(HORIZON);
  scene.fog = new THREE.Fog(HORIZON, 220, 620);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 24, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, map: canvasTexture(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#1f6fd6'); gr.addColorStop(0.35, '#4f9dea'); gr.addColorStop(0.5, '#bfe2ff'); gr.addColorStop(1, '#bfe2ff');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { // 雲
      const x = Math.random() * w, y = h * (0.2 + Math.random() * 0.26), s = 18 + Math.random() * 30;
      for (let k = 0; k < 7; k++) { g.fillStyle = `rgba(255,255,255,${0.35 + Math.random() * 0.3})`; g.beginPath(); g.ellipse(x + (k - 3) * s * 0.55, y + Math.sin(k * 1.7) * s * 0.18, s, s * 0.42, 0, 0, 7); g.fill(); }
    }
  }) }));
  scene.add(sky);
  scene.add(new THREE.HemisphereLight(0xe6f2ff, 0x4f7a3a, 1.35));
  const sun = new THREE.DirectionalLight(0xfff3d6, 2.6);
  sun.position.set(-24, 46, 14); sun.target.position.set(0, 0, -8);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008;
  Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 5, far: 120 });
  scene.add(sun, sun.target);

  // ---- グラウンド ----
  const grassTex = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#3fae4a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4bc257'; g.fillRect(0, 0, w, h / 2);
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '10,80,20' : '190,240,150'},${Math.random() * 0.13})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 3); }
  });
  grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping; grassTex.repeat.set(58, 58);
  const dirtTex = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#c58a4e'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '90,50,20' : '240,200,150'},${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  });
  dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping; dirtTex.repeat.set(8, 8);
  const flat = (geo, mat, y, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.rotation.z = rz; m.position.y = y; m.receiveShadow = true; scene.add(m); return m; };
  flat(new THREE.PlaneGeometry(700, 700), new THREE.MeshLambertMaterial({ map: grassTex }), 0);
  const dirt = new THREE.MeshLambertMaterial({ map: dirtTex });
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  flat(new THREE.CircleGeometry(30, 48, Math.PI / 4, Math.PI / 2), dirt, 0.01);
  flat(new THREE.PlaneGeometry(25, 25), new THREE.MeshLambertMaterial({ color: 0x47b853 }), 0.02, Math.PI / 4).position.z = -19.4;
  flat(new THREE.CircleGeometry(5.2, 36), dirt, 0.025);
  flat(new THREE.CircleGeometry(3.4, 32), dirt, 0.03).position.z = MOUND_Z;
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 3.3, 0.25, 28), dirt); mound.position.set(0, 0.125, MOUND_Z); mound.receiveShadow = true; scene.add(mound);
  flat(new THREE.PlaneGeometry(0.9, 0.22), white, 0.262).position.z = MOUND_Z; // プレート
  const lineOf = (pts) => { // 太さのある白線
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const m = flat(new THREE.PlaneGeometry(0.1, len), white, 0.04, Math.atan2(-(x1 - x0), -(z1 - z0)));
      m.position.set((x0 + x1) / 2, 0.04, (z0 + z1) / 2);
    }
  };
  for (const s of [-1, 1]) {
    lineOf([[s * 1.2, -1.2], [(s * FENCE_R) / 1.4142, -FENCE_R / 1.4142]]);
    flat(new THREE.PlaneGeometry(0.6, 0.6), white, 0.045, Math.PI / 4).position.set(s * 19.4, 0.045, -19.4);
    lineOf([[s * 0.62, -1.5], [s * 2.2, -1.5], [s * 2.2, 1.5], [s * 0.62, 1.5], [s * 0.62, -1.5]]); // バッターボックス
  }
  flat(new THREE.PlaneGeometry(0.6, 0.6), white, 0.045, Math.PI / 4).position.z = -38.8;
  flat(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-ZX, 0.4), new THREE.Vector2(ZX, 0.4), new THREE.Vector2(ZX, 0), new THREE.Vector2(0, -0.4), new THREE.Vector2(-ZX, 0)])), white, 0.05);

  // ---- フェンス・スタンド・観客 ----
  const ARC0 = Math.PI - 0.9, ARC = 1.8;
  const adTex = canvasTexture(2048, 64, (g, w, h) => {
    g.fillStyle = '#0f5a34'; g.fillRect(0, 0, w, h);
    g.translate(w, 0); g.scale(-1, 1); // フェンスの内側から読める向きに
    g.font = '900 40px sans-serif'; g.textBaseline = 'middle';
    const words = ['HOME RUN DERBY', '★', 'VARIETY CUP', '★', 'かっとばせ！', '★', 'BIG FLY', '★'];
    let x = 20, i = 0;
    while (x < w - 60) { const t = words[i++ % words.length]; g.fillStyle = i % 4 === 1 ? '#ffd23f' : '#fff'; g.fillText(t, x, h / 2 + 2); x += g.measureText(t).width + 46; }
  });
  adTex.wrapS = THREE.RepeatWrapping; adTex.repeat.set(3, 1);
  const fence = new THREE.Mesh(new THREE.CylinderGeometry(FENCE_R, FENCE_R, 3, 72, 1, true, ARC0, ARC), new THREE.MeshLambertMaterial({ map: adTex, side: THREE.DoubleSide }));
  fence.position.y = 1.5; scene.add(fence);
  const fenceTop = new THREE.Mesh(new THREE.CylinderGeometry(FENCE_R, FENCE_R, 0.25, 72, 1, true, ARC0, ARC), new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide }));
  fenceTop.position.y = 3.1; scene.add(fenceTop);
  const stands = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(FENCE_R + 0.5, 3), new THREE.Vector2(FENCE_R + STAND_D, 3 + STAND_D * 0.46), new THREE.Vector2(FENCE_R + STAND_D + 1, 0)], 72, ARC0 - 0.08, ARC + 0.16), new THREE.MeshLambertMaterial({ color: 0x3d4a66, side: THREE.DoubleSide }));
  scene.add(stands);
  // 観客（1人ずつ置く。行の偶奇で2グループに分け、交互に跳ねさせる）
  const seats = [[], []];
  for (let k = 0; k < 20; k++) {
    const r = FENCE_R + 2.2 + k * 2.4;
    const step = 1.75 / r;
    for (let a = -0.9 + (k % 2) * step * 0.5; a < 0.9; a += step) if (Math.random() < 0.9) seats[k % 2].push([Math.sin(a) * r, 3 + (r - FENCE_R) * 0.46, -Math.cos(a) * r]);
  }
  const shirts = [0xff5a5f, 0x3fa9f5, 0xffd23f, 0xffffff, 0xff9f1c, 0x8ac926, 0xc77dff, 0xff70a6, 0xf2f2f2, 0x2ec4b6];
  const skins = [0xf5cfa8, 0xe9b98c, 0xd9a273, 0xf8dcc0];
  const fanFace = canvasTexture(128, 64, (g, w, h) => { // 顔はグラウンド側(+Z)
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#6b4a35'; g.fillRect(0, 0, w, 14); g.fillRect(64, 0, 64, 40);
    g.fillStyle = '#222'; g.beginPath(); g.arc(24, 30, 3.5, 0, 7); g.arc(40, 30, 3.5, 0, 7); g.fill();
    g.strokeStyle = '#a33'; g.lineWidth = 2.5; g.beginPath(); g.arc(32, 38, 6, 0.2, Math.PI - 0.2); g.stroke();
  });
  const crowd = seats.map((list) => {
    const grp = new THREE.Group();
    const body = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.5, 1.1, 6), new THREE.MeshLambertMaterial(), list.length);
    const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 10, 7), new THREE.MeshLambertMaterial({ map: fanFace }), list.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    list.forEach(([x, y, z], i) => {
      m.makeTranslation(x, y + 0.55, z); body.setMatrixAt(i, m); body.setColorAt(i, c.setHex(shirts[(Math.random() * shirts.length) | 0]));
      m.makeTranslation(x, y + 1.42, z); head.setMatrixAt(i, m); head.setColorAt(i, c.setHex(skins[(Math.random() * skins.length) | 0]));
    });
    body.frustumCulled = head.frustumCulled = false;
    grp.add(body, head); scene.add(grp);
    return grp;
  });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(34, 12.5), new THREE.MeshBasicMaterial({ map: canvasTexture(1024, 384, (g, w, h) => {
    g.fillStyle = '#10241a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e8e8e8'; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12);
    g.textAlign = 'center'; g.fillStyle = '#ffd23f'; g.font = '900 100px sans-serif'; g.fillText('HOME RUN DERBY', w / 2, 150);
    g.fillStyle = '#fff'; g.font = '900 84px sans-serif'; g.fillText(`BATTER  ${ctx.player.name}`.slice(0, 20), w / 2, 290, w - 80);
  }) }));
  board.position.set(0, 3 + STAND_D * 0.46 + 8, -(FENCE_R + STAND_D + 2)); scene.add(board);
  const boardBack = new THREE.Mesh(new THREE.BoxGeometry(36, 14.5, 1.2), new THREE.MeshLambertMaterial({ color: 0x24324a })); boardBack.position.copy(board.position); boardBack.position.z -= 0.8; scene.add(boardBack);

  // ---- 投手・打者・バット・ボール ----
  const pit = makeFigure({ jersey: 0xf7f7fb, pants: 0xf7f7fb, sock: 0xc1121f, cap: 0xc1121f, skin: 0xf2c79e, skinCss: '#f2c79e', hair: '#3a2a1c', num: 18, numCol: '#c1121f', fierce: true });
  pit.root.position.set(0, 0.25, MOUND_Z); scene.add(pit.root);
  const glove = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 8), new THREE.MeshLambertMaterial({ color: 0x8a5220 })); glove.castShadow = true; glove.scale.set(1, 1.15, 0.7); pit.handL.add(glove);
  poseAt(pit, PKEYS, 0);
  const bat = makeFigure({ jersey: 0x2743a8, pants: 0xf2f2f6, sock: 0x2743a8, cap: new THREE.Color(ctx.player.color).getHex(), skin: 0xf2c79e, skinCss: '#f2c79e', hair: '#2a2330', num: ctx.player.index + 1, numCol: '#ffffff', fierce: false });
  const BAT_X = -1.3;
  bat.root.position.set(BAT_X, 0, 0.25); bat.root.rotation.y = Math.PI / 2; scene.add(bat.root);
  pose(bat, BAT_STANCE);
  const batProfile = [[0.001, 0], [0.024, 0.005], [0.017, 0.04], [0.016, 0.3], [0.022, 0.5], [0.037, 0.72], [0.04, 0.95], [0.036, 1.02], [0.001, 1.04]].map(([r, y]) => new THREE.Vector2(r * 1.25, y * 1.25));
  const batMesh = new THREE.Mesh(new THREE.LatheGeometry(batProfile, 12), new THREE.MeshLambertMaterial({ color: 0xe2b877 }));
  batMesh.castShadow = true; scene.add(batMesh);
  const ballTex = canvasTexture(128, 64, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.strokeStyle = '#d0202a'; g.lineWidth = 3;
    for (const o2 of [0, 64]) { g.beginPath(); for (let x = 0; x <= 64; x++) { const y = 32 + Math.sin((x / 64) * Math.PI * 2) * 16; if (x) g.lineTo(x + o2, y); else g.moveTo(x + o2, y); } g.stroke(); }
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshBasicMaterial({ map: ballTex }));
  ball.visible = false; scene.add(ball);
  const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });
  const ballBlob = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), blobMat); ballBlob.rotation.x = -Math.PI / 2; ballBlob.visible = false; scene.add(ballBlob);
  const TRAIL = 36;
  const trailPos = new Float32Array(TRAIL * 3);
  const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }));
  trail.frustumCulled = false; trail.visible = false; scene.add(trail);

  // ストライクゾーン・ミートカーソル・着弾点（いつも手前に見えるよう、奥行き判定なしで描く）
  const overlayMat = (tex, op = 1) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: op, depthTest: false, depthWrite: false, fog: false });
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(ZX * 2, ZY1 - ZY0), overlayMat(canvasTexture(256, 304, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
    g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 2;
    for (let i = 1; i < 3; i++) { g.beginPath(); g.moveTo((w * i) / 3, 4); g.lineTo((w * i) / 3, h - 4); g.moveTo(4, (h * i) / 3); g.lineTo(w - 4, (h * i) / 3); g.stroke(); }
  })));
  zone.position.set(0, (ZY0 + ZY1) / 2, 0); zone.renderOrder = 10; scene.add(zone);
  const cursor = new THREE.Mesh(new THREE.PlaneGeometry(RX * 2.5, RY * 2.5), overlayMat(canvasTexture(256, 152, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, rx = w / 2.5, ry = h / 2.5;
    g.fillStyle = 'rgba(255,225,60,.18)'; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 9; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.stroke();
    g.strokeStyle = '#ffe21f'; g.lineWidth = 5; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.stroke();
    g.strokeStyle = '#111'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx - rx, cy); g.lineTo(cx + rx, cy); g.moveTo(cx, cy - ry); g.lineTo(cx, cy + ry); g.stroke();
    g.fillStyle = '#111'; g.beginPath(); g.arc(cx, cy, 9, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill(); // 芯
  })));
  cursor.renderOrder = 12; scene.add(cursor);
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), overlayMat(canvasTexture(64, 64, (g) => {
    g.clearRect(0, 0, 64, 64); g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.arc(32, 32, 24, 0, 7); g.stroke();
    g.strokeStyle = '#ff3b3b'; g.lineWidth = 3; g.beginPath(); g.arc(32, 32, 24, 0, 7); g.stroke();
  }), 0.9));
  mark.renderOrder = 11; mark.visible = false; scene.add(mark);
  const spark = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true, blending: THREE.AdditiveBlending, map: canvasTexture(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,230,120,.8)'); gr.addColorStop(1, 'rgba(255,160,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3;
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; g.beginPath(); g.moveTo(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 18); g.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60); g.stroke(); }
  }) }));
  spark.visible = false; spark.renderOrder = 13; scene.add(spark);

  // バットの軌道（位置と向き）
  const Y = new V3(0, 1, 0);
  const qOf = (x, y, z) => new THREE.Quaternion().setFromUnitVectors(Y, new V3(x, y, z).normalize());
  const batKeys = (tx, ty) => {
    const hx = clamp(tx - 1.05, -1.45, -0.6);
    return [
      [0, new V3(-1.12, 2.12, 0.62), qOf(-0.1, 1, 0.3)],
      [0.25, new V3(-1.05, 1.8, 0.5), qOf(0.2, 0.25, 1)],
      [0.45, new V3(hx, ty + 0.03, -0.02), qOf(1, -0.03, -0.1)],
      [0.7, new V3(-1.0, ty + 0.25, -0.4), qOf(0.2, 0.15, -1)],
      [1, new V3(-1.35, 2.2, -0.25), qOf(-0.8, 0.5, -0.2)],
    ];
  };
  let swing = null; // {t, keys}
  const SWING_DUR = 0.28;
  // 腕をバットのグリップまで伸ばす（肩→ひじ→手の2関節）
  const DOWN = new V3(0, -1, 0);
  const ik = { s: new V3(), n: new V3(), p: new V3(), e: new V3(), d1: new V3(), d2: new V3(), qp: new THREE.Quaternion(), qa: new THREE.Quaternion() };
  function reach(arm, fore, target) {
    const a = 0.24 * SC, b = 0.27 * SC;
    arm.getWorldPosition(ik.s);
    ik.n.subVectors(target, ik.s);
    const d = clamp(ik.n.length(), Math.abs(a - b) + 0.02, a + b - 0.01);
    ik.n.normalize();
    const x = (a * a - b * b + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, a * a - x * x));
    ik.p.set(0, -1, 0.25).addScaledVector(ik.n, -ik.n.dot(ik.p.set(0, -1, 0.25))).normalize(); // ひじは下向きに曲げる
    ik.e.copy(ik.s).addScaledVector(ik.n, x).addScaledVector(ik.p, h);
    ik.d1.subVectors(ik.e, ik.s).normalize();
    ik.d2.copy(ik.s).addScaledVector(ik.n, d).sub(ik.e).normalize();
    arm.parent.getWorldQuaternion(ik.qp).invert();
    arm.quaternion.setFromUnitVectors(DOWN, ik.d1.applyQuaternion(ik.qp));
    ik.qa.copy(arm.quaternion).invert();
    fore.quaternion.setFromUnitVectors(DOWN, ik.d2.applyQuaternion(ik.qp).applyQuaternion(ik.qa));
  }
  const grip = new V3(), axis = new V3();
  function setBat(keys, u) {
    let k = 1;
    while (k < keys.length - 1 && keys[k][0] < u) k++;
    const a = keys[k - 1], b = keys[k];
    const s = clamp((u - a[0]) / (b[0] - a[0]), 0, 1);
    batMesh.position.lerpVectors(a[1], b[1], s);
    batMesh.quaternion.slerpQuaternions(a[2], b[2], s);
    const w = clamp(u * 1.8, 0, 1);
    pose(bat, BAT_STANCE.map((x, i) => lerp(x, BAT_SWING[i], w)));
    bat.head.rotation.y = Math.PI / 2 - bat.torso.rotation.y; // 顔は投手に向けたまま
    bat.root.position.x = BAT_X + clamp(keys[2][1].x + 1.05, -0.2, 0.35) * Math.sin(Math.PI * clamp(u / 0.9, 0, 1)); // 踏みこみ
    bat.root.updateMatrixWorld(true);
    axis.set(0, 1, 0).applyQuaternion(batMesh.quaternion);
    reach(bat.armL, bat.foreL, grip.copy(batMesh.position).addScaledVector(axis, 0.07));
    reach(bat.armR, bat.foreR, grip.copy(batMesh.position).addScaledVector(axis, 0.22));
  }
  setBat(batKeys(0, 1.3), 0);

  // ---- 表示 ----
  const top = el(stage, 'div', 'g-top', '');
  const hint = el(stage, 'div', 'g-hint', '<span>ドラッグでカーソルを合わせて、来た瞬間に「スイング」</span>');
  hint.classList.add('bb-hint');
  const swingBtn = el(stage, 'button', 'bb-swing', 'スイング');
  const dist = el(stage, 'div', 'g-msg gold', '');
  dist.style.top = '14%'; dist.style.animation = 'none'; dist.hidden = true;
  let msg = null;
  off(() => { top.remove(); hint.remove(); dist.remove(); swingBtn.remove(); if (msg) msg.remove(); });
  const say = (html, gold) => { if (msg) msg.remove(); msg = html ? el(stage, 'div', 'g-msg' + (gold ? ' gold' : ''), html) : null; };
  let strikes = 0;
  let info = '';
  const showTop = () => { top.innerHTML = `<span class="g-pill">ストライク ${[0, 1, 2].map((i) => (i < strikes ? '<span style="color:#ffd23f">●</span>' : '○')).join(' ')}${info ? `<br><span style="font-size:.78em;font-weight:600">${info}</span>` : ''}</span>`; };
  showTop();

  // ---- 進行 ----
  let state = 'ready';
  let st = 0;
  let pitT = 0;
  let pitch = null;
  let swung = false;
  let fly = null;
  let shake = 0;
  let hitStop = 0;
  let cheer = 0;
  const cur = { x: 0, y: (ZY0 + ZY1) / 2 };
  const TAN = Math.tan((FOV * Math.PI) / 360);
  const homeZ = () => Math.max(7.2, 2.75 / (v.W / v.H) / (2 * TAN)); // 縦持ちでも打者とカーソルが収まる距離
  const HOME_POS = new V3(-0.42, 2.0, homeZ()), HOME_LOOK = new V3(-0.2, 1.45, MOUND_Z);
  const camPos = HOME_POS.clone(), camLook = HOME_LOOK.clone();
  const wantPos = new V3(), wantLook = new V3(), tmp = new V3();
  let fov = FOV;
  const pxPerM = () => v.H / (2 * homeZ() * TAN);
  const setCur = (x, y) => { cur.x = clamp(x, -ZX - 0.25, ZX + 0.25); cur.y = clamp(y, ZY0 - 0.2, ZY1 + 0.2); };

  function pitchPos(u, out) {
    const p = pitch;
    const bk = Math.pow(Math.max(0, u), 2.4);
    out.set(lerp(p.from.x, p.target.x - p.bx, u) + p.bx * bk, lerp(p.from.y, p.target.y - p.by, u) + p.by * bk + 0.12 * 4 * u * (1 - u), lerp(p.from.z, 0, u));
    return out;
  }
  function release() {
    const type = PITCHES[(Math.random() * PITCHES.length) | 0];
    pit.root.updateMatrixWorld(true);
    const from = pit.hand.getWorldPosition(new V3());
    pitch = { ...type, from, target: new V3(rand(-ZX + 0.1, ZX - 0.1), rand(ZY0 + 0.12, ZY1 - 0.12), 0), t: 0, speed: Math.round(rand(type.kmh[0], type.kmh[1])) };
    ball.visible = ballBlob.visible = true;
    ball.scale.setScalar(1);
    swung = false;
    state = 'pitch'; st = 0;
    sfx.whoosh(0.18);
  }
  function strike(kind) {
    strikes++;
    info = `${pitch.name} ${pitch.speed}km/h`;
    showTop();
    ball.visible = ballBlob.visible = mark.visible = false;
    noise({ d: 0.08, v: 0.4, f: 1800, q: 0.7, type: 'bandpass' }); tone({ f: 200, f2: 90, d: 0.12, v: 0.3 });
    if (strikes >= 3) { say('三振…<small>バッターアウト</small>'); sfx.bad(); state = 'out'; st = 0; }
    else { say(`ストライク！<small>${kind}</small>`); tone({ f: 500, d: 0.2, type: 'square', v: 0.08 }); state = 'called'; st = 0; }
  }
  let missWhy = '';

  function doSwing() {
    if (state !== 'pitch' || swung || pitch.t < 0.1) return;
    swung = true;
    hint.innerHTML = '';
    const dt = pitch.t - pitch.T;
    const ex = (cur.x - pitch.target.x) / RX, ey = (cur.y - pitch.target.y) / RY;
    const dm = Math.hypot(ex, ey);
    const d = distanceFor(dt, dm);
    if (d == null) {
      missWhy = Math.abs(dt) > T_WIN ? (dt < 0 ? '空振り（振るのが早い）' : '空振り（振り遅れ）') : '空振り（カーソルが外れた）';
      swing = { t: 0, keys: batKeys(cur.x, cur.y) };
      sfx.whoosh(0.4);
      return;
    }
    swing = { t: 0.36 * SWING_DUR, keys: batKeys(cur.x, cur.y) };
    hit(d, dt, ey, dm);
  }
  function hit(d, dt, ey, dm) {
    const q = Math.pow((d - 20) / 165, 1.25);
    const a = clamp(dt / T_WIN, -1, 1) * 0.66; // 早いと引っぱり(レフト方向)
    let th = (28 - clamp(ey, -1, 1) * 18) * (Math.PI / 180); // ボールの下をたたくと上がる
    if (q < 0.1) th = Math.min(th, 0.16);
    const start = ball.position.clone();
    start.z = Math.min(start.z, 0.3);
    let vy, tLand, clears = false;
    const solve = () => { vy = Math.sqrt((d * 9.8) / Math.sin(2 * th)) * Math.sin(th); tLand = (vy + Math.sqrt(vy * vy + 2 * 9.8 * start.y)) / 9.8; };
    const fenceY = () => { const t = (FENCE_R / d) * tLand; return start.y + vy * t - 4.9 * t * t; };
    solve();
    if (d >= FENCE_R) { // フェンス(3m)を越える角度まで上げてみる。それでも越えなければフェンス直撃
      while (fenceY() < 3.6 && th < 0.84) { th += 0.03; solve(); }
      clears = fenceY() >= 3.6;
    }
    const timing = Math.abs(dt) < 0.02 ? 'ジャストタイミング' : dt < 0 ? 'やや早い' : 'やや遅い';
    fly = { d, clears, start, dir: new V3(Math.sin(a), 0, -Math.cos(a)), vy, vh: d / tLand, t: 0, shown: 0, q, note: `${dm < 0.3 ? '真芯・' : ''}${timing}` };
    info = `${pitch.name} ${pitch.speed}km/h`; showTop();
    state = 'fly'; st = 0;
    hitStop = q > 0.45 ? 0.14 : 0.05;
    shake = 0.06 + q * 0.25;
    sfx.crack(0.5 + q * 0.5);
    if (navigator.vibrate) navigator.vibrate(q > 0.45 ? 80 : 30);
    if (clears) off.timer(() => sfx.cheer(3.2, 0.24), 350);
    for (let i = 0; i < TRAIL; i++) { trailPos[i * 3] = start.x; trailPos[i * 3 + 1] = start.y; trailPos[i * 3 + 2] = start.z; }
    trail.visible = true;
    spark.position.copy(start); spark.scale.setScalar(0.6 + q * 1.6); spark.visible = true; spark.material.opacity = 1;
    mark.visible = false;
    dist.hidden = false;
    swingBtn.hidden = true;
    if (q > 0.45) say(dm < 0.3 ? '真芯！' : 'ナイス！', true);
  }
  function landed() {
    const f = fly;
    say(label(f.d, f.clears), f.clears);
    if (f.clears) { sfx.good(); cheer = 1; } else if (f.d < 70) sfx.bad(); else sfx.thud(0.4);
    ball.scale.setScalar(2);
    state = 'landed'; st = 0;
  }

  // ---- 入力 ----
  let drag = null;
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new V3(0, 0, 1), 0), ndc = new THREE.Vector2();
  off.on(cv, 'pointerdown', (e) => {
    if (e.pointerType === 'mouse') { doSwing(); return; } // マウスは動かして合わせ、クリックで振る
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; capture(cv, e);
  });
  off.on(cv, 'pointermove', (e) => {
    if (state === 'fly' || state === 'landed' || state === 'done') return;
    if (drag && drag.id === e.pointerId) {
      const k = 1.15 / pxPerM();
      setCur(cur.x + (e.clientX - drag.x) * k, cur.y - (e.clientY - drag.y) * k);
      drag.x = e.clientX; drag.y = e.clientY;
    } else if (e.pointerType === 'mouse' && !drag) { // マウスは動かすだけでカーソルが付いてくる
      const r = cv.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(plane, tmp)) setCur(tmp.x, tmp.y);
    }
  });
  const dragEnd = (e) => { if (drag && drag.id === e.pointerId) drag = null; };
  off.on(cv, 'pointerup', dragEnd);
  off.on(cv, 'pointercancel', dragEnd);
  off.on(swingBtn, 'pointerdown', (e) => { e.preventDefault(); doSwing(); });
  off.on(window, 'keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); doSwing(); } });

  // 自動テスト・デバッグ用
  window.__bb = { auto: null, get state() { return state; }, get strikes() { return strikes; }, get cur() { return { ...cur }; }, swing: doSwing,
    get pitch() { return pitch && { t: pitch.t, T: pitch.T, name: pitch.name, x: pitch.target.x, y: pitch.target.y }; } };
  off(() => { delete window.__bb; });

  function tick(dtReal, time) {
    let dt = dtReal;
    if (hitStop > 0) { hitStop -= dtReal; dt = dtReal * 0.05; }
    st += dt;
    // 投手
    if (state === 'ready') { pitT = 0; if (st > 1.0) { state = 'windup'; st = 0; say(null); } }
    else if (state === 'windup') { pitT = st; if (st >= RELEASE_T) { pitT = RELEASE_T; poseAt(pit, PKEYS, pitT); release(); } }
    else pitT = Math.min(pitT + dt, 2.5);
    poseAt(pit, PKEYS, pitT);

    if (state === 'pitch') {
      pitch.t += dt;
      const u = pitch.t / pitch.T;
      pitchPos(u, ball.position);
      ball.rotation.x -= dt * 30;
      // 着弾点: いまの曲がり具合で、ベース上のどこを通るか
      const bk = Math.pow(clamp(u, 0, 1), 2.4);
      mark.visible = u > 0.12 && u < 1;
      mark.position.set(pitch.target.x - pitch.bx * (1 - bk), pitch.target.y - pitch.by * (1 - bk), 0.01);
      mark.scale.setScalar(1 + (1 - clamp(u, 0, 1)) * 1.6);
      const au = window.__bb && window.__bb.auto;
      if (au && !swung && pitch.t >= pitch.T + au.dt) { setCur(pitch.target.x + au.ex * RX, pitch.target.y + au.ey * RY); doSwing(); } // 自動テスト
      if (state === 'pitch' && u > 1.09) strike(swung ? missWhy : '見逃し');
    } else if (state === 'called') {
      if (st > 1.5) { state = 'ready'; st = 0; say(null); if (!drag) setCur(0, (ZY0 + ZY1) / 2); } // カーソルは真ん中に戻す
    } else if (state === 'out') {
      if (st > 1.8) { state = 'done'; say(null); ctx.finish({ score: 0, text: '三振', sub: '記録なし（0m）' }); }
    } else if (state === 'fly') {
      const f = fly;
      f.t += dt * 1.15;
      const y = f.start.y + f.vy * f.t - 4.9 * f.t * f.t;
      const hd = f.vh * f.t;
      ball.position.set(f.start.x + f.dir.x * hd, y, f.start.z + f.dir.z * hd);
      ball.rotation.x += dt * 20;
      const r = Math.hypot(ball.position.x, ball.position.z);
      const ground = standH(r) + 0.08;
      f.shown = Math.min(f.d, Math.max(f.shown, r));
      ball.scale.setScalar(1 + clamp(f.t * 2.2, 0, 1.8));
      trailPos.copyWithin(3, 0, (TRAIL - 1) * 3);
      trailPos[0] = ball.position.x; trailPos[1] = ball.position.y; trailPos[2] = ball.position.z;
      trailGeo.attributes.position.needsUpdate = true;
      if (st > 0.8 && msg && !f.cleared) { f.cleared = true; say(null); }
      if (f.t > 0.15 && !f.clears && f.d >= FENCE_R && r >= FENCE_R - 0.3) { f.d = FENCE_R; landed(); } // フェンス直撃は105mで止まる
      else if (f.t > 0.15 && y <= ground) { ball.position.y = ground; landed(); }
    } else if (state === 'landed') {
      const f = fly;
      f.shown = lerp(f.shown, f.d, clamp(dt * 6, 0, 1));
      if (st > 0.6) f.shown = f.d;
      if (st > 2.2) { state = 'done'; say(null); dist.hidden = true; ctx.finish({ score: f.d, text: `${f.d.toFixed(1)}m`, sub: `${label(f.d, f.clears)}（${f.note}／${pitch.name} ${pitch.speed}km/h）` }); }
    }
    if (fly && !dist.hidden) dist.innerHTML = `${fly.shown.toFixed(1)}<span style="font-size:.5em"> m</span>${state === 'landed' && st > 0.6 ? '<small>推定飛距離</small>' : ''}`;
    if (spark.visible) { spark.material.opacity -= dtReal * 4; if (spark.material.opacity <= 0) spark.visible = false; }

    // バット・カーソル
    if (swing) {
      swing.t += dt;
      setBat(swing.keys, clamp(swing.t / SWING_DUR, 0, 1));
      if (swing.t > SWING_DUR + 0.5 && (state === 'ready' || state === 'called')) { swing = null; setBat(batKeys(0, 1.3), 0); }
    }
    const batting = !(state === 'fly' || state === 'landed' || state === 'done' || state === 'out');
    cursor.visible = zone.visible = batting;
    cursor.position.set(cur.x, cur.y, 0.02);
    ballBlob.visible = ball.visible && ball.position.y > 0.15;
    ballBlob.position.set(ball.position.x, standH(Math.hypot(ball.position.x, ball.position.z)) + 0.06 + (Math.abs(ball.position.z - MOUND_Z) < 1.5 ? 0.25 : 0), ball.position.z);
    ballBlob.scale.setScalar(ball.scale.x);
    // 観客: ホームランで交互に跳ねる
    if (cheer > 0) { cheer = Math.max(0, cheer - dtReal * 0.25); crowd.forEach((g2, i) => { g2.position.y = Math.abs(Math.sin(time * 9 + i * 1.6)) * 0.7 * Math.min(1, cheer * 3); }); }

    // カメラ
    let k;
    if (fly && (state === 'fly' || state === 'landed' || state === 'done')) {
      const f = fly;
      const down = state !== 'fly'; // 落ちたあとは少し引いて見せる
      const back = down ? 24 : 14;
      wantPos.copy(ball.position).addScaledVector(f.dir, -back); wantPos.y = Math.max(3.5, ball.position.y + 3 + (down ? 7 : 0));
      wantPos.y = Math.max(wantPos.y, standH(Math.hypot(wantPos.x, wantPos.z)) + 6); // スタンドにめり込まない
      wantLook.copy(ball.position).addScaledVector(f.dir, down ? 0 : 6);
      k = 1 - Math.exp(-dt * 3.5);
      fov = lerp(fov, 52, k);
    } else {
      HOME_POS.z = homeZ();
      wantPos.copy(HOME_POS); wantLook.copy(HOME_LOOK);
      k = 1; fov = FOV;
    }
    camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
    shake *= Math.pow(0.01, dtReal);
    camera.position.copy(camPos);
    camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake + Math.sin(time * 1.3) * 0.004;
    camera.lookAt(camLook);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    renderer.render(scene, camera);
  }

  off(loop(tick));
  return () => off.run();
}

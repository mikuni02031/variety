// ホームラン競争: 1打席。ボールがベースに来た瞬間にボールをタップして打つ
import { THREE, makeView, canvasTexture } from '../three-util.js';
import { bag, el, clamp, lerp, rand, loop } from '../util.js';
import { sfx, tone, noise } from '../audio.js';

const MOUND_Z = -18.44;
const FENCE_R = 105;
const STAND_D = 50;
const T_WIN = 0.1; // 当たるタイミングの幅(±秒)
const P_WIN = 0.36; // 当たる位置の幅(m)
const PITCHES = [
  { name: 'ストレート', T: 0.6, bx: 0, by: 0.05, kmh: [150, 158] },
  { name: 'スライダー', T: 0.78, bx: 0.4, by: -0.12, kmh: [128, 136] },
  { name: 'シュート', T: 0.7, bx: -0.32, by: -0.1, kmh: [138, 146] },
];
const V3 = THREE.Vector3;

// タイミングのずれ(秒)と位置のずれ(m)から飛距離(m)。当たらなければ null
export function distanceFor(dt, dm) {
  if (Math.abs(dt) > T_WIN || dm > P_WIN) return null;
  const q = (1 - Math.abs(dt) / T_WIN) * (1 - dm / P_WIN);
  return Math.round((20 + 165 * Math.pow(q, 0.8)) * 10) / 10;
}
function label(d) {
  if (d >= FENCE_R + STAND_D) return '場外ホームラン！！';
  if (d >= 130) return '特大ホームラン！';
  if (d >= FENCE_R) return 'ホームラン！';
  if (d >= 70) return '外野フライ…';
  if (d >= 40) return '内野フライ';
  return 'ボテボテのゴロ';
}
const standH = (r) => (r < FENCE_R || r > FENCE_R + STAND_D ? 0 : 3 + (r - FENCE_R) * 0.46);

function limb(len, r, mat) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 2), 4, 8), mat);
  m.position.y = -len / 2;
  g.add(m);
  return g;
}
// 手足が動く人形。正面は +Z
function makeFigure(uni, skin, dark, capMat) {
  const root = new THREE.Group();
  const hips = new THREE.Group();
  root.add(hips);
  const pel = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.14, 4, 8), uni);
  pel.rotation.z = Math.PI / 2; hips.add(pel);
  const torso = new THREE.Group(); hips.add(torso);
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.3, 4, 10), uni);
  chest.position.y = 0.3; chest.scale.set(1.12, 1, 0.74); torso.add(chest);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), skin);
  head.position.y = 0.72; torso.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.122, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), capMat);
  cap.position.y = 0.73; torso.add(cap);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.012, 12), capMat);
  brim.position.set(0, 0.74, 0.12); torso.add(brim);
  const pair = (x, y, parent, la, lb, r, ma, mb) => {
    const a = limb(la, r, ma); a.position.set(x, y, 0); parent.add(a);
    const b = limb(lb, r * 0.88, mb); b.position.y = -la; a.add(b);
    return [a, b];
  };
  const [armR, foreR] = pair(-0.24, 0.52, torso, 0.3, 0.3, 0.055, uni, skin);
  const [armL, foreL] = pair(0.24, 0.52, torso, 0.3, 0.3, 0.055, uni, skin);
  const [thL, shL] = pair(0.11, 0, hips, 0.46, 0.46, 0.078, uni, dark);
  const [thR, shR] = pair(-0.11, 0, hips, 0.46, 0.46, 0.078, uni, dark);
  const hand = new THREE.Object3D(); hand.position.y = -0.32; foreR.add(hand);
  return { root, hips, torso, armR, foreR, armL, foreL, thL, shL, thR, shR, hand };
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
  set: [0.95, 0, 0, 0.2, -0.9, 0.2, -1.6, -0.9, -0.2, -1.6, 0, 0, 0, 0],
  lift: [0.95, 0, -0.05, 0.6, -0.9, 0.2, -1.6, -0.9, -0.2, -1.6, -1.5, 1.7, 0, 0],
  cock: [0.8, 0.5, 0.1, 0.9, 0.6, -1.3, -1.4, -1.3, 0.3, -0.5, -1.0, 0.6, 0.5, 0.3],
  rel: [0.76, 0.85, 0.55, -0.5, -2.5, -0.3, -0.2, 0.2, 0.3, -1.8, -0.8, 0.9, 0.7, 0.6],
  follow: [0.74, 0.95, 0.95, -0.9, -0.6, 0.7, -0.3, 0.3, 0.3, -1.6, -0.7, 0.9, 1.3, 1.0],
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
const BAT_STANCE = [0.86, 0, 0.25, 0, -1.0, 0.3, -1.9, -1.3, 0.9, -1.2, -0.25, 0.45, -0.25, 0.45];
const BAT_SWING = [0.84, 0, 0.3, -1.5, -1.3, 0.2, -0.4, -1.4, 0.5, -0.3, -0.5, 0.6, -0.1, 0.5];

export function start(stage, ctx) {
  const off = bag();
  const v = makeView(stage, 32);
  off(v.dispose);
  const { scene, camera, renderer } = v;
  const cv = renderer.domElement;
  renderer.toneMappingExposure = 1.15;

  // ---- 夜空 ----
  const SKY = 0x0c1430;
  scene.background = canvasTexture(64, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#04071a'); gr.addColorStop(0.55, '#0c1430'); gr.addColorStop(0.8, '#2a2f66'); gr.addColorStop(1, '#3b3a70');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.8})`; g.fillRect(Math.random() * w, Math.random() * h * 0.6, 1, 1); }
  });
  scene.fog = new THREE.Fog(SKY, 160, 460);
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x254a25, 1.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(20, 60, 30); scene.add(sun);

  // ---- グラウンド ----
  const grassTex = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#2f9144'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#38a34f'; g.fillRect(0, 0, w, h / 2);
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,60,10' : '160,230,140'},${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
  });
  grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping; grassTex.repeat.set(1, 60);
  const flat = (geo, mat, y, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.rotation.z = rz; m.position.y = y; scene.add(m); return m; };
  flat(new THREE.PlaneGeometry(700, 700), new THREE.MeshLambertMaterial({ map: grassTex }), 0);
  const dirt = new THREE.MeshLambertMaterial({ color: 0xb37a45 });
  const white = new THREE.MeshBasicMaterial({ color: 0xf4f4f4 });
  flat(new THREE.CircleGeometry(29, 40, Math.PI / 4, Math.PI / 2), dirt, 0.01); // 内野の土（扇形）
  const inGrass = flat(new THREE.PlaneGeometry(24.5, 24.5), new THREE.MeshLambertMaterial({ color: 0x35a04c }), 0.02, Math.PI / 4);
  inGrass.position.z = -19.4;
  flat(new THREE.CircleGeometry(4, 28), dirt, 0.025);
  const moundD = flat(new THREE.CircleGeometry(2.9, 28), dirt, 0.03); moundD.position.z = MOUND_Z;
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.8, 0.25, 24), dirt); mound.position.set(0, 0.125, MOUND_Z); scene.add(mound);
  for (const s of [-1, 1]) { // ファウルライン・塁・バッターボックス
    const line = flat(new THREE.PlaneGeometry(0.12, FENCE_R), white, 0.035, (-s * Math.PI) / 4);
    line.position.set((s * FENCE_R) / 2.83, 0.035, -FENCE_R / 2.83);
    const base = flat(new THREE.PlaneGeometry(0.5, 0.5), white, 0.04, Math.PI / 4); base.position.set(s * 19.4, 0.04, -19.4);
    const box = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new V3(s * 0.45, 0.04, -0.9), new V3(s * 1.65, 0.04, -0.9), new V3(s * 1.65, 0.04, 0.9), new V3(s * 0.45, 0.04, 0.9)]), new THREE.LineBasicMaterial({ color: 0xffffff }));
    scene.add(box);
  }
  const b2 = flat(new THREE.PlaneGeometry(0.5, 0.5), white, 0.04, Math.PI / 4); b2.position.z = -38.8;
  const plateShape = new THREE.Shape([new THREE.Vector2(-0.22, 0.22), new THREE.Vector2(0.22, 0.22), new THREE.Vector2(0.22, 0), new THREE.Vector2(0, -0.22), new THREE.Vector2(-0.22, 0)]);
  flat(new THREE.ShapeGeometry(plateShape), white, 0.045);

  // ---- フェンス・スタンド・照明 ----
  const ARC0 = Math.PI - 0.9, ARC = 1.8;
  const fence = new THREE.Mesh(new THREE.CylinderGeometry(FENCE_R, FENCE_R, 3, 60, 1, true, ARC0, ARC), new THREE.MeshLambertMaterial({ color: 0x14532d, side: THREE.DoubleSide }));
  fence.position.y = 1.5; scene.add(fence);
  const fenceTop = new THREE.Mesh(new THREE.CylinderGeometry(FENCE_R, FENCE_R, 0.25, 60, 1, true, ARC0, ARC), new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide }));
  fenceTop.position.y = 3.1; scene.add(fenceTop);
  const crowdTex = canvasTexture(1024, 256, (g, w, h) => {
    g.fillStyle = '#141a2e'; g.fillRect(0, 0, w, h);
    const cols = ['#ffffff', '#ff5a5f', '#3fa9f5', '#ffd23f', '#f2c79e', '#8ac926', '#c77dff'];
    for (let y = 4; y < h; y += 7) for (let x = (y % 14) / 2; x < w; x += 5) { if (Math.random() < 0.82) { g.fillStyle = cols[(Math.random() * cols.length) | 0]; g.globalAlpha = 0.5 + Math.random() * 0.5; g.fillRect(x, y, 3, 4); } }
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,.45)'; for (let y = 0; y < h; y += 42) g.fillRect(0, y, w, 3);
  });
  crowdTex.wrapS = crowdTex.wrapT = THREE.RepeatWrapping; crowdTex.repeat.set(6, 2);
  const stands = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(FENCE_R + 0.5, 3), new THREE.Vector2(FENCE_R + STAND_D, 3 + STAND_D * 0.46), new THREE.Vector2(FENCE_R + STAND_D + 1, 0)], 60, ARC0 - 0.08, ARC + 0.16), new THREE.MeshBasicMaterial({ map: crowdTex, side: THREE.DoubleSide }));
  scene.add(stands);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(32, 12), new THREE.MeshBasicMaterial({ map: canvasTexture(1024, 384, (g, w, h) => {
    g.fillStyle = '#0a1a12'; g.fillRect(0, 0, w, h); g.strokeStyle = '#2b6'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
    g.textAlign = 'center'; g.fillStyle = '#ffd23f'; g.font = '900 120px sans-serif'; g.fillText('HOME RUN DERBY', w / 2, 150);
    g.fillStyle = '#fff'; g.font = '900 92px sans-serif'; g.fillText(`BATTER  ${ctx.player.name}`.slice(0, 20), w / 2, 290);
  }) }));
  board.position.set(0, 3 + STAND_D * 0.46 + 8, -(FENCE_R + STAND_D + 2)); scene.add(board);
  const glowTex = canvasTexture(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,250,220,.6)'); gr.addColorStop(1, 'rgba(255,250,220,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x555a66 });
  for (const a of [-0.72, -0.3, 0.3, 0.72]) {
    const r = FENCE_R + STAND_D + 8;
    const x = Math.sin(a) * r, z = -Math.cos(a) * r;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.1, 58, 8), poleMat); pole.position.set(x, 29, z); scene.add(pole);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(20, 9), new THREE.MeshBasicMaterial({ color: 0xfffbe6, fog: false })); panel.position.set(x, 60, z); panel.lookAt(0, 0, 0); scene.add(panel);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.85 }));
    glow.position.set(x, 60, z + 1); glow.scale.set(70, 70, 1); scene.add(glow);
  }

  // ---- 投手・打者・バット・ボール ----
  const skin = new THREE.MeshLambertMaterial({ color: 0xf0c39a });
  const darkM = new THREE.MeshLambertMaterial({ color: 0x1b2440 });
  const pit = makeFigure(new THREE.MeshLambertMaterial({ color: 0xe9eef7 }), skin, darkM, new THREE.MeshLambertMaterial({ color: 0x1b2440 }));
  pit.root.position.set(0, 0.25, MOUND_Z); scene.add(pit.root);
  const glove = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshLambertMaterial({ color: 0x7a4a1e })); glove.position.y = -0.33; pit.foreL.add(glove);
  poseAt(pit, PKEYS, 0);
  const bat = makeFigure(new THREE.MeshLambertMaterial({ color: 0xf5f5f5 }), skin, darkM, new THREE.MeshLambertMaterial({ color: ctx.player.color }));
  bat.root.position.set(-0.95, 0, 0.15); bat.root.rotation.y = Math.PI / 2; scene.add(bat.root);
  pose(bat, BAT_STANCE);
  const batMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.014, 0.86, 10).translate(0, 0.43, 0), new THREE.MeshLambertMaterial({ color: 0xd9a55e }));
  scene.add(batMesh);
  const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false });
  const blob = (r, x, z) => { const m = flat(new THREE.CircleGeometry(r, 20), blobMat, 0.05); m.position.set(x, 0.05, z); return m; };
  blob(0.5, -0.95, 0.15);
  const pitBlob = blob(0.55, 0, MOUND_Z); pitBlob.position.y = 0.27;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  ball.visible = false; scene.add(ball);
  const ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 }));
  ballGlow.visible = false; scene.add(ballGlow);
  const ballBlob = blob(0.12, 0, 0); ballBlob.visible = false;
  const TRAIL = 36;
  const trailPos = new Float32Array(TRAIL * 3);
  const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0.6 }));
  trail.frustumCulled = false; trail.visible = false; scene.add(trail);
  // ストライクゾーン
  const ZX = 0.32, ZY0 = 0.55, ZY1 = 1.3;
  scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new V3(-ZX, ZY0, 0), new V3(ZX, ZY0, 0), new V3(ZX, ZY1, 0), new V3(-ZX, ZY1, 0)]), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })));

  // バットの軌道（位置と向き）
  const Y = new V3(0, 1, 0);
  const qOf = (x, y, z) => new THREE.Quaternion().setFromUnitVectors(Y, new V3(x, y, z).normalize());
  const batKeys = (ty) => [
    [0, new V3(-0.66, 1.2, 0.32), qOf(-0.15, 1, 0.3)],
    [0.25, new V3(-0.66, 1.05, 0.22), qOf(0.2, 0.25, 1)],
    [0.45, new V3(-0.6, ty + 0.02, -0.05), qOf(1, -0.04, -0.12)],
    [0.7, new V3(-0.66, ty + 0.1, -0.22), qOf(0.2, 0.15, -1)],
    [1, new V3(-0.8, 1.35, -0.1), qOf(-0.8, 0.5, -0.2)],
  ];
  let swing = null; // {t, keys}
  const SWING_DUR = 0.28;
  function setBat(keys, u) {
    let k = 1;
    while (k < keys.length - 1 && keys[k][0] < u) k++;
    const a = keys[k - 1], b = keys[k];
    const s = clamp((u - a[0]) / (b[0] - a[0]), 0, 1);
    batMesh.position.lerpVectors(a[1], b[1], s);
    batMesh.quaternion.slerpQuaternions(a[2], b[2], s);
    pose(bat, BAT_STANCE.map((x, i) => lerp(x, BAT_SWING[i], clamp(u * 1.6, 0, 1))));
  }
  setBat(batKeys(1), 0);

  // ---- 表示 ----
  const top = el(stage, 'div', 'g-top', '');
  const hint = el(stage, 'div', 'g-hint', '<span>ボールがベースに来た瞬間に、ボールをタップ！</span>');
  const dist = el(stage, 'div', 'g-msg gold', '');
  dist.style.top = '16%'; dist.style.animation = 'none'; dist.hidden = true;
  let msg = null;
  off(() => { top.remove(); hint.remove(); dist.remove(); if (msg) msg.remove(); });
  const say = (html, gold) => { if (msg) msg.remove(); msg = html ? el(stage, 'div', 'g-msg' + (gold ? ' gold' : ''), html) : null; };
  let strikes = 0;
  let info = '';
  const showTop = () => { top.innerHTML = `<span class="g-pill">ストライク ${[0, 1, 2].map((i) => (i < strikes ? '<span style="color:#ffd23f">●</span>' : '○')).join(' ')}${info ? `<br><span style="font-size:.78em;font-weight:600">${info}</span>` : ''}</span>`; };
  showTop();

  // ---- 進行 ----
  let state = 'ready';
  let st = 0;
  let pitT = 0; // 投手の動きの時刻
  let pitch = null;
  let swung = false;
  let fly = null;
  let shake = 0;
  let hitStop = 0;
  const camPos = new V3(0, 1.75, 6.2), camLook = new V3(0, 1.15, MOUND_Z);
  const wantPos = new V3(), wantLook = new V3(), tmp = new V3();
  const HOME_POS = new V3(0, 1.75, 6.2), HOME_LOOK = new V3(0, 1.15, MOUND_Z);
  let fov = 32;

  function pitchPos(u, out) {
    const p = pitch;
    const bk = Math.pow(Math.max(0, u), 2.4);
    out.set(lerp(p.from.x, p.target.x - p.bx, u) + p.bx * bk, lerp(p.from.y, p.target.y - p.by, u) + p.by * bk + 0.22 * 4 * u * (1 - u), lerp(p.from.z, 0, u));
    return out;
  }
  function release() {
    const type = PITCHES[(Math.random() * PITCHES.length) | 0];
    pit.root.updateMatrixWorld(true);
    const from = pit.hand.getWorldPosition(new V3());
    pitch = { ...type, from, target: new V3(rand(-0.25, 0.25), rand(0.64, 1.2), 0), t: 0, speed: Math.round(rand(type.kmh[0], type.kmh[1])) };
    ball.visible = ballGlow.visible = ballBlob.visible = true;
    ball.scale.setScalar(1);
    swung = false;
    state = 'pitch'; st = 0;
    sfx.whoosh(0.18);
  }
  function strike(kind) {
    strikes++;
    info = `${pitch.name} ${pitch.speed}km/h`;
    showTop();
    ball.visible = ballGlow.visible = ballBlob.visible = false;
    noise({ d: 0.08, v: 0.4, f: 1800, q: 0.7, type: 'bandpass' }); tone({ f: 200, f2: 90, d: 0.12, v: 0.3 });
    if (strikes >= 3) { say('三振…<small>バッターアウト</small>'); sfx.bad(); state = 'out'; st = 0; }
    else { say(`ストライク！<small>${kind}</small>`); tone({ f: 500, d: 0.2, type: 'square', v: 0.08 }); state = 'called'; st = 0; }
  }

  function tap(e) {
    if (state !== 'pitch' || swung || pitch.t < 0.12) return;
    swung = true;
    hint.innerHTML = '';
    const r = cv.getBoundingClientRect();
    const tx = e.clientX - r.left, ty = e.clientY - r.top;
    tmp.copy(ball.position).project(camera);
    const bx = (tmp.x * 0.5 + 0.5) * v.W, by = (-tmp.y * 0.5 + 0.5) * v.H;
    const pxPerM = v.H / (2 * 6.25 * Math.tan((32 * Math.PI) / 360));
    const dm = Math.hypot(tx - bx, ty - by) / pxPerM;
    const dt = pitch.t - pitch.T;
    const d = distanceFor(dt, dm);
    // タップした高さへバットを出す
    const tapY = clamp(1.6 + (v.H / 2 - ty) / pxPerM, 0.4, 1.6);
    if (d == null) { swing = { t: 0, keys: batKeys(tapY) }; sfx.whoosh(0.4); return; }
    swing = { t: 0.36 * SWING_DUR, keys: batKeys(ball.position.y) };
    hit(d, dt, (ty - by) / pxPerM);
  }
  off.on(cv, 'pointerdown', tap);

  function hit(d, dt, vOff) {
    const q = Math.pow((d - 20) / 165, 1.25);
    const a = clamp(dt / T_WIN, -1, 1) * 0.66; // 早いと引っぱり(レフト方向)
    let th = (28 + clamp(vOff / 0.3, -1, 1) * 20) * (Math.PI / 180);
    if (q < 0.1) th = Math.min(th, 0.16);
    const start = ball.position.clone();
    start.z = Math.min(start.z, 0.3);
    const vy = Math.sqrt((d * 9.8) / Math.sin(2 * th)) * Math.sin(th);
    const tLand = (vy + Math.sqrt(vy * vy + 2 * 9.8 * start.y)) / 9.8;
    fly = { d, start, dir: new V3(Math.sin(a), 0, -Math.cos(a)), vy, vh: d / tLand, t: 0, done: false, shown: 0, q };
    info = `${pitch.name} ${pitch.speed}km/h`; showTop();
    state = 'fly'; st = 0;
    hitStop = q > 0.45 ? 0.12 : 0.05;
    shake = 0.05 + q * 0.2;
    sfx.crack(0.5 + q * 0.5);
    if (navigator.vibrate) navigator.vibrate(q > 0.45 ? 80 : 30);
    if (d >= FENCE_R) off.timer(() => sfx.cheer(3.2, 0.24), 350);
    for (let i = 0; i < TRAIL; i++) { trailPos[i * 3] = start.x; trailPos[i * 3 + 1] = start.y; trailPos[i * 3 + 2] = start.z; }
    trail.visible = true;
    dist.hidden = false;
  }
  function landed() {
    const f = fly;
    f.done = true;
    const r = Math.hypot(ball.position.x, ball.position.z);
    const inStand = r >= FENCE_R && r <= FENCE_R + STAND_D;
    say(label(f.d), f.d >= FENCE_R);
    if (f.d >= FENCE_R) sfx.good(); else if (f.d < 70) sfx.bad(); else sfx.thud(0.4);
    if (inStand || f.d < FENCE_R) ball.scale.setScalar(2);
    state = 'landed'; st = 0;
  }
  // 自動テスト・デバッグ用
  window.__bb = { auto: null, get state() { return state; }, get pitch() { return pitch && { t: pitch.t, T: pitch.T, name: pitch.name }; }, get strikes() { return strikes; },
    ballScreen() { tmp.copy(ball.position).project(camera); return { x: (tmp.x * 0.5 + 0.5) * v.W, y: (-tmp.y * 0.5 + 0.5) * v.H }; } };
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
      const au = window.__bb && window.__bb.auto;
      if (au && !swung && pitch.t >= pitch.T + au.dt) { // 自動テスト: 指定のずれでタップしたことにする
        const r0 = cv.getBoundingClientRect(); const s0 = window.__bb.ballScreen();
        tap({ clientX: r0.left + s0.x + au.dx, clientY: r0.top + s0.y + au.dy });
      }
      if (state === 'pitch' && u > 1.09) strike(swung ? '空振り' : '見逃し');
    } else if (state === 'called') {
      if (st > 1.5) { state = 'ready'; st = 0; say(null); }
    } else if (state === 'out') {
      if (st > 1.8) { state = 'done'; say(null); ctx.finish({ score: 0, text: '三振', sub: '記録なし（0m）' }); }
    } else if (state === 'fly') {
      const f = fly;
      f.t += dt * 1.15;
      const y = f.start.y + f.vy * f.t - 4.9 * f.t * f.t;
      const hd = f.vh * f.t;
      ball.position.set(f.start.x + f.dir.x * hd, y, f.start.z + f.dir.z * hd);
      const r = Math.hypot(ball.position.x, ball.position.z);
      const ground = standH(r) + 0.05;
      f.shown = Math.min(f.d, Math.max(f.shown, r));
      ball.scale.setScalar(1 + clamp(f.t * 3, 0, 2.4));
      trailPos.copyWithin(3, 0, (TRAIL - 1) * 3);
      trailPos[0] = ball.position.x; trailPos[1] = ball.position.y; trailPos[2] = ball.position.z;
      trailGeo.attributes.position.needsUpdate = true;
      if (f.t > 0.15 && y <= ground) { ball.position.y = ground; landed(); }
    } else if (state === 'landed') {
      const f = fly;
      f.shown = lerp(f.shown, f.d, clamp(dt * 6, 0, 1));
      if (st > 0.6) f.shown = f.d;
      if (st > 2.0) { state = 'done'; say(null); dist.hidden = true; ctx.finish({ score: f.d, text: `${f.d.toFixed(1)}m`, sub: `${label(f.d)}（${pitch.name} ${pitch.speed}km/h）` }); }
    }
    if (fly && !dist.hidden) dist.innerHTML = `${fly.shown.toFixed(1)}<span style="font-size:.5em"> m</span>${state === 'landed' && st > 0.6 ? '<small>推定飛距離</small>' : ''}`;

    // バット
    if (swing) {
      swing.t += dt;
      setBat(swing.keys, clamp(swing.t / SWING_DUR, 0, 1));
      if (swing.t > SWING_DUR + 0.5 && (state === 'ready' || state === 'called')) { swing = null; setBat(batKeys(1), 0); }
    }
    ballGlow.position.copy(ball.position); ballGlow.scale.setScalar(ball.scale.x * (state === 'pitch' ? 0.2 : 0.5));
    ballGlow.visible = ball.visible;
    ballBlob.visible = ball.visible && ball.position.y > 0.1;
    ballBlob.position.set(ball.position.x, standH(Math.hypot(ball.position.x, ball.position.z)) + 0.05, ball.position.z);
    ballBlob.scale.setScalar(ball.scale.x);

    // カメラ
    let k;
    if (fly && (state === 'fly' || state === 'landed' || state === 'done')) {
      const f = fly;
      const down = state !== 'fly'; // 落ちたあとは少し引いて見せる
      const back = down ? 22 : 13;
      wantPos.copy(ball.position).addScaledVector(f.dir, -back); wantPos.y = Math.max(3, ball.position.y + 2.5 + (down ? 6 : 0));
      wantPos.y = Math.max(wantPos.y, standH(Math.hypot(wantPos.x, wantPos.z)) + 5); // スタンドにめり込まない
      wantLook.copy(ball.position).addScaledVector(f.dir, down ? 0 : 6);
      k = 1 - Math.exp(-dt * 3.5);
      fov = lerp(fov, 50, k);
    } else {
      wantPos.copy(HOME_POS); wantLook.copy(HOME_LOOK);
      k = 1; fov = 32;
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

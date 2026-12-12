// 100ピンボウリング: 1フレーム（最大2投）で何本倒せるか
import { THREE, makeView, simpleEnv, canvasTexture } from '../three-util.js';
import { P, layout, createSim, throwBall, step, settled, downCount, standingIds } from '../bowlphys.js';
import { bag, el, clamp, loop, capture } from '../util.js';
import { sfx, tone, noise } from '../audio.js';

const NEAR_Z = -5; // 助走エリアの手前端
const PIN_S = 1.12; // 見た目の拡大率

function pinGeometry() {
  const prof = [[0, 0], [0.027, 0], [0.031, 0.012], [0.046, 0.06], [0.058, 0.11], [0.0605, 0.145], [0.056, 0.185], [0.041, 0.232], [0.027, 0.272], [0.0235, 0.3], [0.028, 0.33], [0.032, 0.352], [0.028, 0.372], [0.014, 0.382], [0, 0.384]];
  const pts = [];
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const y = (i / N) * 0.384;
    let k = 1;
    while (k < prof.length - 1 && prof[k][1] < y) k++;
    const [r0, y0] = prof[k - 1], [r1, y1] = prof[k];
    const r = y1 === y0 ? r1 : r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    pts.push(new THREE.Vector2(Math.max(0.0005, i === 0 || i === N ? 0.0005 : r) * PIN_S, y * PIN_S));
  }
  const geo = new THREE.LatheGeometry(pts, 12);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / PIN_S;
    const red = (y > 0.252 && y < 0.27) || (y > 0.282 && y < 0.3);
    col[i * 3] = red ? 0.85 : 0.97; col[i * 3 + 1] = red ? 0.06 : 0.96; col[i * 3 + 2] = red ? 0.1 : 0.93;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function start(stage, ctx) {
  const off = bag();
  const v = makeView(stage, 46);
  off(v.dispose);
  const { scene, camera, renderer } = v;
  const cv = renderer.domElement;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene.background = new THREE.Color(0x0b0716);
  scene.fog = new THREE.Fog(0x0b0716, 24, 50);
  scene.environment = simpleEnv(renderer, [
    [8, 3, 0, 7, -2, 0xffffff, 5], [4, 4, -7, 2, 2, 0xff4fa0, 2.2], [4, 4, 7, 2, -2, 0x49c6ff, 2.2], [10, 3, 0, 2, -9, 0xffd9a0, 1.4],
  ]);

  // ---- レーン ----
  const LEN = P.END_Z - NEAR_Z;
  const midZ = (P.END_Z + NEAR_Z) / 2;
  const pinsAt = layout();
  const laneTex = canvasTexture(256, 2048, (g, w, h) => {
    const yOf = (z) => (1 - (z - NEAR_Z) / LEN) * h;
    const planks = 18;
    for (let i = 0; i < planks; i++) {
      const s = 0.9 + ((i * 7919) % 13) / 60;
      g.fillStyle = `rgb(${Math.round(214 * s)},${Math.round(164 * s)},${Math.round(96 * s)})`;
      g.fillRect((i * w) / planks, 0, w / planks + 1, h);
    }
    g.strokeStyle = 'rgba(80,45,10,.35)'; g.lineWidth = 1;
    for (let i = 1; i < planks; i++) { g.beginPath(); g.moveTo((i * w) / planks, 0); g.lineTo((i * w) / planks, h); g.stroke(); }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(90,50,10,${Math.random() * 0.08})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 20 + Math.random() * 80); }
    g.fillStyle = 'rgba(255,240,215,.25)'; g.fillRect(0, 0, w, yOf(P.HEAD_Z - 0.7)); // ピンデッキは明るめ
    g.fillStyle = '#1b1b1b'; g.fillRect(0, yOf(0) - 3, w, 6); // ファウルライン
    g.fillStyle = '#5a2e0c';
    for (let i = -3; i <= 3; i++) { // 目印の三角
      const x = w / 2 + (i * w) / 8.5, y = yOf(4.6 - Math.abs(i) * 0.45);
      g.beginPath(); g.moveTo(x, y - 22); g.lineTo(x - 5, y + 10); g.lineTo(x + 5, y + 10); g.closePath(); g.fill();
    }
    for (let i = -3; i <= 3; i++) { g.beginPath(); g.arc(w / 2 + (i * w) / 8.5, yOf(2), 2.6, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(40,20,5,.5)';
    for (const p of pinsAt) { g.beginPath(); g.ellipse((p.x / P.LANE_W + 0.5) * w, yOf(p.z), 3.2, 3.2 * (h / LEN) / (w / P.LANE_W), 0, 0, Math.PI * 2); g.fill(); }
  });
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(P.LANE_W, LEN), new THREE.MeshStandardMaterial({ map: laneTex, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.86, envMapIntensity: 0.7 }));
  lane.rotation.x = -Math.PI / 2;
  lane.position.set(0, 0, -midZ);
  lane.receiveShadow = true;
  lane.renderOrder = 2;
  scene.add(lane);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(40, LEN + 30), new THREE.MeshBasicMaterial({ color: 0x050308 }));
  under.rotation.x = -Math.PI / 2; under.position.set(0, -0.75, -midZ); scene.add(under);
  const dark = new THREE.MeshStandardMaterial({ color: 0x16121f, roughness: 0.6 });
  for (const s of [-1, 1]) {
    const gut = new THREE.Mesh(new THREE.BoxGeometry(P.GUTTER, 0.04, LEN), new THREE.MeshStandardMaterial({ color: 0x2a2a33, roughness: 0.35 }));
    gut.position.set(s * (P.LANE_W / 2 + P.GUTTER / 2), -0.07, -midZ); scene.add(gut);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, LEN), dark);
    wall.position.set(s * (P.WALL_X + 0.25), 0.2, -midZ); scene.add(wall);
    const neon = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, LEN), new THREE.MeshBasicMaterial({ color: s < 0 ? 0xff3fa4 : 0x35d0ff }));
    neon.position.set(s * (P.WALL_X + 0.02), 0.5, -midZ); scene.add(neon);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, LEN), new THREE.MeshStandardMaterial({ color: 0x120e1c, roughness: 0.5 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(s * (P.WALL_X + 7.5), 0.0, -midZ); scene.add(floor);
  }
  // 奥の壁とネオン看板
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 3.8), new THREE.MeshBasicMaterial({ fog: false, map: canvasTexture(1024, 512, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#1a0b3a'); bg.addColorStop(1, '#070312'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.7})`; g.fillRect(Math.random() * w, Math.random() * h * 0.7, 2, 2); }
    g.textAlign = 'center'; g.font = '900 190px sans-serif';
    g.shadowColor = '#ff3fa4'; g.shadowBlur = 40; g.fillStyle = '#ffd0ea'; g.fillText('100 PIN', w / 2, 220);
    g.font = '900 96px sans-serif'; g.shadowColor = '#35d0ff'; g.fillStyle = '#d6f6ff'; g.fillText('CHALLENGE', w / 2, 340);
    g.shadowBlur = 0;
  }) }));
  sign.position.set(0, 2.5, -(P.END_Z + 1.6)); scene.add(sign);
  const pit = new THREE.Mesh(new THREE.BoxGeometry(P.WALL_X * 2 + 1, 0.5, 1.6), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  pit.position.set(0, -0.3, -(P.END_Z + 0.8)); scene.add(pit);

  // ---- 明かり ----
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x241238, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
  sun.position.set(-3, 11, -(P.HEAD_Z - 1));
  sun.target.position.set(0, 0, -(P.HEAD_Z + 2.4));
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -3.6, right: 3.6, top: 4.6, bottom: -4.6, near: 2, far: 26 });
  sun.shadow.bias = -0.0006;
  scene.add(sun, sun.target);
  const pl1 = new THREE.PointLight(0xff3fa4, 30, 12); pl1.position.set(-2.6, 1.6, -(P.HEAD_Z + 1)); scene.add(pl1);
  const pl2 = new THREE.PointLight(0x35d0ff, 30, 12); pl2.position.set(2.6, 1.6, -(P.HEAD_Z + 3.5)); scene.add(pl2);

  // ---- ピンとボール ----
  const pinGeo = pinGeometry();
  const pinMesh = new THREE.InstancedMesh(pinGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, envMapIntensity: 0.9 }), 100);
  pinMesh.castShadow = true; pinMesh.frustumCulled = false;
  const pinMirror = new THREE.InstancedMesh(pinGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }), 100);
  pinMirror.frustumCulled = false;
  scene.add(pinMesh, pinMirror);
  const ballMat = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.15, envMapIntensity: 1.3, map: canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = ctx.player.color; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},${0.1 + Math.random() * 0.18})`; g.lineWidth = 3 + Math.random() * 9; g.beginPath(); g.moveTo(Math.random() * w, 0); g.bezierCurveTo(Math.random() * w, h * 0.3, Math.random() * w, h * 0.7, Math.random() * w, h); g.stroke(); }
    g.fillStyle = '#111'; [[60, 50], [78, 50], [69, 72]].forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); });
  }) });
  const ballGeo = new THREE.SphereGeometry(P.BALL_R, 30, 22);
  const ball = new THREE.Mesh(ballGeo, ballMat);
  ball.castShadow = true;
  const ballMirror = new THREE.Mesh(ballGeo, ballMat);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(P.BALL_R * 1.15, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.renderOrder = 3;
  scene.add(ball, ballMirror, blob);

  // ---- 進行 ----
  const top = el(stage, 'div', 'g-top', '');
  const hint = el(stage, 'div', 'g-hint', '');
  let msg = null;
  off(() => { top.remove(); hint.remove(); if (msg) msg.remove(); });
  const say = (html, gold) => { if (msg) msg.remove(); msg = html ? el(stage, 'div', 'g-msg' + (gold ? ' gold' : ''), html) : null; };

  let sim = createSim(null);
  let throwNo = 1;
  let firstDown = 0;
  let state = 'aim';
  let st = 0;
  let ballX = 0;
  let deadT = 0;
  let lastHits = 0;
  let lastRoll = 0;
  let sweepK = 0;
  let deckCam = false;
  const camPos = new THREE.Vector3(0, 1.6, 4.3);
  const camLook = new THREE.Vector3(0, 0, -6);
  const wantPos = new THREE.Vector3();
  const wantLook = new THREE.Vector3();
  const total = () => (throwNo === 1 ? downCount(sim) : firstDown + downCount(sim));
  const showTop = () => { top.innerHTML = `<span class="g-pill">${throwNo}投目　<b>${total()}</b> / 100 本</span>`; };
  const maxX = P.LANE_W / 2 - P.BALL_R - 0.04;

  function toAim() {
    state = 'aim'; st = 0; deckCam = false; deadT = 0; lastHits = 0; sweepK = 0;
    ball.visible = ballMirror.visible = blob.visible = true;
    ball.quaternion.identity();
    hint.innerHTML = `<span>左右にドラッグで位置 → 上にフリックで投げる${throwNo === 2 ? `<br>のこり ${sim.pins.length} 本` : ''}</span>`;
    showTop();
  }

  // ---- 入力 ----
  let drag = null;
  let steer = null; // 投げたあとの左右ドラッグ
  off.on(cv, 'pointerdown', (e) => {
    if (state === 'roll') { steer = { x: e.clientX }; capture(cv, e); return; }
    if (state !== 'aim') return;
    drag = { x0: e.clientX, bx: ballX, flick: false, hist: [{ x: e.clientX, y: e.clientY, t: performance.now(), bx: ballX }] };
    capture(cv, e);
  });
  off.on(cv, 'pointermove', (e) => {
    if (steer && state === 'roll') { // ドラッグしたぶんだけ球が横へ曲がる
      const b = sim.ball;
      // 指を動かしたぶんだけ球が横に動く。ピンに届いたあとは操作できない
      if (b && b.alive && !b.gutter && b.z < P.HEAD_Z - 0.4) b.x = clamp(b.x + ((e.clientX - steer.x) / v.W) * P.LANE_W * 0.85, -maxX, maxX);
      steer.x = e.clientX;
      return;
    }
    if (!drag || state !== 'aim') return;
    const now = performance.now();
    if (!drag.flick) ballX = clamp(drag.bx + ((e.clientX - drag.x0) / v.W) * P.LANE_W * 1.15, -maxX, maxX);
    drag.hist.push({ x: e.clientX, y: e.clientY, t: now, bx: ballX });
    while (drag.hist.length > 2 && now - drag.hist[0].t > 140) drag.hist.shift();
    const a = drag.hist[0];
    const up = a.y - e.clientY, side = Math.abs(e.clientX - a.x);
    if (!drag.flick && up > 22 && up > side * 1.2) { drag.flick = true; ballX = a.bx; }
  });
  const release = (e) => {
    steer = null;
    if (!drag) return;
    const d = drag;
    drag = null;
    if (state !== 'aim' || !d.flick || d.hist.length < 2) return;
    const a = d.hist[0], b = { x: e.clientX, y: e.clientY, t: performance.now() };
    const dt = Math.max(0.016, (b.t - a.t) / 1000);
    const vy = (a.y - b.y) / dt, vx = (b.x - a.x) / dt;
    if (vy < v.H * 0.35) return; // ゆっくり動かしただけ
    const speed = clamp(4.5 + (vy / v.H) * 2.4, 5, 12.5);
    const ang = clamp(Math.atan2(vx, vy) * 0.45, -0.09, 0.09);
    launch(speed, ang);
  };
  off.on(cv, 'pointerup', release);
  off.on(cv, 'pointercancel', () => { drag = null; steer = null; });

  function launch(speed, ang) {
    throwBall(sim, ballX, speed, ang);
    sim.ball.z = -1;
    state = 'roll'; st = 0;
    hint.innerHTML = '<span>左右にドラッグで球を動かせる！</span>';
    sfx.whoosh(0.2);
  }
  // 自動テスト・デバッグ用
  window.__bowl = { get ballX() { return sim.ball ? sim.ball.x : null; }, launch: (x, s, a) => { if (state === 'aim') { ballX = x; launch(s, a); } }, get state() { return state; }, get total() { return total(); } };
  off(() => { delete window.__bowl; });

  function afterThrow() {
    const d = downCount(sim);
    const tot = total();
    if (throwNo === 1) firstDown = d;
    if (throwNo === 1 && d === 100) {
      say('ストライク！！<small>1投で100本すべて</small>', true); sfx.good(); sfx.cheer(2.6, 0.25);
    } else if (throwNo === 2 && tot === 100) {
      say('スペア！<small>2投で100本</small>', true); sfx.good(); sfx.cheer(2, 0.2);
    } else if (d === 0) {
      say(sim.ball && sim.ball.gutter ? 'ガター…' : '0本…'); sfx.bad();
    } else {
      say(`${d}本！${throwNo === 1 ? `<small>のこり ${100 - d} 本</small>` : `<small>合計 ${tot} 本</small>`}`, d >= 80);
      if (d >= 60) sfx.cheer(1.6, 0.14);
    }
    state = 'count'; st = 0;
  }
  function finishGame() {
    const tot = total();
    const sub = firstDown === 100 ? 'ストライク！1投で100本' : `1投目 ${firstDown}本 ＋ 2投目 ${tot - firstDown}本${tot === 100 ? '（スペア！）' : ''}`;
    state = 'done';
    say(null);
    ctx.finish({ score: tot, text: `${tot}本`, sub });
  }

  // ---- 毎フレーム ----
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const axis = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), mirror = new THREE.Matrix4().makeScale(1, -1, 1);
  function drawPins() {
    const pins = sim.pins;
    pinMesh.count = pinMirror.count = pins.length;
    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      let s = 1;
      if (p.st === 0) { pos.set(p.x, 0, -p.z); q.identity(); }
      else {
        const pit = p.st === 2;
        const k = pit ? 1 : clamp((sim.t - p.fallT) / 0.26, 0, 1);
        const th = k * k * Math.PI * 0.5;
        const dx = Math.sin(p.dir), dz = -Math.cos(p.dir);
        axis.set(dz, 0, -dx).normalize();
        q.setFromAxisAngle(axis, th);
        qy.setFromAxisAngle(up, p.yaw);
        q.premultiply(qy);
        const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
        const ax = dx * cy + dz * sy, az = -dx * sy + dz * cy;
        const sn = Math.sin(th);
        pos.set(p.x - ax * 0.17 * sn, 0.062 * sn, -p.z - az * 0.17 * sn);
        if (pit) { const ft = sim.t - p.fallT; pos.y -= 4.9 * ft * ft; if (ft > 0.5) s = 0; }
        s *= 1 - sweepK;
      }
      scl.setScalar(Math.max(s, 0.0001));
      m4.compose(pos, q, scl); pinMesh.setMatrixAt(i, m4);
      m4.premultiply(mirror); pinMirror.setMatrixAt(i, m4);
    }
    pinMesh.instanceMatrix.needsUpdate = true;
    pinMirror.instanceMatrix.needsUpdate = true;
  }

  function tick(dt) {
    st += dt;
    const b = sim.ball;
    if (state === 'roll') {
      const steps = Math.max(1, Math.round(dt * 240));
      for (let i = 0; i < steps; i++) step(sim, dt / steps);
      if (b.alive && !b.gutter && sim.t - lastRoll > 0.11) { lastRoll = sim.t; noise({ d: 0.16, v: 0.07, f: 170, q: 0.6 }); }
      if (sim.hits > lastHits) {
        const n = sim.hits - lastHits; lastHits = sim.hits;
        const vol = clamp(0.12 + n * 0.06, 0.12, 0.5);
        noise({ d: 0.12, v: vol, f: 2400, q: 0.8, type: 'bandpass' });
        tone({ f: 620 + Math.random() * 500, f2: 260, d: 0.07, type: 'square', v: vol * 0.25 });
        showTop();
        if (navigator.vibrate && n > 3) navigator.vibrate(20);
      }
      if (b.z > P.HEAD_Z - 1.5 || !b.alive) { if (!deckCam) hint.innerHTML = ''; deckCam = true; }
      if (!b.alive) deadT += dt;
      if (settled(sim) || deadT > 5) { for (const p of sim.pins) { p.vx = 0; p.vz = 0; } showTop(); afterThrow(); }
    } else if (state === 'count') {
      if (st > 2.0) {
        if (throwNo === 2 || firstDown === 100) finishGame();
        else { state = 'sweep'; st = 0; say(null); }
      }
    } else if (state === 'sweep') {
      sweepK = clamp(st / 0.5, 0, 1);
      if (st > 0.7) { sim = createSim(standingIds(sim)); throwNo = 2; toAim(); }
    }

    // ボール
    if (state === 'aim' || state === 'sweep') { ball.position.set(ballX, P.BALL_R, 1); }
    else if (b) {
      ball.position.set(b.x, P.BALL_R - (b.gutter ? 0.07 : 0), -b.z);
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 0.01 && b.alive) { axis.set(-b.vz, 0, -b.vx).normalize(); q.setFromAxisAngle(axis, (sp * dt) / P.BALL_R); ball.quaternion.premultiply(q); }
      ball.visible = b.z < P.END_Z + 0.2;
    }
    ballMirror.visible = blob.visible = ball.visible;
    ballMirror.position.set(ball.position.x, -ball.position.y, ball.position.z);
    ballMirror.quaternion.copy(ball.quaternion);
    blob.position.set(ball.position.x, 0.004, ball.position.z);
    drawPins();

    // カメラ
    if (state === 'aim' || state === 'sweep') {
      wantPos.set(ballX * 0.55, 1.6, 4.3); wantLook.set(ballX * 0.25, 0, -6);
    } else if (!deckCam) {
      const z = Math.min(b.z - 2.9, P.HEAD_Z - 6);
      wantPos.set(b.x * 0.5, 1.5 + clamp(b.z / P.HEAD_Z, 0, 1) * 1.2, -z); wantLook.set(b.x * 0.4, 0.2, -(b.z + 7));
    } else {
      wantPos.set(0, 6.3, -(P.HEAD_Z - 3.7)); wantLook.set(0, 0, -(P.HEAD_Z + 2.3));
    }
    const k = 1 - Math.exp(-dt * (state === 'aim' ? 7 : 3.2));
    camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
    camera.position.copy(camPos); camera.lookAt(camLook);
    renderer.render(scene, camera);
  }

  toAim();
  off(loop(tick));
  return () => off.run();
}

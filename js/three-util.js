// 3D ゲーム共通: レンダラーの用意と後片付け
import * as THREE from '../vendor/three.module.min.js';

export { THREE };

export function makeView(stage, fov = 55) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  stage.insertBefore(renderer.domElement, stage.firstChild);
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 900);
  const scene = new THREE.Scene();
  const v = { renderer, camera, scene, W: 1, H: 1 };
  const fit = () => {
    v.W = stage.clientWidth || 1;
    v.H = stage.clientHeight || 1;
    renderer.setSize(v.W, v.H, false);
    camera.aspect = v.W / v.H;
    camera.updateProjectionMatrix();
  };
  fit();
  window.addEventListener('resize', fit);
  v.dispose = () => {
    window.removeEventListener('resize', fit);
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      ms.forEach((m) => { for (const k in m) { const t = m[k]; if (t && t.isTexture) t.dispose(); } m.dispose(); });
    });
    if (scene.environment) scene.environment.dispose();
    if (scene.background && scene.background.isTexture) scene.background.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };
  return v;
}

// 光沢の映り込み用の、簡単な環境マップ
export function simpleEnv(renderer, lights, bg = 0x07050d) {
  const s = new THREE.Scene();
  s.background = new THREE.Color(bg);
  for (const [w, h, x, y, z, col, power] of lights) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.04).texture;
  pm.dispose();
  s.traverse((o) => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } });
  return tex;
}

export function canvasTexture(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 効果音はすべて WebAudio で合成（音声ファイルなし）
let ac = null;
let master = null;

export function unlock() {
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain();
      master.gain.value = 0.9;
      master.connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume();
  } catch (e) { /* 音なしで続行 */ }
  return ac;
}

// 単音。f→f2 へ周波数をスライドできる
export function tone({ f = 440, f2 = null, d = 0.15, type = 'sine', v = 0.2, t = 0, a = 0.005 } = {}) {
  if (!ac) return;
  const t0 = ac.currentTime + t;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t0 + d);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + d + 0.02);
}

let noiseBuf = null;
function getNoise() {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// ノイズ。f→f2 へフィルタをスライドできる
export function noise({ d = 0.3, v = 0.3, f = 1200, f2 = null, q = 0.8, type = 'lowpass', t = 0, a = 0.004 } = {}) {
  if (!ac) return;
  const t0 = ac.currentTime + t;
  const s = ac.createBufferSource();
  s.buffer = getNoise();
  s.loop = true;
  const fl = ac.createBiquadFilter();
  fl.type = type;
  fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t0);
  if (f2) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + d);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  s.connect(fl).connect(g).connect(master);
  s.start(t0, Math.random());
  s.stop(t0 + d + 0.05);
}

export const sfx = {
  tap() { tone({ f: 660, f2: 880, d: 0.07, type: 'triangle', v: 0.15 }); },
  start() { [523, 659, 784].forEach((f, i) => tone({ f, d: 0.12, type: 'square', v: 0.09, t: i * 0.08 })); },
  count() { tone({ f: 880, d: 0.06, type: 'square', v: 0.06 }); },
  good() { [659, 784, 1047, 1319].forEach((f, i) => tone({ f, d: 0.16, type: 'triangle', v: 0.16, t: i * 0.07 })); },
  bad() { tone({ f: 220, f2: 90, d: 0.5, type: 'sawtooth', v: 0.13 }); },
  fanfare() {
    const seq = [[523, 0], [523, 0.14], [523, 0.28], [698, 0.42], [659, 0.74], [698, 0.88], [784, 1.02], [1047, 1.2]];
    seq.forEach(([f, t]) => {
      tone({ f, d: 0.22, type: 'square', v: 0.08, t });
      tone({ f: f / 2, d: 0.22, type: 'triangle', v: 0.1, t });
    });
  },
  cheer(d = 2.2, v = 0.22) {
    noise({ d, v, f: 900, f2: 2400, q: 0.5, type: 'bandpass', a: 0.25 });
    noise({ d: d * 0.9, v: v * 0.6, f: 2600, q: 0.4, type: 'bandpass', a: 0.4 });
  },
  whoosh(v = 0.25) { noise({ d: 0.22, v, f: 500, f2: 3500, q: 1.2, type: 'bandpass' }); },
  thud(v = 0.4) { tone({ f: 140, f2: 40, d: 0.25, type: 'sine', v }); noise({ d: 0.12, v: v * 0.6, f: 400 }); },
  crack(v = 0.5) {
    noise({ d: 0.09, v, f: 3800, q: 0.7, type: 'bandpass' });
    tone({ f: 1500, f2: 500, d: 0.06, type: 'square', v: v * 0.35 });
    tone({ f: 190, f2: 70, d: 0.14, type: 'sine', v: v * 0.6 });
  },
};

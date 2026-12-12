// バラエティ対決: タイトル → 順番にプレイ → 順位発表
import { unlock, sfx } from './audio.js';

const GAMES = [
  {
    id: 'baseball', name: 'ホームラン競争', icon: '⚾', c1: '#1faa59', c2: '#0b5d3b',
    desc: '1打席勝負。飛距離を競え', unit: 'm',
    how: ['画面に指を置いたまま動かして、黄色いミートカーソルをボールの来る位置に合わせる', 'ボールがベースに来た瞬間に指をはなすとスイング', '球種はストレート・スライダー・シュート。3ストライクで三振＝記録なし', 'カーソルの中心とタイミングが合うほど飛ぶ。飛距離がスコア'],
    load: () => import('./games/baseball.js'),
  },
  {
    id: 'bowling', name: '100ピンボウリング', icon: '🎳', c1: '#ff7a18', c2: '#af002d',
    desc: '100本のピンを2投で何本倒せるか', unit: '本',
    how: ['左右にドラッグでボールの位置を決める', '上にフリックで投げる（フリックの向きと速さがそのまま反映）', '投げたあとも、ピンに届くまでは左右ドラッグで球を動かせる', '2投まで。1投目で全部倒したらストライクで終了', '倒した本数がスコア'],
    load: () => import('./games/bowling.js'),
  },
  {
    id: 'kawara', name: '瓦割り', icon: '🥋', c1: '#5b6cff', c2: '#2a2f8f',
    desc: 'タイミング目押しで瓦100枚', unit: '枚',
    how: ['左右に動くゲージを、真ん中の白線でタップして止める', 'ど真ん中なら100枚すべて割れる', '0.01秒のずれでも数枚変わる。黄色の中でも差がつく', '割った枚数がスコア'],
    load: () => import('./games/kawara.js'),
  },
  {
    id: 'neko', name: 'ネコナデ', icon: '🐈', c1: '#ff8fab', c2: '#c9184a',
    desc: '指定された長さぴったりにナデろ', unit: '点',
    how: ['お題の長さ（○cm）だけ、基準線から上へスワイプ', '指をはなすと確認が出る。確定前なら調整できる', 'お題に近いほど高得点（100点満点）', 'お題は1人ずつ変わる'],
    load: () => import('./games/neko.js'),
  },
  {
    id: 'oshaku', name: '上司にお酌', icon: '🍶', c1: '#22b8cf', c2: '#0b7285',
    desc: 'スマホをぴったり○度かたむけろ', unit: '点',
    how: ['スマホがとっくり。スタートを押した姿勢が0度', 'お題の角度までかたむけたら、画面をタップして確定', 'ずれるとお酒がこぼれて上司がブチギレる', 'お題に近いほど高得点（100点満点）', '画面の自動回転はオフにしておくと遊びやすい'],
    load: () => import('./games/oshaku.js'),
  },
];
const COLORS = ['#ff5a5f', '#3fa9f5', '#ffd23f', '#3ddc97', '#c77dff', '#ff9f1c', '#ff70a6', '#8ac926'];
const LS = 'variety.players';
const MAXP = 8;

const app = document.getElementById('app');
const stage = document.getElementById('stage');
let players = loadPlayers();
let S = null; // 進行中のゲーム {game, i, results, mod}
let disposeGame = null;

function loadPlayers() {
  try {
    const p = JSON.parse(localStorage.getItem(LS));
    if (Array.isArray(p) && p.length >= 1 && p.length <= MAXP) return p.map((x) => String(x).slice(0, 8));
  } catch (e) { /* 既定値を使う */ }
  return ['', '', ''];
}
function savePlayers() { try { localStorage.setItem(LS, JSON.stringify(players)); } catch (e) { /* 保存できなくても続行 */ } }
const pname = (i) => (players[i] || '').trim() || `プレイヤー${i + 1}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function show(html) { app.innerHTML = html; window.scrollTo(0, 0); }

// ---------- タイトル ----------
function title() {
  S = null;
  show(`
    <div class="logo"><small>みんなで</small><h1>バラエティ<span>対決</span></h1></div>
    <div class="sec"><h2>プレイヤー</h2>
      <div class="card">
        <div class="count">
          <button data-a="dec" aria-label="減らす">−</button><b id="cnt"></b><button data-a="inc" aria-label="増やす">＋</button>
        </div>
        <div class="names" id="names"></div>
      </div>
    </div>
    <div class="sec"><h2>ゲームを選ぶ</h2>
      <div class="games">
        ${GAMES.map((g) => `<button class="game" data-g="${g.id}" style="--c1:${g.c1};--c2:${g.c2}">
          <span class="ico">${g.icon}</span><span><b>${g.name}</b><small>${g.desc}</small></span></button>`).join('')}
      </div>
    </div>`);
  drawNames();
}
function drawNames() {
  document.getElementById('cnt').textContent = `${players.length}人`;
  app.querySelector('[data-a=dec]').disabled = players.length <= 1;
  app.querySelector('[data-a=inc]').disabled = players.length >= MAXP;
  document.getElementById('names').innerHTML = players.map((n, i) => `
    <label><i style="background:${COLORS[i]}">${i + 1}</i>
    <input data-i="${i}" maxlength="8" placeholder="プレイヤー${i + 1}" value="${esc(n)}" autocomplete="off" enterkeyhint="done"></label>`).join('');
}

// ---------- 順番の受け渡し ----------
function handoff() {
  const g = S.game;
  const i = S.i;
  show(`<div class="center">
    <div class="turnno">${g.icon} ${g.name}　${i + 1} / ${players.length}人目</div>
    <div class="who" style="color:${COLORS[i]}">${esc(pname(i))}<small>の番！</small></div>
    <div class="card rules"><h3>あそびかた</h3><ul>${g.how.map((x) => `<li>${x}</li>`).join('')}</ul></div>
    <button class="big" data-a="go">スタート！</button>
    <button class="ghost" data-a="home">ゲーム選択にもどる</button>
  </div>`);
}

async function play() {
  unlock();
  sfx.start();
  const g = S.game;
  stage.hidden = false;
  stage.innerHTML = '<button class="quit" aria-label="やめる">✕</button>';
  let mod;
  try {
    mod = await g.load();
  } catch (e) {
    stage.hidden = true;
    alert('ゲームの読み込みに失敗しました。通信状況を確認して、もう一度お試しください。');
    return;
  }
  if (!S || stage.hidden) return;
  const i = S.i;
  disposeGame = mod.start(stage, {
    player: { name: pname(i), color: COLORS[i], index: i },
    total: players.length,
    finish: (r) => finish(r),
  });
}

function closeStage() {
  if (disposeGame) { try { disposeGame(); } catch (e) { console.error(e); } }
  disposeGame = null;
  stage.innerHTML = '';
  stage.hidden = true;
}

// 1人分の結果を表示して次へ
function finish(r) {
  if (!S || S.done) return;
  S.done = true;
  const i = S.i;
  const last = i + 1 >= players.length;
  const el = document.createElement('div');
  el.className = 'fin';
  el.innerHTML = `<div><div class="n" style="color:${COLORS[i]}">${esc(pname(i))} の記録</div>
    <div class="s">${esc(r.text)}</div><div class="c">${esc(r.sub || '')}</div>
    <button class="big">${last ? (players.length > 1 ? '結果発表へ' : 'おわる') : '次の人へ'}</button></div>`;
  stage.appendChild(el);
  el.querySelector('button').addEventListener('click', () => {
    sfx.tap();
    S.results.push({ i, score: r.score, text: r.text, sub: r.sub || '' });
    S.done = false;
    closeStage();
    if (last) ranking(); else { S.i++; handoff(); }
  }, { once: true });
}

// ---------- 順位発表 ----------
function ranking() {
  const g = S.game;
  const rs = [...S.results].sort((a, b) => b.score - a.score || a.i - b.i);
  let rank = 0;
  rs.forEach((r, k) => { if (k === 0 || r.score !== rs[k - 1].score) rank = k + 1; r.rank = rank; });
  const worst = rs[rs.length - 1].rank;
  const medal = ['🥇', '🥈', '🥉'];
  show(`<div class="center" style="justify-content:flex-start;padding-top:10px">
    <div><div class="rank-game">${g.icon} ${g.name}</div><h1 class="rank-title">結果発表</h1></div>
    <div class="rank">${rs.map((r, k) => {
      const first = r.rank === 1;
      const last = rs.length > 1 && r.rank === worst && worst !== 1;
      return `<div class="row ${first ? 'first' : ''} ${last ? 'last' : ''}" style="animation-delay:${(rs.length - 1 - k) * 0.25}s">
        <div class="no">${medal[r.rank - 1] || r.rank}</div>
        <div class="nm"><span style="color:${first ? '#fff' : COLORS[r.i]}">${esc(pname(r.i))}</span>${last ? '<span class="tag">ベベ</span>' : ''}<small>${esc(r.sub)}</small></div>
        <div class="sc">${esc(r.text)}</div></div>`;
    }).join('')}</div>
    <button class="big" data-a="again">もう一度あそぶ</button>
    <button class="ghost" data-a="home">ゲーム選択にもどる</button>
  </div>`);
  sfx.fanfare();
  setTimeout(() => sfx.cheer(2.4, 0.16), 900);
}

function begin(game) { S = { game, i: 0, results: [], done: false }; handoff(); }

// ---------- 操作 ----------
app.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  unlock();
  const a = b.dataset.a;
  if (b.dataset.g) { sfx.tap(); begin(GAMES.find((g) => g.id === b.dataset.g)); return; }
  if (a === 'inc' && players.length < MAXP) { players.push(''); savePlayers(); drawNames(); sfx.tap(); }
  if (a === 'dec' && players.length > 1) { players.pop(); savePlayers(); drawNames(); sfx.tap(); }
  if (a === 'go') play();
  if (a === 'home') { sfx.tap(); title(); }
  if (a === 'again') { sfx.tap(); begin(S.game); }
});
app.addEventListener('input', (e) => {
  const i = e.target.dataset && e.target.dataset.i;
  if (i == null) return;
  players[+i] = e.target.value.slice(0, 8);
  savePlayers();
});
stage.addEventListener('click', (e) => {
  if (!e.target.closest('.quit')) return;
  if (confirm('このゲームをやめて、ゲーム選択にもどりますか？')) { closeStage(); title(); }
});
// ゲーム中の誤操作（長押しメニュー・ダブルタップ拡大）を抑える
stage.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

title();

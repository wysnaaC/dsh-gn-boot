const qs = new URLSearchParams(location.search);
const FREEZE = qs.has('freeze');
const DEMO = qs.has('demo');
const NOKEY = qs.has('nokey');
const TOK = qs.get('tok');
if (TOK) document.title = 'GN-0000 ' + TOK;

const $ = (id) => document.getElementById(id);
const dbg = $('dbg');
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);

// ---------- ring ----------
const NS = 'http://www.w3.org/2000/svg';
const ring = $('ring');
const mk = (tag, attrs) => {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  ring.appendChild(el);
  return el;
};
const PALETTE = [[0, 194, 240], [47, 107, 255], [224, 64, 140], [255, 138, 30], [232, 48, 42]];
const gradColor = (t) => {
  const p = clamp01(t) * (PALETTE.length - 1);
  const i = Math.min(PALETTE.length - 2, Math.floor(p));
  const f = p - i;
  const a = PALETTE[i], b = PALETTE[i + 1];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
};

const SEG = 48;
const segs = [];
const ticks = [];
const decor = [];

(function buildRing() {
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const long = i % 5 === 0;
    const r0 = 88, r1 = long ? 92.5 : 90.4;
    ticks.push(mk('line', {
      x1: (Math.cos(a) * r0).toFixed(2), y1: (Math.sin(a) * r0).toFixed(2),
      x2: (Math.cos(a) * r1).toFixed(2), y2: (Math.sin(a) * r1).toFixed(2),
      stroke: '#101418', 'stroke-width': long ? 0.7 : 0.4, opacity: 0
    }));
  }
  mk('circle', { r: 84, stroke: '#101418', 'stroke-width': 0.35, opacity: 0.55 });
  mk('circle', { r: 66, stroke: '#101418', 'stroke-width': 0.25, opacity: 0.35 });
  const span = 360 / SEG;
  for (let i = 0; i < SEG; i++) {
    const a0 = (-90 + i * span + 0.35) * (Math.PI / 180);
    const a1 = (-90 + (i + 1) * span - 0.35) * (Math.PI / 180);
    const R = 76;
    const d = `M ${(Math.cos(a0) * R).toFixed(2)} ${(Math.sin(a0) * R).toFixed(2)} A ${R} ${R} 0 0 1 ${(Math.cos(a1) * R).toFixed(2)} ${(Math.sin(a1) * R).toFixed(2)}`;
    segs.push(mk('path', {
      d, stroke: gradColor(i / (SEG - 1)), 'stroke-width': 6.5,
      'stroke-linecap': 'butt', opacity: 0.14
    }));
  }
  const arcs = [[70, 8, 96], [70, 200, 70], [58, 40, 150], [58, 250, 40]];
  for (const [r, at, len] of arcs) {
    const a0 = (at * Math.PI) / 180, a1 = ((at + len) * Math.PI) / 180;
    decor.push(mk('path', {
      d: `M ${(Math.cos(a0) * r).toFixed(2)} ${(Math.sin(a0) * r).toFixed(2)} A ${r} ${r} 0 0 1 ${(Math.cos(a1) * r).toFixed(2)} ${(Math.sin(a1) * r).toFixed(2)}`,
      stroke: '#101418', 'stroke-width': 0.5, opacity: 0.5
    }));
  }
})();

// ---------- state ----------
const state = {
  t: 0, stage: 0, st: 0,
  sig: { proc: false, win: false, vis: false, ready: false },
  marks: {}, since: 0, sinceAt: 0, sync: 0, charge: 0,
  tele: { pid: 0, procs: 0, cpu: 0, mem: 0, handles: 0, threads: 0 },
  rect: null, ta: 0, taT: -9, mx: 0, my: 0, tmx: 0, tmy: 0, sent: {}, demo: false
};

const STAGE_NAME = ['S0 STANDBY', 'S1 IGNITION', 'S2 SYNC', 'S3 ONLINE', 'S4 HANDOFF'];
const STATUS = ['STANDBY', 'GN DRIVE 01 · IGNITION', 'TWIN DRIVE · SYNCHRONIZING', 'GN-0000 · ONLINE', 'HANDOFF'];

function setStage(n) {
  if (n === 4 && !state.rect) {
    applySignals({ rect: { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }, dpr: 1 });
  }
  state.stage = n; state.st = 0;
  post('stage', { stage: n, t: Number(state.t.toFixed(3)) });
}

function applySignals(m) {
  const s = state.sig;
  for (const k of ['proc', 'win', 'vis', 'ready']) {
    if (m[k] && !s[k]) {
      s[k] = true;
      if (state.marks[k] === undefined) state.marks[k] = m.since || 0;
    }
  }
  if (m.since !== undefined) { state.since = m.since; state.sinceAt = performance.now(); }
  if (m.rect) {
    const dpr = window.devicePixelRatio || 1;
    if (m.origin) {
      state.rect = {
        x: (m.rect.x - m.origin.x) / dpr, y: (m.rect.y - m.origin.y) / dpr,
        w: m.rect.w / dpr, h: m.rect.h / dpr
      };
    } else {
      const scale = m.sw ? window.innerWidth / m.sw : 1 / (m.dpr || dpr);
      state.rect = { x: m.rect.x * scale, y: m.rect.y * scale, w: m.rect.w * scale, h: m.rect.h * scale };
    }
    const f = $('flash');
    f.style.left = state.rect.x + 'px'; f.style.top = state.rect.y + 'px';
    f.style.width = state.rect.w + 'px'; f.style.height = state.rect.h + 'px';
  }
}

function applyTele(m) {
  state.tele = m;
  if (m.since !== undefined) { state.since = m.since; state.sinceAt = performance.now(); }
}

const fmt = {
  ms: (v) => (v === undefined ? '--' : v >= 1000 ? (v / 1000).toFixed(2) + ' s' : Math.round(v) + ' ms'),
  mb: (b) => (b ? (b / 1048576).toFixed(0) + ' MB' : '--')
};

function render() {
  const s = state, st = s.st, stage = s.stage;
  const since = s.since + (performance.now() - s.sinceAt);
  const sec = since / 1000;

  // 机体扫描显影
  const reveal = stage >= 1 ? (stage > 1 ? 1 : ease(st / 0.95)) : 0;
  const root = document.documentElement.style;
  root.setProperty('--reveal', (reveal * 100).toFixed(1) + '%');
  root.setProperty('--scan-o', stage === 1 && reveal < 1 ? 1 : 0);
  root.setProperty('--sh-o', stage >= 2 ? 1 : 0);
  const done = stage === 4;
  const showDone = done && st >= 0.12;
  root.setProperty('--bar-o', stage >= 1 && !showDone ? 1 : 0);
  $('num').style.opacity = showDone ? 0 : 1;

  // 充能：4 个里程碑各 1/4
  const target = (s.sig.proc ? 0.25 : 0) + (s.sig.win ? 0.25 : 0) + (s.sig.vis ? 0.25 : 0) + (s.sig.ready ? 0.25 : 0);
  s.charge += (target - s.charge) * 0.16;
  const lit = s.charge * SEG;
  for (let i = 0; i < SEG; i++) {
    const on = clamp01(lit - i);
    segs[i].setAttribute('opacity', (0.14 + 0.86 * on).toFixed(3));
  }
  const tickIn = stage >= 0 ? ease(s.t / 0.4) : 0;
  ticks.forEach((el, i) => {
    const a = (i / 120) * Math.PI * 2;
    const appear = clamp01(tickIn * 1.6 - (a / (Math.PI * 2)) * 0.6);
    el.setAttribute('opacity', (appear * (i % 5 === 0 ? 0.9 : 0.5)).toFixed(3));
  });
  decor.forEach((el, i) => {
    el.setAttribute('transform', `rotate(${((s.t * (i % 2 ? -22 : 30)) % 360).toFixed(2)})`);
  });
  ring.style.transform = `translate(-50%, -50%) rotate(${(s.mx * 2.2).toFixed(2)}deg)`;

  // 计时数字与状态条
  $('num').firstChild.nodeValue = sec.toFixed(2);
  const bar = $('bar');
  bar.textContent = stage === 2
    ? `TWIN DRIVE · SYNCHRONIZING  Δφ ${String(Math.round(180 * (1 - s.sync))).padStart(3, '0')}°`
    : STATUS[Math.max(0, stage)];

  // 肩部圆：真实里程碑耗时
  $('sh1').textContent = s.marks.proc === undefined ? '--' : fmt.ms(s.marks.proc);
  $('sh2').textContent = s.marks.win === undefined ? '--' : fmt.ms(s.marks.win);

  // 两侧遥测
  const T = s.tele;
  const set = (id, v) => { const b = $(id).querySelector('b'); if (b.textContent !== v) b.textContent = v; };
  set('b0', T.pid ? 'PID ' + T.pid : '--');
  set('b1', T.pid ? T.cpu.toFixed(1) + ' %' : '--');
  set('b2', fmt.mb(T.mem));
  set('b3', T.pid ? String(T.threads) : '--');
  set('b4', T.pid ? String(T.handles) : '--');
  set('b5', T.procs ? String(T.procs) : '--');
  set('b6', s.rect ? `${Math.round(s.rect.w)}×${Math.round(s.rect.h)}` : '--');
  set('b7', s.rect ? `${Math.round(s.rect.x)},${Math.round(s.rect.y)}` : '--');
  set('b8', STAGE_NAME[Math.max(0, stage)]);
  set('b9', `Δφ ${String(Math.round(180 * (1 - s.sync))).padStart(3, '0')}°`);
  set('b10', sec.toFixed(2) + ' s');
  set('b11', s.rect ? 'DSH' : '--');
  $('b0').classList.toggle('on', s.sig.proc);
  $('b6').classList.toggle('on', s.sig.win);

  // 底部里程碑灯
  ['proc', 'win', 'vis', 'ready'].forEach((k, i) => {
    const el = $('l' + i);
    el.style.setProperty('--p', s.sig[k] ? 1 : 0);
    el.classList.toggle('on', !!s.sig[k]);
  });

  $('metaB').textContent = new Date().toTimeString().slice(0, 8);

  // 完成与爆发
  root.setProperty('--cx', showDone ? 1 : 0);
  const burst = done && st >= 0.5;
  root.setProperty('--co', burst ? 0 : 1);
  root.setProperty('--bo', burst ? 1 : 0);
  root.setProperty('--by', burst ? '0vh' : '3vh');
  $('flash').style.opacity = 0;

  // Trans-Am
  const ta = clamp01(1 - (s.t - s.taT) / 1.2);
  if (ta > 0) {
    root.setProperty('--tint', '#ff3b30');
    root.setProperty('--tint-o', (0.5 * ta).toFixed(3));
  } else {
    root.setProperty('--tint-o', 0);
  }

  // 视差
  $('stage').style.transform =
    `translate(calc(-50% + ${(s.mx * 0.7).toFixed(2)}vh), calc(-50% + ${(-s.my * 0.5).toFixed(2)}vh))`;
}

// ---------- bridge ----------
function post(type, extra) {
  const body = JSON.stringify({ type, ...(extra || {}) });
  fetch('/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
}

let hostAlive = false;
function startDemo() {
  if (state.demo) return;
  state.demo = true;
  const w = window.innerWidth, h = window.innerHeight;
  applySignals({ rect: { x: (w - 1280) / 2, y: (h - 800) / 2, w: 1280, h: 800 }, dpr: 1, since: 0 });
  const at = [[300, 'proc'], [1250, 'win'], [2100, 'vis'], [2900, 'ready']];
  for (const [ms, k] of at) setTimeout(() => applySignals({ [k]: true, since: ms }), ms);
  let cpu = 12;
  setInterval(() => {
    cpu = Math.max(1, cpu + (Math.random() - 0.45) * 6);
    applyTele({ pid: 4242, procs: 9, cpu, mem: 362295296, handles: 1673, threads: 96, since: performance.now() });
  }, 200);
}

function connect() {
  let es;
  try { es = new EventSource('/events'); } catch (e) { startDemo(); return; }
  es.onmessage = (ev) => {
    hostAlive = true;
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.type === 'signal') applySignals(m);
    else if (m.type === 'tele') applyTele(m);
    else if (m.type === 'error') { state.stage = -1; $('err').style.display = 'flex'; }
  };
  es.onerror = () => { if (!hostAlive) startDemo(); };
  setTimeout(() => { if (!hostAlive) startDemo(); }, 1500);
}

window.addEventListener('keydown', (e) => {
  if (NOKEY) return;
  if (e.code === 'Space' || e.code === 'Escape') {
    e.preventDefault(); post('skip'); $('veil').style.opacity = 1;
  } else if (e.code === 'KeyT') {
    state.taT = state.t;
    document.body.classList.add('ta', 'shake');
    setTimeout(() => document.body.classList.remove('shake'), 450);
    setTimeout(() => document.body.classList.remove('ta'), 1200);
    post('transam');
  }
});
window.addEventListener('mousemove', (e) => {
  state.tmx = (e.clientX / window.innerWidth) * 2 - 1;
  state.tmy = (e.clientY / window.innerHeight) * 2 - 1;
});
window.addEventListener('error', (e) => { dbg.textContent += `\n${e.message} @${e.filename}:${e.lineno}`; });

// ---------- loop ----------
let last = performance.now();
function frame(now) {
  try {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const s = state;
    s.t += dt; s.st += dt;
    s.mx += (s.tmx - s.mx) * Math.min(1, dt * 5);
    s.my += (s.tmy - s.my) * Math.min(1, dt * 5);
    s.sync += ((s.sig.win ? 1 : 0) - s.sync) * Math.min(1, dt * 4.2);

    if (s.stage === 0 && s.st >= 0.25) setStage(1);
    else if (s.stage === 1 && s.sig.proc && s.st >= 0.7) setStage(2);
    else if (s.stage === 2 && s.sig.win && s.st >= 0.8) setStage(3);
    else if (s.stage === 3 && s.sig.vis && s.st >= 0.7) setStage(4);
    else if (s.stage === 4 && s.st >= 1.0 && !s.sent.ready) {
      s.sent.ready = true;
      document.body.style.willChange = 'transform';
      document.body.style.transition = 'transform .34s cubic-bezier(.4, 0, .2, 1)';
      document.body.style.transformOrigin = '50% 50%';
      document.body.style.transform = 'scale(0.9)';
      post('handoff');
    }
    if (s.stage < 3 && s.t > 6 && s.sig.win) setStage(3);
    if (s.stage >= 0 && s.t > 30 && !s.sig.win && !s.sent.err) {
      s.sent.err = true; s.stage = -1; $('err').style.display = 'flex';
    }
    render();
  } catch (e) {
    dbg.textContent += '\n' + (e && e.message);
  }
  requestAnimationFrame(frame);
}

if (FREEZE) {
  state.stage = Number(qs.get('stage') || 0);
  state.st = Number(qs.get('st') || 0);
  state.t = Number(qs.get('t') || state.st);
  state.sync = Number(qs.get('sync') || 0);
  state.since = Number(qs.get('since') || 0);
  state.sinceAt = performance.now();
  const charge = Number(qs.get('charge') || 0);
  const flags = (qs.get('sig') || '').split(',').filter(Boolean);
  for (const k of flags) { state.sig[k] = true; state.marks[k] = Number(qs.get('m_' + k) || 0); }
  state.charge = charge;
  state.tele = { pid: 23820, procs: 9, cpu: 18.4, mem: 362295296, handles: 1673, threads: 96 };
  const rx = qs.get('rect');
  if (rx) { const [x, y, w, h] = rx.split(',').map(Number); applySignals({ rect: { x, y, w, h }, dpr: 1 }); }
  render();
  window.__ready = true;
} else {
  post('loaded', { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 });
  if (DEMO) startDemo(); else connect();
  requestAnimationFrame(frame);
}

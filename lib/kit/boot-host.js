#!/usr/bin/env node
// GN-0000 · DEEPSEEK HARNESS 启动动画宿主
// 职责：本地静态服务 + SSE 信号桥 + 轮询 DeepSeek Harness 真实启动信号 + Edge kiosk 全屏窗口
// 用法：node boot-host.js [--simulate] [--no-launch] [--style=hud|gn] [--verbose]

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const {
  listWindows, listProcesses, processPath, screenSize, procStats,
  findWindowByTitle, stripChrome, setTopmost, moveWindow, setWindowAlpha, getWindowAlpha,
  setForegroundWindow, dpiScale
} = require('./win32.js');

const ROOT = __dirname;
const ARGS = process.argv.slice(2);
const SIMULATE = ARGS.includes('--simulate');
const HOLD = ARGS.includes('--hold');
const NO_LAUNCH = ARGS.includes('--no-launch');
const STYLE = (ARGS.find((a) => a.startsWith('--style=')) || '--style=hud').split('=')[1];
const PAGE = STYLE === 'gn' ? '/web/index.html' : '/web/hud.html';
const SHELL_EXE = path.join(ROOT, 'anim-shell', 'AnimShell.exe');
const USE_SHELL = !ARGS.includes('--edge') && fs.existsSync(SHELL_EXE);

const APP_EXE = 'deepseek harness.exe';
const APP_CANDIDATES = [
  'D:/Ruanjian/deepseek harness/DeepSeek Harness.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
  path.join(process.env.ProgramFiles || 'C:/Program Files', 'DeepSeek Harness', 'DeepSeek Harness.exe')
];
const T_WIN = 60000;      // 无窗口 -> 报错态（冷启动可能偏慢）
const T_HARD = 90000;     // 强制收场（给足冷启动时间）
const T_PAGE = 12000;     // 页面不报 loaded -> 关掉白窗
const POLL_MS = 50;
const MIN_W = 900;        // 冷启动只认「大窗口」，防登录/闪屏小窗占位
const MIN_H = 600;
const SMALL_GRACE = 8000; // 超过这么久仍只有小窗，则接受任意尺寸
const CFG = path.join(ROOT, 'boot-config.json');
const PIDFILE = path.join(ROOT, 'kiosk.pid');

function readCfg() {
  try { return JSON.parse(fs.readFileSync(CFG, 'utf8')) || {}; } catch (e) { return {}; }
}
function writeCfg(patch) {
  try { fs.writeFileSync(CFG, JSON.stringify({ ...readCfg(), ...patch }, null, 2)); } catch (e) { /* ignore */ }
}

function defaultRect() {
  const w = Math.round(screen.w * 0.5), h = Math.round(screen.h * 0.56);
  return { x: Math.round((screen.w - w) / 2), y: Math.round((screen.h - h) / 2), w, h };
}
function loadRect() {
  const c = readCfg();
  if (c.rect && c.rect.w > 300 && c.rect.h > 200) return c.rect;
  return defaultRect();
}
function saveRect(r) { writeCfg({ rect: r }); }

function resolveApp() {
  const env = process.env.DSH_ANIM_APP;
  if (env && fs.existsSync(env)) return env;
  const c = readCfg();
  if (c.appPath && fs.existsSync(c.appPath)) return c.appPath;
  for (const p of APP_CANDIDATES) if (p && fs.existsSync(p)) return p;
  return null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2'
};

// ---------- log ----------
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const logDir = path.join(ROOT, 'logs');
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, `boot-${stamp}.log`);
const t0 = Date.now();
function log(msg) {
  const line = `[${String(Date.now() - t0).padStart(6)}ms] ${msg}`;
  fs.appendFileSync(logFile, line + '\n');
  if (ARGS.includes('--verbose')) console.log(line);
}

// ---------- edge ----------
function findEdge() {
  const cands = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
  ];
  for (const c of cands) if (fs.existsSync(c)) return c;
  throw new Error('msedge.exe not found');
}

// ---------- server ----------
let sse = null;
const tok = Math.random().toString(36).slice(2, 10);
const screen = screenSize();

function send(obj) {
  if (!sse) return;
  try { sse.write(`data: ${JSON.stringify(obj)}\n\n`); } catch (e) { /* client gone */ }
}

function onPageEvent(m) {
  log(`page -> ${m.type}${m.stage !== undefined ? ' stage=' + m.stage + ' t=' + m.t : ''}${m.msg ? ' ' + m.msg : ''}${m.type === 'sigack' ? ' ' + JSON.stringify({ p: m.proc, w: m.win, v: m.vis, r: m.ready, rect: m.rect }) : ''}`);
  if (m.type === 'loaded') {
    pageInfo = { w: m.w, h: m.h, dpr: m.dpr };
    onPageLoaded();
  } else if (m.type === 'ready' || m.type === 'handoff') {
    handoffFade();
  } else if (m.type === 'skip') {
    finish('skipped');
  }
}

let pageInfo = null;
let appLaunched = false;
let finished = false;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/events') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive'
    });
    res.write(': ok\n\n');
    sse = res;
    log('sse connected');
    res.on('close', () => { if (sse === res) { sse = null; log('sse closed'); } });
    send({ type: 'signal', ...sig, origin: ourRect, sw: screen.w, since: since() });
    return;
  }
  if (url === '/event' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.writeHead(204); res.end();
      try { onPageEvent(JSON.parse(body)); } catch (e) { log('bad page event: ' + body); }
    });
    return;
  }
  const rel = url === '/' ? '/web/index.html' : url;
  const file = path.join(ROOT, path.normalize(rel));
  if (!file.toLowerCase().startsWith(ROOT.toLowerCase()) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

// ---------- signals ----------
const sig = { proc: false, win: false, vis: false, ready: false, rect: null, pid: 0 };
let launchAt = 0;
const since = () => (launchAt ? Date.now() - launchAt : 0);
const exeCache = new Map();
function exeOf(pid) {
  if (!exeCache.has(pid)) exeCache.set(pid, (processPath(pid) || '').split('\\').pop().toLowerCase());
  return exeCache.get(pid);
}

function dshWindows() {
  return listWindows().filter(
    (w) => w.class === 'Chrome_WidgetWin_1' &&
      exeOf(w.pid) === APP_EXE &&
      w.rect.w > 300 && w.rect.h > 200 &&
      !/devtools/i.test(w.title || '')
  );
}

let basePids = new Set();
let baseHwnds = new Set();
let alreadyRunning = false;
let stable = 0;
let lastRectKey = '';
let dshHwnd = 0;
const marks = {};

function mark(name) {
  if (!marks[name]) { marks[name] = Date.now() - t0; log(`signal ${name}`); }
}

function pickWindow(wins) {
  const sorted = wins.slice().sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h);
  const big = sorted.filter((w) => w.rect.w >= MIN_W && w.rect.h >= MIN_H);
  if (big.length) return big[0];
  if (alreadyRunning || since() > SMALL_GRACE) return sorted[0] || null;
  return null;
}

function poll() {
  const procs = listProcesses().filter((p) => p.name.toLowerCase() === APP_EXE);
  const newProc = procs.length > basePids.size || procs.some((p) => !basePids.has(p.pid));
  const wins = dshWindows();
  const fresh = wins.filter((w) => !baseHwnds.has(w.hwnd));
  const pool = baseHwnds.size ? wins : fresh;
  const win = pickWindow(pool);

  const before = JSON.stringify(sig);
  // 信号只增不减：启动器等短命进程退出不应让动画倒退
  sig.proc = sig.proc || procs.length > 0;
  sig.win = sig.win || !!win;
  if (win) {
    const key = `${win.rect.x},${win.rect.y},${win.rect.w},${win.rect.h}`;
    stable = key === lastRectKey ? stable + 1 : 0;
    lastRectKey = key;
    sig.rect = win.rect;
    sig.pid = win.pid;
    dshHwnd = win.hwnd;
    sig.vis = sig.vis || stable >= 2;
    const suffix = /[—\-–]\s*DeepSeek Harness\s*$/i.test(win.title || '');
    sig.ready = sig.ready || stable >= 8 || (stable >= 3 && suffix);
  } else {
    stable = 0;
  }
  if (sig.proc) mark('proc' + (newProc ? ' (new pid)' : ''));
  if (sig.win) mark('win' + (sig.rect ? ` rect=${sig.rect.x},${sig.rect.y},${sig.rect.w}x${sig.rect.h}` : ''));
  if (sig.vis) mark('vis');
  if (sig.ready) mark('ready');
  if (win && ourHwnd && !fading) applyOurRect(win.rect, 'dsh window');
  if (JSON.stringify(sig) !== before) {
    send({ type: 'signal', ...sig, origin: ourRect, sw: screen.w, since: since() });
  }
}

// ---------- telemetry ----------
let lastCpu = null, lastCpuAt = 0, cpuPct = 0;
function telemetry() {
  const procs = listProcesses().filter((p) => p.name.toLowerCase() === APP_EXE);
  if (!procs.length) return;
  const pid = sig.pid || procs[0].pid;
  const s = procStats(pid);
  if (!s) return;
  const now = Date.now();
  if (lastCpu !== null && now > lastCpuAt) {
    cpuPct = ((s.cpu - lastCpu) / 1e7) / ((now - lastCpuAt) / 1000) * 100;
  }
  lastCpu = s.cpu; lastCpuAt = now;
  const p = procs.find((x) => x.pid === pid) || procs[0];
  send({
    type: 'tele', pid, procs: procs.length, since: since(),
    cpu: Math.max(0, Math.min(999, cpuPct)),
    mem: s.mem, handles: s.handles, threads: p.threads
  });
}

// ---------- flow ----------
let child = null;
let appPath = null;
let udd = null;
let timer = null;
let teleTimer = null;

function childEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^DSH_/i.test(k)) delete env[k];
  // 启动器自身以 ELECTRON_RUN_AS_NODE=1 运行（壳复用 DSH 的 Electron），
  // 这个变量绝不能泄漏给真正的 DSH，否则会以 Node 模式启动、永远不出窗口。
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  return env;
}

function launchDSH() {
  if (appLaunched || NO_LAUNCH || SIMULATE) return;
  appLaunched = true;
  launchAt = Date.now();
  basePids = new Set(listProcesses().filter((p) => p.name.toLowerCase() === APP_EXE).map((p) => p.pid));
  baseHwnds = new Set(dshWindows().map((w) => w.hwnd));
  alreadyRunning = basePids.size > 0 || baseHwnds.size > 0;
  appPath = resolveApp();
  if (!appPath) {
    log('DeepSeek Harness.exe not found (set DSH_ANIM_APP or boot-config.appPath)');
    send({ type: 'error', msg: 'DSH executable not found' });
    finish('no-app', 2);
    return;
  }
  // 已有可见窗口：先把动画直接贴到它上面，二次启动只见聚焦动画
  if (alreadyRunning) {
    const cur = pickWindow(dshWindows());
    if (cur && ourHwnd) applyOurRect(cur.rect, 'existing dsh window');
  }
  log(`launch ${appPath} (baseline pids=${basePids.size} windows=${baseHwnds.size} alreadyRunning=${alreadyRunning})`);
  const c = spawn(appPath, [], { cwd: path.dirname(appPath), detached: true, stdio: 'ignore', env: childEnv() });
  c.on('error', (e) => { log('spawn failed: ' + e.message); send({ type: 'error' }); finish('spawn-failed', 2); });
  c.unref();
}

// ---------- anim shell (Electron frameless window) ----------
let shellPort = 0;
let shellHwnd = null;
let shellProc = null;
let topTimer = null;
let lastAppliedKey = '';

function shellReq(p, body, timeout = 2500) {
  return new Promise((resolve, reject) => {
    if (!shellPort) { reject(new Error('no shell port')); return; }
    const data = body ? JSON.stringify(body) : '';
    const req = http.request({
      host: '127.0.0.1',
      port: shellPort,
      path: p,
      method: data ? 'POST' : 'GET',
      headers: data ? { 'content-type': 'application/json' } : {}
    }, (res) => {
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { out += c; });
      res.on('end', () => resolve(out));
    });
    req.setTimeout(timeout, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function spawnShell(url, rect0) {
  return new Promise((resolve) => {
    const env = childEnv();
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.NODE_OPTIONS;
    const args = [
      `--url=${url}`,
      `--rect=${rect0.x},${rect0.y},${rect0.w},${rect0.h}`,
      `--scale=${dpiScale()}`,
      `--title=GN-0000 ${tok}`
    ];
    const c = spawn(SHELL_EXE, args, {
      cwd: path.dirname(SHELL_EXE),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false
    });
    shellProc = c;
    child = c;
    try { fs.writeFileSync(PIDFILE, String(c.pid)); } catch (e) { /* ignore */ }
    log(`shell pid=${c.pid} url=${url}`);
    let buf = '';
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const giveUp = setTimeout(() => {
      log('shell READY timeout');
      try { execFileSync('taskkill', ['/PID', String(c.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) { /* ignore */ }
      done(null);
    }, 8000);
    c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      buf += d;
      for (const line of d.split(/\r?\n/)) if (line.trim()) log('shell: ' + line.trim());
      const m = buf.match(/READY port=(\d+) hwnd=(\d+)/);
      if (m && !shellPort) {
        clearTimeout(giveUp);
        shellPort = Number(m[1]);
        shellHwnd = Number(m[2]);
        log(`shell READY port=${shellPort} hwnd=${shellHwnd}`);
        done({ port: shellPort, hwnd: shellHwnd });
      }
    });
    c.stderr.setEncoding('utf8');
    c.stderr.on('data', (d) => { const s = d.trim(); if (s) log('shell err: ' + s); });
    c.on('error', (e) => { log('shell spawn failed: ' + e.message); clearTimeout(giveUp); done(null); });
    c.on('exit', (code) => {
      log('shell exited code=' + code);
      if (!finished && !fading && Date.now() - t0 > 1500) finish('shell-exit');
    });
  });
}

function onPageLoaded() {
  log(`page loaded ${pageInfo.w}x${pageInfo.h} dpr=${pageInfo.dpr}`);
}

function findOurWindow() {
  return findWindowByTitle(`GN-0000 ${tok}`, 'Chrome_WidgetWin_1', USE_SHELL ? 'animshell.exe' : 'msedge.exe');
}

let ourHwnd = null;
let ourRect = null;
let fading = false;

function applyOurRect(r, why) {
  if (!ourHwnd) return;
  const key = `${r.x},${r.y},${r.w},${r.h}`;
  if (USE_SHELL && shellPort) {
    if (key === lastAppliedKey) return;
    lastAppliedKey = key;
    ourRect = { x: r.x, y: r.y, w: r.w, h: r.h };
    shellReq('/bounds', r)
      .then((out) => log(`shell rect -> ${key} (${why}) ${String(out).slice(0, 200)}`))
      .catch((e) => log('shell rect failed: ' + e.message));
    send({ type: 'signal', ...sig, origin: ourRect, sw: screen.w, since: since() });
    return;
  }
  const cur = listWindows().find((w) => w.hwnd === ourHwnd);
  if (cur && cur.rect.x === r.x && cur.rect.y === r.y && cur.rect.w === r.w && cur.rect.h === r.h) return;
  moveWindow(ourHwnd, r.x, r.y, r.w, r.h);
  ourRect = { x: r.x, y: r.y, w: r.w, h: r.h };
  log(`window rect -> ${r.x},${r.y},${r.w}x${r.h} (${why})`);
}

function fadeWin32() {
  // 只做窗口整体透明度渐变：不 resize，避免每帧重排导致卡顿
  const dur = 340;
  const t0f = Date.now();
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  let ticks = 0;
  const tick = () => {
    const p = Math.min(1, (Date.now() - t0f) / dur);
    ticks++;
    setWindowAlpha(ourHwnd, 255 * (1 - ease(p)));
    if (p < 1) setTimeout(tick, 12);
    else {
      log(`fade done alpha=${getWindowAlpha(ourHwnd)} ticks=${ticks} rect=${ourRect ? ourRect.w + 'x' + ourRect.h : '?'}`);
      finish('faded');
    }
  };
  tick();
}

function handoffFade() {
  if (HOLD) { log('handoff held (--hold)'); return; }
  if (!ourHwnd) { finish('ready'); return; }
  if (fading) return;
  if (dshHwnd) {
    try { setForegroundWindow(dshHwnd); log('foreground -> dsh hwnd=' + dshHwnd); } catch (e) { log('setForegroundWindow failed: ' + e.message); }
  }
  fading = true;
  if (USE_SHELL && shellPort) {
    shellReq('/fade', { ms: 340 })
      .then((out) => {
        log('shell fade ' + String(out).slice(0, 200));
        let ok = false;
        try { ok = !!JSON.parse(out).ok; } catch (e) { ok = false; }
        if (ok) finish('faded');
        else fadeWin32();
      })
      .catch((e) => { log('shell fade failed: ' + e.message); fadeWin32(); });
    return;
  }
  fadeWin32();
}

function killKiosk() {
  if (USE_SHELL && shellProc) {
    log(`kill shell pid=${shellProc.pid}`);
    try {
      execFileSync('taskkill', ['/PID', String(shellProc.pid), '/T', '/F'], { stdio: 'pipe', windowsHide: true });
    } catch (e) {
      const err = (e && e.stderr ? e.stderr.toString().trim() : '') || (e && e.message) || String(e);
      log('taskkill note: ' + err);
      if (ourHwnd) {
        try { setWindowAlpha(ourHwnd, 0); } catch (err2) { /* ignore */ }
        try { setTopmost(ourHwnd, false); } catch (err2) { /* ignore */ }
        log('shell hidden as fallback');
      }
    }
    return;
  }
  const w = findOurWindow();
  const pid = w ? w.pid : child && child.pid;
  if (!pid) return;
  log(`kill window pid=${pid}${w ? ' (by title)' : ' (by child)'}`);
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'pipe', windowsHide: true });
  } catch (e) {
    // 进程可能已经自己退出（此时窗口也已在关闭中），只要不留下可见白窗就行
    const err = (e && e.stderr ? e.stderr.toString().trim() : '') || (e && e.message) || String(e);
    log('taskkill note: ' + err);
    if (ourHwnd) {
      try { setWindowAlpha(ourHwnd, 0); } catch (err2) { /* ignore */ }
      try { setTopmost(ourHwnd, false); } catch (err2) { /* ignore */ }
      log('kiosk hidden as fallback');
    }
  }
}

function finish(reason, code = 0) {
  if (finished) return;
  finished = true;
  clearInterval(timer);
  clearInterval(teleTimer);
  clearInterval(topTimer);
  clearTimeout(hardTimer);
  log(`finish: ${reason} exit=${code} | marks=${JSON.stringify(marks)}`);
  if (sig.rect && !SIMULATE) saveRect(sig.rect);
  killKiosk();
  try { fs.rmSync(PIDFILE, { force: true }); } catch (e) { /* ignore */ }
  setTimeout(() => {
    try { server.close(); } catch (e) { /* ignore */ }
    process.exit(code);
  }, 350);
}

const hardTimer = setTimeout(() => finish('hard-timeout'), T_HARD);
process.on('SIGINT', () => finish('sigint'));
process.on('SIGTERM', () => finish('sigterm'));
process.on('uncaughtException', (e) => { log('uncaught: ' + (e && e.stack ? e.stack : e)); finish('crash', 2); });
process.on('unhandledRejection', (e) => { log('unhandled rejection: ' + e); });

// 上次崩溃可能留下置顶的白窗：先清掉
function killStaleKiosk() {
  try {
    const p = parseInt(fs.readFileSync(PIDFILE, 'utf8'), 10);
    if (p > 0) {
      execFileSync('taskkill', ['/PID', String(p), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      log('killed stale kiosk pid=' + p);
    }
  } catch (e) { /* no stale pid */ }
  try { fs.rmSync(PIDFILE, { force: true }); } catch (e) { /* ignore */ }
}

function startEdge(url) {
  udd = path.join(os.homedir(), 'AppData', 'Local', 'GN0000-DSHBoot', 'profile');
  fs.mkdirSync(udd, { recursive: true });
  // 清掉历史遗留的临时 profile 目录
  try {
    for (const d of fs.readdirSync(os.tmpdir())) {
      if (d.startsWith('dshboot-')) fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true });
    }
  } catch (e) { /* ignore */ }
  let edge;
  try { edge = findEdge(); } catch (e) { log('edge not found: ' + e.message); finish('no-kiosk', 2); return; }
  const rect0 = loadRect();
  const scale = dpiScale();
  child = spawn(edge, [
    `--app=${url}`,
    `--user-data-dir=${udd}`,
    `--window-position=${Math.round(rect0.x / scale)},${Math.round(rect0.y / scale)}`,
    `--window-size=${Math.round(rect0.w / scale)},${Math.round(rect0.h / scale)}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-sync',
    '--disable-features=Translate,MediaRouter,msEdgeWelcomePage,EdgeFre,msSignIn,msEdgeSignIn',
    '--disable-background-networking',
    '--hide-scrollbars', '--disable-pinch', '--overscroll-history-navigation=0',
    '--disable-session-crashed-bubble', '--disable-infobars',
    url
  ], { stdio: 'ignore', windowsHide: false });
  try { fs.writeFileSync(PIDFILE, String(child.pid)); } catch (e) { /* ignore */ }
  child.on('exit', (c) => {
    log('edge exited code=' + c);
    if (!finished && Date.now() - t0 > 1500) finish('edge-exit');
  });
  log(`edge pid=${child.pid} url=${url}`);

  // 窗口一出现就去掉标题栏、贴到目标矩形、置顶
  const setup = setInterval(() => {
    const w = findOurWindow();
    if (!w) return;
    clearInterval(setup);
    ourHwnd = w.hwnd;
    stripChrome(w.hwnd);
    setTopmost(w.hwnd, true);
    moveWindow(w.hwnd, rect0.x, rect0.y, rect0.w, rect0.h);
    ourRect = { ...rect0 };
    const after = listWindows().find((x) => x.hwnd === w.hwnd);
    log(`window ready hwnd=${w.hwnd} target=${rect0.x},${rect0.y},${rect0.w}x${rect0.h} actual=${after ? `${after.rect.x},${after.rect.y},${after.rect.w}x${after.rect.h}` : '?'}`);
    send({ type: 'signal', ...sig, origin: ourRect, sw: screen.w, since: since() });
  }, 40);
  setTimeout(() => clearInterval(setup), 12000);

  setTimeout(() => {
    const extra = listWindows().filter((w) => exeOf(w.pid) === 'msedge.exe' && w.hwnd !== ourHwnd);
    if (extra.length) {
      log('other edge windows: ' + extra.map((w) => `${w.class}|${w.title}|${w.rect.w}x${w.rect.h}`).join(' ; '));
    } else {
      log('no stray edge windows');
    }
  }, 1500);
}

// ---------- start ----------
killStaleKiosk();
server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}${PAGE}?host=1&tok=${tok}${ARGS.includes('--no-skip') ? '&nokey=1' : ''}`;
  log(`server :${port} screen=${screen.w}x${screen.h} mode=${SIMULATE ? 'simulate' : NO_LAUNCH ? 'no-launch' : 'live'}`);
  const rect0 = loadRect();
  if (USE_SHELL) {
    log(`kiosk mode=shell exe=${SHELL_EXE}`);
    spawnShell(url, rect0).then((ready) => {
      if (finished) return;
      if (!ready) { log('shell unavailable -> falling back to edge'); startEdge(url); return; }
      ourHwnd = ready.hwnd;
      ourRect = { ...rect0 };
      log(`shell window ready hwnd=${ourHwnd} target=${rect0.x},${rect0.y},${rect0.w}x${rect0.h} port=${shellPort}`);
      send({ type: 'signal', ...sig, origin: ourRect, sw: screen.w, since: since() });
      clearInterval(topTimer);
      topTimer = setInterval(() => { if (!fading && !finished) shellReq('/top').catch(() => {}); }, 1000);
    });
  } else {
    startEdge(url);
  }

  // 页面没起来也不能挡住应用：关掉 kiosk，应用继续自己启动
  setTimeout(() => {
    if (!pageInfo && !finished) {
      log('page did not report loaded -> closing kiosk');
      finish('no-page');
    }
  }, T_PAGE);

  timer = setInterval(poll, POLL_MS);
  if (SIMULATE) clearInterval(timer);
  teleTimer = setInterval(telemetry, 200);
  if (SIMULATE) clearInterval(teleTimer);
  launchDSH();

  if (SIMULATE) {
    const rect = { ...rect0 };
    launchAt = Date.now();
    const seq = [[350, 'proc'], [1300, 'win'], [2200, 'vis'], [2900, 'ready']];
    for (const [ms, key] of seq) {
      setTimeout(() => {
        sig[key] = true;
        if (key === 'win') { sig.rect = rect; sig.pid = 4242; }
        log(`simulated ${key}`);
        send({ type: 'signal', ...sig, sw: screen.w, since: since() });
      }, ms);
    }
    let fakeCpu = 12;
    setInterval(() => {
      fakeCpu = Math.max(1, fakeCpu + (Math.random() - 0.45) * 6);
      send({
        type: 'tele', pid: 4242, procs: 9, since: since(),
        cpu: fakeCpu, mem: 362295296 + Math.random() * 2e7, handles: 1673, threads: 96
      });
    }, 200);
  }

  setTimeout(() => {
    if (!sig.win && !SIMULATE) {
      log('no DeepSeek Harness window within timeout -> error state');
      send({ type: 'error' });
    }
  }, T_WIN);
});

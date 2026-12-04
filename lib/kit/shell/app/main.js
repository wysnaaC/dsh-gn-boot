// GN-0000 · DeepSeek Harness 启动动画壳（Electron，无边框置顶窗口）
// 由 boot-host.js 启动：AnimShell.exe --url=<page> --rect=x,y,w,h（物理像素） --scale=1.5
const { app, BrowserWindow, screen, Menu } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const KIT = path.resolve(__dirname, '..', '..', '..');
const LOG = path.join(KIT, 'shell.log');
try { fs.writeFileSync(LOG, ''); } catch (e) { /* ignore */ }
function log(m) { try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + m + '\n'); } catch (e) { /* ignore */ } }

const argv = process.argv.filter((a) => typeof a === 'string' && a.startsWith('--'));
function opt(name, def) {
  const hit = argv.find((a) => a.startsWith('--' + name + '='));
  return hit === undefined ? def : hit.slice(name.length + 3);
}
const URL_ARG = opt('url', 'about:blank');
const RECT = (opt('rect', '') || '').split(',').map((n) => parseFloat(n));
const SCALE = parseFloat(opt('scale', '0')) || 0;
const TITLE = opt('title', 'GN-0000');

app.setPath('userData', path.join(KIT, 'shell-data'));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.on('app-command', (e, cmd) => { if (cmd === 'browser-backward') { /* ignore */ } });

let win = null;
let port = 0;

function scaleToDip(r) {
  const s = SCALE || (screen.getPrimaryDisplay() && screen.getPrimaryDisplay().scaleFactor) || 1;
  return {
    x: Math.round(r.x / s),
    y: Math.round(r.y / s),
    width: Math.max(1, Math.round(r.w / s)),
    height: Math.max(1, Math.round(r.h / s))
  };
}

function hwndOf(w) {
  try {
    const buf = w.getNativeWindowHandle();
    return buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : String(buf.readUInt32LE(0));
  } catch (e) { return '0'; }
}

function fadeWindow(ms, reply) {
  if (!win || win.isDestroyed()) { reply({ ok: false, reason: 'no-window' }); return; }
  const dur = Math.max(80, Math.min(3000, ms | 0 || 340));
  const t0 = Date.now();
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const tick = () => {
    if (!win || win.isDestroyed()) return;
    const p = Math.min(1, (Date.now() - t0) / dur);
    try { win.setOpacity(1 - ease(p)); } catch (e) { /* ignore */ }
    if (p < 1) setTimeout(tick, 12);
    else {
      try { win.hide(); } catch (e) { /* ignore */ }
      reply({ ok: true, ms: Date.now() - t0 });
    }
  };
  tick();
}

const server = http.createServer((req, res) => {
  const respond = (obj, code = 200) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let data = {};
    try { data = body ? JSON.parse(body) : {}; } catch (e) { data = {}; }
    const p = req.url.split('?')[0];
    log('ctl ' + req.method + ' ' + p + ' ' + JSON.stringify(data));
    if (!win || win.isDestroyed()) { respond({ ok: false, reason: 'no-window' }, 503); return; }
    if (p === '/ping') {
      respond({ ok: true, title: win.getTitle(), bounds: win.getBounds(), opacity: win.getOpacity(), hwnd: hwndOf(win) });
    } else if (p === '/bounds') {
      const b = scaleToDip({ x: data.x, y: data.y, w: data.w || data.width, h: data.h || data.height });
      try { win.setBounds(b); } catch (e) { log('setBounds failed: ' + e.message); }
      respond({ ok: true, bounds: win.getBounds(), dip: b });
    } else if (p === '/debug') {
      const disp = screen.getPrimaryDisplay();
      const out = {
        ok: true,
        scaleFactor: disp.scaleFactor,
        displaySize: disp.size,
        bounds: win.getBounds(),
        contentBounds: win.getContentBounds(),
        normalBounds: win.getNormalBounds(),
        resizable: win.isResizable(),
        displays: screen.getAllDisplays().map((d) => ({ id: d.id, scale: d.scaleFactor, bounds: d.bounds, workArea: d.workArea }))
      };
      if (data.set) {
        try { win.setBounds(scaleToDip({ x: data.set[0], y: data.set[1], w: data.set[2], h: data.set[3] })); out.after = win.getBounds(); } catch (e) { out.error = e.message; }
      }
      respond(out);
    } else if (p === '/top') {
      try { win.setAlwaysOnTop(true, 'screen-saver'); } catch (e) { /* ignore */ }
      respond({ ok: true });
    } else if (p === '/fade') {
      fadeWindow(data.ms || 340, (r) => { try { respond(r); } catch (e) { /* gone */ } });
    } else if (p === '/quit') {
      respond({ ok: true });
      setTimeout(() => app.quit(), 60);
    } else {
      respond({ ok: false, reason: 'unknown' }, 404);
    }
  });
});

server.listen(0, '127.0.0.1', () => {
  port = server.address().port;
  app.whenReady().then(createWindow).catch((e) => log('createWindow failed: ' + (e && e.stack ? e.stack : e)));
});

function createWindow() {
  Menu.setApplicationMenu(null);
  const fallback = (() => {
    const d = screen.getPrimaryDisplay();
    const w = Math.round((d.workAreaSize.width) * 0.5), h = Math.round(d.workAreaSize.height * 0.56);
    return { x: Math.round((d.workAreaSize.width - w) / 2), y: Math.round((d.workAreaSize.height - h) / 2), w, h };
  })();
  const r = RECT.length === 4 && RECT.every((n) => isFinite(n)) ? { x: RECT[0], y: RECT[1], w: RECT[2], h: RECT[3] } : fallback;
  const b = scaleToDip(r);
  win = new BrowserWindow({
    ...b,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#f4f2ee',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    title: TITLE,
    webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  try { win.setAlwaysOnTop(true, 'screen-saver'); } catch (e) { /* ignore */ }
  win.once('ready-to-show', () => {
    try { win.show(); win.focus(); } catch (e) { log('show failed: ' + e.message); }
    log('shown hwnd=' + hwndOf(win) + ' bounds=' + JSON.stringify(win.getBounds()) + ' port=' + port);
    process.stdout.write('READY port=' + port + ' hwnd=' + hwndOf(win) + '\n');
  });
  win.webContents.on('did-finish-load', () => log('page loaded title=' + win.getTitle()));
  win.webContents.on('did-fail-load', (e, code, desc, url) => log('load failed ' + code + ' ' + desc + ' ' + url));
  win.on('closed', () => { win = null; app.quit(); });
  win.loadURL(URL_ARG).catch((e) => log('loadURL error: ' + e.message));
}

app.on('window-all-closed', () => app.quit());
app.on('uncaughtException', (e) => log('uncaught ' + (e && e.stack ? e.stack : e)));
process.on('uncaughtException', (e) => log('uncaught ' + (e && e.stack ? e.stack : e)));

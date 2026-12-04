import { EventEmitter } from 'node:events';
process.env.APPDATA = 'C:\\Users\\Administrator\\AppData\\Roaming';
process.env.LOCALAPPDATA = 'C:\\Users\\Administrator\\AppData\\Local';
process.env.USERPROFILE = 'C:\\Users\\Administrator';
process.env.HOME = 'C:\\Users\\Administrator';
process.env.WINDIR = 'C:\\Windows';
process.env.ProgramFiles = 'C:\\Program Files';
process.env['ProgramFiles(x86)'] = 'C:\\Program Files (x86)';
process.env.DSH_HOME = 'C:\\Users\\Administrator\\.dsh';
process.env.PATH = 'C:\\Windows\\System32;C:\\Windows;' + (process.env.PATH || '');

const { apply } = await import('file:///D:/dsh-gn-boot/lib/index.js');

let routeHandler = null;
const ctx = {
  effect(fn) { const dispose = fn(); return dispose; },
  webServer: { register(route) { routeHandler = route.handler; return () => {}; } },
  connection: { requestRejection() { return undefined; } },
  get() { return undefined; }
};
apply(ctx);

function call(method, url, body) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method; req.url = url;
    let statusCode = 0; let headers = null; let out = '';
    const res = {
      headersSent: false,
      writeHead(code, h) { statusCode = code; headers = h; this.headersSent = true; },
      end(text) { out += text || ''; resolve({ statusCode, body: out }); },
      destroy(err) { if (err) reject(err); }
    };
    req.destroy = () => {};
    routeHandler(req, res).catch(reject);
    setImmediate(() => {
      if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
    });
  });
}

const step = process.argv[2] || 'all';
function show(label, r) {
  let v = null; try { v = JSON.parse(r.body); } catch {}
  const summary = v && v.value && v.value.status ? { status: r.statusCode, ok: v.ok, value: { installed: v.value.installed, kitDir: v.value.kitDir, appPath: v.value.appPath, kitBytes: v.value.kitBytes, shortcuts: v.value.shortcuts, shell: v.value.shell } } : v;
  console.log(label, JSON.stringify(summary));
  return v;
}

if (step === 'all' || step === 'install') {
  show('status-before', await call('GET', '/gn-boot/status'));
  show('install', await call('POST', '/gn-boot/install', { force: true }));
}
if (step === 'all' || step === 'enable') {
  show('enable', await call('POST', '/gn-boot/enable', { takeover: true, desktop: true }));
}
if (step === 'all' || step === 'disable') {
  show('disable', await call('POST', '/gn-boot/disable', {}));
}

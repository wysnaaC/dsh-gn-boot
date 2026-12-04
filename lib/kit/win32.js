const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');

// 让本进程感知 DPI，保证 GetWindowRect / GetSystemMetrics 返回物理像素
try {
  user32.func('bool __stdcall SetProcessDpiAwarenessContext(void* ctx)')(
    koffi.address(-4) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
  );
} catch (e) { /* 老系统忽略 */ }

const FindWindowExW = user32.func('void* __stdcall FindWindowExW(void* parent, void* after, void* cls, void* name)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(void* hwnd)');
const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(void* hwnd, void* buf, int max)');
const GetClassNameW = user32.func('int __stdcall GetClassNameW(void* hwnd, void* buf, int max)');
const GetWindowThreadProcessId = user32.func('long __stdcall GetWindowThreadProcessId(void* hwnd, void* pid)');
const GetWindowRect = user32.func('bool __stdcall GetWindowRect(void* hwnd, void* rect)');
const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int index)');
const OpenProcess = kernel32.func('void* __stdcall OpenProcess(long access, bool inherit, long pid)');
const QueryFullProcessImageNameW = kernel32.func('bool __stdcall QueryFullProcessImageNameW(void* proc, long flags, void* buf, void* size)');
const CloseHandle = kernel32.func('bool __stdcall CloseHandle(void* handle)');
const CreateToolhelp32Snapshot = kernel32.func('void* __stdcall CreateToolhelp32Snapshot(long flags, long pid)');
const Process32FirstW = kernel32.func('bool __stdcall Process32FirstW(void* snap, void* entry)');
const Process32NextW = kernel32.func('bool __stdcall Process32NextW(void* snap, void* entry)');
const GetProcessTimes = kernel32.func('bool __stdcall GetProcessTimes(void* proc, void* create, void* exit, void* kernel, void* user)');
const GetProcessHandleCount = kernel32.func('bool __stdcall GetProcessHandleCount(void* proc, void* count)');
const K32GetProcessMemoryInfo = kernel32.func('bool __stdcall K32GetProcessMemoryInfo(void* proc, void* pmc, long size)');
const GetWindowLongPtrW = user32.func('int64 __stdcall GetWindowLongPtrW(void* hwnd, int index)');
const SetWindowLongPtrW = user32.func('int64 __stdcall SetWindowLongPtrW(void* hwnd, int index, int64 value)');
const SetWindowPos = user32.func('bool __stdcall SetWindowPos(void* hwnd, void* after, int x, int y, int cx, int cy, uint flags)');
const SetLayeredWindowAttributes = user32.func('bool __stdcall SetLayeredWindowAttributes(void* hwnd, uint key, uint alpha, uint flags)');
const GetLayeredWindowAttributes = user32.func('bool __stdcall GetLayeredWindowAttributes(void* hwnd, void* key, void* alpha, void* flags)');
const SetForegroundWindow = user32.func('bool __stdcall SetForegroundWindow(void* hwnd)');
const GetForegroundWindow = user32.func('void* __stdcall GetForegroundWindow()');
const AttachThreadInput = user32.func('bool __stdcall AttachThreadInput(long idAttach, long idAttachTo, bool fAttach)');
const BringWindowToTop = user32.func('bool __stdcall BringWindowToTop(void* hwnd)');
const ShowWindow = user32.func('bool __stdcall ShowWindow(void* hwnd, int cmd)');
const IsIconic = user32.func('bool __stdcall IsIconic(void* hwnd)');
const GetCurrentThreadId = kernel32.func('long __stdcall GetCurrentThreadId()');
const GetDpiForSystem = user32.func('uint __stdcall GetDpiForSystem()');

const GWL_STYLE = -16, GWL_EXSTYLE = -20;
const WS_CAPTION = 0x00c00000, WS_THICKFRAME = 0x00040000, WS_SYSMENU = 0x00080000;
const WS_MINIMIZEBOX = 0x00020000, WS_MAXIMIZEBOX = 0x00010000;
const WS_EX_LAYERED = 0x00080000, WS_EX_TOPMOST = 0x00000008;
const SWP_FRAMECHANGED = 0x0020, SWP_SHOWWINDOW = 0x0040;
const LWA_ALPHA = 0x2;

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TH32CS_SNAPPROCESS = 0x2;
const PE_SIZE = 568; // PROCESSENTRY32W on x64

function readWide(buf, chars) {
  return buf.toString('utf16le', 0, Math.max(0, chars * 2)).replace(/\0.*$/, '');
}

function processPath(pid) {
  const h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!h) return '';
  const buf = Buffer.alloc(1024);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(512, 0);
  const ok = QueryFullProcessImageNameW(h, 0, buf, size);
  CloseHandle(h);
  return ok ? readWide(buf, size.readUInt32LE(0)) : '';
}

function listProcesses() {
  const snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (!snap) return [];
  const buf = Buffer.alloc(600);
  buf.writeUInt32LE(PE_SIZE, 0);
  const out = [];
  let ok = Process32FirstW(snap, buf);
  while (ok) {
    out.push({
      pid: buf.readUInt32LE(8),
      threads: buf.readUInt32LE(28),
      parent: buf.readUInt32LE(32),
      name: readWide(buf.subarray(44, 44 + 520), 260)
    });
    ok = Process32NextW(snap, buf);
  }
  CloseHandle(snap);
  return out;
}

function listWindows() {
  const out = [];
  let hwnd = null;
  for (let guard = 0; guard < 5000; guard++) {
    hwnd = FindWindowExW(null, hwnd, null, null);
    if (!hwnd) break;
    if (!IsWindowVisible(hwnd)) continue;
    const tbuf = Buffer.alloc(512);
    const tlen = GetWindowTextW(hwnd, tbuf, 256);
    const cbuf = Buffer.alloc(512);
    const clen = GetClassNameW(hwnd, cbuf, 256);
    const pidbuf = Buffer.alloc(4);
    GetWindowThreadProcessId(hwnd, pidbuf);
    const rbuf = Buffer.alloc(16);
    GetWindowRect(hwnd, rbuf);
    out.push({
      hwnd,
      pid: pidbuf.readUInt32LE(0),
      title: readWide(tbuf, tlen),
      class: readWide(cbuf, clen),
      rect: {
        x: rbuf.readInt32LE(0),
        y: rbuf.readInt32LE(4),
        w: rbuf.readInt32LE(8) - rbuf.readInt32LE(0),
        h: rbuf.readInt32LE(12) - rbuf.readInt32LE(4)
      }
    });
  }
  return out;
}

function screenSize() {
  return { w: GetSystemMetrics(0), h: GetSystemMetrics(1) };
}

// 进程遥测：CPU 时间(100ns 单位)、工作集内存、句柄数
function procStats(pid) {
  const h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | 0x0010, false, pid);
  if (!h) return null;
  const t = Buffer.alloc(32);
  const okT = GetProcessTimes(h, t, t.subarray(8), t.subarray(16), t.subarray(24));
  const cpu = okT ? Number(t.readBigUInt64LE(16) + t.readBigUInt64LE(24)) : 0;
  const pmc = Buffer.alloc(72);
  pmc.writeUInt32LE(72, 0);
  const okM = K32GetProcessMemoryInfo(h, pmc, 72);
  const mem = okM ? Number(pmc.readBigUInt64LE(16)) : 0;
  const hc = Buffer.alloc(4);
  const okH = GetProcessHandleCount(h, hc);
  const handles = okH ? hc.readUInt32LE(0) : 0;
  CloseHandle(h);
  return { cpu, mem, handles };
}

// ---------- 窗口控制（跨进程操作 Edge 窗口） ----------
function findWindowByTitle(title, cls, exe) {
  return listWindows().find(
    (w) => w.title === title && (!cls || w.class === cls) &&
      (!exe || processPath(w.pid).split('\\').pop().toLowerCase() === exe)
  ) || null;
}

function stripChrome(hwnd) {
  const style = Number(GetWindowLongPtrW(hwnd, GWL_STYLE));
  const next = style & ~(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
  SetWindowLongPtrW(hwnd, GWL_STYLE, next);
  return style !== next;
}

function setTopmost(hwnd, on) {
  const ex = Number(GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
  SetWindowLongPtrW(hwnd, GWL_EXSTYLE, on ? ex | WS_EX_TOPMOST : ex & ~WS_EX_TOPMOST);
}

function moveWindow(hwnd, x, y, w, h) {
  return SetWindowPos(hwnd, koffi.address(-1), x, y, w, h, SWP_FRAMECHANGED | SWP_SHOWWINDOW);
}

function setWindowAlpha(hwnd, alpha) {
  const ex = Number(GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
  if (!(ex & WS_EX_LAYERED)) SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | WS_EX_LAYERED);
  return SetLayeredWindowAttributes(hwnd, 0, Math.max(0, Math.min(255, Math.round(alpha))), LWA_ALPHA);
}

function getWindowAlpha(hwnd) {
  const a = Buffer.alloc(4), f = Buffer.alloc(4), k = Buffer.alloc(4);
  if (!GetLayeredWindowAttributes(hwnd, k, a, f)) return -1;
  return a.readUInt32LE(0);
}

function setForegroundWindow(hwnd) {
  if (!hwnd) return false;
  try {
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9); // SW_RESTORE
    const fg = GetForegroundWindow();
    const pidBuf = Buffer.alloc(4);
    const fgThread = fg ? Number(GetWindowThreadProcessId(fg, pidBuf)) : 0;
    const me = Number(GetCurrentThreadId());
    let attached = false;
    if (fgThread && fgThread !== me) attached = !!AttachThreadInput(me, fgThread, true);
    const ok = !!SetForegroundWindow(hwnd);
    BringWindowToTop(hwnd);
    if (attached) AttachThreadInput(me, fgThread, false);
    return ok;
  } catch (e) {
    return false;
  }
}

module.exports = {
  listWindows, listProcesses, processPath, screenSize, procStats,
  findWindowByTitle, stripChrome, setTopmost, moveWindow, setWindowAlpha, getWindowAlpha,
  setForegroundWindow,
  dpiScale: () => (GetDpiForSystem() || 96) / 96
};

if (require.main === module) {
  console.log('screen', screenSize());
  for (const p of listProcesses()) {
    if (/chatgpt|msedge/i.test(p.name)) console.log('proc', p.pid, p.parent, p.name);
  }
  for (const w of listWindows()) {
    console.log('win', w.pid, w.rect.w + 'x' + w.rect.h, '@' + w.rect.x + ',' + w.rect.y,
      w.class, JSON.stringify(w.title).slice(0, 30), processPath(w.pid).split('\\').pop());
  }
}

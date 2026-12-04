import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = 'dsh-gn-boot';
export const inject = ['webServer', 'connection'];

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(HERE, '..');
const KIT_SRC = path.join(PLUGIN_ROOT, 'lib', 'kit');
const KIT_DIR_NAME = 'dsh-gn-boot-kit';
const LAUNCHER_NAME = 'launch-deepseek-harness.vbs';
const APP_BASENAME = 'deepseek harness.exe';
const IS_WIN = process.platform === 'win32';
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const STATE_DIR = path.join(DSH_HOME, 'dsh-gn-boot');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const PREFIX = '/gn-boot';

const VERSION = (function () {
  try {
    return JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'package.json'), 'utf8')).version;
  } catch (error) {
    return '0.0.0';
  }
})();

const ROOT_SKIP = new Set([
  'uninstall deepseek harness.exe',
  'debug.log',
  '7zip-installer-copying.txt',
  '7zip-installer-license.txt',
  'license.electron.txt',
  'licenses.chromium.html'
]);

const PAYLOAD_SKIP = new Set([
  'boot-config.json',
  'logs',
  'kiosk.pid',
  'backup-shortcuts',
  'created-shortcuts.json',
  'shortcuts-result.json',
  'shell-data',
  'shell.log'
]);

let statusCache = { at: 0, value: null };

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {};
  } catch (error) {
    return {};
  }
}

function writeState(patch) {
  const next = Object.assign({}, readState(), patch);
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2));
  return next;
}

function clearState() {
  try { fs.rmSync(STATE_FILE, { force: true }); } catch (error) { /* ignore */ }
}

function dirWritable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.gn-boot-write-test');
    fs.writeFileSync(probe, 'ok');
    fs.rmSync(probe, { force: true });
    return true;
  } catch (error) {
    return false;
  }
}

function candidateAppPaths() {
  const state = readState();
  const local = process.env.LOCALAPPDATA;
  const pf = process.env.ProgramFiles;
  const pf86 = process.env['ProgramFiles(x86)'];
  const list = [
    process.env.DSH_GN_APP,
    state.appPath,
    process.execPath,
    local ? path.join(local, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe') : null,
    pf ? path.join(pf, 'DeepSeek Harness', 'DeepSeek Harness.exe') : null,
    pf86 ? path.join(pf86, 'DeepSeek Harness', 'DeepSeek Harness.exe') : null,
    'D:/Ruanjian/deepseek harness/DeepSeek Harness.exe'
  ];
  return list.filter(function (item) { return typeof item === 'string' && item.length > 0; });
}

function findApp() {
  const entries = candidateAppPaths();
  for (let i = 0; i < entries.length; i += 1) {
    const candidate = entries[i];
    try {
      if (!fs.existsSync(candidate)) continue;
      if (!fs.statSync(candidate).isFile()) continue;
      if (path.basename(candidate).toLowerCase() !== APP_BASENAME) continue;
      return candidate;
    } catch (error) {
      /* ignore */
    }
  }
  return null;
}

function resolveKitDir(appPath) {
  const state = readState();
  if (typeof state.kitDir === 'string' && state.kitDir.length > 0) return state.kitDir;
  if (appPath) {
    const sibling = path.join(path.dirname(path.dirname(appPath)), KIT_DIR_NAME);
    if (dirWritable(sibling)) return sibling;
  }
  const fallback = path.join(DSH_HOME, KIT_DIR_NAME);
  if (dirWritable(fallback)) return fallback;
  return path.join(process.env.LOCALAPPDATA || os.tmpdir(), KIT_DIR_NAME);
}

function copyTree(src, dst, depth, skipNames) {
  fs.mkdirSync(dst, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (depth === 0 && skipNames && skipNames.has(entry.name.toLowerCase())) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyTree(from, to, depth + 1, skipNames);
    } else if (entry.isSymbolicLink()) {
      try {
        fs.rmSync(to, { force: true });
        fs.copyFileSync(fs.realpathSync(from), to);
      } catch (error) { /* ignore */ }
    } else {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
}

function copyPayload(kitDir) {
  if (!fs.existsSync(path.join(KIT_SRC, 'boot-host.js'))) {
    throw new Error('plugin payload is missing (lib/kit/boot-host.js)');
  }
  copyTree(KIT_SRC, kitDir, 0, PAYLOAD_SKIP);
}

function linkOrCopy(src, dst) {
  try {
    fs.rmSync(dst, { force: true });
    fs.linkSync(src, dst);
    return 'link';
  } catch (error) {
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      return 'copy';
    } catch (inner) {
      throw inner;
    }
  }
}

function appSignature(appPath) {
  const stat = fs.statSync(appPath);
  return { size: stat.size, mtimeMs: stat.mtimeMs };
}

function readRuntime(kitDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(kitDir, 'anim-shell', 'runtime.json'), 'utf8'));
  } catch (error) {
    return null;
  }
}

function buildShell(appPath, kitDir, force) {
  const shellDir = path.join(kitDir, 'anim-shell');
  const signature = appSignature(appPath);
  const existing = readRuntime(kitDir);
  if (!force && existing && existing.sourceSize === signature.size && existing.sourceMtimeMs === signature.mtimeMs && fs.existsSync(path.join(shellDir, 'AnimShell.exe'))) {
    return { rebuilt: false, runtime: existing };
  }

  fs.mkdirSync(shellDir, { recursive: true });
  const appDir = path.dirname(appPath);
  const modes = { link: 0, copy: 0 };
  const entries = fs.readdirSync(appDir, { withFileTypes: true });
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (ROOT_SKIP.has(lower)) continue;
    const from = path.join(appDir, entry.name);
    const targetName = lower === APP_BASENAME ? 'AnimShell.exe' : entry.name;
    const mode = linkOrCopy(from, path.join(shellDir, targetName));
    modes[mode] += 1;
  }

  const localesSrc = path.join(appDir, 'locales');
  if (fs.existsSync(localesSrc)) {
    const localesDst = path.join(shellDir, 'locales');
    fs.mkdirSync(localesDst, { recursive: true });
    const localeFiles = fs.readdirSync(localesSrc, { withFileTypes: true });
    for (let i = 0; i < localeFiles.length; i += 1) {
      const entry = localeFiles[i];
      if (!entry.isFile()) continue;
      const mode = linkOrCopy(path.join(localesSrc, entry.name), path.join(localesDst, entry.name));
      modes[mode] += 1;
    }
  }

  const appOwn = path.join(PLUGIN_ROOT, 'lib', 'kit', 'shell', 'app');
  if (!fs.existsSync(path.join(appOwn, 'main.js'))) {
    throw new Error('plugin payload is missing (lib/kit/shell/app/main.js)');
  }
  copyTree(appOwn, path.join(shellDir, 'resources', 'app'), 0, null);

  const runtime = {
    sourceExe: appPath,
    sourceSize: signature.size,
    sourceMtimeMs: signature.mtimeMs,
    builtAt: new Date().toISOString(),
    mode: modes.copy === 0 ? 'link' : (modes.link === 0 ? 'copy' : 'mixed'),
    pluginVersion: VERSION
  };
  fs.writeFileSync(path.join(shellDir, 'runtime.json'), JSON.stringify(runtime, null, 2));
  return { rebuilt: true, runtime: runtime };
}

function vbsString(value) {
  return '"' + String(value).replace(/"/g, '""') + '"';
}

function writeLauncher(kitDir, appPath) {
  const shellExe = path.join(kitDir, 'anim-shell', 'AnimShell.exe');
  const bootJs = path.join(kitDir, 'boot-host.js');
  const lines = [
    'Option Explicit',
    'Dim fso, sh, root, appPath, shellExe, bootJs, env, cmd, rc, extra, argIndex',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set sh = CreateObject("WScript.Shell")',
    'root = fso.GetParentFolderName(WScript.ScriptFullName)',
    'appPath = ' + vbsString(appPath),
    'shellExe = root & "\\anim-shell\\AnimShell.exe"',
    'bootJs = root & "\\boot-host.js"',
    'If Not fso.FileExists(shellExe) Or Not fso.FileExists(bootJs) Then',
    '  sh.Run """" & appPath & """", 1, False',
    '  WScript.Quit 0',
    'End If',
    'Set env = sh.Environment("PROCESS")',
    'env("ELECTRON_RUN_AS_NODE") = "1"',
    'env("NODE_OPTIONS") = ""',
    'env("DSH_GN_APP") = appPath',
    'extra = ""',
    'For argIndex = 0 To WScript.Arguments.Count - 1',
    '  extra = extra & " " & WScript.Arguments(argIndex)',
    'Next',
    'cmd = """" & shellExe & """ """ & bootJs & """ --style=hud"',
    'cmd = cmd & extra',
    'rc = sh.Run(cmd, 0, True)',
    'If rc <> 0 Then',
    '  sh.Run """" & appPath & """", 1, False',
    'End If'
  ];
  const file = path.join(kitDir, LAUNCHER_NAME);
  fs.writeFileSync(file, Buffer.from('\ufeff' + lines.join('\r\n') + '\r\n', 'utf16le'));
  return file;
}

function writeConfig(kitDir, appPath) {
  const file = path.join(kitDir, 'boot-config.json');
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch (error) {
    config = {};
  }
  config.appPath = appPath;
  config.style = config.style || 'hud';
  config.kitVersion = VERSION;
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  return config;
}

function runShortcutTool(kitDir, appPath, action, options) {
  if (!IS_WIN) throw new Error('shortcut integration is Windows-only');
  const script = path.join(kitDir, 'shortcuts.ps1');
  if (!fs.existsSync(script)) throw new Error('shortcuts.ps1 is missing from the animation kit');
  const launcher = path.join(kitDir, LAUNCHER_NAME);
  const out = path.join(kitDir, 'shortcuts-result.json');
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', script,
    '-Action', action,
    '-AppPath', appPath,
    '-KitDir', kitDir,
    '-Launcher', launcher,
    '-Out', out
  ];
  if (options && options.takeover) args.push('-Takeover');
  if (options && options.desktop) args.push('-Desktop');
  const result = spawnSync('powershell.exe', args, { windowsHide: true, encoding: 'utf8', timeout: 120000 });
  let data = null;
  try {
    data = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch (error) {
    data = null;
  } finally {
    try { fs.rmSync(out, { force: true }); } catch (error) { /* ignore */ }
  }
  if (!data) {
    const detail = (result && (result.stderr || result.error && result.error.message)) || 'no result from shortcuts.ps1';
    throw new Error(String(detail).trim() || 'shortcut tool failed');
  }
  if (data.ok === false) throw new Error(data.error || 'shortcut tool failed');
  return data;
}

function directorySize(dir, budget) {
  let total = 0;
  let files = 0;
  const queue = [dir];
  while (queue.length > 0) {
    const current = queue.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (error) {
      continue;
    }
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(full);
      } else if (entry.isFile()) {
        files += 1;
        try { total += fs.statSync(full).size; } catch (error) { /* ignore */ }
        if (files > budget) return total;
      }
    }
  }
  return total;
}

function kitStatus(appPath, kitDir, thorough) {
  const shellExe = path.join(kitDir, 'anim-shell', 'AnimShell.exe');
  const runtime = readRuntime(kitDir);
  const signature = appPath ? appSignature(appPath) : null;
  const stale = Boolean(runtime && signature && (runtime.sourceSize !== signature.size || runtime.sourceMtimeMs !== signature.mtimeMs));
  const installed = Boolean(appPath && fs.existsSync(path.join(kitDir, 'boot-host.js')) && fs.existsSync(shellExe));
  let shortcuts = null;
  if (installed && IS_WIN) {
    try {
      const data = runShortcutTool(kitDir, appPath, 'status', null);
      const candidates = Array.isArray(data.candidates) ? data.candidates : [];
      shortcuts = {
        ok: true,
        boundCount: data.boundCount || 0,
        boundPaths: Array.isArray(data.boundPaths) ? data.boundPaths : [],
        candidates: candidates.map(function (item) { return item.path; }),
        dedicated: Array.isArray(data.dedicated) ? data.dedicated : [],
        errors: Array.isArray(data.errors) ? data.errors : []
      };
    } catch (error) {
      shortcuts = { ok: false, error: error instanceof Error ? error.message : String(error), boundCount: 0, boundPaths: [], candidates: [], dedicated: [], errors: [] };
    }
  }
  return {
    supported: IS_WIN,
    pluginVersion: VERSION,
    appPath: appPath || null,
    kitDir: kitDir,
    installed: installed,
    shell: {
      exists: fs.existsSync(shellExe),
      builtAt: runtime ? runtime.builtAt : null,
      mode: runtime ? runtime.mode : null,
      sourceMtimeMs: runtime ? runtime.sourceMtimeMs : null,
      stale: stale
    },
    kitBytes: thorough ? directorySize(kitDir, 20000) : null,
    shortcuts: shortcuts
  };
}

function getStatus(force) {
  if (!force && statusCache.value && Date.now() - statusCache.at < 8000) return statusCache.value;
  const appPath = findApp();
  let kitDir = resolveKitDir(appPath);
  const state = readState();
  if (typeof state.kitDir === 'string' && state.kitDir.length > 0) kitDir = state.kitDir;
  const value = kitStatus(appPath, kitDir, Boolean(force));
  statusCache = { at: Date.now(), value: value };
  return value;
}

function invalidateStatus() {
  statusCache = { at: 0, value: null };
}

function ensureInstalled(force) {
  if (!IS_WIN) throw new Error('the startup animation is supported on Windows only');
  const appPath = findApp();
  if (!appPath) throw new Error('DeepSeek Harness.exe was not found; set DSH_GN_APP to its full path');
  const kitDir = resolveKitDir(appPath);
  if (!dirWritable(kitDir)) throw new Error('cannot write the animation kit directory: ' + kitDir);
  fs.mkdirSync(kitDir, { recursive: true });
  copyPayload(kitDir);
  const shell = buildShell(appPath, kitDir, Boolean(force));
  const launcher = writeLauncher(kitDir, appPath);
  const config = writeConfig(kitDir, appPath);
  writeState({ installed: true, kitDir: kitDir, appPath: appPath, pluginVersion: VERSION, installedAt: new Date().toISOString(), launcher: launcher, rect: config.rect || null });
  invalidateStatus();
  return { appPath: appPath, kitDir: kitDir, shell: shell };
}

function bindShortcuts(options) {
  const state = readState();
  const appPath = state.appPath || findApp();
  const kitDir = state.kitDir;
  if (!appPath || !kitDir) throw new Error('install the animation kit first');
  const data = runShortcutTool(kitDir, appPath, 'bind', options || {});
  invalidateStatus();
  return data;
}

function restoreShortcuts() {
  const state = readState();
  const appPath = state.appPath || findApp();
  const kitDir = state.kitDir;
  if (!appPath || !kitDir) throw new Error('the animation kit is not installed');
  const data = runShortcutTool(kitDir, appPath, 'restore', null);
  invalidateStatus();
  return data;
}

function previewAnimation() {
  const state = readState();
  const kitDir = state.kitDir;
  if (!kitDir) throw new Error('install the animation kit first');
  const shellExe = path.join(kitDir, 'anim-shell', 'AnimShell.exe');
  const bootJs = path.join(kitDir, 'boot-host.js');
  if (!fs.existsSync(shellExe) || !fs.existsSync(bootJs)) throw new Error('the animation shell is missing; rebuild it first');
  const env = Object.assign({}, process.env);
  const names = Object.keys(env);
  for (let i = 0; i < names.length; i += 1) {
    if (/^DSH_/i.test(names[i])) delete env[names[i]];
  }
  env.ELECTRON_RUN_AS_NODE = '1';
  env.NODE_OPTIONS = '';
  env.DSH_GN_APP = state.appPath || '';
  const child = spawn(shellExe, [bootJs, '--simulate', '--style=hud'], {
    cwd: kitDir,
    env: env,
    detached: true,
    stdio: 'ignore',
    windowsHide: false
  });
  child.on('error', function () {});
  child.unref();
  return { started: true, pid: child.pid };
}

function uninstall() {
  const state = readState();
  const kitDir = state.kitDir;
  let restoreError = null;
  if (kitDir && IS_WIN) {
    try { restoreShortcuts(); } catch (error) { restoreError = error instanceof Error ? error.message : String(error); }
  }
  if (kitDir && fs.existsSync(kitDir)) {
    if (path.resolve(kitDir) === path.resolve(PLUGIN_ROOT)) throw new Error('refusing to delete the plugin directory');
    try {
      fs.rmSync(kitDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error('could not remove the kit directory (' + kitDir + '): ' + detail + ' — close any animation preview window, then retry');
    }
  }
  clearState();
  invalidateStatus();
  return { removed: kitDir || null, restoreError: restoreError };
}

function jsonResponse(res, status, body) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    let data = '';
    req.on('data', function (chunk) {
      data += chunk;
      if (data.length > 1048576) {
        reject(new Error('payload too large'));
        req.destroy();
      }
    });
    req.on('end', function () {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function admitted(verdict) {
  return !(verdict !== null && typeof verdict === 'object' && 'rejection' in verdict);
}

function makeFence(ctx) {
  return function fence(req) {
    const connection = ctx.connection;
    if (!connection) return false;
    const requestRejection = connection.requestRejection;
    if (typeof requestRejection === 'function') {
      return requestRejection.call(connection, req) === undefined;
    }
    const admit = connection.admit;
    if (typeof admit === 'function') {
      try {
        return admitted(admit.call(connection, req));
      } catch (error) {
        return false;
      }
    }
    return false;
  };
}

function registerRoutes(ctx, fence) {
  return ctx.webServer.register({
    kind: 'prefix',
    path: PREFIX,
    handler: async function (req, res) {
      try {
        if (!fence(req)) {
          jsonResponse(res, 403, { ok: false, error: 'forbidden' });
          return;
        }
        const url = new URL(req.url || '/', 'http://dsh.local');
        const route = url.pathname.slice(PREFIX.length) || '/status';
        if (req.method === 'GET' && (route === '/status' || route === '/')) {
          jsonResponse(res, 200, { ok: true, value: getStatus(false) });
          return;
        }
        if (req.method !== 'POST') {
          jsonResponse(res, 405, { ok: false, error: 'method not allowed' });
          return;
        }
        const body = await readBody(req);
        if (route === '/install') {
          const result = ensureInstalled(Boolean(body.force));
          jsonResponse(res, 200, { ok: true, value: { installed: result, status: getStatus(true) } });
          return;
        }
        if (route === '/enable') {
          ensureInstalled(false);
          const bind = bindShortcuts({ takeover: body.takeover !== false, desktop: body.desktop !== false });
          jsonResponse(res, 200, { ok: true, value: { bind: bind, status: getStatus(true) } });
          return;
        }
        if (route === '/disable') {
          const restore = restoreShortcuts();
          jsonResponse(res, 200, { ok: true, value: { restore: restore, status: getStatus(true) } });
          return;
        }
        if (route === '/rebuild') {
          const result = ensureInstalled(true);
          jsonResponse(res, 200, { ok: true, value: { installed: result, status: getStatus(true) } });
          return;
        }
        if (route === '/preview') {
          const result = previewAnimation();
          jsonResponse(res, 200, { ok: true, value: result });
          return;
        }
        if (route === '/uninstall') {
          const result = uninstall();
          jsonResponse(res, 200, { ok: true, value: { uninstall: result, status: getStatus(true) } });
          return;
        }
        if (route === '/open-folder') {
          const state = readState();
          if (!state.kitDir) throw new Error('install the animation kit first');
          spawn('explorer.exe', [state.kitDir], { detached: true, stdio: 'ignore' }).unref();
          jsonResponse(res, 200, { ok: true, value: { opened: state.kitDir } });
          return;
        }
        jsonResponse(res, 404, { ok: false, error: 'unknown route' });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        jsonResponse(res, 500, { ok: false, error: message });
      }
    }
  });
}

export function apply(ctx) {
  const fence = makeFence(ctx);
  ctx.effect(function () {
    return registerRoutes(ctx, fence);
  }, 'dsh-gn-boot: settings routes');

  setTimeout(function () {
    try {
      const state = readState();
      if (!state.installed || !state.kitDir) return;
      const appPath = findApp();
      if (!appPath) return;
      const runtime = readRuntime(state.kitDir);
      const signature = appSignature(appPath);
      if (!runtime || runtime.sourceSize !== signature.size || runtime.sourceMtimeMs !== signature.mtimeMs) {
        ensureInstalled(false);
      }
    } catch (error) {
      console.warn('[dsh-gn-boot] background rebuild skipped:', error instanceof Error ? error.message : String(error));
    }
  }, 15000).unref();
}

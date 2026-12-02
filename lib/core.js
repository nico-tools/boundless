'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, execFileSync } = require('child_process');
const { RUNTIME, abs, loadConfig } = require('./config');
const { generate } = require('./generator');

const PID_FILE = path.join(RUNTIME, 'mihomo.pid');
const LOG_FILE = path.join(RUNTIME, 'mihomo.log');
const PROXY_BACKUP = path.join(RUNTIME, 'proxy-backup.json');

function isPidAlive(pid) {
  if (!pid) return false;
  try { process.kill(Number(pid), 0); return true; } catch (_) { return false; }
}

function readPid() {
  try { return Number(fs.readFileSync(PID_FILE, 'utf8').trim()); } catch (_) { return null; }
}

function portFree(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, host, () => s.close(() => resolve(true)));
  });
}

function api(pathname, method = 'GET', body) {
  const cfg = loadConfig();
  const headers = {};
  if (cfg.secret) headers['Authorization'] = 'Bearer ' + cfg.secret;
  if (body) headers['Content-Type'] = 'application/json';
  return fetch('http://127.0.0.1:' + cfg.apiPort + pathname, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(3000)
  });
}

async function waitApi(timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await api('/proxies');
      if (res.ok) return true;
    } catch (_) { /* not ready */ }
    await new Promise(r => setTimeout(r, 200));
  }
  return false;
}

async function status() {
  const pid = readPid();
  const alive = isPidAlive(pid);
  let apiOk = false;
  let info = null;
  if (alive) {
    try {
      const res = await api('/proxies');
      apiOk = res.ok;
      if (apiOk) info = await res.json();
    } catch (_) { /* ignore */ }
  }
  const cfg = loadConfig();
  let selected = null;
  if (info && info.proxies && info.proxies.PROXY) selected = info.proxies.PROXY.now;
  return {
    running: alive && apiOk,
    pid: alive ? pid : null,
    apiOk,
    mixedPort: cfg.mixedPort,
    apiPort: cfg.apiPort,
    selected: selected || cfg.selectedNode || null,
    systemProxy: cfg.systemProxy,
    logFile: abs('runtime/mihomo.log')
  };
}

async function start() {
  const cfg = loadConfig();
  // 统一用绝对路径：spawn 的 cwd 是 runtime，相对路径会解析错
  const coreAbs = abs(cfg.corePath);
  if (!fs.existsSync(coreAbs)) {
    throw new Error('内核不存在：' + coreAbs + '\n请先运行 init，或修改 config.json 的 corePath');
  }
  const current = await status();
  if (current.running) return { already: true, ...current };

  for (const p of [cfg.mixedPort, cfg.apiPort]) {
    if (!(await portFree(p))) {
      throw new Error('端口 ' + p + ' 已被占用。关闭占用程序或修改 config.json 中的端口。');
    }
  }

  const gen = generate();
  const logFd = fs.openSync(LOG_FILE, 'a');
  const child = spawn(coreAbs, ['-d', RUNTIME, '-f', gen.file], {
    cwd: RUNTIME,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd]
  });
  child.unref();
  fs.closeSync(logFd);
  fs.writeFileSync(PID_FILE, String(child.pid), 'utf8');

  const ready = await waitApi();
  if (!ready) {
    const tail = fs.existsSync(LOG_FILE)
      ? fs.readFileSync(LOG_FILE, 'utf8').split('\n').slice(-12).join('\n') : '(无日志)';
    throw new Error('内核启动后 API 未就绪，已停止。日志尾部：\n' + tail);
  }
  if (gen.selected) {
    try { await api('/proxies/PROXY', 'PUT', { name: gen.selected }); } catch (_) { /* ignore */ }
  }
  return { already: false, pid: child.pid, ...(await status()) };
}

function stopCore() {
  const pid = readPid();
  if (!pid || !isPidAlive(pid)) {
    try { fs.unlinkSync(PID_FILE); } catch (_) { /* ignore */ }
    return false;
  }
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch (_) {
    try { process.kill(pid, 'SIGTERM'); } catch (_) { /* ignore */ }
  }
  try { fs.unlinkSync(PID_FILE); } catch (_) { /* ignore */ }
  return true;
}

function regQuery(name) {
  try {
    const out = execFileSync('reg', [
      'query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings', '/v', name
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/REG_\w+\s+(.*)$/m);
    return m ? m[1].trim() : null;
  } catch (_) { return null; }
}

function regSet(name, type, value) {
  execFileSync('reg', [
    'add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
    '/v', name, '/t', type, '/d', String(value), '/f'
  ], { stdio: 'ignore' });
}

function refreshSystemProxy() {
  try {
    execFileSync('rundll32', ['user32.dll,UpdatePerUserSystemParameters'], { stdio: 'ignore', timeout: 3000 });
  } catch (_) { /* 刷新失败不影响注册表写入 */ }
}

function setSystemProxy(enabled) {
  const cfg = loadConfig();
  if (enabled) {
    if (!fs.existsSync(PROXY_BACKUP)) {
      fs.writeFileSync(PROXY_BACKUP, JSON.stringify({
        ProxyEnable: regQuery('ProxyEnable') || '0',
        ProxyServer: regQuery('ProxyServer') || '',
        ProxyOverride: regQuery('ProxyOverride') || ''
      }, null, 2), 'utf8');
    }
    regSet('ProxyServer', 'REG_SZ', '127.0.0.1:' + cfg.mixedPort);
    regSet('ProxyOverride', 'REG_SZ', cfg.bypass.join(';'));
    regSet('ProxyEnable', 'REG_DWORD', '1');
  } else {
    regSet('ProxyEnable', 'REG_DWORD', '0');
  }
  cfg.systemProxy = !!enabled;
  const fresh = loadConfig();
  fresh.systemProxy = !!enabled;
  require('./config').saveConfig(fresh);
  refreshSystemProxy();
  return { enabled: !!enabled, server: enabled ? '127.0.0.1:' + cfg.mixedPort : null };
}

function restoreSystemProxy() {
  if (!fs.existsSync(PROXY_BACKUP)) return false;
  try {
    const b = JSON.parse(fs.readFileSync(PROXY_BACKUP, 'utf8'));
    regSet('ProxyEnable', 'REG_DWORD', b.ProxyEnable || '0');
    if (b.ProxyServer) regSet('ProxyServer', 'REG_SZ', b.ProxyServer);
    else regSet('ProxyServer', 'REG_SZ', '');
    if (b.ProxyOverride) regSet('ProxyOverride', 'REG_SZ', b.ProxyOverride);
    else regSet('ProxyOverride', 'REG_SZ', '');
    fs.unlinkSync(PROXY_BACKUP);
    const cfg = loadConfig();
    cfg.systemProxy = false;
    require('./config').saveConfig(cfg);
    refreshSystemProxy();
    return true;
  } catch (_) { return false; }
}

function stopSync(options = {}) {
  if (options.restoreProxy !== false) restoreSystemProxy();
  const killed = stopCore();
  return { stopped: killed };
}

async function stop(options = {}) {
  return stopSync(options);
}

async function selectNode(name) {
  const res = await api('/proxies/PROXY', 'PUT', { name });
  if (!res.ok) throw new Error('切换失败：HTTP ' + res.status);
  const cfg = loadConfig();
  cfg.selectedNode = name;
  require('./config').saveConfig(cfg);
  return { selected: name };
}

async function nodes() {
  const cached = require('./subscription').loadCached();
  if (!cached) return [];
  return cached.nodes;
}

module.exports = {
  status, start, stop, stopSync, stopCore, selectNode, nodes,
  setSystemProxy, restoreSystemProxy, api, portFree, isPidAlive,
  PID_FILE, LOG_FILE
};

'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const RUNTIME = path.join(ROOT, 'runtime');
const BIN_DIR = path.join(ROOT, 'bin');
const LOCAL_CORE = path.join(BIN_DIR, 'mihomo.exe');
const CONFIG_FILE = path.join(ROOT, 'config.json');
const WHITELIST_FILE = path.join(ROOT, 'whitelist.txt');
const VERGE_DATA = path.join(
  process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming'),
  'io.github.clash-verge-rev.clash-verge-rev'
);

const DEFAULTS = {
  corePath: 'bin/mihomo.exe',
  mixedPort: 7897,
  apiPort: 9097,
  webPort: 9090,
  systemProxy: false,
  autoStartCoreWithWeb: true,
  bypass: [
    'localhost', '127.0.0.1', '*.local', '<local>',
    '10.*', '192.168.*',
    '172.16.*', '172.17.*', '172.18.*', '172.19.*',
    '172.20.*', '172.21.*', '172.22.*', '172.23.*', '172.24.*',
    '172.25.*', '172.26.*', '172.27.*', '172.28.*', '172.29.*',
    '172.30.*', '172.31.*', '169.254.*'
  ],
  subscription: { type: 'none', source: '', cacheFile: 'runtime/subscription.yaml' },
  selectedNode: '',
  secret: ''
};

function ensureRuntime() {
  fs.mkdirSync(RUNTIME, { recursive: true });
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    const cfg = JSON.parse(JSON.stringify(DEFAULTS));
    cfg.secret = crypto.randomBytes(16).toString('hex');
    saveConfig(cfg);
    return cfg;
  }
  const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
  const cfg = JSON.parse(raw);
  return Object.assign({}, DEFAULTS, cfg, {
    subscription: Object.assign({}, DEFAULTS.subscription, cfg.subscription || {})
  });
}

function saveConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}

function abs(relOrAbs) {
  return path.isAbsolute(relOrAbs) ? relOrAbs : path.join(ROOT, relOrAbs);
}

// 从现有 Clash Verge 数据中迁移订阅与当前节点
function migrateFromClashVerge() {
  const result = { ok: false, message: '' };
  const profilesYaml = path.join(VERGE_DATA, 'profiles.yaml');
  if (!fs.existsSync(profilesYaml)) {
    result.message = '未找到 Clash Verge 的 profiles.yaml，请手动 import 订阅地址';
    return result;
  }
  const text = fs.readFileSync(profilesYaml, 'utf8').replace(/\r\n?/g, '\n');
  const cur = text.match(/^current:\s*(.+)$/m);
  const uid = cur ? cur[1].trim() : '';
  if (!uid) {
    result.message = 'profiles.yaml 中没有 current 字段';
    return result;
  }
  const lines = text.split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*-\s*uid:\s*/.test(lines[i]) && lines[i].includes(uid)) { start = i; break; }
  }
  if (start < 0) {
    result.message = 'profiles.yaml 中找不到当前配置 ' + uid;
    return result;
  }
  const block = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*-\s*uid:\s*/.test(lines[i])) break;
    block.push(lines[i]);
  }
  const body = block.join('\n');
  const urlM = body.match(/^\s*url:\s*(.+)$/m);
  const fileM = body.match(/^\s*file:\s*(.+)$/m);
  const nowM = body.match(/^\s*now:\s*(.+)$/m);

  ensureRuntime();
  const cfg = loadConfig();
  if (urlM) {
    cfg.subscription = { type: 'url', source: urlM[1].trim(), cacheFile: 'runtime/subscription.yaml' };
  }
  if (fileM) {
    const src = path.join(VERGE_DATA, 'profiles', fileM[1].trim());
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, abs('runtime/subscription.yaml'));
      if (!urlM) cfg.subscription = { type: 'file', source: src, cacheFile: 'runtime/subscription.yaml' };
    }
  }
  if (nowM) cfg.selectedNode = nowM[1].trim();

  // 内核自包含：本地没有就从 Clash Verge 安装目录复制一份并改名为 mihomo.exe
  const coreFromConfig = abs(cfg.corePath);
  if (!fs.existsSync(coreFromConfig)) {
    const installed = 'C:\\Program Files\\Clash Verge\\verge-mihomo.exe';
    if (fs.existsSync(installed)) {
      fs.mkdirSync(BIN_DIR, { recursive: true });
      fs.copyFileSync(installed, LOCAL_CORE);
      cfg.corePath = 'bin/mihomo.exe';
    }
  }
  saveConfig(cfg);

  if (!urlM && !fileM) {
    result.message = '当前配置没有 url 或 file 字段';
    return result;
  }
  result.ok = true;
  result.message = '已迁移订阅' + (urlM ? '（URL）' : '（本地文件）') +
    (nowM ? '，当前节点：' + cfg.selectedNode : '');
  return result;
}

module.exports = {
  ROOT, RUNTIME, BIN_DIR, LOCAL_CORE, CONFIG_FILE, WHITELIST_FILE, VERGE_DATA, DEFAULTS,
  ensureRuntime, loadConfig, saveConfig, abs, migrateFromClashVerge
};

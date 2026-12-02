'use strict';
const fs = require('fs');
const path = require('path');
const { abs, loadConfig, saveConfig, ensureRuntime } = require('./config');

function decodeIfNeeded(text) {
  const t = text.replace(/^\uFEFF/, '').trim();
  if (t.includes('proxies:') || t.includes('proxy-providers:')) return text.replace(/^\uFEFF/, '');
  // 纯 base64 订阅
  if (/^[A-Za-z0-9+/=\s]+$/.test(t) && t.length % 4 === 0) {
    try {
      const decoded = Buffer.from(t, 'base64').toString('utf8');
      if (decoded.includes('proxies:') || decoded.includes('proxy-providers:')) return decoded;
    } catch (_) { /* ignore */ }
  }
  throw new Error('订阅内容不是 Clash YAML（proxies/proxy-providers 均缺失）。本应用只接受 Clash YAML 订阅；纯 ss:// / vmess:// 链接请先在其他工具中转换。');
}

async function fetchText(url, timeoutMs = 15000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctl.signal,
      headers: { 'User-Agent': 'boundless/1.0 (clash-yaml)' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + res.statusText);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function readSource(cfg) {
  const sub = cfg.subscription || {};
  if (sub.type === 'url' && /^https?:\/\//i.test(sub.source || '')) return fetchText(sub.source);
  if (sub.type === 'file' && sub.source) return Promise.resolve(fs.readFileSync(sub.source, 'utf8'));
  return Promise.reject(new Error('未配置订阅来源，请先运行 init 或 import <url|文件路径>'));
}

// 只保留原订阅里的 proxies / proxy-providers 原始块，避免重新序列化丢字段
function extractTopLevelBlock(text, key) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^[A-Za-z0-9_-]+\s*:/.test(lines[i]) && lines[i].trimStart().startsWith(key + ':')) {
      start = i; break;
    }
  }
  if (start < 0) return null;
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^\S/.test(line) && !/^#/.test(line)) break;
    out.push(line);
  }
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  return out.join('\n');
}

function parseProxyNames(block) {
  if (!block) return [];
  const entries = [];
  let cur = null;
  for (const line of block.split('\n')) {
    if (/^\s*-\s+/.test(line)) {
      if (cur) entries.push(cur);
      cur = [line];
    } else if (cur !== null) {
      cur.push(line);
    }
  }
  if (cur) entries.push(cur);
  const names = [];
  for (const entry of entries) {
    const first = entry[0].replace(/^\s*-\s*/, '');
    let m = first.match(/name\s*:\s*(?:"([^"]*)"|'([^']*)'|([^,}\s]+))/);
    if (!m) {
      for (const line of entry.slice(1)) {
        m = line.match(/^\s*name\s*:\s*(?:"([^"]*)"|'([^']*)'|(\S.*))$/);
        if (m) break;
      }
    }
    if (m) {
      const name = (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]).trim();
      if (name) names.push(name);
    }
  }
  return names;
}

function parseProviders(block) {
  if (!block) return [];
  const names = [];
  const lines = block.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^\s{2}[A-Za-z0-9_-]+\s*:\s*$/.test(lines[i])) {
      names.push(lines[i].trim().replace(/:\s*$/, ''));
    }
  }
  return names;
}

function parseSubscription(text) {
  const decoded = decodeIfNeeded(text);
  const proxiesBlock = extractTopLevelBlock(decoded, 'proxies');
  const providersBlock = extractTopLevelBlock(decoded, 'proxy-providers');
  const nodes = parseProxyNames(proxiesBlock);
  const providers = parseProviders(providersBlock);
  if (!nodes.length && !providers.length) {
    throw new Error('订阅中未找到任何节点（proxies 为空或格式无法识别）');
  }
  return { raw: decoded, proxiesBlock, providersBlock, nodes, providers };
}

function cachePath(cfg) {
  return abs((cfg.subscription && cfg.subscription.cacheFile) || 'runtime/subscription.yaml');
}

function loadCached() {
  const cfg = loadConfig();
  const p = cachePath(cfg);
  if (!fs.existsSync(p)) return null;
  try {
    return parseSubscription(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return null;
  }
}

async function update(opts = {}) {
  const cfg = loadConfig();
  const text = await readSource(cfg);
  const parsed = parseSubscription(text);
  ensureRuntime();
  fs.writeFileSync(cachePath(cfg), parsed.raw, 'utf8');
  if (cfg.selectedNode && !parsed.nodes.includes(cfg.selectedNode)) {
    cfg.selectedNode = parsed.nodes[0] || '';
    saveConfig(cfg);
  }
  return {
    nodes: parsed.nodes,
    providers: parsed.providers,
    selected: cfg.selectedNode || parsed.nodes[0] || '',
    source: cfg.subscription.source
  };
}

async function importSource(source) {
  const cfg = loadConfig();
  let type;
  let text;
  if (/^https?:\/\//i.test(source)) {
    type = 'url';
    text = await fetchText(source);
  } else {
    type = 'file';
    const p = path.resolve(source);
    if (!fs.existsSync(p)) throw new Error('文件不存在：' + p);
    text = fs.readFileSync(p, 'utf8');
  }
  const parsed = parseSubscription(text);
  ensureRuntime();
  fs.writeFileSync(cachePath(cfg), parsed.raw, 'utf8');
  cfg.subscription = { type, source, cacheFile: 'runtime/subscription.yaml' };
  cfg.selectedNode = parsed.nodes[0] || '';
  saveConfig(cfg);
  return { nodes: parsed.nodes, providers: parsed.providers, selected: cfg.selectedNode, type, source };
}

module.exports = {
  parseSubscription, extractTopLevelBlock, parseProxyNames, parseProviders,
  loadCached, update, importSource, fetchText, cachePath
};

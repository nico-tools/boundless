'use strict';
const fs = require('fs');
const path = require('path');
const { RUNTIME, abs, VERGE_DATA } = require('./config');
const { ensureWhitelist, buildRules } = require('./rules');
const { loadCached } = require('./subscription');

function ensureGeoData() {
  for (const name of ['geosite.dat', 'geoip.dat', 'Country.mmdb']) {
    const dst = path.join(RUNTIME, name);
    if (fs.existsSync(dst)) continue;
    const src = path.join(VERGE_DATA, name);
    if (fs.existsSync(src)) fs.copyFileSync(src, dst);
  }
}

function yamlQuote(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function generate() {
  const cfg = JSON.parse(fs.readFileSync(require('./config').CONFIG_FILE, 'utf8'));
  const parsed = loadCached();
  if (!parsed) throw new Error('没有可用订阅缓存，请先运行 init 或 import');

  const nodes = parsed.nodes.slice();
  const selected = cfg.selectedNode && nodes.includes(cfg.selectedNode) ? cfg.selectedNode : nodes[0];
  const groupMembers = ['DIRECT'];
  if (selected) groupMembers.push(selected);
  for (const n of nodes) {
    if (n !== selected) groupMembers.push(n);
  }

  const rules = buildRules(ensureWhitelist());
  const usesGeo = rules.some(r => /^(GEOSITE|GEOIP),/.test(r));
  if (usesGeo) ensureGeoData();

  const lines = [
    '# 由 boundless 自动生成，请勿手动编辑',
    'port: ' + (cfg.mixedPort - 2),
    'socks-port: ' + (cfg.mixedPort - 1),
    'mixed-port: ' + cfg.mixedPort,
    'allow-lan: false',
    'mode: rule',
    'log-level: warning',
    'ipv6: false',
    'external-controller: 127.0.0.1:' + cfg.apiPort,
    'secret: ' + yamlQuote(cfg.secret || ''),
    'tun:',
    '  enable: false',
    'dns:',
    '  enable: false',
    'profile:',
    '  store-selected: false',
    '  store-fake-ip: false'
  ];

  if (parsed.proxiesBlock) {
    lines.push('proxies:');
    lines.push(parsed.proxiesBlock);
  }
  if (parsed.providersBlock) {
    lines.push('proxy-providers:');
    lines.push(parsed.providersBlock);
  }

  lines.push('proxy-groups:');
  lines.push('  - name: PROXY');
  lines.push('    type: select');
  lines.push('    proxies:');
  for (const m of groupMembers) lines.push('      - ' + yamlQuote(m));
  if (parsed.providers.length) {
    lines.push('    use:');
    for (const p of parsed.providers) lines.push('      - ' + yamlQuote(p));
  }

  lines.push('rules:');
  for (const r of rules) lines.push('  - ' + r);

  const out = path.join(RUNTIME, 'mihomo.yaml');
  fs.writeFileSync(out, lines.join('\n') + '\n', 'utf8');
  return { file: out, rules: rules.length, nodes: nodes.length, selected, usesGeo };
}

module.exports = { generate, ensureGeoData, yamlQuote };

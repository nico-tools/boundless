'use strict';
const fs = require('fs');
const { WHITELIST_FILE } = require('./config');

const DEFAULT_WHITELIST = `# 白名单：只有命中下列规则的流量走代理，其余全部直连
# 语法（每行一条，# 开头为注释）：
#   +域名            后缀匹配（含子域），例如 +google.com
#   =域名            精确匹配，例如 =example.com
#   ~关键词           域名关键词匹配，例如 ~google
#   ip:1.2.3.4       单个 IP
#   cidr:10.0.0.0/8  IP 段
#   geosite:google   域名分类（需要 geosite.dat）
#   geoip:us         IP 分类（需要 geoip.dat）
#   direct:+xxx      强制直连（优先级高于代理规则），用于内部服务

# 内部服务示例（取消注释后生效）：
# direct:+.corp.example.com
# direct:cidr:10.20.0.0/16

# 常用境外服务示例：
+google.com
+youtube.com
+googleapis.com
+gstatic.com
+openai.com
+chatgpt.com
`;

function ensureWhitelist() {
  if (!fs.existsSync(WHITELIST_FILE)) {
    fs.writeFileSync(WHITELIST_FILE, DEFAULT_WHITELIST, 'utf8');
  }
  return fs.readFileSync(WHITELIST_FILE, 'utf8');
}

function saveWhitelist(content) {
  fs.writeFileSync(WHITELIST_FILE, content, 'utf8');
}

function escapeRuleValue(v) {
  return String(v).replace(/,/g, '\\,');
}

function parseWhitelist(content) {
  const proxy = [];
  const direct = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    let target = proxy;
    let body = line;
    if (body.startsWith('direct:')) {
      target = direct;
      body = body.slice(7);
    }
    let rule = null;
    if (body.startsWith('+') && body.length > 1) {
      rule = ['DOMAIN-SUFFIX', escapeRuleValue(body.slice(1)), 'PROXY'];
    } else if (body.startsWith('=') && body.length > 1) {
      rule = ['DOMAIN', escapeRuleValue(body.slice(1)), 'PROXY'];
    } else if (body.startsWith('~') && body.length > 1) {
      rule = ['DOMAIN-KEYWORD', escapeRuleValue(body.slice(1)), 'PROXY'];
    } else if (body.startsWith('ip:') && body.slice(3)) {
      const ip = body.slice(3).trim();
      const cidr = ip.includes('/') ? ip : ip + '/32';
      rule = ['IP-CIDR', cidr, 'PROXY', 'no-resolve'];
    } else if (body.startsWith('cidr:') && body.slice(5)) {
      rule = ['IP-CIDR', body.slice(5).trim(), 'PROXY', 'no-resolve'];
    } else if (body.startsWith('geosite:') && body.slice(8)) {
      rule = ['GEOSITE', body.slice(8).trim(), 'PROXY'];
    } else if (body.startsWith('geoip:') && body.slice(6)) {
      rule = ['GEOIP', body.slice(6).trim(), 'PROXY', 'no-resolve'];
    } else if (/^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(body)) {
      rule = ['DOMAIN-SUFFIX', escapeRuleValue(body), 'PROXY'];
    } else {
      throw new Error('无法识别的白名单规则：' + line);
    }
    target.push(rule.join(','));
  }
  return { direct, proxy };
}

function buildRules(content) {
  const { direct, proxy } = parseWhitelist(content);
  // 顺序：本地/内网直连 -> 用户强制直连 -> 用户白名单代理 -> 兜底直连
  const base = [
    'DOMAIN-SUFFIX,localhost,DIRECT',
    'DOMAIN-KEYWORD,.local,DIRECT',
    'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
    'IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
    'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
    'IP-CIDR,169.254.0.0/16,DIRECT,no-resolve',
    'IP-CIDR,100.64.0.0/10,DIRECT,no-resolve'
  ];
  return base.concat(direct, proxy, ['MATCH,DIRECT']);
}

module.exports = { DEFAULT_WHITELIST, ensureWhitelist, saveWhitelist, parseWhitelist, buildRules };

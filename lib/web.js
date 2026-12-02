'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { ROOT, loadConfig, saveConfig } = require('./config');
const core = require('./core');
const sub = require('./subscription');
const rules = require('./rules');
const { generate } = require('./generator');

const WEB_DIR = path.join(ROOT, 'web');
const DIST_DIR = path.join(WEB_DIR, 'dist');
const HTML_PATH = path.join(DIST_DIR, 'index.html');

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString('utf8');
  if (!s) return {};
  try { return JSON.parse(s); } catch (_) { throw new Error('请求体不是合法 JSON'); }
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  try {
    if (p === '/api/status' && method === 'GET') return json(res, 200, await core.status());

    if (p === '/api/version' && method === 'GET') {
      const r = await core.api('/version');
      if (!r.ok) throw new Error('内核 API HTTP ' + r.status);
      return json(res, 200, await r.json());
    }

    if (p === '/api/connections' && method === 'GET') {
      const r = await core.api('/connections');
      if (!r.ok) throw new Error('内核 API HTTP ' + r.status);
      return json(res, 200, await r.json());
    }

    if (p === '/api/connections' && method === 'DELETE') {
      const r = await core.api('/connections', 'DELETE');
      return json(res, 200, { ok: r.ok, status: r.status });
    }

    if (p.startsWith('/api/connections/') && method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/api/connections/'.length));
      if (!id) throw new Error('缺少连接 ID');
      const r = await core.api('/connections/' + encodeURIComponent(id), 'DELETE');
      return json(res, 200, { ok: r.ok, status: r.status });
    }

    if (p === '/api/nodes' && method === 'GET') {
      const list = await core.nodes();
      return json(res, 200, { nodes: list, selected: (await core.status()).selected });
    }

    if (p === '/api/select' && method === 'POST') {
      const b = await readBody(req);
      if (!b.name) throw new Error('缺少 name');
      return json(res, 200, await core.selectNode(b.name));
    }

    if (p === '/api/whitelist' && method === 'GET') {
      return json(res, 200, { content: rules.ensureWhitelist() });
    }

    if (p === '/api/whitelist' && method === 'POST') {
      const b = await readBody(req);
      if (typeof b.content !== 'string') throw new Error('缺少 content');
      rules.parseWhitelist(b.content); // 校验语法
      rules.saveWhitelist(b.content);
      const gen = generate();
      if ((await core.status()).running) {
        // 规则写盘后通知内核热重载配置，保持当前连接不中断
        await core.api('/configs', 'PUT', { path: gen.file });
        await core.api('/proxies/PROXY', 'PUT', { name: gen.selected });
      }
      return json(res, 200, { ok: true, rules: gen.rules, reloaded: true });
    }

    if (p === '/api/subscription' && method === 'GET') {
      const cfg = loadConfig();
      const cached = sub.loadCached();
      return json(res, 200, {
        type: cfg.subscription.type,
        source: cfg.subscription.source,
        nodeCount: cached ? cached.nodes.length : 0
      });
    }

    if (p === '/api/subscription/import' && method === 'POST') {
      const b = await readBody(req);
      if (!b.source) throw new Error('缺少 source');
      return json(res, 200, await sub.importSource(b.source));
    }

    if (p === '/api/subscription/update' && method === 'POST') {
      // 更新配置前先停掉内核，避免热重载歧义
      const st = await core.status();
      if (st.running) await core.stop({ restoreProxy: false });
      const result = await sub.update();
      generate();
      return json(res, 200, result);
    }

    if (p === '/api/start' && method === 'POST') {
      const b = await readBody(req);
      const result = await core.start();
      if (b.systemProxy) core.setSystemProxy(true);
      return json(res, 200, result);
    }

    if (p === '/api/stop' && method === 'POST') {
      return json(res, 200, await core.stop());
    }

    if (p === '/api/system-proxy' && method === 'POST') {
      const b = await readBody(req);
      return json(res, 200, core.setSystemProxy(!!b.enabled));
    }

    if (p === '/api/config' && method === 'GET') {
      const cfg = loadConfig();
      return json(res, 200, {
        corePath: cfg.corePath, mixedPort: cfg.mixedPort, apiPort: cfg.apiPort,
        webPort: cfg.webPort, selectedNode: cfg.selectedNode,
        coreExists: fs.existsSync(cfg.corePath)
      });
    }

    if (p === '/api/config' && method === 'POST') {
      const b = await readBody(req);
      const cfg = loadConfig();
      if ((await core.status()).running) throw new Error('请先停止连接再修改配置');
      for (const k of ['mixedPort', 'apiPort', 'webPort']) {
        if (b[k] !== undefined) {
          const v = Number(b[k]);
          if (!Number.isInteger(v) || v < 1024 || v > 65535) throw new Error(k + ' 必须是 1024-65535 的整数');
          cfg[k] = v;
        }
      }
      if (b.corePath) cfg.corePath = b.corePath;
      saveConfig(cfg);
      return json(res, 200, { ok: true, config: cfg });
    }

    return json(res, 404, { error: 'Not found' });
  } catch (err) {
    return json(res, 400, { error: err.message || String(err) });
  }
}

function createServer() {
  return http.createServer(async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://127.0.0.1'); } catch (_) {
      return json(res, 400, { error: 'bad url' });
    }
    if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
    if (url.pathname === '/favicon.svg' || url.pathname === '/favicon.ico') {
      const name = url.pathname.slice(1);
      try {
        const buf = fs.readFileSync(path.join(ROOT, 'web', name));
        res.writeHead(200, {
          'Content-Type': name.endsWith('.svg') ? 'image/svg+xml' : 'image/x-icon',
          'Cache-Control': 'no-store'
        });
        return res.end(buf);
      } catch (_) {
        res.writeHead(404);
        return res.end('Not found');
      }
    }
    if (url.pathname.startsWith('/assets/')) {
      const rel = decodeURIComponent(url.pathname.slice('/assets/'.length));
      const file = path.resolve(DIST_DIR, 'assets', rel);
      if (!file.startsWith(path.join(DIST_DIR, 'assets') + path.sep)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const types = {
        '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon', '.png': 'image/png', '.woff2': 'font/woff2',
        '.woff': 'font/woff', '.map': 'application/json'
      };
      try {
        const buf = fs.readFileSync(file);
        res.writeHead(200, {
          'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable'
        });
        return res.end(buf);
      } catch (_) {
        res.writeHead(404);
        return res.end('Not found');
      }
    }
    if (url.pathname.startsWith('/vendor/')) {
      const vendorRoot = path.join(ROOT, 'web', 'vendor');
      const rel = decodeURIComponent(url.pathname.slice('/vendor/'.length));
      const file = path.resolve(vendorRoot, rel);
      if (!file.startsWith(vendorRoot + path.sep)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const types = {
        '.css': 'text/css', '.woff2': 'font/woff2', '.js': 'text/javascript',
        '.svg': 'image/svg+xml', '.png': 'image/png'
      };
      try {
        const buf = fs.readFileSync(file);
        res.writeHead(200, {
          'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=86400'
        });
        return res.end(buf);
      } catch (_) {
        res.writeHead(404);
        return res.end('Not found');
      }
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      try {
        const html = fs.readFileSync(HTML_PATH);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html);
      } catch (err) {
        res.writeHead(500);
        return res.end('无法读取页面：' + err.message);
      }
    }
    res.writeHead(404);
    res.end('Not found');
  });
}

function startWeb(port) {
  const cfg = loadConfig();
  const p = port || cfg.webPort;
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(p, '127.0.0.1', () => resolve({ server, port: p, url: 'http://127.0.0.1:' + p }));
  });
}

module.exports = { createServer, startWeb };

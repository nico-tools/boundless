#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { loadConfig, saveConfig, migrateFromClashVerge, abs, RUNTIME } = require('./lib/config');
const { generate } = require('./lib/generator');
const { ensureWhitelist } = require('./lib/rules');
const core = require('./lib/core');
const sub = require('./lib/subscription');
const { startWeb } = require('./lib/web');

function log(obj) {
  if (typeof obj === 'string') console.log(obj);
  else console.log(JSON.stringify(obj, null, 2));
}
function fail(msg) {
  console.error('错误：' + msg);
  process.exitCode = 1;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  fs.mkdirSync(RUNTIME, { recursive: true });
  loadConfig();
  ensureWhitelist();

  switch (cmd) {
    case 'init': {
      log(migrateFromClashVerge());
      const cfg = loadConfig();
      if (cfg.subscription.source) {
        try {
          const r = await sub.update();
          log({ 节点数: r.nodes.length, 当前节点: r.selected, 来源: r.source });
        } catch (e) {
          log({ 提示: '在线拉取失败，将使用本地缓存（如有）', 原因: e.message });
        }
      }
      break;
    }
    case 'import': {
      if (!args[0]) return fail('用法：node app.js import <订阅URL|本地YAML路径>');
      try {
        const r = await sub.importSource(args[0]);
        log({ 导入成功: true, 节点数: r.nodes.length, 当前节点: r.selected, 类型: r.type });
      } catch (e) { fail(e.message); }
      break;
    }
    case 'update': {
      try {
        const r = await sub.update();
        log({ 更新成功: true, 节点数: r.nodes.length, 当前节点: r.selected });
      } catch (e) { fail(e.message); }
      break;
    }
    case 'nodes': {
      const list = await core.nodes();
      const st = await core.status();
      if (!list.length) return fail('没有节点，请先运行 init 或 import');
      list.forEach((n, i) => console.log((n === st.selected ? '* ' : '  ') + (i + 1) + '. ' + n));
      break;
    }
    case 'select': {
      if (!args[0]) return fail('用法：node app.js select <节点名称>（名称含空格请加引号）');
      try { log(await core.selectNode(args[0])); } catch (e) { fail(e.message); }
      break;
    }
    case 'start': {
      try {
        const r = await core.start();
        log(r.already ? '已在运行' : '已启动', r);
        if (args.includes('--system-proxy')) log(core.setSystemProxy(true));
      } catch (e) { fail(e.message); }
      break;
    }
    case 'stop': {
      log(await core.stop());
      break;
    }
    case 'status': {
      log(await core.status());
      break;
    }
    case 'system-proxy': {
      if (!['on', 'off'].includes(args[0])) return fail('用法：node app.js system-proxy on|off');
      log(core.setSystemProxy(args[0] === 'on'));
      break;
    }
    case 'whitelist': {
      log(ensureWhitelist());
      log('\n规则文件：' + abs('whitelist.txt'));
      break;
    }
    case 'regen': {
      try { log(generate()); } catch (e) { fail(e.message); }
      break;
    }
    case 'web': {
      const cfg = loadConfig();
      if (cfg.autoStartCoreWithWeb) {
        try { await core.start(); } catch (e) { console.error('内核自动启动失败：' + e.message); }
      }
      try {
        const r = await startWeb(args[0] ? Number(args[0]) : undefined);
        log('管理页面：' + r.url);
        log('服务监听 127.0.0.1，仅本机可访问。按 Ctrl+C 停止 Web 服务，内核会一起停止并恢复系统代理。');

        // Web 服务与内核同生共死：进程退出时停内核并恢复系统代理。
        // 必须用同步清理：Windows 下 Ctrl+C / taskkill 触发的 exit 事件
        // 不会等待 Promise，异步 stop() 里的清理会来不及执行。
        let closing = false;
        const cleanup = () => {
          if (closing) return { stopped: false };
          closing = true;
          try { return core.stopSync(); }
          catch (e) { console.error('停止内核失败：' + e.message); return { stopped: false }; }
        };
        const shutdown = (sig) => {
          log('收到 ' + sig + '，正在停止内核并恢复系统代理…');
          const s = cleanup();
          log(s.stopped ? '内核已停止，系统代理已恢复' : '内核未在运行');
          process.exit(0);
        };
        process.on('SIGINT', () => shutdown('SIGINT'));
        process.on('SIGTERM', () => shutdown('SIGTERM'));
        process.on('SIGBREAK', () => shutdown('SIGBREAK'));
        process.on('exit', () => { cleanup(); });
      } catch (e) {
        try { core.stopSync(); } catch (_) { /* 内核可能未启动 */ }
        fail('Web 服务启动失败：' + e.message);
      }
      break;
    }
    default: {
      log(`boundless - 轻量代理（白名单模式）

用法：
  node app.js init                       从当前 Clash Verge 配置迁移订阅和节点
  node app.js import <URL|文件>           导入 Clash YAML 订阅
  node app.js update                     更新订阅（会停止内核后重建配置）
  node app.js nodes                      列出节点，* 为当前选择
  node app.js select <名称>               切换节点（内核运行时即时生效）
  node app.js start [--system-proxy]     启动内核
  node app.js stop                       停止内核并恢复系统代理
  node app.js status                     查看状态
  node app.js system-proxy on|off        开关系统代理（自动带内网绕过）
  node app.js whitelist                  查看/编辑规则文件位置
  node app.js regen                      重新生成 mihomo 配置
  node app.js web [端口]                 启动管理页面与内核（退出时一起停止，默认 9090）

配置文件：${abs('config.json')}
规则文件：${abs('whitelist.txt')}
运行目录：${RUNTIME}`);
    }
  }
}

main().catch(e => fail(e.stack || e.message));

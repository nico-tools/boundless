# 无界（boundless）— 轻量代理

一个只做三件事的本地代理小应用：

1. 启动 / 停止一个本地代理连接（使用项目自带的 `bin/mihomo.exe` 官方内核，不依赖 Clash Verge 安装状态）
2. 复用现有 Clash Verge 订阅，支持导入、更新、选择节点
3. **白名单模式**：只有命中规则的域名 / IP 走代理，其他所有流量直连

设计目标：替代 Clash Verge 那套 TUN + DNS 劫持 + 多层 merge/script 叠加的方案。默认不碰系统 DNS、不开 TUN、不改 Hosts，白名单之外的流量原样直连，避免内部服务不可达和正常站点被代理导致的反复登录。

管理页使用 **React + Vite + Tailwind CSS + shadcn/ui** 组件，neutral 黑白灰深色主题。源码在 `web/src/`，构建产物已提交在 `web/dist/`，由 `node app.js web` 直接托管——**运行/启动不需要 Node 依赖或构建**，只有修改前端源码时才需要 `cd web && npm install && npm run build`。全部资源本地化，不依赖 CDN。

## 快速开始

```bash
# 1. 从当前 Clash Verge 配置迁移订阅和节点（只需一次）
node app.js init

# 2. 启动本地管理页面（默认 9090 端口，浏览器打开提示的地址）
node app.js web

# 在页面上：选节点 → 启动连接 → 按需开启系统代理 → 编辑白名单
```

或者纯命令行：

```bash
node app.js start --system-proxy   # 启动并开启系统代理
node app.js stop                   # 停止并自动恢复原来的系统代理设置
node app.js status
```

`web` 命令会同时拉起内核；**Web 服务与内核同生共死**——按 Ctrl+C 停止 Web 服务时会自动停掉内核并恢复系统代理，不留后台进程。不想连内核只开页面，把 `config.json` 的 `autoStartCoreWithWeb` 设为 `false`，再用 `node app.js start` 手动启动内核（这种情况 Ctrl+C 不会去停一个不是本服务拉起的内核）。

### Dock 启动（可选）

如需注册到本机 Dock（`%APPDATA%\dock\config.json`），分组"网络"，名称"无界"（标识 `boundless`）。点 Dock 卡片上的启动按钮即可，Dock 会：

- 在项目目录下执行 `node app.js web`
- 用端口 9090 做健康检查，显示运行状态
- 停止时先执行 `stopCommand`（`node app.js stop`，正常停内核并恢复系统代理），再终止 Web 进程

`autoStart` 设为 `false`——代理需要你手动点启动，不会开机自动连。想改成开机自动启动，在 Dock 里编辑该应用勾选 autoStart。

不用 Dock 也可以直接双击 `start.cmd`，效果一样。

需要 Node.js 18+（项目实测环境为 Node 22）。内核使用 **mihomo 官方 v1.19.34** Windows amd64 二进制，放在 `bin/mihomo.exe`，**卸载 Clash Verge 不影响本应用**。

内核来源：[MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo) GitHub release 的 `mihomo-windows-amd64-v1.19.34.zip`，解压后把 `mihomo-windows-amd64.exe` 改名为 `mihomo.exe` 放进 `bin/`。未做任何修改。想更新内核，重复这个过程替换 `bin/mihomo.exe` 即可（先停内核再替换）。

## 配置项

全部在 `config.json`，改完需重启内核：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `corePath` | `bin/mihomo.exe` | 内核可执行文件，项目内自带；换内核时改这里 |
| `mixedPort` | `7897` | 本地 HTTP/SOCKS5 混合端口，系统和浏览器代理指向它 |
| `apiPort` | `9097` | mihomo 内部控制端口，仅绑定 127.0.0.1 |
| `webPort` | `9090` | 本管理页面端口，仅绑定 127.0.0.1 |
| `systemProxy` | `false` | 上次系统代理开关状态；不要手改，用命令或页面操作 |
| `autoStartCoreWithWeb` | `true` | `web` 命令是否自动拉起内核 |
| `bypass` | 内网段列表 | 开启系统代理时写入 Windows 绕过列表，保证内网直连 |
| `subscription.type` | `url` / `file` | 订阅来源类型 |
| `subscription.source` | 现有订阅 URL | 订阅地址或本地 YAML 路径 |
| `subscription.cacheFile` | `runtime/subscription.yaml` | 订阅缓存；在线拉取失败时用它 |
| `selectedNode` | 当前节点名 | 用 `select` 命令改，不要手改 |
| `secret` | 随机生成 | 内部控制 API 的 Bearer Token，首次运行自动生成 |

`whitelist.txt` 是白名单规则，语法和示例见文件内注释。

## 使用方式

### 修改管理页前端

源码在 `web/src/`，构建产物在 `web/dist/`。改完源码后重新构建：

```bash
cd web
npm install        # 仅在首次或依赖变更时需要
npm run build      # 输出到 web/dist/
node ../app.js web # 重启 Web 服务加载新产物
```

运行时（Dock、`start.cmd`、`node app.js web`）只读取 `web/dist/`，不需要 `node_modules`，也不需要联网。

### 节点

```bash
node app.js nodes                    # 列出所有节点，* 为当前
node app.js select "日本-TY-3-流量倍率:0.6"   # 内核运行时即时切换，无需重启
node app.js import <订阅URL|本地YAML路径>
node app.js update                   # 重新拉取订阅；会先停内核再重建配置
```

页面上的节点列表点击「选择」效果相同。

### 白名单规则

只在 `whitelist.txt` 中列出的目标走代理，其余全部直连。内置直连优先级最高：localhost、`.local` 域、全部私有网段（10/8、172.16/12、192.168/16、169.254/16、100.64/10）。

常用写法：

```
+google.com                # 域名及所有子域
=example.com               # 仅精确域名
~keyword                   # 域名包含关键词
ip:1.2.3.4                 # 单个 IP
cidr:10.0.0.0/8            # IP 段
geosite:google             # 域名分类（需 geosite.dat，会自动从 Clash Verge 复制）
geoip:us                   # IP 分类（需 geoip.dat）
direct:+.corp.example.com  # 强制直连，用于内部服务
```

管理页「白名单」Tab 是结构化编辑器，不是纯文本框：按类型（后缀 / 精确 / 关键词 / IP / IP 段 / 域名分类 / IP 分类 / 强制直连）选择后输入目标，回车或点「添加」即可。每条规则带启用开关（等价于注释 / 取消注释）和删除按钮；文件原有注释与空行收在底部「文件注释与空行」折叠区，展开后可管理。改动后显示「未保存」徽章，点「保存并生效」才写入 `whitelist.txt` 并热重载，「重新载入」丢弃改动。复杂规则可切到「文本编辑」直接改原文。

保存后内核热重载，不用断线重启。空的白名单 = 全部直连，此时应用等于没开。

### 系统代理

```bash
node app.js system-proxy on
node app.js system-proxy off
```

开启时会先备份当前代理设置到 `runtime/proxy-backup.json`，写入 `ProxyServer=127.0.0.1:7897` 和带内网绕过的 `ProxyOverride`。`stop` 命令自动恢复备份。页面上的「开启系统代理」按钮同理。

**这个开关用 Windows 注册表 API（`reg.exe`），在某些受限终端 / 沙箱环境下会被拦截。拦截时命令会报错，此时请手动到 Windows 设置 → 网络和 Internet → 代理，把地址设为 `127.0.0.1`、端口 `7897`，并填写绕过列表。**

### 实时请求

管理页「实时请求」每秒从内核 `/connections` 拉取活动连接，显示目标域名、协议、命中规则、实际链路、上下行字节数，支持单条断开和全部断开。表格按开始时间只显示最近 10 条，顶部「活动连接」仍统计全部；连接关闭后进入「最近关闭」，保留最后 30 条及最终流量、耗时。服务端通过 `/api/connections` 转发，内核密钥不会暴露给浏览器。

## 边界情况与已知限制

| 情况 | 表现 / 处理 |
|---|---|
| 订阅 URL 返回 403 或超时 | 自动使用 `runtime/subscription.yaml` 缓存，不会导致内核启动失败；页面会显示来源 |
| 订阅是纯 `ss://` / `vmess://` 链接列表 | 不支持，会明确报错。本应用只接受 Clash YAML。先在别处转成 YAML 再 import |
| 订阅中节点为 `proxy-providers` | 支持，会保留原始 provider 块并加入 select 组 |
| 端口被占用 | 启动前检测，直接报出端口和占用情况，不静默失败 |
| 内核路径不存在 | 启动时报错并提示修改 `corePath`；`init` 会尝试从 Clash Verge 安装目录补拷一份并重命名为 `bin/mihomo.exe`（降级方案，版本为 v1.19.29，建议换回官方版） |
| 卸载了 Clash Verge | 不影响本应用：内核、订阅缓存、geo 数据都已复制到项目内。只有在线更新订阅时如果订阅链接本身依赖 Clash Verge 的环境才会失败，此时用缓存 |
| 白名单规则语法错误 | 保存时校验并拒绝，不会写入坏配置 |
| 内部服务无法访问 | 私有网段已内置直连。若有公网域名的内部服务，加 `direct:` 规则 |
| 站点反复要求登录 | 通常是出口 IP 频繁变化或站点被误代理。固定一个节点、把该站点从白名单移除（改直连）即可 |
| TUN 模式 | 不提供。这是刻意设计——TUN 会接管全局流量，正是内部服务异常的常见来源 |
| DNS 劫持 | 不启用，DNS 完全交给操作系统，内部域名解析不受影响 |
| `update` 后内核状态 | 更新订阅会停止内核（避免新旧配置混用），需要手动 `start` |
| 代理仅支持 HTTP  CONNECT / SOCKS5 | 不走白名单的 UDP 直接由系统发出；白名单内的 UDP 由节点类型决定（trojan/ss 等支持 UDP 的协议） |
| 系统代理影响范围 | 只改当前用户（HKCU）的 WinINET 设置；不改 `netsh winhttp`，不影响系统服务 |
| IPv6 | 内核配置中关闭；如需 IPv6 节点请改生成的 `runtime/mihomo.yaml`（下次 regen 会覆盖） |

## 文件结构

```
app.js                 命令行入口
bin/mihomo.exe         官方 mihomo v1.19.34 内核（58MB，可独立替换）
assets/icon.svg        应用图标矢量源文件
assets/icon.ico        多尺寸 Windows 图标（16/32/48/64/128/256）
assets/icon-256.png    图标预览 PNG
assets/render_icon.py  重新生成 ICO/PNG 的脚本
lib/config.js          配置读写、从 Clash Verge 迁移
lib/subscription.js    订阅拉取、解析、缓存
lib/rules.js           白名单语法解析与规则生成
lib/generator.js       生成极简 mihomo 配置
lib/core.js            内核进程管理、系统代理、热重载
lib/web.js             HTTP 服务和 API
web/src/               React 源码（shadcn 组件在 src/components/ui，白名单编辑器 WhitelistEditor.jsx）
web/dist/              构建产物（已提交，运行时直接用）
web/index.html         Vite 入口（开发用）
web/package.json       前端依赖与构建脚本
web/vendor/tabler/     旧版 Tabler 资源（已不再使用，可删）
whitelist.txt          白名单（可编辑）
config.json            配置（首次运行自动生成）
runtime/               生成配置、日志、PID、订阅缓存
```

## 实测记录

在本机验证通过：迁移订阅得到 31 个节点；内核启动后 API 就绪；Google（白名单内）经代理返回 200 约 0.96s；百度（白名单外）直连返回 200 约 0.08s；节点即时切换生效；Web 页面和 API 正常；白名单保存后热重载 HTTP 204 且规则立即生效；停止内核后状态恢复。

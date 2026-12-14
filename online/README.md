# 黑箱竞拍 · 线上联机版

## 已上线地址

**https://blackbox-auction-online.lihongda51162730.workers.dev**

直接打开即可创建房间；把 `?room=房间码` 或 4 位房间码发给朋友。线上版由 Cloudflare Workers + Durable Objects 托管，使用 `wss://`。

同一场暗标联机：2–4 名真人进同一个房间，看到同一个货柜和估值，轮流出价；不足 4 人时由 AI 补位。原有单文件单机版 `黑箱竞拍_完整版.html` 保持不变，不需要服务器。

## 本地运行

```bash
npm install
npm start
# 打开 http://localhost:3000
```

改端口：PowerShell 里 `$env:PORT=3100; npm start`，或 Linux `PORT=3100 npm start`。

本机开两个浏览器窗口（普通窗口 + 无痕窗口），一个创建房间，另一个输入 4 位房间码加入。

## 部署到 Render（免费计划）

> Render 现在可能要求绑定信用卡才能创建服务；如果不想绑卡，直接用下面的 Cloudflare 部署方式，免费且不需要卡。

1. 把整个项目推到 GitHub（仓库根目录要有 `package.json`、`online/`、`game/assets/`）。
2. Render 控制台 → New → Blueprint，选这个仓库；根目录的 `render.yaml` 会创建 Web Service。
3. 或者手动 New → Web Service：Build Command `npm install`，Start Command `node online/server.js`，Node 版本 20。
4. 部署完成后打开 `https://<服务名>.onrender.com`；客户端自动使用 `wss://`，不需要改代码。

Render 免费实例会休眠，第一次打开可能要等几十秒；同一个房间的人必须连到同一个实例。

## 部署到 Railway

1. Railway 控制台 → New Project → Deploy from GitHub repo，选同一个仓库。
2. Railway 会读取根目录 `package.json`；启动命令是 `npm start`（等价于 `node online/server.js`）。
3. Settings → Networking → Generate Domain，得到公网 URL。

## 部署到 Cloudflare Workers（当前使用方式）

项目已经包含 `wrangler.toml`、`cloudflare/worker.js`、`cloudflare/catalog.js`（从单机版数据生成），并把图片复制到 `online/public/assets/`。

```bash
npm install
wrangler deploy
```

当前账号的 workers.dev 子域是 `lihongda51162730`，部署后得到的地址就是上面的已上线地址。Worker 用 Durable Object 保存房间和 WebSocket 连接，免费计划可运行；不依赖信用卡。

如果换账号部署：先 `wrangler login`，然后按 Wrangler 提示注册 workers.dev 子域；Worker 名称可在 `wrangler.toml` 里改。

## 房间规则

- 入场费按场次先付，未中标不退；成交后另算佣金 15%–22% 与交割费 5%–10%。
- 每轮所有人同时暗标，最高价拿走货柜；下一轮最低价 = 上一轮最高价 + ¥100。
- 每轮亮标后自动进入下一轮；前两轮不会提前结束，最后一轮定输赢。
- 开箱时行情倍率 ×0.25–×3.5，也可能出现一件大漏；赢家按真实开箱价值扣佣金/交割费算净收益。
- 率先达到 ¥3,000,000 或最后一个没破产（现金 < ¥10,000）的人获胜。
- 房主选择场次；房主离线会自动把房主转给下一位在线真人。

## 已知边界

- 房间和余额只存在服务器内存；**服务重启 / Durable Object 被回收会丢房间**。要长期保存，需要接数据库或 Durable Object 持久化存储。
- 目前没有账号、登录、匹配大厅、观战、聊天输入、防作弊和反代（生产级需要这些）；房间码是进入凭证。
- 不是原单机存档的续接：联机房间是独立的 ¥400,000 起步世界，不读写单机存档。
- 第一版联机先接入核心同场暗标、费用、AI 补位、行情/大漏和目标/破产；角色技能、付费抽检、每日任务、图鉴、强化暂未接入。
- 只用了 Node + `ws`；没有数据库、没有额外构建步骤。

## 主要文件

- `online/server.js`：HTTP 静态服务 + WebSocket 房间服务器（权威状态、计时、AI 补位、费用/行情结算）。
- `online/public/index.html` / `online.css` / `online.js`：联机客户端。
- `package.json` / `render.yaml` / `Procfile`：部署配置。

## 验证

本机用 Node WebSocket 客户端和真实浏览器测过：

- 创建/加入房间、4 人补位、房主开场、暗标、亮标、三轮结算；
- 余额精确按入场费、佣金、交割费、行情倍率变化；
- 非房主不能开场；断线重连后座位恢复。

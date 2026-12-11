<div align='center'>
  <h1><strong>Next WS</strong></h1>
  <i>Add support for WebSockets in Next.js app directory</i><br>
  <code>npm install next-ws ws</code>
</div>

<div align='center'>
  <img alt='package version' src='https://img.shields.io/npm/v/next-ws?label=version'>
  <img alt='total downloads' src='https://img.shields.io/npm/dt/next-ws'>
  <br>
  <a href='https://github.com/k0d13/next-ws'><img alt='next-ws repo stars' src='https://img.shields.io/github/stars/k0d13/next-ws?style=social'></a>
  <a href='https://github.com/k0d13'><img alt='k0d13 followers' src='https://img.shields.io/github/followers/k0d13?style=social'></a>
  <a href='https://discord.gg/B2rEQ9g2vf'><img src='https://discordapp.com/api/guilds/829836158007115806/widget.png?style=shield' alt='discord shield'/></a>
</div>

## 本 fork：npm 与 ESA PCG 构建

在仓库根目录执行，要求 Node.js 22.16+、npm 10+：

```bash
npm install
npm run build
npm start
```

上面的命令用于本地常驻 Node 服务。根构建转发到 `examples/custom-server`，由该应用的 `prebuild` 先编译本地插件，再 patch 应用实际加载的 Next.js，最后用 Webpack 构建；应用输出位于 `examples/custom-server/.next`。`npm start` 从根目录启动同一个示例，`npm run build:library` 仅构建插件。

ESA 自动 PCG 构建的配置为：框架预设 `-`，根目录 `examples/custom-server`，安装命令 `npm install`，构建命令 `npm run build`。不要留空根目录：聚合仓库根不是 Next.js 应用。平台须保留完整仓库，应用仍通过 `file:../..` 使用根目录插件，不能只上传该子目录。

应用的 `next.config.mjs` 声明 standalone 产物及本地插件追踪范围。使用 Webpack 是为了避开 Turbopack 在 standalone 追踪中遇到本地 self-link 的循环错误。没有将应用迁到根目录，也没有更换插件源码。

安装会自动编译插件并执行 patch，不依赖 pnpm，也不自动安装 Git hooks。为兼容 Node.js 22.16.0，固定 `tsdown@0.21.0` 与 `typescript@5.9.3`，并显式使用该版本自带的 `unrun` 加载构建配置，不依赖 Node 原生 TypeScript 支持。npm workspace 仅包含 custom-server；其他原始示例保留为上游参考。`.npmrc` 使用公共 npm registry，并明确包含构建需要的 devDependencies，避免平台设置 `NODE_ENV=production` 后漏装构建工具。

构建后执行 `npm run test:smoke` 可检查锁定依赖的 Node.js 22.16.0 要求，并验证本地 HTTP 页面、WS 回显和关闭握手。使用 `EXPECTED_NODE_VERSION=22.16.0 npm run test:smoke` 会额外断言测试实际使用该版本，不把新版 Node 的通过结果当作兼容验证。

### PCG 为什么仍使用 custom-server

`esa-pcg-cli@0.2.1-beta.5` 默认生成的 `node-listener` 入口只处理 HTTP，不监听 WebSocket Upgrade。应用的 `postbuild` 在 PCG prepare/build 成功后，把 standalone 应用、静态资源、插件及 custom-server 运行依赖纳入 `.esa`，将 metadata 入口类型设置为该 CLI 支持的 `standalone-server`；再由平台照常执行 PCG package。最终 `.pcg/output/fc/start.mjs` 导入编译后的 custom-server，HTTP 和 WS 共用一个监听端口，不需要在平台另外填写 `server.ts` 入口。

普通 `npm run build` 不执行 PCG staging，也不读取旧的 `.esa`。此自定义运行入口不使用 OpenNext 的运行期缓存桥接；不要用该压测示例验收 PCG 远程 ISR、标签失效或图片优化。它仍要求常驻 Node 进程及入口转发 WebSocket Upgrade，本地产物通过不等于 ESA 云端网关已验证。升级 PCG CLI 需重新验证 prepare 的 hooks、metadata 与生成入口契约。

`PCG_CLI=/绝对路径/esa-pcg-cli/dist/bin/cli.js EXPECTED_NODE_VERSION=22.16.0 npm run test:pcg` 会在 `.validation` 中建立完整隔离副本，从应用子目录执行安装及 PCG prepare/build/package，并在移开源码后运行独立产物检查 HTTP、静态资源和标准 WS。未设置 `PCG_CLI` 时该测试明确跳过，不代表 PCG 通过；测试工具不加入应用依赖。

## 🤔 About

`next-ws` is a simple package that adds WebSocket support to your Next.js app directory. With `next-ws`, you no longer need to create a separate WebSocket server to handle WebSocket connections. Instead, you can handle WebSocket connections directly in your Next.js API routes.

> [!IMPORTANT]  
> Next WS is designed for use in server-based environments. It is not suitable for serverless platforms like Vercel, where WebSocket servers are not supported. Furthermore, this plugin is built for the app directory and does not support the older pages directory.

## 🏓 Table of Contents

- [📦 Installation](#-installation)
- [🚀 Usage](#-usage)
- [🌀 Examples](#-examples)
- [🔒 HTTPS and `wss://`](#-https-and-wss)
- [🧪 Development](#-development)

## 📦 Installation

next-ws supports Next.js 15 and 16, on Node.js 20.9 or later.

To set up a WebSocket server with `next-ws`, you need to patch your local Next.js installation. `next-ws` simplifies this process by providing a CLI command that handles the patching for you. Follow these steps to get started:

1. **Install Dependencies**: Use your preferred package manager to install `next-ws` and its peer dependency `ws`:

   ```bash
   npm install next-ws ws
   pnpm add next-ws ws
   yarn add next-ws ws
   ```

2. **Add Prepare Script**: Add the following `prepare` script to your `package.json`. The `prepare` script is a lifecycle script that runs automatically when you run `npm install`, ensuring that your Next.js installation is patched with `next-ws` every time you install it:

   ```json
   {
     "scripts": {
       "prepare": "next-ws patch"
     }
   }
   ```

## 🚀 Usage

Handle WebSocket connections in any route file in the app directory by exporting an `UPGRADE` function. It runs once for each new connection.

```ts
// app/api/rooms/[room]/route.ts

import type { NextRequest } from 'next/server';
import type { WebSocket, WebSocketServer } from 'ws';

export async function UPGRADE(
  client: WebSocket,
  server: WebSocketServer,
  request: NextRequest,
  context: RouteContext<'/api/rooms/[room]'>,
) {
  const { room } = await context.params;
  client.on('message', (message) => client.send(`${room}: ${message}`));
}
```

| Argument  | What it is                                                                                  |
| --------- | ------------------------------------------------------------------------------------------- |
| `client`  | The connection, a `WebSocket` from [`ws`](https://github.com/websockets/ws).                |
| `server`  | The `WebSocketServer` every connection belongs to, `server.clients` lists all of them.      |
| `request` | The upgrade request as a `NextRequest`, with its URL, headers and cookies.                  |
| `context` | Route parameters in `context.params`, such as `{ room: 'general' }` for `/rooms/[room]/ws`. |

`context` has the same shape as for any route handler, so the global `RouteContext` type Next.js generates (Next.js 15.5 and later) fits it, and `params` is a promise to `await`. On older versions, import `RouteContext` from `next-ws/server` instead. For code written for next-ws 2, the parameters can still be read straight off `context.params` without awaiting.

`UPGRADE` can `await` before it listens for messages, such as to check a session. Messages the client sends in the meantime are held until it adds a `message` listener or returns, rather than lost.

Requests to a path without a matching route, or to a route without `UPGRADE`, are refused with a `404`. With a custom server, upgrades to paths that are not routes are left for its own `upgrade` listeners instead. If `UPGRADE` throws, the connection is closed with code `1011`.

### Headers and cookies

`headers()` and `cookies()` from `next/headers` work inside `UPGRADE`, and inside any event listener it adds, so authentication works the way it does in a page:

```ts
import { cookies } from 'next/headers';

export async function UPGRADE(client: WebSocket) {
  const session = await getSession((await cookies()).get('session')?.value);
  if (!session) return client.close(1008, 'Unauthorised');
  // ...
}
```

### Rooms and sending from anywhere on the server

Put clients in rooms with `join()`, and send to everyone in a room with `broadcast()`. Clients leave every room when they close. Server actions and route handlers run in the same process as the WebSocket server, so they can broadcast too:

```ts
// app/api/rooms/[room]/route.ts
import { broadcast, join } from 'next-ws/server';

export async function UPGRADE(client: WebSocket, server: WebSocketServer, request: NextRequest) {
  const room = request.nextUrl.pathname;
  await join(client, room);
  // Send every message on to the rest of the room
  client.on('message', (data) => broadcast(room, data.toString(), { except: client }));
}
```

```ts
// app/actions.ts
'use server';

import { broadcast } from 'next-ws/server';

export async function announce(text: string) {
  await broadcast('/api/rooms/general', text);
}
```

| Function                             | What it does                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `join(client, room)`                 | Adds a client to a room. Join only once a client is allowed in.                  |
| `leave(client, room)`                | Removes a client from a room.                                                    |
| `broadcast(room, data, { except }?)` | Sends to every client in a room, on every instance with an adapter.              |
| `getClients(room)`                   | Lists the clients in a room on this instance.                                    |
| `getWebSocketServer()`               | The `WebSocketServer` itself, whose `clients` are every connection on any route. |

### Configuring the WebSocket server

next-ws creates a `WebSocketServer` with the defaults of `ws`, which accept messages of up to 100 MiB. To change its options, set your own in `instrumentation.ts`, which Next.js runs before next-ws accepts any connection:

```ts
// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { setWebSocketServer } = await import('next-ws/server');
  const { WebSocketServer } = await import('ws');
  setWebSocketServer(new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 }));
}
```

### Custom servers

With a custom server, create the HTTP and WebSocket servers yourself and hand them to next-ws before Next.js starts:

```ts
import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import next from 'next';
import { setHttpServer, setWebSocketServer } from 'next-ws/server';
import { WebSocketServer } from 'ws';

// The `next` CLI sets this up itself, a custom server has to do it too
globalThis.AsyncLocalStorage = AsyncLocalStorage;

const httpServer = createServer();
setHttpServer(httpServer);
setWebSocketServer(new WebSocketServer({ noServer: true }));

const app = next({ dev: process.env.NODE_ENV !== 'production' });
await app.prepare();
httpServer.on('request', app.getRequestHandler()).listen(3000);
```

### Running several instances

Clients connected to different servers cannot see each other. An adapter connects the servers through a message broker, such as Redis pub/sub, so that `broadcast()` reaches a room's clients on every instance. Set one with `setAdapter()` in `instrumentation.ts`, or in a custom server before Next.js starts:

```ts
// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { setAdapter } = await import('next-ws/server');
  const { RedisAdapter } = await import('./lib/redis-adapter');
  setAdapter(new RedisAdapter(process.env.REDIS_URL));
}
```

The adapter only carries what you `broadcast()`. next-ws subscribes an instance to a room when its first local client joins, and unsubscribes when the last one leaves.

An adapter implements four methods, and only ever handles strings:

```ts
import type { Adapter } from 'next-ws/server';

class RedisAdapter implements Adapter {
  broadcast(room: string, message: string) {} // Publish to every instance
  subscribe(room: string, handler: (message: string) => void) {} // Start receiving a room
  unsubscribe(room: string) {} // Stop, once the last local client has left
  close() {} // Clean up connections
}
```

See the [multi-instance example](https://github.com/k0d13/next-ws/tree/main/examples/multi-instance) for a complete Redis adapter.

## 🌀 Examples

Each example is a complete app you can copy.

| Example                                                                                | Shows                                                                         |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [Chat](https://github.com/k0d13/next-ws/tree/main/examples/chat)                       | Rooms from route params, sessions from cookies, presence, typing, reconnects. |
| [Live dashboard](https://github.com/k0d13/next-ws/tree/main/examples/live-dashboard)   | Server push on an interval, cleaning up, sending from a server action.        |
| [Custom server](https://github.com/k0d13/next-ws/tree/main/examples/custom-server)     | Your own HTTP server, extra routes and graceful shutdown.                     |
| [Multi-instance](https://github.com/k0d13/next-ws/tree/main/examples/multi-instance)   | Sharing rooms between servers with a Redis adapter.                           |
| [WebSocket proxy](https://github.com/k0d13/next-ws/tree/main/examples/websocket-proxy) | Forwarding connections to another WebSocket server from a catch-all route.    |

## 🔒 HTTPS and `wss://`

Next WS doesn't handle TLS itself. It listens for upgrade requests on the same HTTP server that Next.js uses, so `wss://` works whenever that server is reachable over HTTPS.

**Reverse proxy (recommended):** terminate TLS in nginx, Caddy or your load balancer and forward to `next start` over plain HTTP. Make sure the proxy forwards the `Upgrade` and `Connection` headers.

**Custom server:** create an HTTPS server with your certificate and hand it to Next WS. See the [custom server example](https://github.com/k0d13/next-ws/tree/main/examples/custom-server) for the full setup.

```ts
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { setHttpServer } from 'next-ws/server';

const httpsServer = createServer({
  key: readFileSync('key.pem'),
  cert: readFileSync('cert.pem'),
});
setHttpServer(httpsServer);
```

## 🧪 Development

```bash
pnpm install
pnpm test:unit         # Unit tests and patch snapshots against real Next.js releases
pnpm test:integration  # Real Next.js apps in dev and production, over real WebSockets
pnpm check             # Types, lint, format and unused code
```

The integration tests use Redis when `REDIS_URL` is set, and a small stand-in broker otherwise.

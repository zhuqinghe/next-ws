import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import semver from 'semver';
import { WebSocket } from 'ws';

const root = fileURLToPath(new URL('../', import.meta.url));

// freePort 只为本地测试选择端口，不连接外部目标。
async function freePort() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise((resolveClose, reject) => {
    listener.close((error) => (error ? reject(error) : resolveClose()));
  });
  return port;
}

// waitReady 只接受当前测试启动的服务，不把连接失败当作成功。
async function waitReady(url, child, output) {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      const response = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).ok) return;
    } catch {
      // 启动中的连接拒绝允许继续轮询，有界超时后显示服务日志。
    }
    await delay(100);
  }
  assert.fail(`测试服务未就绪：${output()}`);
}

// stopServer 只终止本测试创建的独立进程组，并等待其退出。
async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  const timer = setTimeout(() => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }, 7000);
  try {
    try { process.kill(-child.pid, 'SIGTERM'); } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
    await exited;
  } finally {
    clearTimeout(timer);
  }
}

test('锁定依赖支持 Node.js 22.16.0', async () => {
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  // 锁文件包含其他平台的可选二进制，只检查 Linux x64 和当前测试平台会安装的依赖。
  const targets = [{ os: 'linux', cpu: 'x64' }, { os: process.platform, cpu: process.arch }];
  const matches = (values, value) => !values || (
    !values.includes(`!${value}`) && (!values.some((item) => !item.startsWith('!')) || values.includes(value))
  );
  const incompatible = Object.entries(lock.packages)
    .filter(([, pkg]) => !pkg.optional || targets.some((target) => matches(pkg.os, target.os) && matches(pkg.cpu, target.cpu)))
    .filter(([, pkg]) => pkg.engines?.node && !semver.satisfies('22.16.0', pkg.engines.node))
    .map(([path, pkg]) => `${path || '<root>'}@${pkg.version}: ${pkg.engines.node}`);
  assert.deepEqual(incompatible, [], '不能仅降低根 engines 声明而保留不兼容依赖');
});

test('所选入口提供真实 HTTP 和标准 WebSocket', { timeout: 45_000 }, async (t) => {
  if (process.env.EXPECTED_NODE_VERSION) {
    assert.equal(process.versions.node, process.env.EXPECTED_NODE_VERSION, '必须使用指定 Node 运行真实服务测试');
  }
  t.diagnostic(`实际测试运行时：Node.js ${process.version}`);
  const port = await freePort();
  const npm = process.env.npm_execpath;
  const entry = process.env.PCG_SMOKE_ENTRY;
  const command = entry || npm ? process.execPath : 'npm';
  const args = entry ? [entry] : npm ? [npm, 'run', 'start'] : ['run', 'start'];
  const child = spawn(command, args, {
    cwd: process.env.SMOKE_START_DIR || root,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOSTNAME: '127.0.0.1', PORT: String(port), NEXT_TELEMETRY_DISABLED: '1' },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => { output = (output + chunk.toString()).slice(-8192); });
  }
  t.after(() => stopServer(child));
  const url = `http://127.0.0.1:${port}`;
  await waitReady(url, child, () => output);

  const page = await fetch(url, { signal: AbortSignal.timeout(5000) });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Custom server/);
  const assetPath = html.match(/(?:src|href)="([^" ]*\/_next\/static\/[^" ]+)"/)?.[1];
  assert.ok(assetPath, '页面必须包含静态资源');
  const asset = await fetch(new URL(assetPath.replaceAll('&amp;', '&'), url), { signal: AbortSignal.timeout(5000) });
  assert.equal(asset.status, 200, '部署产物必须能够提供静态资源');
  const plain = await fetch(`${url}/api/ping`, { signal: AbortSignal.timeout(5000) });
  assert.equal(plain.status, 426);
  assert.equal(plain.headers.get('upgrade'), 'websocket');

  const socket = new WebSocket(`ws://127.0.0.1:${port}/api/ping`, { handshakeTimeout: 5000 });
  t.after(() => socket.terminate());
  const message = once(socket, 'message', { signal: AbortSignal.timeout(5000) });
  socket.once('open', () => socket.send('npm-smoke'));
  const [data] = await message;
  const reply = JSON.parse(data.toString());
  assert.equal(reply.ping, 'npm-smoke');
  assert.equal(typeof reply.serverTime, 'number');
  // 验证同一条连接可重复交互，并检查协议级 ping/pong。
  const second = once(socket, 'message', { signal: AbortSignal.timeout(5000) });
  socket.send('second-message');
  assert.equal(JSON.parse((await second)[0].toString()).ping, 'second-message');
  const pong = once(socket, 'pong', { signal: AbortSignal.timeout(5000) });
  socket.ping('heartbeat');
  assert.equal((await pong)[0].toString(), 'heartbeat');
  const health = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(5000) });
  assert.equal((await health.json()).sockets, 1);
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(5000) });
  socket.close(1000, '测试完成');
  assert.equal((await closed)[0], 1000);
  const final = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(5000) });
  assert.equal((await final.json()).sockets, 0);
});

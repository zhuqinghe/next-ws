import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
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
  assert.fail(`npm start 未就绪：${output()}`);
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

test('根目录 npm start 提供真实 HTTP 和标准 WebSocket', { timeout: 45_000 }, async (t) => {
  const port = await freePort();
  const npm = process.env.npm_execpath;
  const child = spawn(npm ? process.execPath : 'npm', npm ? [npm, 'run', 'start'] : ['run', 'start'], {
    cwd: root,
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
  assert.match(await page.text(), /Custom server/);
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
  const health = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(5000) });
  assert.equal((await health.json()).sockets, 1);
  const closed = once(socket, 'close', { signal: AbortSignal.timeout(5000) });
  socket.close(1000, '测试完成');
  assert.equal((await closed)[0], 1000);
  const final = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(5000) });
  assert.equal((await final.json()).sockets, 0);
});

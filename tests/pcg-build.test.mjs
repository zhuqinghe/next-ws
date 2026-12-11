import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

// run 只在隔离副本执行安装、构建和打包；不调用部署、上传或云资源接口。
async function run(cwd, args, logPath, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => { output += chunk.toString(); });
  }
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  await writeFile(logPath, output);
  assert.equal(code, 0, `${args.join(' ')} 失败，日志：${logPath}\n${output.slice(-12000)}`);
}

// verifyRuntime 在移开源码副本后启动打包产物，防止依赖开发目录掩盖漏打包。
async function verifyRuntime(work, repo, fc, env, t) {
  const runtime = join(work, 'runtime');
  await cp(fc, runtime, { recursive: true });
  await rename(repo, join(work, 'source-unused'));
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const child = spawn(process.execPath, ['start.mjs'], {
    cwd: runtime, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...env, PORT: String(port), ESA_LOCAL_SERVER: '1' },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk.toString(); });
  let socket;
  try {
    const url = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let attempt = 0; attempt < 300 && child.exitCode === null; attempt++) {
      try {
        const health = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(1000) });
        if (health.ok && (await health.json()).ok) { ready = true; break; }
      } catch { /* 仅允许启动阶段有界重试。 */ }
      await delay(100);
    }
    assert.ok(ready, `PCG 产物未就绪：${output}`);
    const page = await fetch(url, { signal: AbortSignal.timeout(5000) });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Custom server/);
    const assetPath = html.match(/(?:src|href)="([^" ]*\/_next\/static\/[^" ]+)"/)?.[1];
    assert.ok(assetPath);
    assert.equal((await fetch(new URL(assetPath.replaceAll('&amp;', '&'), url), { signal: AbortSignal.timeout(5000) })).status, 200);
    assert.equal((await fetch(`${url}/api/ping`, { signal: AbortSignal.timeout(5000) })).status, 426);
    socket = new WebSocket(`ws://127.0.0.1:${port}/api/ping`, { handshakeTimeout: 5000 });
    await once(socket, 'open');
    for (const text of ['pcg-smoke', 'second-message']) {
      const message = once(socket, 'message', { signal: AbortSignal.timeout(5000) });
      socket.send(text);
      const reply = JSON.parse((await message)[0].toString());
      assert.equal(reply.ping, text);
      assert.equal(typeof reply.serverTime, 'number');
    }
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
    t.diagnostic('独立 PCG 产物：HTTP 200、静态资源 200、GET 426、WS 多次回显、ping/pong、close 1000 均通过');
  } finally {
    socket?.terminate();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 7000);
      process.kill(-child.pid, 'SIGTERM');
      await exited.finally(() => clearTimeout(timer));
    }
    await writeFile(join(work, 'runtime.log'), output);
  }
}

test('Node 22.16 下从应用子目录复现 PCG prepare/build/package', {
  timeout: 600_000,
  skip: !process.env.PCG_CLI || !process.env.npm_execpath,
}, async (t) => {
  if (process.env.EXPECTED_NODE_VERSION) {
    assert.equal(process.versions.node, process.env.EXPECTED_NODE_VERSION);
  }
  const validation = join(root, '.validation');
  await mkdir(validation, { recursive: true });
  const work = await mkdtemp(join(validation, 'pcg-build-'));
  const repo = join(work, 'repo');
  const omitted = new Set(['.git', 'node_modules', '.validation', 'dist', '.next', '.pcg', '.esa', '.open-next', '.esa-opennext']);
  await mkdir(repo);
  for (const name of await readdir(root)) {
    if (!omitted.has(name)) {
      await cp(join(root, name), join(repo, name), { recursive: true, filter: (path) => !omitted.has(basename(path)) });
    }
  }
  const app = join(repo, 'examples', 'custom-server');
  const env = {
    ...process.env, NEXT_TELEMETRY_DISABLED: '1',
    PATH: `${dirname(process.env.npm_execpath)}:${process.env.PATH}`,
    npm_config_cache: join(validation, 'node_modules', 'npm-cache'),
  };
  t.diagnostic(`隔离副本与日志：${work}；Node ${process.version}`);
  const npm = process.env.npm_execpath;
  const cli = process.env.PCG_CLI;
  await run(app, [npm, 'install'], join(work, 'install.log'), env);
  await run(app, [cli, 'prepare'], join(work, 'prepare.log'), env);
  const prepared = JSON.parse(await readFile(join(app, '.pcg', 'prepared.json'), 'utf8'));
  assert.equal(prepared.framework, 'nextjs');
  assert.equal(prepared.originalBuildScript, 'next build --webpack && node scripts/stage-pcg.mjs --standalone');
  assert.match(prepared.hooks.prebuild, /build:library/);
  assert.equal(prepared.hooks.postbuild, 'node scripts/stage-pcg.mjs');
  await run(app, [npm, 'run', 'build'], join(work, 'build.log'), env);
  await run(app, [cli, 'package'], join(work, 'package.log'), env);
  const fc = join(app, '.pcg', 'output', 'fc');
  const metadata = JSON.parse(await readFile(join(fc, '.esa-meta.json'), 'utf8'));
  assert.equal(metadata.framework, 'nextjs');
  assert.equal(metadata.serverEntryType, 'standalone-server', 'PCG 必须启动有 upgrade listener 的 custom-server');
  assert.match(await readFile(join(fc, 'start.mjs'), 'utf8'), /custom-server\.mjs/);
  t.diagnostic(`PCG 入口类型：${metadata.serverEntryType}`);
  await verifyRuntime(work, repo, fc, env, t);
});

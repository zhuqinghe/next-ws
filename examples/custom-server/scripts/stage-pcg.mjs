import assert from 'node:assert/strict';
import { cp, lstat, mkdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const app = fileURLToPath(new URL('../', import.meta.url));
const root = fileURLToPath(new URL('../../../', import.meta.url));

// prepareStandalone 仅替换本次构建生成的插件符号链接，避免 OpenNext 递归复制整个仓库。
async function prepareStandalone() {
  const pluginDir = join(app, '.next', 'standalone', 'node_modules', 'next-ws');
  const info = await lstat(pluginDir).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (info?.isSymbolicLink()) await unlink(pluginDir);
  else if (info) assert.ok(info.isDirectory(), 'standalone 插件路径必须是目录或符号链接');
  await mkdir(pluginDir, { recursive: true });
  await cp(join(root, 'package.json'), join(pluginDir, 'package.json'));
  await cp(join(root, 'dist', 'server'), join(pluginDir, 'dist', 'server'), { recursive: true });
  console.log('[next-ws] standalone 使用独立插件目录，避免本地 self-link 循环');
}

// stagePcg 仅在 PCG 完成 staging 后替换运行入口，保留 assets、ISR 目录和打包步骤。
async function stagePcg() {
  const prepared = JSON.parse(await readFile(join(app, '.pcg', 'prepared.json'), 'utf8'));
  assert.equal(prepared.framework, 'nextjs', '仅支持已 prepare 的 Next.js 构建');
  const metaPath = join(app, '.esa', 'metadata.json');
  const metadata = JSON.parse(await readFile(metaPath, 'utf8'));
  const runtime = join(app, '.esa', 'custom-server');
  const runtimeApp = join(runtime, 'examples', 'custom-server');
  const standalone = join(app, '.next', 'standalone');
  assert.ok((await stat(standalone)).isDirectory(), '必须先完成 standalone 构建');
  await cp(standalone, runtime, { recursive: true });
  await cp(join(app, '.next', 'static'), join(runtimeApp, '.next', 'static'), { recursive: true });

  // custom-server 不属于 Next 的自动入口追踪，显式携带其运行依赖；插件复制成目录而非指回仓库。
  const require = createRequire(join(app, 'package.json'));
  for (const name of ['next', 'ws']) {
    const packageDir = dirname(require.resolve(`${name}/package.json`));
    await cp(packageDir, join(runtime, 'node_modules', name), { recursive: true });
  }
  const pluginDir = join(runtime, 'node_modules', 'next-ws');
  await mkdir(pluginDir, { recursive: true });
  await cp(join(root, 'package.json'), join(pluginDir, 'package.json'));
  await cp(join(root, 'dist', 'server'), join(pluginDir, 'dist', 'server'), { recursive: true });

  const source = await readFile(join(app, 'server.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const required = JSON.parse(await readFile(join(app, '.next', 'required-server-files.json'), 'utf8'));
  await writeFile(join(runtimeApp, 'custom-server.mjs'),
    `process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = ${JSON.stringify(JSON.stringify(required.config))};\n${compiled}`);
  metadata.adapter = 'next-ws/custom-server';
  metadata.adapterVersion = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
  metadata.serverEntry = 'custom-server/examples/custom-server/custom-server.mjs';
  metadata.serverEntryType = 'standalone-server';
  metadata.traceDependencies = false;
  await writeFile(metaPath, JSON.stringify(metadata, null, 2) + '\n');
  console.log('[next-ws] PCG 使用 custom-server：保留 HTTP / WebSocket Upgrade；不使用 OpenNext 的运行期缓存桥接');
}

// 普通 npm build 不生成 PCG 目录，也不消费上一次遗留的 staging。
if (process.argv.includes('--standalone')) await prepareStandalone();
else if (process.env.ESA_PCG_PREPARED_RUN === '1') await stagePcg();

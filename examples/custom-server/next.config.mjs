import { fileURLToPath } from 'node:url';

// PCG 必须从真实应用目录读取配置；本地插件在仓库根，需纳入 standalone 的追踪范围。
const nextConfig = {
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  serverExternalPackages: ['next-ws', 'ws'],
  outputFileTracingIncludes: {
    '/*': ['../../dist/server/**/*', '../../node_modules/ws/**/*'],
  },
};

export default nextConfig;

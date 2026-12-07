import { defineConfig, loadEnv, type ProxyOptions } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const serverApiKey = (env['LLM_API_KEY'] ?? env['VITE_LLM_API_KEY'] ?? '').trim();

  const llmProxy: Record<string, ProxyOptions> = {
    '/api/llm': {
      target: 'https://api.tokenrouter.com',
      changeOrigin: true,
      secure: true,
      rewrite: (p: string) => p.replace(/^\/api\/llm/, ''),
      configure: (proxy) => {
        proxy.on('proxyReq', (proxyReq) => {
          const auth = String(proxyReq.getHeader('authorization') ?? '');
          if (serverApiKey && (!auth || auth === 'Bearer proxy-managed')) {
            proxyReq.setHeader('authorization', `Bearer ${serverApiKey}`);
          }
          proxyReq.removeHeader('origin');
          proxyReq.removeHeader('referer');
          proxyReq.removeHeader('sec-fetch-site');
          proxyReq.removeHeader('sec-fetch-mode');
          proxyReq.removeHeader('sec-fetch-dest');
          proxyReq.removeHeader('sec-ch-ua');
          proxyReq.removeHeader('sec-ch-ua-mobile');
          proxyReq.removeHeader('sec-ch-ua-platform');
          proxyReq.setHeader('user-agent', 'CrowBound/1.0');
        });
      },
    },
  };

  return {
    base: './',
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
    },
    worker: {
      format: 'es',
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: llmProxy,
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
      proxy: llmProxy,
    },
  };
});

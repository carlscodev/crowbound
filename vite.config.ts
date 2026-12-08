import { defineConfig, loadEnv, type ProxyOptions } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const serverApiKey = (env['LLM_API_KEY'] ?? env['VITE_LLM_API_KEY'] ?? '').trim();
  const elevenApiKey = (env['ELEVENLABS_API_KEY'] ?? '').trim();
  const rawBase = (env['LLM_API_BASE'] ?? env['VITE_LLM_API_BASE'] ?? 'https://api.tokenrouter.com/v1').trim();
  const parsedBase = new URL(rawBase.replace(/\/+$/, ''));
  const targetOrigin = parsedBase.origin;
  const targetBasePath = parsedBase.pathname.replace(/\/+$/, '') || '/v1';

  const llmProxy: Record<string, ProxyOptions> = {
    '/api/llm': {
      target: targetOrigin,
      changeOrigin: true,
      secure: true,
      rewrite: (p: string) => p.replace(/^\/api\/llm\/v1/, targetBasePath).replace(/^\/api\/llm/, targetBasePath),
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
    '/api/tts/speak': {
      target: 'https://api.elevenlabs.io',
      changeOrigin: true,
      secure: true,
      rewrite: () => '/v1/text-to-speech/pNInz6obpgDQGcFmaJgB',
      configure: (proxy) => {
        proxy.on('proxyReq', (proxyReq) => {
          const clientKey = String(proxyReq.getHeader('x-elevenlabs-key') ?? '').trim();
          const finalKey = clientKey || elevenApiKey;
          if (finalKey) {
            proxyReq.setHeader('xi-api-key', finalKey);
          }
          proxyReq.removeHeader('x-elevenlabs-key');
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

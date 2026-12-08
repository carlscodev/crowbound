import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from 'vite';

const ELEVEN_VOICE_SLOTS: Record<string, string> = {
  male: 'bIHbv24MWmeRgasZH58o',   // Will - relaxed, warm villager
  male2: 'IKne3meq5aSn9XLyUdCD',  // Charlie - energetic
  female: 'EXAVITQu4vr4xnSDxMaL', // Sarah - mature, clear
  female2: 'cgSgspJ2msm6clMCkdW9',// Jessica - playful, bright
  child: 'FGY2WhTYpPnrIDTdsKH5',  // Laura - young, quirky
};

function createLocalTtsMiddlewarePlugin(elevenApiKey: string): Plugin {
  const attach = (middlewares: {
    use: (
      path: string,
      handler: (
        req: import('node:http').IncomingMessage,
        res: import('node:http').ServerResponse,
      ) => void,
    ) => void;
  }) => {
    middlewares.use('/api/tts/speak', (req, res) => {
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end();
        return;
      }
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        void (async () => {
          try {
            const clientKey = String(req.headers['x-elevenlabs-key'] ?? '').trim();
            const finalKey = clientKey || elevenApiKey;
            if (!finalKey) {
              res.statusCode = 204;
              res.setHeader('X-TTS-Fallback', 'no_key');
              res.end();
              return;
            }
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
              text?: string;
              voiceSlot?: string;
              model_id?: string;
              voice_settings?: Record<string, number>;
            };
            const text = typeof parsed.text === 'string' ? parsed.text.trim().slice(0, 160) : '';
            if (!text) {
              res.statusCode = 400;
              res.end();
              return;
            }
            const urlObj = new URL(req.url ?? '/', 'http://local.invalid');
            const slot = (parsed.voiceSlot ?? urlObj.searchParams.get('slot') ?? 'male') as string;
            const voiceId = ELEVEN_VOICE_SLOTS[slot] ?? ELEVEN_VOICE_SLOTS.male!;

            const upstream = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
              method: 'POST',
              headers: {
                'xi-api-key': finalKey,
                'Content-Type': 'application/json',
                Accept: 'audio/mpeg',
              },
              body: JSON.stringify({
                text,
                model_id: parsed.model_id ?? 'eleven_flash_v2_5',
                voice_settings: parsed.voice_settings ?? {
                  stability: 0.44,
                  similarity_boost: 0.74,
                  style: 0.34,
                },
              }),
            });
            if (!upstream.ok) {
              if (upstream.status === 401 || upstream.status === 402 || upstream.status === 429) {
                res.statusCode = 204;
                res.setHeader('X-TTS-Fallback', 'quota_or_auth');
                res.end();
                return;
              }
              res.statusCode = upstream.status;
              res.end();
              return;
            }
            const audioBuf = Buffer.from(await upstream.arrayBuffer());
            res.statusCode = 200;
            res.setHeader('Content-Type', 'audio/mpeg');
            res.end(audioBuf);
          } catch {
            res.statusCode = 204;
            res.setHeader('X-TTS-Fallback', 'offline');
            res.end();
          }
        })();
      });
    });
  };

  return {
    name: 'crowbound-local-tts-proxy',
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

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
  };

  return {
    base: './',
    plugins: [createLocalTtsMiddlewarePlugin(elevenApiKey)],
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

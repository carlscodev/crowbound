import { metric } from '@vercel/functions';

const DEFAULT_UPSTREAM_BASE = 'https://api.tokenrouter.com/v1';
const DEFAULT_MODEL = 'deepseek/deepseek-v4.1-flash-1017-free';
const UPSTREAM_TIMEOUT_MS = 38000;

interface IncomingChatBody {
  model?: unknown;
  temperature?: unknown;
  max_tokens?: unknown;
  messages?: unknown;
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Cache-Control': 'no-store',
  };
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = performance.now();
  const upstreamBase = (process.env.LLM_API_BASE || DEFAULT_UPSTREAM_BASE).replace(/\/+$/, '');
  const serverKey = (process.env.LLM_API_KEY || '').trim();

  // Allow optional client-provided Bearer key override, otherwise use server-side Vercel env key
  const clientAuth = (request.headers.get('authorization') || '').trim();
  const hasClientKey = clientAuth.toLowerCase().startsWith('bearer ') && clientAuth.length > 10 && !clientAuth.endsWith('proxy-managed');
  const authHeader = hasClientKey ? clientAuth : serverKey ? `Bearer ${serverKey}` : '';

  if (!authHeader) {
    metric('llm.proxy_requests', 1, { outcome: 'missing_key' });
    return Response.json(
      { error: 'LLM_API_KEY is not configured on the server.' },
      { status: 503, headers: corsHeaders() },
    );
  }

  let body: IncomingChatBody;
  try {
    body = (await request.json()) as IncomingChatBody;
  } catch {
    metric('llm.proxy_requests', 1, { outcome: 'bad_json' });
    return Response.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: corsHeaders() },
    );
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 12) {
    metric('llm.proxy_requests', 1, { outcome: 'invalid_messages' });
    return Response.json(
      { error: 'Messages array is required (1..12 items).' },
      { status: 400, headers: corsHeaders() },
    );
  }

  const model =
    typeof body.model === 'string' && body.model.trim().length > 0
      ? body.model.trim()
      : (process.env.LLM_MODEL || DEFAULT_MODEL);
  const temperature =
    typeof body.temperature === 'number' && Number.isFinite(body.temperature)
      ? Math.max(0, Math.min(1.3, body.temperature))
      : 0.85;
  const maxTokens =
    typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
      ? Math.max(64, Math.min(2000, Math.round(body.max_tokens)))
      : 1400;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(`${upstreamBase}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
        'User-Agent': 'CrowBound/2.0',
      },
      body: JSON.stringify({
        model,
        temperature,
        max_tokens: maxTokens,
        messages: body.messages,
      }),
      signal: controller.signal,
    });

    const text = await upstreamRes.text();
    const outcome = upstreamRes.ok ? 'success' : `upstream_${upstreamRes.status}`;
    metric('llm.proxy_requests', 1, { outcome });
    metric('llm.proxy_duration_ms', performance.now() - startedAt, { outcome });

    if (!upstreamRes.ok) {
      console.error('[api/llm] upstream error', upstreamRes.status, text.slice(0, 240));
    }

    return new Response(text, {
      status: upstreamRes.status,
      headers: {
        ...corsHeaders(),
        'Content-Type': upstreamRes.headers.get('content-type') || 'application/json',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Upstream fetch failed';
    console.error('[api/llm] request failed:', msg);
    metric('llm.proxy_requests', 1, { outcome: 'error' });
    metric('llm.proxy_duration_ms', performance.now() - startedAt, { outcome: 'error' });
    return Response.json(
      { error: 'Upstream LLM provider unreachable.' },
      { status: 502, headers: corsHeaders() },
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Vercel Serverless Supabase Cloud Save Sync API (/api/saves):
 * - Automatically reads Vercel's Supabase integration environment variables:
 *   SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and
 *   SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY).
 * - GET  /api/saves?code=VLD492  -> downloads latest saved world for PC <-> Mobile sync
 * - POST /api/saves              -> upserts full deterministic SerializedSimState into Supabase
 */

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  };
}

function getSupabaseConfig(): { url: string; key: string } | null {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!url || !key) return null;
  return { url, key };
}

function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

export async function GET(request: Request): Promise<Response> {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return Response.json(
      {
        configured: false,
        error: 'Supabase aún no está vinculado en Vercel (Storage -> Supabase).',
      },
      { status: 503, headers: corsHeaders() },
    );
  }

  const reqUrl = new URL(request.url);
  const code = normalizeCode(reqUrl.searchParams.get('code') || '');
  if (code.length < 4) {
    return Response.json({ error: 'Código de mundo inválido (mín. 4 caracteres).' }, { status: 400, headers: corsHeaders() });
  }

  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/crowbound_worlds?sync_code=eq.${encodeURIComponent(code)}&select=sync_code,settlement_name,day,population,state_json,updated_at&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: cfg.key,
          Authorization: `Bearer ${cfg.key}`,
          Accept: 'application/json',
        },
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      return Response.json(
        { configured: true, error: `Error de Supabase (${res.status}): ${errText.slice(0, 160)}` },
        { status: res.status, headers: corsHeaders() },
      );
    }

    const rows = (await res.json()) as Array<{
      sync_code: string;
      settlement_name: string;
      day: number;
      population: number;
      state_json: unknown;
      updated_at: string;
    }>;

    if (!Array.isArray(rows) || rows.length === 0) {
      return Response.json({ configured: true, found: false, error: 'No se encontró un mundo con ese código.' }, { status: 404, headers: corsHeaders() });
    }

    const row = rows[0]!;
    return Response.json(
      {
        configured: true,
        found: true,
        syncCode: row.sync_code,
        settlementName: row.settlement_name,
        day: row.day,
        population: row.population,
        updatedAt: row.updated_at,
        state: row.state_json,
      },
      { status: 200, headers: corsHeaders() },
    );
  } catch {
    return Response.json({ configured: true, error: 'No se pudo conectar con Supabase.' }, { status: 502, headers: corsHeaders() });
  }
}

interface SavePostBody {
  syncCode?: unknown;
  settlementName?: unknown;
  day?: unknown;
  population?: unknown;
  state?: unknown;
}

export async function POST(request: Request): Promise<Response> {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return Response.json(
      {
        configured: false,
        error: 'Supabase aún no está vinculado en Vercel (Storage -> Supabase).',
      },
      { status: 503, headers: corsHeaders() },
    );
  }

  let body: SavePostBody;
  try {
    body = (await request.json()) as SavePostBody;
  } catch {
    return Response.json({ error: 'JSON inválido.' }, { status: 400, headers: corsHeaders() });
  }

  const syncCode = typeof body.syncCode === 'string' ? normalizeCode(body.syncCode) : '';
  if (syncCode.length < 4 || !body.state || typeof body.state !== 'object') {
    return Response.json({ error: 'syncCode y state son obligatorios.' }, { status: 400, headers: corsHeaders() });
  }

  const payload = {
    sync_code: syncCode,
    settlement_name: typeof body.settlementName === 'string' ? body.settlementName.slice(0, 64) : 'Valdecuervo',
    day: typeof body.day === 'number' && Number.isFinite(body.day) ? Math.max(1, Math.round(body.day)) : 1,
    population: typeof body.population === 'number' && Number.isFinite(body.population) ? Math.max(0, Math.round(body.population)) : 4,
    state_json: body.state,
    updated_at: new Date().toISOString(),
  };

  try {
    const res = await fetch(`${cfg.url}/rest/v1/crowbound_worlds?on_conflict=sync_code`, {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      return Response.json(
        { configured: true, error: `Supabase rechazó el guardado (${res.status}): ${errText.slice(0, 160)}` },
        { status: res.status, headers: corsHeaders() },
      );
    }

    return Response.json(
      {
        configured: true,
        ok: true,
        syncCode,
        updatedAt: payload.updated_at,
      },
      { status: 200, headers: corsHeaders() },
    );
  } catch {
    return Response.json({ configured: true, error: 'Error de red guardando en Supabase.' }, { status: 502, headers: corsHeaders() });
  }
}

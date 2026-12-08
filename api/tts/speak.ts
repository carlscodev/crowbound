/**
 * Secure Server-Side ElevenLabs TTS Proxy for Valdecuervo Fictional-Language Voices:
 * - Reads ELEVENLABS_API_KEY from Vercel / .env.local environment (or optional X-ElevenLabs-Key header)
 * - Uses ElevenLabs eleven_flash_v2_5 for ultra-fast expressive Sims/Valdecuervo gibberish speech!
 * - Zero API keys are ever shipped in the client JavaScript bundle.
 */

const VOICE_IDS: Record<string, string> = {
  male: 'bIHbv24MWmeRgasZH58o',   // Will - relaxed, warm villager
  male2: 'IKne3meq5aSn9XLyUdCD',  // Charlie - energetic
  female: 'EXAVITQu4vr4xnSDxMaL', // Sarah - mature, clear
  female2: 'cgSgspJ2msm6clMCkdW9',// Jessica - playful, bright
  child: 'FGY2WhTYpPnrIDTdsKH5',  // Laura - young, quirky
};

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-ElevenLabs-Key',
    'Cache-Control': 'public, max-age=3600',
  };
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: corsHeaders() });
}

interface SpeakRequestBody {
  text?: unknown;
  voiceSlot?: unknown;
}

export async function POST(request: Request): Promise<Response> {
  const headerKey = (request.headers.get('x-elevenlabs-key') || '').trim();
  const apiKey = headerKey || (process.env.ELEVENLABS_API_KEY || '').trim();

  if (!apiKey) {
    return new Response(null, {
      status: 204,
      headers: { ...corsHeaders(), 'X-TTS-Fallback': 'no_key' },
    });
  }

  let body: SpeakRequestBody;
  try {
    body = (await request.json()) as SpeakRequestBody;
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400, headers: corsHeaders() });
  }

  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 140) : '';
  if (!text) {
    return Response.json({ error: 'text is required.' }, { status: 400, headers: corsHeaders() });
  }

  const slot = typeof body.voiceSlot === 'string' && body.voiceSlot in VOICE_IDS ? body.voiceSlot : 'male';
  const voiceId = VOICE_IDS[slot]!;

  try {
    const upstream = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: 'eleven_flash_v2_5',
        voice_settings: {
          stability: 0.42,
          similarity_boost: 0.72,
          style: 0.38,
        },
      }),
    });

    if (!upstream.ok) {
      if (upstream.status === 401 || upstream.status === 402 || upstream.status === 429) {
        return new Response(null, {
          status: 204,
          headers: { ...corsHeaders(), 'X-TTS-Fallback': 'quota_or_auth' },
        });
      }
      return Response.json(
        { error: `ElevenLabs upstream ${upstream.status}` },
        { status: upstream.status, headers: corsHeaders() },
      );
    }

    const audioBytes = await upstream.arrayBuffer();
    return new Response(audioBytes, {
      status: 200,
      headers: {
        ...corsHeaders(),
        'Content-Type': 'audio/mpeg',
      },
    });
  } catch {
    return Response.json({ error: 'ElevenLabs unreachable.' }, { status: 502, headers: corsHeaders() });
  }
}

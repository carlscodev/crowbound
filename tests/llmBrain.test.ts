import { describe, expect, it, vi } from 'vitest';
import { EmotionId, IntentionId, TownPlanId } from '../src/core/constants.ts';
import {
  LlmBrain,
  extractJson,
  sanitizeCitizen,
  sanitizePlan,
} from '../src/ai/llmBrain.ts';
import { VillageBrain } from '../src/ai/villageBrain.ts';
import { SimEngine } from '../src/simulation/simEngine.ts';

describe('LlmBrain JSON Extraction, Whitelist Sanitization & Mutex', () => {
  it('extracts valid JSON from reasoning blocks and markdown fences', () => {
    const raw =
      '<think>Analizando recursos de la villa y clima...</think>\n```json\n{"plan":"pesca","aldeanos":[{"id":1,"intencion":"pescar","emocion":"Sereno","dice":"Buena pesca en el recodo"}]}\n```';
    const parsed = extractJson(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.plan).toBe('pesca');
    expect(Array.isArray(parsed?.aldeanos)).toBe(true);
  });

  it('sanitizes plans, intentions, emotions, and enforces <= 12 words with zero quotes or emojis', () => {
    expect(sanitizePlan('construccion')).toBe(TownPlanId.Construccion);
    expect(sanitizePlan('invalido_plan')).toBe(TownPlanId.Ninguno);

    const validIds = new Set([1, 2]);
    const clean = sanitizeCitizen(
      {
        id: 1,
        intencion: 'construir',
        emocion: 'Orgulloso',
        dice: '"Hoy levantamos 🔥 una casa muy sólida con madera seca y piedra del río cercano para todos los vecinos"',
      },
      validIds,
    );
    expect(clean).not.toBeNull();
    expect(clean?.intencion).toBe(IntentionId.Construir);
    expect(clean?.emocion).toBe(EmotionId.Orgulloso);
    expect(clean?.dice).not.toContain('"');
    expect(clean?.dice).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    expect((clean?.dice ?? '').split(' ').length).toBeLessThanOrEqual(12);

    // Rejects unknown intention or out-of-batch id
    expect(sanitizeCitizen({ id: 99, intencion: 'trabajar', emocion: 'Sereno', dice: 'Hola' }, validIds)).toBeNull();
    expect(sanitizeCitizen({ id: 1, intencion: 'volar', emocion: 'Sereno', dice: 'Hola' }, validIds)).toBeNull();
  });

  it('strictly enforces single inFlight HTTP mutex and falls back offline gracefully', async () => {
    const sim = new SimEngine(149207);
    const snap = sim.buildSnapshot();

    let resolveFetch!: (value: Response) => void;
    const mockFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const brain = new LlmBrain(
      {
        apiBase: 'https://api.tokenrouter.com/v1',
        model: 'deepseek/deepseek-v4.1-flash-1017-free',
        apiKey: 'test-key-only',
        enabled: true,
      },
      mockFetch as unknown as typeof fetch,
    );

    const p1 = brain.requestVillagePlan(snap, 10000);
    const p2 = brain.requestVillagePlan(snap, 10005); // Overlapping call must be dropped immediately

    expect(brain.isInFlight()).toBe(true);
    expect(await p2).toBeNull();
    expect(mockFetch).toHaveBeenCalledTimes(1);

    resolveFetch(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"plan":"guardia","aldeanos":[{"id":0,"intencion":"patrullar","emocion":"Sereno","dice":"Vigilamos los lindes esta tarde"}]}',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await p1;
    expect(brain.isInFlight()).toBe(false);
    expect(res?.source).toBe('remote');
    expect(res?.plan).toBe(TownPlanId.Guardia);
    expect(res?.aldeanos[0]?.id).toBe(0);

    // Offline local VillageBrain fallback
    const offlineBrain = new VillageBrain({ apiKey: '', enabled: false });
    const local = offlineBrain.localPlan(snap);
    expect(local.source).toBe('local');
    expect(local.aldeanos.length).toBeGreaterThan(0);

    const chat = await offlineBrain.llm.converseWithCitizen(snap.citizens[0]!, snap, 'Cómo van los impuestos?');
    expect(chat.source).toBe('local');
    expect(chat.reply.length).toBeGreaterThan(10);
  });
});

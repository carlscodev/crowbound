import {
  DIPLOMACY_STANCES,
  EMOTIONS,
  EmotionId,
  HELD_ITEM_LABELS,
  INTENTIONS,
  IntentionId,
  LIFE_GOAL_LABELS,
  LifeGoal,
  RELIGIONS,
  ROLES,
  ResourceId,
  TOWN_PLANS,
  TownPlanId,
  WEAPONS,
} from '../core/constants.ts';
import type {
  CitizenSnapshot,
  LlmCitizenDirective,
  LlmConfig,
  LlmVillageDirectives,
  TribeMemberSnapshot,
  WorldSnapshot,
} from '../core/types.ts';
import {
  composeLocalDialogueReply,
  composeLocalTribeReply,
  sanitizeBalloonSpeech,
} from './dialogueComposer.ts';

export const DEFAULT_LLM_API_BASE = 'https://api.tokenrouter.com/v1';
export const SAME_ORIGIN_PROXY_BASE = '/api/llm/v1';
export const DEFAULT_LLM_MODEL = 'deepseek/deepseek-v4.1-flash-1017-free';
export const LLM_TEMPERATURE = 0.92;
export const LLM_MAX_TOKENS = 1400;
export const LLM_TIMEOUT_MS = 40000;
export const LLM_INTERVAL_MS = 10000;
export const LLM_BATCH_SIZE = 4;

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
    };
  }>;
}

export function getDefaultLlmConfig(): LlmConfig {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env ?? {};
  const isBrowser = typeof window !== 'undefined';
  const configuredBase = (env.VITE_LLM_API_BASE ?? '').trim();
  const apiBase = configuredBase || (isBrowser ? SAME_ORIGIN_PROXY_BASE : DEFAULT_LLM_API_BASE);
  const model = (env.VITE_LLM_MODEL ?? DEFAULT_LLM_MODEL).trim() || DEFAULT_LLM_MODEL;
  const apiKey = (env.VITE_LLM_API_KEY ?? '').trim();
  const usesSameOriginProxy = apiBase.startsWith('/');
  return {
    apiBase,
    model,
    apiKey,
    enabled: usesSameOriginProxy || apiKey.length > 0,
  };
}

export function extractJson(raw: string): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null;

  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    const parsed: unknown = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to balanced brace scan
  }

  const firstBrace = cleaned.indexOf('{');
  if (firstBrace < 0) return null;

  let depth = 0;
  let inStr = false;
  let escape = false;
  for (let i = firstBrace; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          const parsed: unknown = JSON.parse(cleaned.slice(firstBrace, i + 1));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function sanitizePlan(rawPlan: unknown): TownPlanId {
  if (typeof rawPlan !== 'string') return TownPlanId.Ninguno;
  const norm = rawPlan.trim().toLowerCase();
  const idx = (TOWN_PLANS as readonly string[]).indexOf(norm);
  return idx >= 0 ? (idx as TownPlanId) : TownPlanId.Ninguno;
}

export function sanitizeCitizen(rawItem: unknown, validIds?: ReadonlySet<number>): LlmCitizenDirective | null {
  if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return null;
  const rec = rawItem as Record<string, unknown>;
  const idNum = typeof rec.id === 'number' ? Math.trunc(rec.id) : Number.NaN;
  if (!Number.isFinite(idNum) || idNum < 0) return null;
  if (validIds && !validIds.has(idNum)) return null;

  const rawIntent = typeof rec.intencion === 'string' ? rec.intencion.trim().toLowerCase() : '';
  const intentIdx = (INTENTIONS as readonly string[]).indexOf(rawIntent);
  if (intentIdx < 0) return null;

  const rawEmotion = typeof rec.emocion === 'string' ? rec.emocion.trim() : '';
  const emotionIdx = (EMOTIONS as readonly string[]).findIndex(
    (e) => e.toLowerCase() === rawEmotion.toLowerCase(),
  );
  const emotion = emotionIdx >= 0 ? (emotionIdx as EmotionId) : EmotionId.Sereno;

  const rawDice = typeof rec.dice === 'string' ? rec.dice : '';
  const dice = sanitizeBalloonSpeech(rawDice, '');

  return {
    id: idNum,
    intencion: intentIdx as IntentionId,
    emocion: emotion,
    dice,
  };
}

export class LlmBrain {
  private config: LlmConfig;
  private inFlight = false;
  private chatInFlight = false;
  private backoffMs = 0;
  private nextAllowedAtMs = 0;
  private batchCursor = 0;
  private lastSource: 'remote' | 'local' = 'local';
  private readonly fetchImpl: typeof fetch;

  constructor(config?: Partial<LlmConfig>, fetchImpl?: typeof fetch) {
    const defaults = getDefaultLlmConfig();
    const apiBase = config?.apiBase ?? defaults.apiBase;
    const apiKey = config?.apiKey ?? defaults.apiKey;
    const usesProxy = apiBase.startsWith('/');
    this.config = {
      apiBase,
      model: config?.model ?? defaults.model,
      apiKey,
      enabled: config?.enabled ?? (usesProxy || apiKey.length > 0),
    };
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  getConfig(): LlmConfig {
    return { ...this.config };
  }

  getLastSource(): 'remote' | 'local' {
    return this.lastSource;
  }

  setConfig(next: Partial<LlmConfig>): void {
    this.config = {
      ...this.config,
      ...next,
    };
    this.backoffMs = 0;
    this.nextAllowedAtMs = 0;
  }

  isInFlight(): boolean {
    return this.inFlight;
  }

  isRemoteReady(): boolean {
    if (!this.config.enabled || !this.config.apiBase.trim()) return false;
    // Same-origin proxy (/api/llm/v1) authenticates server-side via Vercel env var LLM_API_KEY
    if (this.config.apiBase.trim().startsWith('/')) return true;
    return this.config.apiKey.trim().length > 0;
  }

  private async postChat(
    systemPrompt: string,
    userPrompt: string,
    timeoutMs = LLM_TIMEOUT_MS,
  ): Promise<string | null> {
    if (!this.isRemoteReady()) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const base = this.config.apiBase.replace(/\/+$/, '');
    const url = `${base}/chat/completions`;
    const key = this.config.apiKey.trim();
    const authHeader = key ? `Bearer ${key}` : 'Bearer proxy-managed';

    try {
      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.config.model,
          temperature: LLM_TEMPERATURE,
          max_tokens: LLM_MAX_TOKENS,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        this.recordFailure(response.status);
        return null;
      }

      const data = (await response.json()) as ChatCompletionResponse;
      const content = data.choices?.[0]?.message?.content ?? '';
      this.backoffMs = 0;
      this.lastSource = 'remote';
      return typeof content === 'string' && content.trim().length > 0 ? content : null;
    } catch {
      this.recordFailure();
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private recordFailure(status?: number): void {
    if (status === 429) {
      this.backoffMs = Math.max(40000, this.backoffMs * 2);
    } else {
      this.backoffMs = this.backoffMs === 0 ? 6000 : Math.min(45000, this.backoffMs * 2);
    }
    this.nextAllowedAtMs = Date.now() + this.backoffMs;
  }

  async requestVillagePlan(snapshot: WorldSnapshot, nowMs = Date.now()): Promise<LlmVillageDirectives | null> {
    if (!this.isRemoteReady()) return null;
    if (this.inFlight) return null;
    if (nowMs < this.nextAllowedAtMs) return null;
    if (snapshot.citizens.length === 0) return null;

    this.inFlight = true;
    this.nextAllowedAtMs = nowMs + LLM_INTERVAL_MS;

    try {
      const batch: CitizenSnapshot[] = [];
      for (let i = 0; i < Math.min(LLM_BATCH_SIZE, snapshot.citizens.length); i++) {
        const idx = (this.batchCursor + i) % snapshot.citizens.length;
        const c = snapshot.citizens[idx];
        if (c) batch.push(c);
      }
      this.batchCursor = (this.batchCursor + batch.length) % snapshot.citizens.length;
      const validIds = new Set(batch.map((c) => c.id));

      const summary = batch
        .map((c) => {
          const mem = c.recentMemories[0]?.text ?? 'sin sucesos recientes';
          const chosenTag = c.isChosen ? ', ELEGIDO' : '';
          return `id=${c.id}, ${c.name} (${ROLES[c.role]}${chosenTag}, fe=${RELIGIONS[c.religion]}, arma=${WEAPONS[c.weapon]}, mano=${HELD_ITEM_LABELS[c.heldItem]}, emocion=${EMOTIONS[c.emotion]}, recuerdo="${mem}")`;
        })
        .join('\n');

      const foodTotal =
        (snapshot.totalStock[ResourceId.Carne] ?? 0) +
        (snapshot.totalStock[ResourceId.Pescado] ?? 0) +
        (snapshot.totalStock[ResourceId.Comida] ?? 0);

      const systemPrompt =
        'Eres el alma narrativa de una villa medieval viva en español. Haz que cada aldeano hable y actúe con personalidad humana única, espontánea y nada predecible. Responde SOLO con un JSON válido sin markdown, sin comillas dobles en el diálogo y sin emojis. Formato exacto: {"plan":"construccion","aldeanos":[{"id":1,"intencion":"trabajar","emocion":"Sereno","dice":"Frase breve natural de máximo 12 palabras"}]}.';
      const userPrompt =
        `Día ${snapshot.day}, Fe=${snapshot.faith}, Saqueadores=${snapshot.activeRaidCount}, Expedición=${snapshot.expeditionActive ? 'en ruta con carruaje y antorchas' : 'en villa'}, Madera=${snapshot.totalStock[ResourceId.Madera]}, Piedra=${snapshot.totalStock[ResourceId.Piedra]}, Hierro=${snapshot.totalStock[ResourceId.Hierro]}, Comida=${foodTotal}, Monedas=${snapshot.totalStock[ResourceId.Monedas]}.\n` +
        `Planes permitidos: ${TOWN_PLANS.join(', ')}.\n` +
        `Intenciones permitidas: ${INTENTIONS.join(', ')}.\n` +
        `Emociones permitidas: ${EMOTIONS.join(', ')}.\n` +
        `Aldeanos:\n${summary}\nDevuelve SOLO JSON.`;

      const raw = await this.postChat(systemPrompt, userPrompt);
      if (!raw) return null;

      const parsed = extractJson(raw);
      if (!parsed) return null;

      const plan = sanitizePlan(parsed.plan);
      const rawList = Array.isArray(parsed.aldeanos) ? parsed.aldeanos : [];
      const aldeanos: LlmCitizenDirective[] = [];
      for (const item of rawList) {
        const clean = sanitizeCitizen(item, validIds);
        if (clean) aldeanos.push(clean);
      }

      if (aldeanos.length === 0) return null;
      return { plan, aldeanos, source: 'remote' };
    } finally {
      this.inFlight = false;
    }
  }

  async converseWithCitizen(
    citizen: CitizenSnapshot,
    snapshot: WorldSnapshot,
    playerMessage: string,
  ): Promise<{ reply: string; source: 'remote' | 'local' }> {
    const home = citizen.homeId >= 0 ? snapshot.buildings.find((b) => b.id === citizen.homeId) : undefined;
    const localFallback = composeLocalDialogueReply({
      name: citizen.name,
      role: citizen.role,
      emotion: citizen.emotion,
      intention: citizen.intention,
      coin: citizen.coin,
      hasHome: Boolean(home && home.stage >= 3),
      insidePerimeter: home ? home.insidePerimeter : true,
      mayorPlan: snapshot.mayorPlan,
      taxRate: snapshot.taxRate,
      religion: citizen.religion,
      weapon: citizen.weapon,
      heldItem: citizen.heldItem,
      isChosen: citizen.isChosen,
      memories: citizen.recentMemories,
      playerMessage,
      goal: citizen.goal,
      morale: citizen.morale,
      weather: snapshot.weather,
    });

    if (!this.isRemoteReady()) {
      return { reply: localFallback, source: 'local' };
    }

    // Direct player conversation uses its own lock so background village plans NEVER block player chat
    if (this.chatInFlight) {
      return { reply: localFallback, source: 'local' };
    }

    this.chatInFlight = true;
    try {
      const mems =
        citizen.recentMemories.length > 0
          ? citizen.recentMemories.map((m) => `- ${m.text}`).join('\n')
          : '- Jornada viva en la villa.';
      const systemPrompt =
        `Eres ${citizen.name}, ${ROLES[citizen.role]}${citizen.isChosen ? ' y ELEGIDO con poderes al mando de la aldea' : ''} en ${snapshot.settlementName}. ` +
        `Profesas ${RELIGIONS[citizen.religion]}, llevas ${HELD_ITEM_LABELS[citizen.heldItem]} y arma ${WEAPONS[citizen.weapon]}. ` +
        `Tu emoción actual es ${EMOTIONS[citizen.emotion]}. ` +
        `Tu meta personal es ${LIFE_GOAL_LABELS[(citizen.goal ?? 0) as LifeGoal] ?? 'salir adelante'} y tu ánimo está ${citizen.morale >= 38 ? 'alto' : citizen.morale <= -22 ? 'bajo' : 'tranquilo'}. ` +
        `Responde en español natural, expresivo y humano en 1 o 2 frases (máximo 40 palabras), sin emojis, sin comillas dobles ni markdown, apoyándote en tus recuerdos reales.`;
      const userPrompt =
        `Monedas: ${citizen.coin}. Fe de la aldea: ${snapshot.faith}. Saqueadores activos: ${snapshot.activeRaidCount}.\nRecuerdos recientes:\n${mems}\nEl regidor te dice: ${playerMessage}`;

      const raw = await this.postChat(systemPrompt, userPrompt, 24000);
      if (!raw) return { reply: localFallback, source: 'local' };

      const clean = raw
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/[`"*_#>]/g, '')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (clean.length < 4) return { reply: localFallback, source: 'local' };
      return { reply: clean.slice(0, 280), source: 'remote' };
    } finally {
      this.chatInFlight = false;
    }
  }

  async converseWithTribeMember(
    member: TribeMemberSnapshot,
    snapshot: WorldSnapshot,
    playerMessage: string,
  ): Promise<{ reply: string; source: 'remote' | 'local' }> {
    const stanceLabel = DIPLOMACY_STANCES[member.stance] ?? 'Neutral';
    const localFallback = composeLocalTribeReply({
      name: member.name,
      tribeName: member.tribeName,
      stanceLabel,
      memories: member.recentMemories,
      playerMessage,
    });

    if (!this.isRemoteReady() || this.chatInFlight) {
      return { reply: localFallback, source: 'local' };
    }

    this.chatInFlight = true;
    try {
      const mems =
        member.recentMemories.length > 0
          ? member.recentMemories.map((m) => `- ${m.text}`).join('\n')
          : '- Observamos vuestros movimientos desde la frontera.';
      const systemPrompt =
        `Eres ${member.name}, de ${member.tribeName}, tribu vecina de ${snapshot.settlementName}. ` +
        `Actitud diplomática actual: ${stanceLabel}. Responde en español sobrio y vivo en 1 o 2 frases breves (máximo 38 palabras), sin emojis ni markdown.`;
      const userPrompt = `Memoria compartida:\n${mems}\nEl regidor dice: ${playerMessage}`;

      const raw = await this.postChat(systemPrompt, userPrompt, 24000);
      if (!raw) return { reply: localFallback, source: 'local' };
      const clean = raw
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/[`"*_#>]/g, '')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
      return clean.length >= 4
        ? { reply: clean.slice(0, 280), source: 'remote' }
        : { reply: localFallback, source: 'local' };
    } finally {
      this.chatInFlight = false;
    }
  }

  /**
   * Real live AI 2-citizen conversation: each citizen has their OWN private knowledge & personality!
   * Citizen B does NOT know what Citizen A experienced until Citizen A says it aloud.
   */
  async converseBetweenCitizens(
    citizenA: CitizenSnapshot,
    citizenB: CitizenSnapshot,
    privateContextA: readonly string[],
    privateContextB: readonly string[],
    snapshot: WorldSnapshot,
  ): Promise<{ lineA: string; lineB: string; source: 'remote' } | null> {
    if (!this.isRemoteReady() || this.inFlight) return null;
    if (Date.now() < this.nextAllowedAtMs) return null;

    this.inFlight = true;
    this.nextAllowedAtMs = Date.now() + LLM_INTERVAL_MS;

    try {
      const systemPrompt =
        'Simulas un diálogo breve y 100% natural en español entre DOS aldeanos con MENTES SEPARADAS. ' +
        'Cada aldeano SOLO sabe sus propias vivencias privadas y responde según su propio carácter, oficio, ahorros en CV y estado de ánimo. ' +
        'NO repitas frases hechas ni compartas secretos que el otro no ha dicho. ' +
        'Responde SOLO JSON válido sin markdown ni emojis: {"diceA":"frase natural max 14 palabras","diceB":"respuesta directa de B max 14 palabras"}.';

      const userPrompt =
        `Villa ${snapshot.settlementName}, Día ${snapshot.day}, Moneda=${snapshot.currencyValue.toFixed(2)} CV, ` +
        `Electricidad=${snapshot.powerGridOnline ? 'encendida' : 'apagada'}, Fiesta=${snapshot.isHoliday ? snapshot.holidayName : 'día laboral'}.\n` +
        `ALDEANO A: ${citizenA.name} (${ROLES[citizenA.role]}, Valentía=${citizenA.traits[0]}, Diligencia=${citizenA.traits[1]}, Sociable=${citizenA.traits[2]}, Ahorrador=${citizenA.traits[3]}).\n` +
        `Mente privada de A:\n- ${privateContextA.join('\n- ')}\n` +
        `ALDEANO B: ${citizenB.name} (${ROLES[citizenB.role]}, Valentía=${citizenB.traits[0]}, Diligencia=${citizenB.traits[1]}, Sociable=${citizenB.traits[2]}, Ahorrador=${citizenB.traits[3]}).\n` +
        `Mente privada de B:\n- ${privateContextB.join('\n- ')}\n` +
        `Genera el diálogo real donde A habla a B y B responde desde su propia mente. SOLO JSON.`;

      const raw = await this.postChat(systemPrompt, userPrompt, 24000);
      if (!raw) return null;

      const parsed = extractJson(raw);
      if (!parsed) return null;

      const lineA = sanitizeBalloonSpeech(typeof parsed.diceA === 'string' ? parsed.diceA : '', '');
      const lineB = sanitizeBalloonSpeech(typeof parsed.diceB === 'string' ? parsed.diceB : '', '');
      if (lineA.length < 4 || lineB.length < 4) return null;

      return { lineA, lineB, source: 'remote' };
    } finally {
      this.inFlight = false;
    }
  }
}

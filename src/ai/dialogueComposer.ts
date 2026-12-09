import {
  EMOTIONS,
  EmotionId,
  HELD_ITEM_LABELS,
  HeldItemKind,
  INTENTION_LABELS,
  IntentionId,
  LIFE_GOAL_LABELS,
  LifeGoal,
  RELIGIONS,
  ROLES,
  ReligionId,
  RoleId,
  TOWN_PLAN_LABELS,
  TownPlanId,
  WEAPONS,
  WEATHER_LABELS,
  WeatherKind,
  WeaponId,
} from '../core/constants.ts';
import { mix32 } from '../core/rng.ts';
import type { MemorySummary } from '../core/types.ts';

/**
 * The local voice: a deterministic generative Spanish dialogue engine.
 *
 * Nothing here talks to a network. Lines are composed from grammar fragments
 * chosen by a hash of the speakers' ids, the tick and a caller salt, so the
 * same save always produces the same words (determinism tests stay exact) while
 * different villagers, hours and moods keep producing fresh sentences.
 *
 * Four layers feed the grammar:
 *  - situation: intention, role, held item, weather, hour, holiday
 *  - inner life: life goal and slow morale from the local brain
 *  - relationships: affinity toward the listener, spouse, rival
 *  - memory: the last private fact a citizen actually lived through
 */

type MoodBand = 0 | 1 | 2;

const enum Salt {
  Ambient = 1,
  ConversationA = 11,
  ConversationB = 23,
  Reaction = 37,
  Reply = 53,
  Greeting = 71,
}

function pick<T>(pool: readonly T[], seed: number): T {
  return pool[Math.abs(seed >>> 0) % pool.length] as T;
}

function moodBand(morale: number): MoodBand {
  if (morale <= -22) return 0;
  if (morale >= 38) return 2;
  return 1;
}

function timeBand(dayTime: number): 0 | 1 | 2 | 3 {
  if (dayTime < 0.2) return 0;
  if (dayTime < 0.32) return 1;
  if (dayTime < 0.74) return 2;
  return 3;
}

function firstName(name: string): string {
  return name.split(' ')[0] ?? name;
}

function trimPeriod(text: string): string {
  return text.replace(/[.]+$/, '');
}

function capitalize(text: string): string {
  if (text.length === 0) return text;
  return text[0]!.toUpperCase() + text.slice(1);
}

/* ------------------------------------------------------------------ *
 * Ambient barks: what a villager says to nobody in particular.
 * ------------------------------------------------------------------ */

const BALLOON_LINES: Record<IntentionId, readonly string[]> = {
  [IntentionId.Trabajar]: [
    'Buena madera y hierro para nuestra villa',
    'El trigo dorado ya pide hoz en las parcelas',
    'Con el carruaje minero llenaremos el aserradero',
    'El mercado pide género fresco y herramientas',
    'Con cada tronco crece el abrigo del valle',
    'El yunque y el molino no descansan hoy',
  ],
  [IntentionId.Pescar]: [
    'El agua clara deja ver las truchas hoy',
    'Paciencia junto a la orilla donde rompe espuma',
    'El río bendice a quien sabe esperar',
    'Pica la caña cerca del remanso profundo',
  ],
  [IntentionId.Cazar]: [
    'Los ciervos bajaron al río a beber',
    'Con el arco tenso por la espesura norte',
    'Traeremos carne y pieles antes de anochecer',
    'Vigilo huellas de jabalí y lobos',
  ],
  [IntentionId.Construir]: [
    'Aseguramos las vigas de roble antes de techar',
    'Piedra tallada firme en el zócalo nuevo',
    'Otra techumbre que abriga a las familias',
    'Martillo firme levanta un reino duradero',
  ],
  [IntentionId.Patrullar]: [
    'Antorcha en alto, ningún saqueador pasará',
    'Ronda despejada junto a la empalizada norte',
    'Vigilamos la frontera y los carros mineros',
    'El hierro de la lanza guarda nuestro sueño',
  ],
  [IntentionId.Descansar]: [
    'El calor del hogar reconforta tras la faena',
    'Mañana volveremos al valle con nuevas fuerzas',
    'Qué paz da el fuego propio al anochecer',
    'Un respiro breve antes de seguir andando',
  ],
  [IntentionId.Charlar]: [
    'Dicen que el Elegido protege nuestra aldea',
    '¿Viste partir el carruaje con antorchas hacia la mina?',
    'El valle cambia cada estación, nadie se aburre',
    'Da gusto escuchar el yunque de la herrería',
  ],
  [IntentionId.Cortejar]: [
    'Contigo cualquier invierno será templado',
    'Podríamos alzar juntos un hogar junto al río',
    'Tu compañía ilumina toda la plaza',
    'Paseemos bajo los abedules al caer la tarde',
  ],
  [IntentionId.Ayudar]: [
    'Toma parte de mi ración, nadie queda atrás',
    'Arrimemos el hombro hasta que recuperes vigor',
    'Cuenta con mi mano cuando flaquen fuerzas',
    'La comunidad sostiene a quien tropieza',
  ],
  [IntentionId.Pasear]: [
    'Exploro las sendas hacia la mina del oeste',
    'El aire del río trae aroma a pino húmedo',
    'Me acerco al Santuario a contemplar el fuego',
    'Qué fértiles se ven las tierras más allá',
  ],
  [IntentionId.Pelear]: [
    '¡Atrás saqueadores, no tocaréis nuestro grano!',
    '¡Acero firme, defendemos cada casa del valle!',
    '¡Por el Elegido y por nuestra gente!',
    'Ningún bandido ni lobo intimida a Valdecuervo',
  ],
  [IntentionId.Celebrar]: [
    'Elevamos plegarias junto al fuego del Santuario',
    'Brindemos por la fe, el pan y la concordia',
    'Hoy la plaza respira esperanza viva',
    'Que la bendición guarde nuestras cosechas',
  ],
};

const WEATHER_BARKS: Record<WeatherKind, readonly string[]> = {
  [WeatherKind.Clear]: [
    'Cielo abierto, se ve el valle entero',
    'El sol calienta de gusto hoy',
    'Jornada limpia para salir al campo',
  ],
  [WeatherKind.Breeze]: [
    'Esta brisa del río refresca la faena',
    'El viento mueve las hojas del álamo',
    'Con este aire se trabaja a gusto',
  ],
  [WeatherKind.Overcast]: [
    'Cielo gris, pero sin mosquitos',
    'Nublado y fresco, buena hora para el yunque',
    'Se está bien sin sol pegando',
  ],
  [WeatherKind.Rain]: [
    'La lluvia riega las siembras por nosotros',
    'Con este barro las botas pesan doble',
    'Que siga lloviendo, el granero lo agradece',
  ],
  [WeatherKind.Storm]: [
    'Truena fuerte sobre el cerro',
    'Mejor no alejarse del fuego con esta tormenta',
    'El río viene crecido, cuidado al cruzar',
  ],
};

const GOAL_BARKS: Record<LifeGoal, readonly string[]> = {
  [LifeGoal.None]: ['Buscando qué hacer con el día'],
  [LifeGoal.Hogar]: [
    'Este mes quiero techo propio',
    'Ando juntando madera para mi casa',
    'Cada viga me acerca a mi hogar',
  ],
  [LifeGoal.Fortuna]: [
    'Quiero llenar la bolsa antes del invierno',
    'Cada moneda cuenta para mi fortuna',
    'Ahorro para comprar mi propio terreno',
  ],
  [LifeGoal.Amor]: [
    'Hay alguien que me quita el sueño',
    'Ando con el corazón inquieto',
    'Un día de estos me atrevo a decirlo',
  ],
  [LifeGoal.Oficio]: [
    'Quiero dominar bien el oficio',
    'Practico cada día para ser el mejor',
    'Mi meta es que mi trabajo hable por mí',
  ],
  [LifeGoal.Fe]: [
    'Le pido al Santuario por la aldea',
    'Mi fe me sostiene en las malas',
    'Hoy toca una plegaria antes de la faena',
  ],
  [LifeGoal.Proteccion]: [
    'No pienso dejar pasar a ningún saqueador',
    'Vigilo el cerco cada noche',
    'Alguien tiene que cuidar a los que duermen',
  ],
  [LifeGoal.Familia]: [
    'Mi familia es lo primero',
    'Quiero que los míos no pasen hambre',
    'Trabajo para que en casa no falte nada',
  ],
  [LifeGoal.Exploracion]: [
    'Quiero ver qué hay más allá del río',
    'Me tienta la frontera',
    'Dicen que al norte hay ruinas sin nombre',
  ],
};

const MORALE_BARKS: Record<MoodBand, readonly string[]> = {
  0: ['Ando bajo de ánimo', 'Hay días que pesan', 'Me falta el aliento hoy'],
  1: ['Uno hace lo que puede', 'El día va pasando', 'Seguimos, que hay faena'],
  2: ['Ando contento', 'El ánimo está alto', 'Hoy todo se siente liviano'],
};

export interface SpeechFlavor {
  goal?: number;
  morale?: number;
  weather?: WeatherKind;
  dayTime?: number;
  isHoliday?: boolean;
  mayorPlan?: TownPlanId;
  listenerName?: string;
  affinity?: number;
  privateFact?: string;
  tick?: number;
  salt?: number;
}

export function sanitizeBalloonSpeech(raw: string, fallback = 'Seguimos firmes en el valle'): string {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, ' ');
  const cleaned = withoutThink
    .replace(/[`"*_#>\[\]{}]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  const words = cleaned.split(' ').filter((w) => w.length > 0);
  if (words.length === 0) return fallback;
  return words.slice(0, 12).join(' ');
}

/**
 * One bubble line for a villager walking the world. Prefers a lived memory,
 * then mood, then the local mind's goal and weather, then the intention pool.
 */
export function composeAmbientSpeech(
  intention: IntentionId,
  emotion: EmotionId,
  seedHash: number,
  recentMemory?: MemorySummary,
  flavor?: SpeechFlavor,
): string {
  if (recentMemory && (seedHash & 3) === 0) {
    return sanitizeBalloonSpeech(recentMemory.text);
  }

  const morale = flavor?.morale ?? 0;
  const band = moodBand(morale);
  const salt = flavor?.salt ?? Salt.Ambient;

  if (emotion === EmotionId.Hambriento) {
    return 'Hace falta llevar más víveres al granero';
  }
  if (emotion === EmotionId.Inquieto) {
    return 'Algo acecha con antorchas más allá del cerco';
  }
  if (emotion === EmotionId.Enamorado) {
    return 'La plaza brilla distinta cuando estás cerca';
  }
  if (emotion === EmotionId.Cansado) {
    return pick(
      ['Los brazos ya pesan, toca descanso', 'Un rato de sombra y sigo', 'La faena puede esperar un poco'],
      mix32(seedHash ^ (salt * 977)),
    );
  }

  const roll = mix32(seedHash ^ Math.imul(salt, 0x9e3779b1)) % 100;

  if (flavor?.isHoliday && roll < 45) {
    return sanitizeBalloonSpeech(
      pick(
        ['Hoy es día de fiesta en el valle', 'Se oye música desde la plaza', 'Guardo el martillo, hoy se celebra'],
        seedHash,
      ),
    );
  }
  if (flavor?.weather !== undefined && roll < 34) {
    return sanitizeBalloonSpeech(pick(WEATHER_BARKS[flavor.weather] ?? WEATHER_BARKS[WeatherKind.Clear], seedHash));
  }
  if (flavor?.goal !== undefined && flavor.goal !== LifeGoal.None && roll < 62) {
    return sanitizeBalloonSpeech(pick(GOAL_BARKS[flavor.goal as LifeGoal] ?? GOAL_BARKS[LifeGoal.None], seedHash));
  }
  if (band !== 1 && roll >= 62 && roll < 78) {
    return sanitizeBalloonSpeech(pick(MORALE_BARKS[band], seedHash));
  }

  const pool = BALLOON_LINES[intention] ?? BALLOON_LINES[IntentionId.Pasear];
  return sanitizeBalloonSpeech(pick(pool, seedHash));
}

/* ------------------------------------------------------------------ *
 * Player conversation: answering the ruler directly.
 * ------------------------------------------------------------------ */

export interface LocalReplyParams {
  name: string;
  role: RoleId;
  emotion: EmotionId;
  intention: IntentionId;
  coin: number;
  hasHome: boolean;
  insidePerimeter: boolean;
  mayorPlan: TownPlanId;
  taxRate: number;
  religion?: ReligionId;
  weapon?: WeaponId;
  heldItem?: HeldItemKind;
  isChosen?: boolean;
  memories: readonly MemorySummary[];
  playerMessage: string;
  goal?: number;
  morale?: number;
  weather?: WeatherKind;
}

export function composeLocalDialogueReply(params: LocalReplyParams): string {
  const msg = params.playerMessage.toLowerCase();
  const roleLabel = ROLES[params.role] ?? 'Vecino';
  const emotionLabel = EMOTIONS[params.emotion] ?? 'Sereno';
  const relLabel = RELIGIONS[params.religion ?? ReligionId.CultoDelAlba];
  const weaponLabel = WEAPONS[params.weapon ?? WeaponId.None];
  const heldLabel = HELD_ITEM_LABELS[params.heldItem ?? HeldItemKind.None];
  const memoryLine = params.memories[0]?.text;
  const goal = (params.goal ?? LifeGoal.None) as LifeGoal;
  const goalLabel = goal !== LifeGoal.None ? LIFE_GOAL_LABELS[goal].toLowerCase() : '';
  const band = moodBand(params.morale ?? 0);
  const weatherLabel =
    params.weather !== undefined ? (WEATHER_LABELS[params.weather] ?? '').toLowerCase() : '';

  if (
    msg.includes('fe') ||
    msg.includes('religion') ||
    msg.includes('dios') ||
    msg.includes('elegid') ||
    msg.includes('poder')
  ) {
    return params.isChosen
      ? `Llevo el manto de Elegido bajo ${relLabel}. Si invocas mis poderes, protegeré a cada habitante del valle.`
      : `Sigo las enseñanzas de ${relLabel} y respeto el fuego del Santuario. Un buen Elegido nos da coraje en las noches oscuras.`;
  }

  if (msg.includes('mina') || msg.includes('hierro') || msg.includes('carruaje') || msg.includes('expedici')) {
    return `Las minas guardan buen hierro para la herrería. Cuando parte el carruaje con antorchas, todos confiamos en la escolta.`;
  }

  if (msg.includes('saqueador') || msg.includes('arma') || msg.includes('lobo') || msg.includes('peligro')) {
    return `Ahora porto ${weaponLabel.toLowerCase()} y llevo en mano ${heldLabel.toLowerCase()}. Como ${roleLabel.toLowerCase()}, no temo defender la empalizada.`;
  }

  if (msg.includes('impuesto') || msg.includes('tasa') || msg.includes('moneda') || msg.includes('dinero')) {
    const taxNote = params.insidePerimeter
      ? `Con el tributo al ${params.taxRate}% pago por el resguardo de la empalizada.`
      : 'Al vivir fuera del cerco no pago tributo, aunque vigilo más de cerca el bosque.';
    return `Llevo ${params.coin} monedas encima. ${taxNote}`;
  }

  if (msg.includes('casa') || msg.includes('hogar') || msg.includes('vivir') || msg.includes('barrio')) {
    return params.hasHome
      ? `Ya cuento con techo firme y me siento ${emotionLabel.toLowerCase()}. ${memoryLine ?? 'Espero que el barrio siga creciendo.'}`
      : `Aún reúno madera, piedra y monedas para levantar mi propia casa. Ahora sigo ${INTENTION_LABELS[params.intention].toLowerCase()}.`;
  }

  if (msg.includes('plan') || msg.includes('alcalde') || msg.includes('trabajo')) {
    return `Ahora estoy ${INTENTION_LABELS[params.intention].toLowerCase()} llevando ${heldLabel.toLowerCase()}. El concejo marca ${TOWN_PLAN_LABELS[params.mayorPlan].toLowerCase()}.`;
  }

  if (msg.includes('sueñ') || msg.includes('sueno') || msg.includes('meta') || msg.includes('quieres') || msg.includes('proyecto')) {
    if (goalLabel) {
      return band === 0
        ? `Mi meta es ${goalLabel}, aunque hoy las fuerzas no acompañan. Poco a poco, señor.`
        : `Mi meta es ${goalLabel}. Llevo ${params.coin} monedas y no pienso rendirme.`;
    }
    return `Sueño con un valle tranquilo, señor. Por ahora sigo ${INTENTION_LABELS[params.intention].toLowerCase()}.`;
  }

  if (msg.includes('rio') || msg.includes('río') || msg.includes('cruzar') || msg.includes('agua')) {
    return weatherLabel === 'tormenta'
      ? 'Con esta tormenta el río viene crecido. Mejor rodear por el vado antes de nadar.'
      : 'El río no me asusta; sé nadar y elegir dónde cruzar. Aunque con lluvia espero un poco.';
  }

  if (band === 0 && (params.morale ?? 0) <= -22) {
    return `Ando bajo de ánimo, señor. Aun así sigo ${INTENTION_LABELS[params.intention].toLowerCase()}. Con que no falte pan, mañana será mejor.`;
  }

  if (memoryLine) {
    return `Me siento ${emotionLabel.toLowerCase()} mientras sigo ${INTENTION_LABELS[params.intention].toLowerCase()}. Aún recuerdo esto: ${memoryLine}`;
  }

  if (goalLabel) {
    return `Saludos, soy ${params.name}, ${roleLabel.toLowerCase()}. Mi meta es ${goalLabel}, y hoy me toca ${INTENTION_LABELS[params.intention].toLowerCase()}.`;
  }

  return `Saludos. Soy ${params.name}, ${roleLabel.toLowerCase()} de fe ${relLabel}. Llevo ${heldLabel.toLowerCase()} y me siento ${emotionLabel.toLowerCase()}.`;
}

/* ------------------------------------------------------------------ *
 * Two villagers talking: a real exchange, not two parallel monologues.
 * ------------------------------------------------------------------ */

export interface ConversationActor {
  id: number;
  name: string;
  role: RoleId;
  emotion?: EmotionId;
  intention: IntentionId;
  goal?: number;
  morale?: number;
  coin?: number;
  hasHome?: boolean;
  spouseId?: number;
  traits?: readonly number[];
  memories?: readonly MemorySummary[];
}

export interface ConversationContext {
  tick: number;
  weather?: WeatherKind;
  isHoliday?: boolean;
  holidayName?: string;
  dayTime?: number;
  mayorPlan?: TownPlanId;
  affinity?: number;
  privateFactA?: string;
  privateFactB?: string;
  salt?: number;
}

export interface ComposedConversation {
  lineA: string;
  lineB: string;
}

const GREETINGS: Record<0 | 1 | 2 | 3, readonly string[]> = {
  0: ['Buenas noches', 'Aún despierto', 'Qué noche más larga'],
  1: ['Buenos días', 'Madrugaste como yo', 'Ya clarea el valle'],
  2: ['Buenas', 'Salud', 'Buen día', 'Hola'],
  3: ['Buenas tardes', 'Ya cae el sol', 'Se va la tarde'],
};

const INTENTION_CLAUSES: Record<IntentionId, readonly string[]> = {
  [IntentionId.Trabajar]: [
    'ando con la carga de leña',
    'voy camino del aserradero',
    'tengo faena en el mercado',
  ],
  [IntentionId.Pescar]: ['voy a probar suerte al río', 'tengo la caña preparada', 'busco truchas en el remanso'],
  [IntentionId.Cazar]: ['salgo a seguir huellas', 'llevo el arco tenso', 'voy al bosque por carne'],
  [IntentionId.Construir]: ['estoy levantando paredes', 'ando con piedra y argamasa', 'toco vigas nuevas hoy'],
  [IntentionId.Patrullar]: ['hago la ronda del cerco', 'vigilo la empalizada', 'llevo la antorcha en alto'],
  [IntentionId.Descansar]: ['me tomo un respiro', 'voy a sentarme un rato', 'necesito descansar los brazos'],
  [IntentionId.Charlar]: ['ando de charla por la plaza', 'busco con quién conversar', 'me distraigo un poco'],
  [IntentionId.Cortejar]: ['ando con el corazón revuelto', 'voy a ver a quien me gusta', 'me arreglo para la tarde'],
  [IntentionId.Ayudar]: ['voy a echar una mano', 'llevo comida a quien la necesita', 'ayudo donde haga falta'],
  [IntentionId.Pasear]: ['doy una vuelta por el valle', 'camino sin prisa', 'miro cómo crece todo'],
  [IntentionId.Pelear]: ['voy a por esos saqueadores', 'defiendo el grano con el acero', 'no retrocedo un paso'],
  [IntentionId.Celebrar]: ['voy al fuego del Santuario', 'ando de celebración', 'toca plegaria y vino'],
};

const GOAL_CLAUSES: Record<LifeGoal, readonly string[]> = {
  [LifeGoal.None]: ['sin rumbo fijo, como el viento', 'viendo qué trae el día'],
  [LifeGoal.Hogar]: ['quiero techo propio este año', 'junto madera para mi casa', 'cada piedra me acerca a mi hogar'],
  [LifeGoal.Fortuna]: ['quiero hacer fortuna en el valle', 'cuido cada moneda', 'ahorro para comprar terreno'],
  [LifeGoal.Amor]: ['ando buscando pareja', 'hay alguien que me quita el sueño', 'quiero formar familia algún día'],
  [LifeGoal.Oficio]: ['quiero dominar mi oficio', 'practico para ser el mejor', 'mi trabajo hablará por mí'],
  [LifeGoal.Fe]: ['sirvo a mi fe', 'rezo por la aldea', 'el Santuario me da fuerzas'],
  [LifeGoal.Proteccion]: ['quiero proteger la aldea', 'no dejaré pasar a nadie', 'cuido a los que duermen'],
  [LifeGoal.Familia]: ['mi familia es lo primero', 'trabajo por los míos', 'que en casa no falte nada'],
  [LifeGoal.Exploracion]: ['quiero ver la frontera', 'me tienta el otro lado del río', 'busco ruinas al norte'],
};

const MORALE_CLAUSES: Record<MoodBand, readonly string[]> = {
  0: ['ando bajo de ánimo', 'los días pesan', 'me cuesta arrancar hoy'],
  1: ['voy tirando', 'se hace lo que se puede', 'el día pasa como sea'],
  2: ['ando contento', 'el ánimo está alto', 'hoy todo se siente liviano'],
};

const WARM_REACTIONS: readonly string[] = [
  'Me alegra oírte',
  'Eso me gusta',
  'Bien dicho',
  'Así se habla',
];
const NEUTRAL_REACTIONS: readonly string[] = ['Ya veo', 'Tiene sentido', 'Puede ser', 'Entiendo'];
const COLD_REACTIONS: readonly string[] = ['Ya veremos', 'Si tú lo dices', 'No me convence'];
const HOLIDAY_REACTIONS: readonly string[] = [
  '¡Salud!',
  '¡Qué buena fiesta!',
  'Hoy se brinda',
];

function goalClause(goal: number, seed: number): string {
  return pick(GOAL_CLAUSES[(goal as LifeGoal) ?? LifeGoal.None] ?? GOAL_CLAUSES[LifeGoal.None], seed);
}

/** Clamp a lived fact to whole words inside the 12-word balloon budget. */
function factSnippet(fact: string, prefix: string, maxTotalWords = 11): string {
  const used = prefix.split(/\s+/).filter((w) => w.length > 0).length;
  const budget = Math.max(2, maxTotalWords - used);
  const words = trimPeriod(fact).split(/\s+/).filter((w) => w.length > 0);
  if (words.length <= budget) return words.join(' ');
  return words.slice(0, budget).join(' ');
}

function intentionClause(intention: IntentionId, seed: number): string {
  return pick(INTENTION_CLAUSES[intention] ?? INTENTION_CLAUSES[IntentionId.Pasear], seed);
}

function moraleClause(morale: number, seed: number): string {
  return pick(MORALE_CLAUSES[moodBand(morale)], seed);
}

function weatherClause(weather: WeatherKind, seed: number): string {
  return pick(WEATHER_BARKS[weather] ?? WEATHER_BARKS[WeatherKind.Clear], seed);
}

function reactionFor(affinity: number, isHoliday: boolean, seed: number): string {
  if (isHoliday) return pick(HOLIDAY_REACTIONS, seed);
  if (affinity >= 25) return pick(WARM_REACTIONS, seed);
  if (affinity <= -20) return pick(COLD_REACTIONS, seed);
  return pick(NEUTRAL_REACTIONS, seed);
}

/**
 * Composes a two-turn exchange between two villagers. The opener draws on the
 * speaker's private fact, goal and current task; the answer reacts to the
 * relationship and answers with the listener's own inner life. Same inputs,
 * same words: fully deterministic and worker-safe.
 */
export function composeMindConversation(
  a: ConversationActor,
  b: ConversationActor,
  ctx: ConversationContext,
): ComposedConversation {
  const salt = ctx.salt ?? 0;
  const dayTime = ctx.dayTime ?? 0.5;
  const affinity = ctx.affinity ?? 0;
  const nameA = firstName(a.name);
  const nameB = firstName(b.name);
  const base = mix32(
    Math.imul(ctx.tick | 0, 0x85ebca6b) ^
      Math.imul(a.id + 1, 0x27d4eb2d) ^
      Math.imul(b.id + 1, 0x165667b1) ^
      Math.imul(salt + 1, 0x9e3779b9),
  );

  const greet = pick(GREETINGS[timeBand(dayTime)], mix32(base ^ Salt.Greeting));

  // What A chooses to say: private news, personal arc, or the day itself.
  const aRoll = mix32(base ^ Salt.ConversationA) % 100;
  let aClause = '';
  let aBody: string;
  if (ctx.privateFactA && aRoll < 42) {
    aClause = factSnippet(ctx.privateFactA, `${greet}, ${nameB}, te cuento algo:`);
    aBody = `${nameB}, te cuento algo: ${aClause}`;
  } else if (a.goal !== undefined && aRoll < 70) {
    aClause = goalClause(a.goal, mix32(base ^ 5));
    aBody = `${nameB}, ${aClause}`;
  } else if (ctx.weather !== undefined && aRoll < 84) {
    aClause = weatherClause(ctx.weather, mix32(base ^ 7));
    aBody = `${nameB}, ${aClause}`;
  } else {
    aClause = intentionClause(a.intention, mix32(base ^ 9));
    aBody = `${nameB}, ${aClause}`;
  }
  const lineA = sanitizeBalloonSpeech(`${greet}, ${aBody}.`);

  // B reacts to the bond, then answers with their own life.
  const reaction = reactionFor(affinity, ctx.isHoliday === true, mix32(base ^ Salt.Reaction));
  const bRoll = mix32(base ^ Salt.ConversationB) % 100;
  let bBody: string;
  if (ctx.privateFactB && bRoll < 34) {
    bBody = `Yo también tengo lo mío: ${factSnippet(ctx.privateFactB, `${reaction}, ${nameA}. Yo también tengo lo mío:`)}`;
  } else if (b.goal !== undefined && bRoll < 66) {
    bBody = `Por mi parte, ${goalClause(b.goal, mix32(base ^ 13))}`;
  } else if (bRoll < 84) {
    bBody = `Ahora mismo ${intentionClause(b.intention, mix32(base ^ 15))}`;
  } else {
    bBody = moraleClause(b.morale ?? 0, mix32(base ^ 17));
  }
  // Two neighbours rarely echo the same sentence back at each other.
  if (aClause.length > 0 && bBody.includes(aClause)) {
    bBody = `Por mi parte, ${moraleClause(b.morale ?? 0, mix32(base ^ 31))}`;
  }
  const lineB = sanitizeBalloonSpeech(`${reaction}, ${nameA}. ${capitalize(bBody)}.`);

  return { lineA, lineB };
}

/** Short internal voice used by UI cards: what this villager cares about now. */
export function composeInnerVoice(goal: number, morale: number, seed: number): string {
  const goalLine = goalClause(goal, mix32(seed ^ 3));
  const moodLine = moraleClause(morale, mix32(seed ^ 21));
  return sanitizeBalloonSpeech(`${moodLine}; ${goalLine}`, goalLine);
}

export function composeLocalTribeReply(params: {
  name: string;
  tribeName: string;
  stanceLabel: string;
  memories: readonly MemorySummary[];
  playerMessage: string;
}): string {
  const msg = params.playerMessage.toLowerCase();
  const recent = params.memories[0]?.text;

  if (msg.includes('paz') || msg.includes('comerci') || msg.includes('trueque') || msg.includes('regalo')) {
    return `Soy ${params.name}, de ${params.tribeName}. Nuestra postura hoy es ${params.stanceLabel.toLowerCase()}; el trueque limpio y los presentes siempre abren camino.`;
  }
  if (recent) {
    return `Hablo por ${params.tribeName}. Recordamos bien esto: ${recent} Mantenemos actitud ${params.stanceLabel.toLowerCase()}.`;
  }
  return `Soy ${params.name}, de ${params.tribeName}. Observamos vuestra empalizada con actitud ${params.stanceLabel.toLowerCase()}.`;
}

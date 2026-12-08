import {
  EMOTIONS,
  EmotionId,
  HELD_ITEM_LABELS,
  HeldItemKind,
  INTENTION_LABELS,
  IntentionId,
  RELIGIONS,
  ROLES,
  ReligionId,
  RoleId,
  TOWN_PLAN_LABELS,
  TownPlanId,
  WEAPONS,
  WeaponId,
} from '../core/constants.ts';
import type { MemorySummary } from '../core/types.ts';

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
    'Cuenta con mi mano cuando flaqueen fuerzas',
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

export function composeAmbientSpeech(
  intention: IntentionId,
  emotion: EmotionId,
  seedHash: number,
  recentMemory?: MemorySummary,
): string {
  if (recentMemory && (seedHash & 3) === 0) {
    return sanitizeBalloonSpeech(recentMemory.text);
  }
  if (emotion === EmotionId.Hambriento) {
    return 'Hace falta llevar más víveres al granero';
  }
  if (emotion === EmotionId.Inquieto) {
    return 'Algo acecha con antorchas más allá del cerco';
  }
  if (emotion === EmotionId.Enamorado) {
    return 'La plaza brilla distinta cuando estás cerca';
  }
  const pool = BALLOON_LINES[intention] ?? BALLOON_LINES[IntentionId.Pasear];
  const pick = pool[Math.abs(seedHash) % pool.length] ?? 'Buen día en el valle';
  return sanitizeBalloonSpeech(pick);
}

export function composeLocalDialogueReply(params: {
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
}): string {
  const msg = params.playerMessage.toLowerCase();
  const roleLabel = ROLES[params.role] ?? 'Vecino';
  const emotionLabel = EMOTIONS[params.emotion] ?? 'Sereno';
  const relLabel = RELIGIONS[params.religion ?? ReligionId.CultoDelAlba];
  const weaponLabel = WEAPONS[params.weapon ?? WeaponId.None];
  const heldLabel = HELD_ITEM_LABELS[params.heldItem ?? HeldItemKind.None];
  const memoryLine = params.memories[0]?.text;

  if (msg.includes('fe') || msg.includes('religion') || msg.includes('dios') || msg.includes('elegid') || msg.includes('poder')) {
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

  if (memoryLine) {
    return `Me siento ${emotionLabel.toLowerCase()} mientras sigo ${INTENTION_LABELS[params.intention].toLowerCase()}. Aún recuerdo esto: ${memoryLine}`;
  }

  return `Saludos. Soy ${params.name}, ${roleLabel.toLowerCase()} de fe ${relLabel}. Llevo ${heldLabel.toLowerCase()} y me siento ${emotionLabel.toLowerCase()}.`;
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

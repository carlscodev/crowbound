import {
  CITIZEN_ACTIVITY_LABELS,
  CitizenActivity,
  EMOTIONS,
  HELD_ITEM_LABELS,
  INTENTION_LABELS,
  RELIGIONS,
  ROLES,
  WeatherKind,
} from '../core/constants.ts';
import type { CitizenSnapshot, WorldSnapshot } from '../core/types.ts';

export interface PrivateCitizenMind {
  citizenId: number;
  facts: string[];
  heardRumors: string[];
  lastConversationTick: number;
  conversationCount: number;
}

const MAX_PRIVATE_FACTS = 6;
const MAX_RUMORS = 4;

/**
 * Decentralized Per-Citizen Cognitive Mind Store:
 * Every villager keeps THEIR OWN private observations & rumors heard from people they actually met.
 * Nobody shares a hive mind: Citizen A only knows what A personally did/saw or was told by another villager!
 */
export class IndividualMindStore {
  private readonly minds = new Map<number, PrivateCitizenMind>();
  private readonly recentPairs = new Map<string, number>();
  private usedLineCounter = 0;

  getMind(citizenId: number): PrivateCitizenMind {
    let m = this.minds.get(citizenId);
    if (!m) {
      m = {
        citizenId,
        facts: [],
        heardRumors: [],
        lastConversationTick: -999,
        conversationCount: 0,
      };
      this.minds.set(citizenId, m);
    }
    return m;
  }

  private pushFact(mind: PrivateCitizenMind, fact: string): void {
    if (!fact || mind.facts[0] === fact) return;
    const idx = mind.facts.indexOf(fact);
    if (idx >= 0) mind.facts.splice(idx, 1);
    mind.facts.unshift(fact);
    if (mind.facts.length > MAX_PRIVATE_FACTS) mind.facts.length = MAX_PRIVATE_FACTS;
  }

  pushRumor(recipientId: number, fromName: string, rumor: string): void {
    const mind = this.getMind(recipientId);
    const shortFrom = fromName.split(' ')[0] ?? fromName;
    const entry = `${shortFrom} me contó: ${rumor}`;
    if (mind.heardRumors.includes(entry)) return;
    mind.heardRumors.unshift(entry);
    if (mind.heardRumors.length > MAX_RUMORS) mind.heardRumors.length = MAX_RUMORS;
  }

  /**
   * Updates each citizen's private memory strictly from THEIR OWN personal state & nearby experience.
   */
  observeOwnExperience(snapshot: WorldSnapshot): void {
    for (const c of snapshot.citizens) {
      const mind = this.getMind(c.id);
      if (c.recentMemories[0]?.text) {
        this.pushFact(mind, c.recentMemories[0].text);
      }
      if (c.activity === CitizenActivity.WaterCrops) {
        this.pushFact(mind, 'Estuve regando las siembras con mi cubo de agua');
      } else if (c.activity === CitizenActivity.FishHard) {
        this.pushFact(mind, 'Hoy peleé con un pez enorme junto a la orilla');
      } else if (c.activity === CitizenActivity.DrinkWine) {
        this.pushFact(mind, 'Estuve brindando con vino fresco en la reunión');
      } else if (c.activity === CitizenActivity.RefuelPlant) {
        this.pushFact(mind, 'Acabo de repostar gasolina en la planta eléctrica');
      } else if (c.activity === CitizenActivity.SitBench) {
        this.pushFact(mind, 'Me senté un rato en el banco a observar la plaza');
      } else if (c.activity === CitizenActivity.EatSlow) {
        this.pushFact(mind, 'Disfruté una buena comida caliente sin prisas');
      } else if (c.activity === CitizenActivity.EatFast) {
        this.pushFact(mind, 'Comí un bocado rápido para volver a trabajar');
      }
      if (c.coin >= 45) {
        this.pushFact(mind, `Tengo ${c.coin} CV ahorradas para mejorar mi hogar`);
      }
      if (snapshot.powerGridOnline && mind.facts.length < 3) {
        this.pushFact(mind, 'Las farolas eléctricas iluminan muy bien esta noche');
      }
      if (snapshot.isHoliday) {
        this.pushFact(mind, `Hoy celebramos ${snapshot.holidayName}`);
      }
    }
  }

  getPrivateContextLines(citizen: CitizenSnapshot): string[] {
    const mind = this.getMind(citizen.id);
    const out: string[] = [];
    if (citizen.activity !== CitizenActivity.None) {
      out.push(`Ahora mismo: ${CITIZEN_ACTIVITY_LABELS[citizen.activity]}`);
    } else {
      out.push(`Ahora mismo: ${INTENTION_LABELS[citizen.intention]} (${HELD_ITEM_LABELS[citizen.heldItem]})`);
    }
    out.push(`Ahorros personales: ${citizen.coin} CV; ánimo: ${EMOTIONS[citizen.emotion]}; fe: ${RELIGIONS[citizen.religion]}`);
    for (const f of mind.facts.slice(0, 3)) out.push(`Vivencia propia: ${f}`);
    for (const r of mind.heardRumors.slice(0, 2)) out.push(r);
    return out;
  }

  pickConversingPair(snapshot: WorldSnapshot): { a: CitizenSnapshot; b: CitizenSnapshot } | null {
    const awake = snapshot.citizens.filter((c) => !c.insideHome);
    if (awake.length < 2) return null;

    let bestPair: { a: CitizenSnapshot; b: CitizenSnapshot; score: number } | null = null;
    for (let i = 0; i < awake.length; i++) {
      const a = awake[i]!;
      const mindA = this.getMind(a.id);
      if (snapshot.tick - mindA.lastConversationTick < 150) continue;
      for (let j = i + 1; j < awake.length; j++) {
        const b = awake[j]!;
        const mindB = this.getMind(b.id);
        if (snapshot.tick - mindB.lastConversationTick < 150) continue;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist > 6.2) continue;
        const pairKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
        const lastPairTick = this.recentPairs.get(pairKey) ?? -9999;
        if (snapshot.tick - lastPairTick < 420) continue;

        const score = 10 - dist + (a.spouseId === b.id ? 2.5 : 0) + (snapshot.isHoliday ? 2 : 0);
        if (!bestPair || score > bestPair.score) {
          bestPair = { a, b, score };
        }
      }
    }

    if (!bestPair) return null;
    const { a, b } = bestPair;
    this.getMind(a.id).lastConversationTick = snapshot.tick;
    this.getMind(b.id).lastConversationTick = snapshot.tick;
    this.getMind(a.id).conversationCount++;
    this.getMind(b.id).conversationCount++;
    const pairKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
    this.recentPairs.set(pairKey, snapshot.tick);
    return { a, b };
  }

  /**
   * Transfers one private observation from A to B so news genuinely spreads citizen-to-citizen!
   */
  shareKnowledgeBetween(a: CitizenSnapshot, b: CitizenSnapshot): string | undefined {
    const mindA = this.getMind(a.id);
    const mindB = this.getMind(b.id);
    const shareA = mindA.facts[0];
    const shareB = mindB.facts[0];
    if (shareA) this.pushRumor(b.id, a.name, shareA);
    if (shareB) this.pushRumor(a.id, b.name, shareB);
    return shareA;
  }

  /**
   * Individualized contextual 2-turn dialogue fallback (never Hive-Minded, reflects each citizen's unique personality, wealth & private memory!).
   */
  synthesizeLocalConversation(
    a: CitizenSnapshot,
    b: CitizenSnapshot,
    snapshot: WorldSnapshot,
  ): { lineA: string; lineB: string } {
    const mindA = this.getMind(a.id);
    const mindB = this.getMind(b.id);
    const nameA = a.name.split(' ')[0] ?? a.name;
    const nameB = b.name.split(' ')[0] ?? b.name;
    const idx = (this.usedLineCounter++ + a.id * 7 + b.id * 13 + snapshot.tick) >>> 0;

    const traitA = (a.traits[0] ?? 50) > 68 ? 'valiente' : (a.traits[1] ?? 50) > 68 ? 'trabajador' : (a.traits[3] ?? 50) > 68 ? 'ahorrador' : 'curioso';
    const traitB = (b.traits[2] ?? 50) > 68 ? 'alegre' : (b.traits[3] ?? 50) > 68 ? 'prudente' : 'inquieto';

    let lineA: string;
    if (snapshot.isHoliday) {
      const holidayA = [
        `${nameB}, alcemos una copa de vino por ${snapshot.holidayName}.`,
        `Qué gusto ver a todos sentados y alegres en ${snapshot.holidayName}, ${nameB}.`,
        `${nameB}, hoy dejo las herramientas y brindo contigo en la plaza.`,
      ];
      lineA = holidayA[idx % holidayA.length]!;
    } else if (mindA.facts[0] && idx % 2 === 0) {
      lineA = `${nameB}, te cuento algo mío: ${mindA.facts[0].toLowerCase()}.`;
    } else if (snapshot.powerGridOnline && (snapshot.dayTime > 0.68 || snapshot.dayTime < 0.25)) {
      lineA = `${nameB}, con la planta eléctrica funcionando esta noche se ve todo clarísimo.`;
    } else if (snapshot.weather === WeatherKind.Rain || snapshot.weather === WeatherKind.Storm) {
      lineA = `Menuda lluvia cae hoy, ${nameB}; al menos riega las siembras solita.`;
    } else if (traitA === 'ahorrador') {
      lineA = `Ya reuní ${a.coin} CV, ${nameB}; la Corona cotiza a ${snapshot.currencyValue.toFixed(2)}.`;
    } else if (traitA === 'valiente') {
      lineA = `${nameB}, como ${ROLES[a.role].toLowerCase()} vigilo bien el río y las murallas.`;
    } else {
      lineA = `Hola ${nameB}, ando en ${INTENTION_LABELS[a.intention].toLowerCase()} y llevo ${HELD_ITEM_LABELS[a.heldItem].toLowerCase()}.`;
    }

    let lineB: string;
    if (mindB.facts[0] && idx % 3 === 1) {
      lineB = `No lo sabía, ${nameA}. Por mi parte, ${mindB.facts[0].toLowerCase()}.`;
    } else if (a.spouseId === b.id) {
      lineB = `Me alegra verte con ánimo, ${nameA}; luego descansamos juntos en casa.`;
    } else if (snapshot.isHoliday) {
      lineB = `¡Salud, ${nameA}! Con este vino y buena compañía no hace falta más.`;
    } else if (traitB === 'prudente') {
      lineB = `Bien hecho, ${nameA}; con ${b.coin} CV yo también pienso ampliar mi casa pronto.`;
    } else if (traitB === 'alegre') {
      lineB = `¡Qué buena noticia, ${nameA}! Luego te alcanzo en los bancos de la taberna.`;
    } else {
      lineB = `Entendido, ${nameA}; como ${ROLES[b.role].toLowerCase()} seguiré con mi faena por el valle.`;
    }

    return { lineA, lineB };
  }
}

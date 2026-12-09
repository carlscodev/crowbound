import {
  MAX_CITIZENS,
  MAX_TRIBES,
  MEMORY_SLOTS,
  MemoryKind,
} from '../core/constants.ts';
import type { MemorySummary } from '../core/types.ts';

export interface SerializedMemories {
  citizenHead: number[];
  citizenCount: number[];
  citizenTick: number[];
  citizenKind: number[];
  citizenOther: number[];
  citizenValence: number[];
  citizenValue: number[];
  tribeHead: number[];
  tribeCount: number[];
  tribeTick: number[];
  tribeKind: number[];
  tribeOther: number[];
  tribeValence: number[];
  tribeValue: number[];
}

export function formatMemorySpanish(
  kind: MemoryKind,
  value: number,
  otherName?: string,
): string {
  const who = otherName ? ` con ${otherName}` : '';
  switch (kind) {
    case MemoryKind.TradeFair:
      return `Comercio justo en el puesto (${value} monedas).`;
    case MemoryKind.TradeUnfair:
      return `Precios altos en el mercado (${value} monedas).`;
    case MemoryKind.Helped:
      return otherName
        ? `Ayuda mutua junto a ${otherName}.`
        : 'Asistencia solidaria entre vecinos.';
    case MemoryKind.WolfAttack:
      return 'Lobos merodearon cerca del asentamiento.';
    case MemoryKind.HouseBuilt:
      return value > 0
        ? 'Se completó una vivienda tras la empalizada.'
        : 'Se levantó una granja libre en la frontera.';
    case MemoryKind.TaxHike:
      return `El concejo fijó el tributo en ${value}%.`;
    case MemoryKind.Wedding:
      return otherName
        ? `Enlace celebrado en la plaza${who}.`
        : 'Boda dichosa en el corazón de la villa.';
    case MemoryKind.Spar:
      return otherName
        ? `Práctica de armas${who}.`
        : 'Práctica de guardia en el patio.';
    case MemoryKind.FishCatch:
      return `Buena pesca en la ribera (${value} piezas).`;
    case MemoryKind.HuntSuccess:
      return `Caza fructífera en la espesura (${value} piezas).`;
    case MemoryKind.TribeTrade:
      return otherName
        ? `Intercambio pacífico con ${otherName}.`
        : 'Trueque provechoso con la tribu vecina.';
    case MemoryKind.TribeSkirmish:
      return otherName
        ? `Roce fronterizo con ${otherName}.`
        : 'Escaramuza en los lindes de caza.';
    case MemoryKind.ScoutDiscovery:
      return 'Exploración de nuevas tierras en la frontera.';
    case MemoryKind.GiftReceived:
      return otherName
        ? `Presente de buena voluntad de ${otherName}.`
        : 'Ofrenda recibida para afianzar la concordia.';
    case MemoryKind.WardExpanded:
      return `La empalizada integró el barrio ${value}.`;
    case MemoryKind.PetBond:
      return otherName
        ? `Buena compañía junto a ${otherName}.`
        : 'Un animal fiel alegró la jornada.';
    case MemoryKind.Miracle:
      return otherName
        ? `Presencié un prodigio obrado por ${otherName}.`
        : 'Un poder sagrado protegió a la villa.';
    case MemoryKind.RaidDefended:
      return 'Rechazamos a los saqueadores en los lindes.';
    case MemoryKind.MineExpedition:
      return `Expedición con antorchas a la mina (${value} cargas).`;
    case MemoryKind.FaithRitual:
      return 'Oración compartida junto al fuego del Santuario.';
    case MemoryKind.ChosenAppointed:
      return otherName
        ? `${otherName} fue ungido como Elegido de la villa.`
        : 'Recibí el manto de Elegido para guiar la aldea.';
    case MemoryKind.WeaponForged:
      return 'Recibí un arma forjada en hierro del valle.';
    default:
      return 'Recuerdo del valle.';
  }
}

export class MemoryStore {
  readonly citizenHead = new Uint8Array(MAX_CITIZENS);
  readonly citizenCount = new Uint8Array(MAX_CITIZENS);
  readonly citizenTick = new Uint32Array(MAX_CITIZENS * MEMORY_SLOTS);
  readonly citizenKind = new Uint8Array(MAX_CITIZENS * MEMORY_SLOTS);
  readonly citizenOther = new Int16Array(MAX_CITIZENS * MEMORY_SLOTS);
  readonly citizenValence = new Int8Array(MAX_CITIZENS * MEMORY_SLOTS);
  readonly citizenValue = new Int16Array(MAX_CITIZENS * MEMORY_SLOTS);

  readonly tribeHead = new Uint8Array(MAX_TRIBES);
  readonly tribeCount = new Uint8Array(MAX_TRIBES);
  readonly tribeTick = new Uint32Array(MAX_TRIBES * MEMORY_SLOTS);
  readonly tribeKind = new Uint8Array(MAX_TRIBES * MEMORY_SLOTS);
  readonly tribeOther = new Int16Array(MAX_TRIBES * MEMORY_SLOTS);
  readonly tribeValence = new Int8Array(MAX_TRIBES * MEMORY_SLOTS);
  readonly tribeValue = new Int16Array(MAX_TRIBES * MEMORY_SLOTS);

  clear(): void {
    this.citizenHead.fill(0);
    this.citizenCount.fill(0);
    this.citizenTick.fill(0);
    this.citizenKind.fill(0);
    this.citizenOther.fill(-1);
    this.citizenValence.fill(0);
    this.citizenValue.fill(0);

    this.tribeHead.fill(0);
    this.tribeCount.fill(0);
    this.tribeTick.fill(0);
    this.tribeKind.fill(0);
    this.tribeOther.fill(-1);
    this.tribeValence.fill(0);
    this.tribeValue.fill(0);
  }

  addCitizenMemory(
    citizenIdx: number,
    tick: number,
    kind: MemoryKind,
    otherId: number,
    valence: number,
    value: number,
  ): void {
    if (citizenIdx < 0 || citizenIdx >= MAX_CITIZENS) return;
    const head = this.citizenHead[citizenIdx] ?? 0;
    const slot = citizenIdx * MEMORY_SLOTS + head;
    this.citizenTick[slot] = tick >>> 0;
    this.citizenKind[slot] = kind;
    this.citizenOther[slot] = otherId;
    this.citizenValence[slot] = Math.max(-10, Math.min(10, Math.round(valence)));
    this.citizenValue[slot] = Math.max(-32000, Math.min(32000, Math.round(value)));
    this.citizenHead[citizenIdx] = (head + 1) % MEMORY_SLOTS;
    const cnt = this.citizenCount[citizenIdx] ?? 0;
    if (cnt < MEMORY_SLOTS) this.citizenCount[citizenIdx] = cnt + 1;
  }

  addTribeMemory(
    tribeIdx: number,
    tick: number,
    kind: MemoryKind,
    otherId: number,
    valence: number,
    value: number,
  ): void {
    if (tribeIdx < 0 || tribeIdx >= MAX_TRIBES) return;
    const head = this.tribeHead[tribeIdx] ?? 0;
    const slot = tribeIdx * MEMORY_SLOTS + head;
    this.tribeTick[slot] = tick >>> 0;
    this.tribeKind[slot] = kind;
    this.tribeOther[slot] = otherId;
    this.tribeValence[slot] = Math.max(-10, Math.min(10, Math.round(valence)));
    this.tribeValue[slot] = Math.max(-32000, Math.min(32000, Math.round(value)));
    this.tribeHead[tribeIdx] = (head + 1) % MEMORY_SLOTS;
    const cnt = this.tribeCount[tribeIdx] ?? 0;
    if (cnt < MEMORY_SLOTS) this.tribeCount[tribeIdx] = cnt + 1;
  }

  getCitizenMemories(
    citizenIdx: number,
    limit: number,
    resolveOtherName: (kind: MemoryKind, otherId: number) => string | undefined,
  ): MemorySummary[] {
    if (citizenIdx < 0 || citizenIdx >= MAX_CITIZENS) return [];
    const cnt = Math.min(limit, this.citizenCount[citizenIdx] ?? 0);
    const head = this.citizenHead[citizenIdx] ?? 0;
    const result: MemorySummary[] = [];

    for (let i = 0; i < cnt; i++) {
      const ringPos = (head - 1 - i + MEMORY_SLOTS) % MEMORY_SLOTS;
      const slot = citizenIdx * MEMORY_SLOTS + ringPos;
      const kind = (this.citizenKind[slot] ?? 0) as MemoryKind;
      const otherId = this.citizenOther[slot] ?? -1;
      const val = this.citizenValue[slot] ?? 0;
      const otherName = resolveOtherName(kind, otherId);
      result.push({
        tick: this.citizenTick[slot] ?? 0,
        kind,
        otherId,
        valence: this.citizenValence[slot] ?? 0,
        value: val,
        text: formatMemorySpanish(kind, val, otherName),
      });
    }
    return result;
  }

  getTribeMemories(
    tribeIdx: number,
    limit: number,
    resolveOtherName: (kind: MemoryKind, otherId: number) => string | undefined,
  ): MemorySummary[] {
    if (tribeIdx < 0 || tribeIdx >= MAX_TRIBES) return [];
    const cnt = Math.min(limit, this.tribeCount[tribeIdx] ?? 0);
    const head = this.tribeHead[tribeIdx] ?? 0;
    const result: MemorySummary[] = [];

    for (let i = 0; i < cnt; i++) {
      const ringPos = (head - 1 - i + MEMORY_SLOTS) % MEMORY_SLOTS;
      const slot = tribeIdx * MEMORY_SLOTS + ringPos;
      const kind = (this.tribeKind[slot] ?? 0) as MemoryKind;
      const otherId = this.tribeOther[slot] ?? -1;
      const val = this.tribeValue[slot] ?? 0;
      const otherName = resolveOtherName(kind, otherId);
      result.push({
        tick: this.tribeTick[slot] ?? 0,
        kind,
        otherId,
        valence: this.tribeValence[slot] ?? 0,
        value: val,
        text: formatMemorySpanish(kind, val, otherName),
      });
    }
    return result;
  }

  getLatestCitizenMemory(citizenIdx: number): { kind: MemoryKind; tick: number } | null {
    if (citizenIdx < 0 || citizenIdx >= MAX_CITIZENS) return null;
    const cnt = this.citizenCount[citizenIdx] ?? 0;
    if (cnt === 0) return null;
    const head = this.citizenHead[citizenIdx] ?? 0;
    const ringPos = (head - 1 + MEMORY_SLOTS) % MEMORY_SLOTS;
    const slot = citizenIdx * MEMORY_SLOTS + ringPos;
    return {
      kind: (this.citizenKind[slot] ?? 0) as MemoryKind,
      tick: this.citizenTick[slot] ?? 0,
    };
  }

  getLatestCitizenMemoryTick(citizenIdx: number): number {
    const cnt = this.citizenCount[citizenIdx] ?? 0;
    if (cnt === 0) return 0;
    const head = this.citizenHead[citizenIdx] ?? 0;
    const ringPos = (head - 1 + MEMORY_SLOTS) % MEMORY_SLOTS;
    return this.citizenTick[citizenIdx * MEMORY_SLOTS + ringPos] ?? 0;
  }

  getHashViews(): ArrayBufferView[] {
    return [
      this.citizenHead,
      this.citizenCount,
      this.citizenTick,
      this.citizenKind,
      this.citizenOther,
      this.citizenValence,
      this.citizenValue,
      this.tribeHead,
      this.tribeCount,
      this.tribeTick,
      this.tribeKind,
      this.tribeOther,
      this.tribeValence,
      this.tribeValue,
    ];
  }

  serialize(): SerializedMemories {
    return {
      citizenHead: Array.from(this.citizenHead),
      citizenCount: Array.from(this.citizenCount),
      citizenTick: Array.from(this.citizenTick),
      citizenKind: Array.from(this.citizenKind),
      citizenOther: Array.from(this.citizenOther),
      citizenValence: Array.from(this.citizenValence),
      citizenValue: Array.from(this.citizenValue),
      tribeHead: Array.from(this.tribeHead),
      tribeCount: Array.from(this.tribeCount),
      tribeTick: Array.from(this.tribeTick),
      tribeKind: Array.from(this.tribeKind),
      tribeOther: Array.from(this.tribeOther),
      tribeValence: Array.from(this.tribeValence),
      tribeValue: Array.from(this.tribeValue),
    };
  }

  deserialize(data: SerializedMemories): void {
    this.citizenHead.set(data.citizenHead);
    this.citizenCount.set(data.citizenCount);
    this.citizenTick.set(data.citizenTick);
    this.citizenKind.set(data.citizenKind);
    this.citizenOther.set(data.citizenOther);
    this.citizenValence.set(data.citizenValence);
    this.citizenValue.set(data.citizenValue);
    this.tribeHead.set(data.tribeHead);
    this.tribeCount.set(data.tribeCount);
    this.tribeTick.set(data.tribeTick);
    this.tribeKind.set(data.tribeKind);
    this.tribeOther.set(data.tribeOther);
    this.tribeValence.set(data.tribeValence);
    this.tribeValue.set(data.tribeValue);
  }
}

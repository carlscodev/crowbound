import type { ValdecuervoCalendarDate } from './calendar.ts';
import type {
  BodyBuild,
  BuildingKind,
  ChosenPowerId,
  CitizenActivity,
  DiplomacyId,
  EmotionId,
  FloorTileKind,
  FxBurstKind,
  HeldItemKind,
  IllnessId,
  IntentionId,
  LifeStage,
  LivestockSpecies,
  MarineSpecies,
  MemoryKind,
  PetSpecies,
  ReligionId,
  RoleId,
  SculptMode,
  SexAge,
  TheaterKind,
  TownPlanId,
  WeaponId,
  WeatherKind,
  WildlifeSpecies,
} from './constants.ts';

export type SelectableKind =
  | 'citizen'
  | 'pet'
  | 'livestock'
  | 'wildlife'
  | 'building'
  | 'tribeMember'
  | 'raider'
  | 'carriage';

export interface SelectionTarget {
  kind: SelectableKind;
  id: number;
}

export interface CitizenSnapshot {
  id: number;
  name: string;
  sexAge: SexAge;
  role: RoleId;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  facing: number;
  animPhase: number;
  actionSwing: number;
  emotion: EmotionId;
  intention: IntentionId;
  homeId: number;
  insideHome: boolean;
  spouseId: number;
  coin: number;
  carryType: number;
  carryQty: number;
  heldItem: HeldItemKind;
  weapon: WeaponId;
  hasTorch: boolean;
  religion: ReligionId;
  isChosen: boolean;
  expeditionId: number;
  health: number;
  needs: [number, number, number, number, number, number];
  traits: [number, number, number, number];
  theaterId: number;
  activity: CitizenActivity;
  activityPhase: number;
  waterLevel: number;
  swimming: boolean;
  benchId: number;
  ageYears: number;
  lifeStage: LifeStage;
  illness: IllnessId;
  imprisoned: boolean;
  skinGene: number;
  bodyBuild: BodyBuild;
  /** Local life goal (LifeGoal enum) and slow morale, for dialogue/UI flavour. */
  goal: number;
  morale: number;
  recentMemories: MemorySummary[];
}

export interface LivestockSnapshot {
  id: number;
  name: string;
  species: LivestockSpecies;
  ownerId: number;
  x: number;
  y: number;
  facing: number;
  animPhase: number;
  readyPct: number;
}

export interface FireSnapshot {
  x: number;
  y: number;
  intensity: number;
}

export interface FloorEditCell {
  tx: number;
  ty: number;
  kind: FloorTileKind;
}

export interface MarineCreatureSnapshot {
  id: number;
  species: MarineSpecies;
  x: number;
  y: number;
  facing: number;
  phase: number;
  jump: number;
}

export interface WaterDropSnapshot {
  x: number;
  y: number;
  z: number;
}

export interface AiConversationSnapshot {
  speakerAId: number;
  speakerAName: string;
  speakerBId: number;
  speakerBName: string;
  lineA: string;
  lineB: string;
  activeTurn: 0 | 1;
  source: 'remote' | 'local';
  x: number;
  y: number;
  untilTick: number;
}

export interface ActionFeedback {
  id: number;
  text: string;
  tone: 'ok' | 'warn' | 'error';
}

export interface MemorySummary {
  tick: number;
  kind: MemoryKind;
  otherId: number;
  valence: number;
  value: number;
  text: string;
}

export interface PetSnapshot {
  id: number;
  name: string;
  species: PetSpecies;
  ownerId: number;
  x: number;
  y: number;
  facing: number;
  animPhase: number;
  alertTicks: number;
  mood: number;
}

export interface WildlifeSnapshot {
  id: number;
  species: WildlifeSpecies;
  x: number;
  y: number;
  facing: number;
  animPhase: number;
  health: number;
  state: number;
  drinking: boolean;
}

export interface RaiderSnapshot {
  id: number;
  name: string;
  x: number;
  y: number;
  facing: number;
  animPhase: number;
  actionSwing: number;
  health: number;
  weapon: WeaponId;
  hasTorch: boolean;
  lootType: number;
  lootQty: number;
  state: number;
  swimming: boolean;
}

export interface CarriageSnapshot {
  id: number;
  x: number;
  y: number;
  facing: number;
  wheelPhase: number;
  horsePhase: number;
  cargoType: number;
  cargoQty: number;
  state: number; // 0=parked, 1=outbound_mine, 2=loading, 3=returning
  driverId: number;
  escortCount: number;
}

export interface WaterRippleSnapshot {
  x: number;
  y: number;
  tick: number;
  strength: number;
}

export interface ProjectileSnapshot {
  x: number;
  y: number;
  z: number; // Physical 3D height above ground under gravity
  vx: number;
  vy: number;
  vz: number;
  kind: number; // 0=arrow, 1=firebolt
}

export interface FxBurstSnapshot {
  kind: FxBurstKind;
  x: number;
  y: number;
  startTick: number;
  endTick: number;
}

export interface TribeMemberSnapshot {
  id: number;
  tribeId: number;
  tribeName: string;
  name: string;
  role: number;
  x: number;
  y: number;
  facing: number;
  animPhase: number;
  health: number;
  stance: DiplomacyId;
  stanceScore: number;
  recentMemories: MemorySummary[];
}

export interface TribeSummary {
  id: number;
  name: string;
  campX: number;
  campY: number;
  stance: DiplomacyId;
  stanceScore: number;
  memberCount: number;
}

export interface BuildingSnapshot {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  stage: number;
  level: number; // 1..4 for Houses, 1..6 for Walls/Gates
  progress: number;
  ownerId: number;
  insidePerimeter: boolean;
  variant: number;
  occupants: number;
  stockQty: number;
}

export interface TerrainEditCell {
  tx: number;
  ty: number;
  delta: number;
}

export interface RiverReclaimCell {
  x: number;
  y: number;
}

export interface TheaterSnapshot {
  id: number;
  kind: TheaterKind;
  x: number;
  y: number;
  actorA: number;
  actorB: number;
  startTick: number;
  endTick: number;
}

export interface FootpathCell {
  tx: number;
  ty: number;
  wear: number;
}

export interface SpeakerSnapshot {
  citizenId: number;
  name: string;
  x: number;
  y: number;
  text: string;
  untilTick: number;
}

export interface LedgerEntry {
  tick: number;
  from: string;
  to: string;
  resource: number;
  amount: number;
  reason: string;
}

export interface ChronicleEntry {
  tick: number;
  day: number;
  text: string;
  tone: 'neutral' | 'positive' | 'caution' | 'negative';
}

export interface ClearedPropEntry {
  x: number;
  y: number;
  stump: boolean;
}

export interface WorldSnapshot {
  seed: number;
  tick: number;
  day: number;
  dayTime: number; // 0..1
  season: number; // 0..3
  calendar: ValdecuervoCalendarDate;
  speed: number; // 0, 1, 2, 4
  settlementName: string;
  founded: boolean;
  pioneerTargetX: number;
  pioneerTargetY: number;
  settlementX: number;
  settlementY: number;
  weather: WeatherKind;
  weatherIntensity: number; // 0..1
  windSpeed: number; // 0.3..2.4
  windAngle: number; // radians
  lightningFlash: number; // 0..1
  mayorPlan: TownPlanId;
  taxRate: number; // 0..25%
  palisadeRadius: number;
  wardLevel: number;
  canExpandWard: boolean;
  frontierHomesteads: number;
  population: number;
  homelessCount: number;
  faith: number;
  dominantReligion: ReligionId;
  religionCounts: [number, number, number];
  chosenIds: number[];
  activeRaidCount: number;
  expeditionActive: boolean;
  treasury: number[]; // length 8
  marketStock: number[]; // length 8
  marketPrices: number[]; // length 8
  totalStock: number[]; // length 8
  activeSpeaker: SpeakerSnapshot | null;
  activeConversation: AiConversationSnapshot | null;
  actionFeedback: ActionFeedback | null;
  powerGridOnline: boolean;
  powerFuelPct: number;
  currencyValue: number;
  currencySymbol: string;
  isHoliday: boolean;
  holidayName: string;
  prisonerCount: number;
  sickCount: number;
  citizens: CitizenSnapshot[];
  pets: PetSnapshot[];
  livestock: LivestockSnapshot[];
  wildlife: WildlifeSnapshot[];
  marine: MarineCreatureSnapshot[];
  waterDrops: WaterDropSnapshot[];
  fires: FireSnapshot[];
  raiders: RaiderSnapshot[];
  carriages: CarriageSnapshot[];
  waterRipples: WaterRippleSnapshot[];
  projectiles: ProjectileSnapshot[];
  fxBursts: FxBurstSnapshot[];
  tribeMembers: TribeMemberSnapshot[];
  tribes: TribeSummary[];
  buildings: BuildingSnapshot[];
  theaters: TheaterSnapshot[];
  footpaths: FootpathCell[];
  terrainEdits: TerrainEditCell[];
  riverReclaim: RiverReclaimCell[];
  floorEdits: FloorEditCell[];
  clearedProps: ClearedPropEntry[];
  chronicle: ChronicleEntry[];
  recentLedger: LedgerEntry[];
  audioEvents: AudioCue[];
  lastTickMs: number;
  cachedChunks: number;
}

export interface AudioCue {
  kind:
    | 'bell'
    | 'hammer'
    | 'voice'
    | 'bark'
    | 'feast'
    | 'splash'
    | 'clash'
    | 'miracle'
    | 'thunder'
    | 'demolish'
    | 'gunshot'
    | 'rooster'
    | 'cow'
    | 'sheep'
    | 'chicken'
    | 'pig'
    | 'fire'
    | 'arrest'
    | 'heal'
    | 'simlish';
  intensity: number;
}

export interface LlmConfig {
  apiBase: string;
  model: string;
  apiKey: string;
  enabled: boolean;
}

export interface LlmCitizenDirective {
  id: number;
  intencion: IntentionId;
  emocion: EmotionId;
  dice: string;
}

export interface LlmVillageDirectives {
  plan: TownPlanId;
  aldeanos: LlmCitizenDirective[];
  source: 'remote' | 'local';
}

export interface SaveEnvelopeV2 {
  version: 2;
  savedAtIso: string;
  checksum: string;
  payload: SerializedSimState;
}

export interface SerializedSimState {
  seed: number;
  tick: number;
  speed: number;
  settlementName: string;
  mayorPlan: TownPlanId;
  taxRate: number;
  palisadeRadius: number;
  wardLevel: number;
  faith?: number;
  dominantReligion?: ReligionId;
  nextRaidTick?: number;
  settlementX?: number;
  settlementY?: number;
  founded?: boolean;
  pioneerTargetX?: number;
  pioneerTargetY?: number;
  pioneerSchemaVersion?: number;
  weather?: WeatherKind;
  weatherTimer?: number;
  weatherIntensity?: number;
  windAngle?: number;
  terrainEditsJson?: string;
  riverReclaimJson?: string;
  floorEditsJson?: string;
  livestockJson?: string;
  firesJson?: string;
  worldRngState: number;
  ledgerJson: string;
  citizensJson: string;
  petsJson: string;
  wildlifeJson: string;
  raidersJson?: string;
  carriagesJson?: string;
  tribesJson: string;
  buildingsJson: string;
  theatersJson: string;
  footpathsJson: string;
  chronicleJson: string;
  speakerJson: string;
  chunkOverridesJson?: string;
  powerFuel?: number;
  currencyValue?: number;
  tradeVolumeWindow?: number;
  holidayUntilDay?: number;
}

export type WorkerInMessage =
  | { type: 'init'; seed: number; savedState?: SerializedSimState }
  | { type: 'setSpeed'; speed: number }
  | { type: 'setCameraFocus'; worldX: number; worldY: number }
  | { type: 'setMayorPlan'; plan: TownPlanId }
  | { type: 'setTaxRate'; taxRate: number }
  | { type: 'expandWard' }
  | { type: 'giftTribe'; tribeId: number }
  | { type: 'toggleChosen'; citizenId: number }
  | { type: 'castChosenPower'; citizenId: number; power: ChosenPowerId }
  | { type: 'setSettlementReligion'; religion: ReligionId }
  | { type: 'launchMineExpedition' }
  | { type: 'triggerRaidTest' }
  | { type: 'spawnWaterSplash'; worldX: number; worldY: number; strength: number }
  | { type: 'guidePioneers'; worldX: number; worldY: number }
  | { type: 'foundVillage'; worldX?: number; worldY?: number }
  | { type: 'summonSettlers' }
  | { type: 'placeBuilding'; kind: BuildingKind; worldX: number; worldY: number; level?: number }
  | { type: 'placeWallBatch'; cells: { x: number; y: number }[]; level?: number }
  | { type: 'moveBuilding'; buildingId: number; worldX: number; worldY: number }
  | { type: 'upgradeBuilding'; buildingId: number }
  | { type: 'demolishAt'; worldX: number; worldY: number; buildingId?: number }
  | { type: 'clearNatureAt'; worldX: number; worldY: number; radius?: number }
  | { type: 'sculptTerrain'; mode: SculptMode; worldX: number; worldY: number; radius: number }
  | { type: 'reclaimRiver'; worldX: number; worldY: number; radius: number }
  | { type: 'debugTeleportCitizen'; citizenId: number; worldX: number; worldY: number }
  | { type: 'debugOrderCitizenTo'; citizenId: number; worldX: number; worldY: number }
  | { type: 'paintFloor'; floorKind: FloorTileKind; worldX: number; worldY: number; radius?: number }
  | { type: 'spawnLivestock'; species?: LivestockSpecies; worldX?: number; worldY?: number }
  | { type: 'cycleWeather' }
  | { type: 'applyLlmDirectives'; directives: LlmVillageDirectives }
  | {
      type: 'applyAiConversation';
      speakerAId: number;
      speakerBId: number;
      lineA: string;
      lineB: string;
      source: 'remote' | 'local';
      factShared?: string;
    }
  | { type: 'declareHoliday' }
  | { type: 'setDayTime'; dayTime: number }
  | { type: 'recordPlayerChat'; targetKind: 'citizen' | 'tribeMember'; targetId: number; playerText: string; replyText: string }
  | { type: 'requestSave'; requestId: number }
  | { type: 'loadState'; state: SerializedSimState }
  | { type: 'resetWorld'; seed: number };

export type WorkerOutMessage =
  | { type: 'snapshot'; snapshot: WorldSnapshot }
  | { type: 'saveReady'; requestId: number; state: SerializedSimState }
  | { type: 'error'; message: string };

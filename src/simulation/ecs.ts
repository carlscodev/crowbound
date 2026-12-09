import {
  BuildingKind,
  CitizenActivity,
  DiplomacyId,
  EmotionId,
  FloorTileKind,
  FxBurstKind,
  HeldItemKind,
  IllnessId,
  IntentionId,
  LivestockSpecies,
  MAX_BUILDINGS,
  MAX_CARRIAGES,
  MAX_CHRONICLE_ENTRIES,
  MAX_CITIZENS,
  MAX_FIRES,
  MAX_FLOOR_EDITS,
  MAX_FOOTPATH_CELLS,
  MAX_FX_BURSTS,
  MAX_LIVESTOCK,
  MAX_MARINE,
  MAX_PETS,
  MAX_PROJECTILES,
  MAX_RAIDERS,
  MAX_TERRAIN_EDITS,
  MAX_THEATER_EVENTS,
  MAX_TRIBES,
  MAX_TRIBE_MEMBERS,
  MAX_WATER_DROPS,
  MAX_WATER_RIPPLES,
  MAX_WILDLIFE,
  MarineSpecies,
  PetSpecies,
  ReligionId,
  RoleId,
  SexAge,
  TheaterKind,
  WeaponId,
  WildlifeSpecies,
} from '../core/constants.ts';
import type { ChronicleEntry, FootpathCell } from '../core/types.ts';
import { MemoryStore, type SerializedMemories } from './memories.ts';

export interface SerializedCitizens {
  count: number;
  names: string[];
  active: number[];
  x: number[];
  y: number[];
  vx: number[];
  vy: number[];
  targetX: number[];
  targetY: number[];
  facing: number[];
  animPhase: number[];
  actionSwing?: number[];
  sexAge: number[];
  ageTicks: number[];
  role: number[];
  homeId: number[];
  insideHome?: number[];
  activity?: number[];
  activityTicks?: number[];
  waterLevel?: number[];
  benchId?: number[];
  ageYears?: number[];
  illness?: number[];
  imprisonedTicks?: number[];
  skinGene?: number[];
  spouseId: number[];
  coin: number[];
  carryType: number[];
  carryQty: number[];
  heldItem?: number[];
  weapon?: number[];
  hasTorch?: number[];
  religion?: number[];
  chosen?: number[];
  expeditionId?: number[];
  whimTick?: number[];
  moodMomentum?: number[];
  needHunger: number[];
  needFatigue: number[];
  needShelter: number[];
  needWarmth: number[];
  needSafety: number[];
  needSocial: number[];
  health: number[];
  traitBrave: number[];
  traitDiligent: number[];
  traitSociable: number[];
  traitFrugal: number[];
  emotion: number[];
  intention: number[];
  intentUntilTick: number[];
  llmIntention: number[];
  llmUntilTick: number[];
  llmSpeech: string[];
  theaterId: number[];
  rngState: number[];
  speechTick: number[];
  affinity: number[];
  /** Local brain state (see localBrain.ts). Optional so pre-brain saves still load. */
  goal?: number[];
  goalProgress?: number[];
  goalSince?: number[];
  morale?: number[];
  streakIntent?: number[];
  streakCount?: number[];
  memories: SerializedMemories;
}

export interface SerializedPets {
  count: number;
  names: string[];
  active: number[];
  species: number[];
  ownerId: number[];
  x: number[];
  y: number[];
  targetX: number[];
  targetY: number[];
  facing: number[];
  animPhase: number[];
  alertTicks: number[];
  mood: number[];
  rngState: number[];
}

export interface SerializedWildlife {
  count: number;
  active: number[];
  species: number[];
  x: number[];
  y: number[];
  targetX: number[];
  targetY: number[];
  facing: number[];
  animPhase: number[];
  health: number[];
  hunger: number[];
  state: number[];
  packId: number[];
  drinking?: number[];
  rngState: number[];
}

export interface SerializedRaiders {
  count: number;
  names: string[];
  active: number[];
  x: number[];
  y: number[];
  vx: number[];
  vy: number[];
  targetX: number[];
  targetY: number[];
  facing: number[];
  animPhase: number[];
  actionSwing: number[];
  health: number[];
  weapon: number[];
  hasTorch: number[];
  lootType: number[];
  lootQty: number[];
  state: number[];
  rngState: number[];
}

export interface SerializedCarriages {
  count: number;
  active: number[];
  x: number[];
  y: number[];
  targetX: number[];
  targetY: number[];
  facing: number[];
  wheelPhase: number[];
  horsePhase: number[];
  cargoType: number[];
  cargoQty: number[];
  state: number[];
  mineId: number[];
  driverId: number[];
  loadTicks: number[];
}

export interface SerializedTribes {
  tribeCount: number;
  tribeNames: string[];
  campX: number[];
  campY: number[];
  stance: number[];
  stanceScore: number[];
  tradeCooldown: number[];
  raidCooldown: number[];
  memberCount: number;
  memberNames: string[];
  memberActive: number[];
  memberTribeId: number[];
  memberRole: number[];
  memberX: number[];
  memberY: number[];
  memberTargetX: number[];
  memberTargetY: number[];
  memberFacing: number[];
  memberAnimPhase: number[];
  memberHealth: number[];
  memberState: number[];
  memberRngState: number[];
}

export interface SerializedBuildings {
  count: number;
  active: number[];
  kind: number[];
  x: number[];
  y: number[];
  stage: number[];
  level?: number[];
  progress: number[];
  ownerId: number[];
  insidePerimeter: number[];
  variant: number[];
  stockQty: number[];
  occupants: number[];
}

export interface SerializedLivestock {
  count: number;
  names: string[];
  active: number[];
  species: number[];
  ownerId: number[];
  x: number[];
  y: number[];
  targetX: number[];
  targetY: number[];
  facing: number[];
  animPhase: number[];
  prodTicks: number[];
  rngState: number[];
}

export interface SerializedFires {
  active: number[];
  x: number[];
  y: number[];
  intensity: number[];
  ttl: number[];
}

export interface SerializedTheaters {
  active: number[];
  kind: number[];
  x: number[];
  y: number[];
  actorA: number[];
  actorB: number[];
  startTick: number[];
  endTick: number[];
}

export class EcsWorld {
  // Citizens SoA
  citizenCount = 0;
  readonly citizenNames: string[] = new Array<string>(MAX_CITIZENS).fill('');
  readonly citizenLlmSpeech: string[] = new Array<string>(MAX_CITIZENS).fill('');
  readonly citizenActive = new Uint8Array(MAX_CITIZENS);
  readonly citizenX = new Float32Array(MAX_CITIZENS);
  readonly citizenY = new Float32Array(MAX_CITIZENS);
  readonly citizenVx = new Float32Array(MAX_CITIZENS);
  readonly citizenVy = new Float32Array(MAX_CITIZENS);
  readonly citizenTargetX = new Float32Array(MAX_CITIZENS);
  readonly citizenTargetY = new Float32Array(MAX_CITIZENS);
  readonly citizenFacing = new Int8Array(MAX_CITIZENS);
  readonly citizenAnimPhase = new Float32Array(MAX_CITIZENS);
  readonly citizenActionSwing = new Float32Array(MAX_CITIZENS);
  readonly citizenSexAge = new Uint8Array(MAX_CITIZENS);
  readonly citizenAgeTicks = new Uint32Array(MAX_CITIZENS);
  readonly citizenRole = new Uint8Array(MAX_CITIZENS);
  readonly citizenHomeId = new Int16Array(MAX_CITIZENS);
  readonly citizenInsideHome = new Uint8Array(MAX_CITIZENS);
  readonly citizenActivity = new Uint8Array(MAX_CITIZENS);
  readonly citizenActivityTicks = new Uint16Array(MAX_CITIZENS);
  readonly citizenWaterLevel = new Float32Array(MAX_CITIZENS);
  /** 1 while the citizen is actively swimming to the nearest bank. */
  readonly citizenSwimming = new Uint8Array(MAX_CITIZENS);
  readonly citizenBenchId = new Int16Array(MAX_CITIZENS);
  readonly citizenAgeYears = new Float32Array(MAX_CITIZENS);
  readonly citizenIllness = new Uint8Array(MAX_CITIZENS);
  readonly citizenImprisonedTicks = new Int32Array(MAX_CITIZENS);
  readonly citizenSkinGene = new Uint32Array(MAX_CITIZENS);
  readonly citizenSpouseId = new Int16Array(MAX_CITIZENS);
  readonly citizenCoin = new Int32Array(MAX_CITIZENS);
  readonly citizenCarryType = new Uint8Array(MAX_CITIZENS);
  readonly citizenCarryQty = new Uint16Array(MAX_CITIZENS);
  readonly citizenHeldItem = new Uint8Array(MAX_CITIZENS);
  readonly citizenWeapon = new Uint8Array(MAX_CITIZENS);
  readonly citizenHasTorch = new Uint8Array(MAX_CITIZENS);
  readonly citizenReligion = new Uint8Array(MAX_CITIZENS);
  readonly citizenChosen = new Uint8Array(MAX_CITIZENS);
  readonly citizenExpeditionId = new Int8Array(MAX_CITIZENS);
  readonly citizenWhimTick = new Uint32Array(MAX_CITIZENS);
  readonly citizenMoodMomentum = new Float32Array(MAX_CITIZENS);

  // Local cognitive layer: a long-lived life goal, its progress, slow morale and
  // a short memory of what the citizen has been doing (boredom / routine).
  /** LifeGoal enum value, 0 = unassigned. */
  readonly mindGoal = new Uint8Array(MAX_CITIZENS);
  readonly mindGoalProgress = new Uint8Array(MAX_CITIZENS);
  readonly mindGoalSince = new Uint32Array(MAX_CITIZENS);
  /** -100..100, moves slowly; feeds intention bias and dialogue tone. */
  readonly mindMorale = new Int8Array(MAX_CITIZENS);
  readonly mindStreakIntent = new Uint8Array(MAX_CITIZENS);
  readonly mindStreakCount = new Uint8Array(MAX_CITIZENS);

  // 6 Physiological & Psychological Needs (0..100)
  readonly needHunger = new Float32Array(MAX_CITIZENS);
  readonly needFatigue = new Float32Array(MAX_CITIZENS);
  readonly needShelter = new Float32Array(MAX_CITIZENS);
  readonly needWarmth = new Float32Array(MAX_CITIZENS);
  readonly needSafety = new Float32Array(MAX_CITIZENS);
  readonly needSocial = new Float32Array(MAX_CITIZENS);
  readonly citizenHealth = new Float32Array(MAX_CITIZENS);

  // Personality Traits (0..100)
  readonly traitBrave = new Uint8Array(MAX_CITIZENS);
  readonly traitDiligent = new Uint8Array(MAX_CITIZENS);
  readonly traitSociable = new Uint8Array(MAX_CITIZENS);
  readonly traitFrugal = new Uint8Array(MAX_CITIZENS);

  // Emotion, Utility AI & Per-Citizen PRNG
  readonly citizenEmotion = new Uint8Array(MAX_CITIZENS);
  readonly citizenIntention = new Uint8Array(MAX_CITIZENS);
  readonly citizenIntentUntil = new Uint32Array(MAX_CITIZENS);
  readonly citizenLlmIntention = new Int8Array(MAX_CITIZENS);
  readonly citizenLlmUntil = new Uint32Array(MAX_CITIZENS);
  readonly citizenTheaterId = new Int16Array(MAX_CITIZENS);
  readonly citizenRngState = new Uint32Array(MAX_CITIZENS);
  readonly citizenSpeechTick = new Uint32Array(MAX_CITIZENS);

  // Symmetric social affinity matrix (-100..+100)
  readonly affinity = new Int8Array(MAX_CITIZENS * MAX_CITIZENS);

  // 32-slot episodic memory store
  readonly memories = new MemoryStore();

  // Pets SoA
  petCount = 0;
  readonly petNames: string[] = new Array<string>(MAX_PETS).fill('');
  readonly petActive = new Uint8Array(MAX_PETS);
  readonly petSpecies = new Uint8Array(MAX_PETS);
  readonly petOwnerId = new Int16Array(MAX_PETS);
  readonly petX = new Float32Array(MAX_PETS);
  readonly petY = new Float32Array(MAX_PETS);
  readonly petTargetX = new Float32Array(MAX_PETS);
  readonly petTargetY = new Float32Array(MAX_PETS);
  readonly petFacing = new Int8Array(MAX_PETS);
  readonly petAnimPhase = new Float32Array(MAX_PETS);
  readonly petAlertTicks = new Uint16Array(MAX_PETS);
  readonly petMood = new Float32Array(MAX_PETS);
  readonly petRngState = new Uint32Array(MAX_PETS);

  // Wildlife SoA
  wildlifeCount = 0;
  readonly wildActive = new Uint8Array(MAX_WILDLIFE);
  readonly wildSpecies = new Uint8Array(MAX_WILDLIFE);
  readonly wildX = new Float32Array(MAX_WILDLIFE);
  readonly wildY = new Float32Array(MAX_WILDLIFE);
  readonly wildTargetX = new Float32Array(MAX_WILDLIFE);
  readonly wildTargetY = new Float32Array(MAX_WILDLIFE);
  readonly wildFacing = new Int8Array(MAX_WILDLIFE);
  readonly wildAnimPhase = new Float32Array(MAX_WILDLIFE);
  readonly wildHealth = new Float32Array(MAX_WILDLIFE);
  readonly wildHunger = new Float32Array(MAX_WILDLIFE);
  readonly wildState = new Uint8Array(MAX_WILDLIFE); // 0=graze/roam, 1=flee, 2=hunt/stalk, 3=drink
  readonly wildPackId = new Uint8Array(MAX_WILDLIFE);
  readonly wildDrinking = new Uint8Array(MAX_WILDLIFE);
  readonly wildRngState = new Uint32Array(MAX_WILDLIFE);

  // Hostile Raiders SoA
  raiderCount = 0;
  readonly raiderNames: string[] = new Array<string>(MAX_RAIDERS).fill('');
  readonly raiderActive = new Uint8Array(MAX_RAIDERS);
  readonly raiderX = new Float32Array(MAX_RAIDERS);
  readonly raiderY = new Float32Array(MAX_RAIDERS);
  readonly raiderVx = new Float32Array(MAX_RAIDERS);
  readonly raiderVy = new Float32Array(MAX_RAIDERS);
  readonly raiderTargetX = new Float32Array(MAX_RAIDERS);
  readonly raiderTargetY = new Float32Array(MAX_RAIDERS);
  readonly raiderFacing = new Int8Array(MAX_RAIDERS);
  readonly raiderAnimPhase = new Float32Array(MAX_RAIDERS);
  readonly raiderActionSwing = new Float32Array(MAX_RAIDERS);
  readonly raiderHealth = new Float32Array(MAX_RAIDERS);
  readonly raiderWeapon = new Uint8Array(MAX_RAIDERS);
  readonly raiderHasTorch = new Uint8Array(MAX_RAIDERS);
  readonly raiderLootType = new Uint8Array(MAX_RAIDERS);
  readonly raiderLootQty = new Uint16Array(MAX_RAIDERS);
  readonly raiderState = new Uint8Array(MAX_RAIDERS); // 0=approach, 1=pillage, 2=fight, 3=flee, 4=imprisoned
  readonly raiderImprisonedTicks = new Int32Array(MAX_RAIDERS);
  readonly raiderRngState = new Uint32Array(MAX_RAIDERS);

  // Farm Livestock SoA (Hens, Roosters, Cows, Sheep, Pigs)
  livestockCount = 0;
  readonly liveNames: string[] = new Array<string>(MAX_LIVESTOCK).fill('');
  readonly liveActive = new Uint8Array(MAX_LIVESTOCK);
  readonly liveSpecies = new Uint8Array(MAX_LIVESTOCK);
  readonly liveOwnerId = new Int16Array(MAX_LIVESTOCK);
  readonly liveX = new Float32Array(MAX_LIVESTOCK);
  readonly liveY = new Float32Array(MAX_LIVESTOCK);
  readonly liveTargetX = new Float32Array(MAX_LIVESTOCK);
  readonly liveTargetY = new Float32Array(MAX_LIVESTOCK);
  readonly liveFacing = new Int8Array(MAX_LIVESTOCK);
  readonly liveAnimPhase = new Float32Array(MAX_LIVESTOCK);
  readonly liveProdTicks = new Uint16Array(MAX_LIVESTOCK);
  readonly liveRngState = new Uint32Array(MAX_LIVESTOCK);

  // Controlled Smart Fire Cells SoA
  readonly fireActive = new Uint8Array(MAX_FIRES);
  readonly fireX = new Float32Array(MAX_FIRES);
  readonly fireY = new Float32Array(MAX_FIRES);
  readonly fireIntensity = new Float32Array(MAX_FIRES);
  readonly fireTtl = new Int16Array(MAX_FIRES);

  // Horse-Drawn Carriages SoA
  carriageCount = 0;
  readonly cartActive = new Uint8Array(MAX_CARRIAGES);
  readonly cartX = new Float32Array(MAX_CARRIAGES);
  readonly cartY = new Float32Array(MAX_CARRIAGES);
  readonly cartTargetX = new Float32Array(MAX_CARRIAGES);
  readonly cartTargetY = new Float32Array(MAX_CARRIAGES);
  readonly cartFacing = new Int8Array(MAX_CARRIAGES);
  readonly cartWheelPhase = new Float32Array(MAX_CARRIAGES);
  readonly cartHorsePhase = new Float32Array(MAX_CARRIAGES);
  readonly cartCargoType = new Uint8Array(MAX_CARRIAGES);
  readonly cartCargoQty = new Uint16Array(MAX_CARRIAGES);
  readonly cartState = new Uint8Array(MAX_CARRIAGES); // 0=parked, 1=outbound_mine, 2=loading, 3=returning
  readonly cartMineId = new Int16Array(MAX_CARRIAGES);
  readonly cartDriverId = new Int16Array(MAX_CARRIAGES);
  readonly cartLoadTicks = new Uint16Array(MAX_CARRIAGES);

  // Physical Water Contact Ripples Ring Buffer, Marine Life & Water Pour Droplets
  rippleHead = 0;
  readonly rippleX = new Float32Array(MAX_WATER_RIPPLES);
  readonly rippleY = new Float32Array(MAX_WATER_RIPPLES);
  readonly rippleTick = new Uint32Array(MAX_WATER_RIPPLES);
  readonly rippleStrength = new Float32Array(MAX_WATER_RIPPLES);

  marineCount = 0;
  readonly marineActive = new Uint8Array(MAX_MARINE);
  readonly marineSpecies = new Uint8Array(MAX_MARINE);
  readonly marineX = new Float32Array(MAX_MARINE);
  readonly marineY = new Float32Array(MAX_MARINE);
  readonly marineVx = new Float32Array(MAX_MARINE);
  readonly marineVy = new Float32Array(MAX_MARINE);
  readonly marineFacing = new Int8Array(MAX_MARINE);
  readonly marinePhase = new Float32Array(MAX_MARINE);
  readonly marineJump = new Float32Array(MAX_MARINE);

  dropHead = 0;
  readonly dropActive = new Uint8Array(MAX_WATER_DROPS);
  readonly dropX = new Float32Array(MAX_WATER_DROPS);
  readonly dropY = new Float32Array(MAX_WATER_DROPS);
  readonly dropZ = new Float32Array(MAX_WATER_DROPS);
  readonly dropVx = new Float32Array(MAX_WATER_DROPS);
  readonly dropVy = new Float32Array(MAX_WATER_DROPS);
  readonly dropVz = new Float32Array(MAX_WATER_DROPS);
  readonly dropTtl = new Uint8Array(MAX_WATER_DROPS);

  // Physical Projectiles (arrows / sacred fire bolts with 3D ballistic gravity)
  readonly projActive = new Uint8Array(MAX_PROJECTILES);
  readonly projX = new Float32Array(MAX_PROJECTILES);
  readonly projY = new Float32Array(MAX_PROJECTILES);
  readonly projZ = new Float32Array(MAX_PROJECTILES);
  readonly projVx = new Float32Array(MAX_PROJECTILES);
  readonly projVy = new Float32Array(MAX_PROJECTILES);
  readonly projVz = new Float32Array(MAX_PROJECTILES);
  readonly projKind = new Uint8Array(MAX_PROJECTILES);
  readonly projTtl = new Uint16Array(MAX_PROJECTILES);

  // Chosen Power & Combat FX Bursts
  readonly fxActive = new Uint8Array(MAX_FX_BURSTS);
  readonly fxKind = new Uint8Array(MAX_FX_BURSTS);
  readonly fxX = new Float32Array(MAX_FX_BURSTS);
  readonly fxY = new Float32Array(MAX_FX_BURSTS);
  readonly fxStartTick = new Uint32Array(MAX_FX_BURSTS);
  readonly fxEndTick = new Uint32Array(MAX_FX_BURSTS);

  // Rival Tribes & Members SoA
  tribeCount = 0;
  readonly tribeNames: string[] = new Array<string>(MAX_TRIBES).fill('');
  readonly tribeCampX = new Float32Array(MAX_TRIBES);
  readonly tribeCampY = new Float32Array(MAX_TRIBES);
  readonly tribeStance = new Uint8Array(MAX_TRIBES);
  readonly tribeStanceScore = new Float32Array(MAX_TRIBES);
  readonly tribeTradeCooldown = new Uint32Array(MAX_TRIBES);
  readonly tribeRaidCooldown = new Uint32Array(MAX_TRIBES);

  tribeMemberCount = 0;
  readonly tribeMemberNames: string[] = new Array<string>(MAX_TRIBE_MEMBERS).fill('');
  readonly tribeMemberActive = new Uint8Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberTribeId = new Uint8Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberRole = new Uint8Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberX = new Float32Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberY = new Float32Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberTargetX = new Float32Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberTargetY = new Float32Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberFacing = new Int8Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberAnimPhase = new Float32Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberHealth = new Float32Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberState = new Uint8Array(MAX_TRIBE_MEMBERS);
  readonly tribeMemberRngState = new Uint32Array(MAX_TRIBE_MEMBERS);

  // Buildings SoA
  buildingCount = 0;
  readonly bldActive = new Uint8Array(MAX_BUILDINGS);
  readonly bldKind = new Uint8Array(MAX_BUILDINGS);
  readonly bldX = new Float32Array(MAX_BUILDINGS);
  readonly bldY = new Float32Array(MAX_BUILDINGS);
  readonly bldStage = new Uint8Array(MAX_BUILDINGS);
  readonly bldLevel = new Uint8Array(MAX_BUILDINGS);
  readonly bldProgress = new Float32Array(MAX_BUILDINGS);
  readonly bldOwnerId = new Int16Array(MAX_BUILDINGS);
  readonly bldInside = new Uint8Array(MAX_BUILDINGS);
  readonly bldVariant = new Uint8Array(MAX_BUILDINGS);
  readonly bldStockQty = new Uint16Array(MAX_BUILDINGS);
  readonly bldOccupants = new Uint8Array(MAX_BUILDINGS);

  // Village Theater Events SoA
  readonly theaterActive = new Uint8Array(MAX_THEATER_EVENTS);
  readonly theaterKind = new Uint8Array(MAX_THEATER_EVENTS);
  readonly theaterX = new Float32Array(MAX_THEATER_EVENTS);
  readonly theaterY = new Float32Array(MAX_THEATER_EVENTS);
  readonly theaterActorA = new Int16Array(MAX_THEATER_EVENTS);
  readonly theaterActorB = new Int16Array(MAX_THEATER_EVENTS);
  readonly theaterStartTick = new Uint32Array(MAX_THEATER_EVENTS);
  readonly theaterEndTick = new Uint32Array(MAX_THEATER_EVENTS);

  // Sparse terrain elevation deltas & Sandbox painted floor tiles (wood decks, stone paving, mud, dirt, sand, lava!)
  readonly terrainEditMap = new Map<string, number>();
  readonly floorEditMap = new Map<string, FloorTileKind>();

  // Footpaths & Chronicle
  readonly footpathMap = new Map<string, FootpathCell>();
  readonly chronicle: ChronicleEntry[] = [];

  constructor() {
    this.reset();
  }

  reset(): void {
    this.citizenCount = 0;
    this.citizenNames.fill('');
    this.citizenLlmSpeech.fill('');
    this.citizenActive.fill(0);
    this.citizenHomeId.fill(-1);
    this.citizenInsideHome.fill(0);
    this.citizenActivity.fill(CitizenActivity.None);
    this.citizenActivityTicks.fill(0);
    this.citizenWaterLevel.fill(0);
    this.citizenSwimming.fill(0);
    this.citizenBenchId.fill(-1);
    this.citizenAgeYears.fill(24);
    this.citizenIllness.fill(IllnessId.None);
    this.citizenImprisonedTicks.fill(0);
    this.citizenSkinGene.fill(0);
    this.citizenSpouseId.fill(-1);
    this.citizenLlmIntention.fill(-1);
    this.citizenTheaterId.fill(-1);
    this.citizenFacing.fill(1);
    this.citizenActionSwing.fill(0);
    this.citizenHeldItem.fill(HeldItemKind.None);
    this.citizenWeapon.fill(WeaponId.None);
    this.citizenHasTorch.fill(0);
    this.citizenReligion.fill(ReligionId.CultoDelAlba);
    this.citizenChosen.fill(0);
    this.citizenExpeditionId.fill(-1);
    this.citizenWhimTick.fill(0);
    this.citizenMoodMomentum.fill(0);
    this.mindGoal.fill(0);
    this.mindGoalProgress.fill(0);
    this.mindGoalSince.fill(0);
    this.mindMorale.fill(0);
    this.mindStreakIntent.fill(0);
    this.mindStreakCount.fill(0);
    this.affinity.fill(0);
    this.memories.clear();

    this.petCount = 0;
    this.petNames.fill('');
    this.petActive.fill(0);
    this.petOwnerId.fill(-1);
    this.petFacing.fill(1);

    this.wildlifeCount = 0;
    this.wildActive.fill(0);
    this.wildFacing.fill(1);
    this.wildDrinking.fill(0);

    this.raiderCount = 0;
    this.raiderNames.fill('');
    this.raiderActive.fill(0);
    this.raiderFacing.fill(1);
    this.raiderActionSwing.fill(0);
    this.raiderVx.fill(0);
    this.raiderVy.fill(0);
    this.raiderImprisonedTicks.fill(0);

    this.livestockCount = 0;
    this.liveNames.fill('');
    this.liveActive.fill(0);
    this.liveOwnerId.fill(-1);
    this.liveFacing.fill(1);
    this.liveProdTicks.fill(0);

    this.fireActive.fill(0);
    this.fireIntensity.fill(0);
    this.fireTtl.fill(0);

    this.carriageCount = 0;
    this.cartActive.fill(0);
    this.cartFacing.fill(1);
    this.cartMineId.fill(-1);
    this.cartDriverId.fill(-1);
    this.cartLoadTicks.fill(0);

    this.rippleHead = 0;
    this.rippleStrength.fill(0);
    this.rippleTick.fill(0);
    this.marineCount = 0;
    this.marineActive.fill(0);
    this.marineJump.fill(0);
    this.dropHead = 0;
    this.dropActive.fill(0);

    this.projActive.fill(0);
    this.fxActive.fill(0);

    this.tribeCount = 0;
    this.tribeNames.fill('');
    this.tribeMemberCount = 0;
    this.tribeMemberNames.fill('');
    this.tribeMemberActive.fill(0);
    this.tribeMemberFacing.fill(1);

    this.buildingCount = 0;
    this.bldActive.fill(0);
    this.bldLevel.fill(1);
    this.bldOwnerId.fill(-1);

    this.theaterActive.fill(0);
    this.theaterActorA.fill(-1);
    this.theaterActorB.fill(-1);

    this.terrainEditMap.clear();
    this.floorEditMap.clear();
    this.footpathMap.clear();
    this.chronicle.length = 0;
  }

  spawnCitizen(params: {
    name: string;
    sexAge: SexAge;
    role: RoleId;
    x: number;
    y: number;
    coin: number;
    brave: number;
    diligent: number;
    sociable: number;
    frugal: number;
    religion?: ReligionId;
    weapon?: WeaponId;
    rngSeed: number;
  }): number {
    let idx = -1;
    for (let i = 0; i < MAX_CITIZENS; i++) {
      if ((this.citizenActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;

    this.citizenActive[idx] = 1;
    this.citizenNames[idx] = params.name;
    this.citizenLlmSpeech[idx] = '';
    this.citizenX[idx] = params.x;
    this.citizenY[idx] = params.y;
    this.citizenVx[idx] = 0;
    this.citizenVy[idx] = 0;
    this.citizenTargetX[idx] = params.x;
    this.citizenTargetY[idx] = params.y;
    this.citizenFacing[idx] = 1;
    this.citizenAnimPhase[idx] = 0;
    this.citizenActionSwing[idx] = 0;
    this.citizenSexAge[idx] = params.sexAge;
    this.citizenAgeTicks[idx] = params.sexAge === SexAge.Child ? 6000 : 28000;
    this.citizenRole[idx] = params.role;
    this.citizenHomeId[idx] = -1;
    this.citizenInsideHome[idx] = 0;
    this.citizenActivity[idx] = CitizenActivity.None;
    this.citizenActivityTicks[idx] = 0;
    this.citizenWaterLevel[idx] = 0;
    this.citizenBenchId[idx] = -1;
    const gene = ((params.rngSeed ^ ((idx + 1) * 2654435761)) >>> 0) || 1337;
    this.citizenSkinGene[idx] = gene;
    this.citizenAgeYears[idx] =
      params.sexAge === SexAge.Child ? 7 + (gene % 6) : 19 + (gene % 38);
    this.citizenIllness[idx] = IllnessId.None;
    this.citizenImprisonedTicks[idx] = 0;
    this.citizenSpouseId[idx] = -1;
    this.citizenCoin[idx] = params.coin;
    this.citizenCarryType[idx] = 0;
    this.citizenCarryQty[idx] = 0;
    this.citizenHeldItem[idx] = HeldItemKind.None;
    this.citizenWeapon[idx] = params.weapon ?? defaultWeaponForRole(params.role);
    this.citizenHasTorch[idx] = 0;
    this.citizenReligion[idx] = params.religion ?? ((idx % 3) as ReligionId);
    this.citizenChosen[idx] = 0;
    this.citizenExpeditionId[idx] = -1;
    this.citizenWhimTick[idx] = 0;
    this.citizenMoodMomentum[idx] = 0;
    this.mindGoal[idx] = 0;
    this.mindGoalProgress[idx] = 0;
    this.mindGoalSince[idx] = 0;
    this.mindMorale[idx] = 0;
    this.mindStreakIntent[idx] = IntentionId.Pasear;
    this.mindStreakCount[idx] = 0;

    this.needHunger[idx] = 80;
    this.needFatigue[idx] = 85;
    this.needShelter[idx] = 75;
    this.needWarmth[idx] = 82;
    this.needSafety[idx] = 85;
    this.needSocial[idx] = 72;
    this.citizenHealth[idx] = 100;

    this.traitBrave[idx] = params.brave;
    this.traitDiligent[idx] = params.diligent;
    this.traitSociable[idx] = params.sociable;
    this.traitFrugal[idx] = params.frugal;

    this.citizenEmotion[idx] = EmotionId.Sereno;
    this.citizenIntention[idx] = IntentionId.Pasear;
    this.citizenIntentUntil[idx] = 0;
    this.citizenLlmIntention[idx] = -1;
    this.citizenLlmUntil[idx] = 0;
    this.citizenTheaterId[idx] = -1;
    this.citizenRngState[idx] = (params.rngSeed >>> 0) || (idx + 1) * 2654435761;
    this.citizenSpeechTick[idx] = 0;

    if (idx >= this.citizenCount) this.citizenCount = idx + 1;
    return idx;
  }

  getAffinity(a: number, b: number): number {
    if (a < 0 || b < 0 || a >= MAX_CITIZENS || b >= MAX_CITIZENS || a === b) return 0;
    return this.affinity[a * MAX_CITIZENS + b] ?? 0;
  }

  adjustAffinity(a: number, b: number, delta: number): void {
    if (a < 0 || b < 0 || a >= MAX_CITIZENS || b >= MAX_CITIZENS || a === b) return;
    const current = this.affinity[a * MAX_CITIZENS + b] ?? 0;
    const next = Math.max(-100, Math.min(100, Math.round(current + delta)));
    this.affinity[a * MAX_CITIZENS + b] = next;
    this.affinity[b * MAX_CITIZENS + a] = next;
  }

  spawnPet(params: {
    name: string;
    species: PetSpecies;
    ownerId: number;
    x: number;
    y: number;
    rngSeed: number;
  }): number {
    let idx = -1;
    for (let i = 0; i < MAX_PETS; i++) {
      if ((this.petActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;
    this.petActive[idx] = 1;
    this.petNames[idx] = params.name;
    this.petSpecies[idx] = params.species;
    this.petOwnerId[idx] = params.ownerId;
    this.petX[idx] = params.x;
    this.petY[idx] = params.y;
    this.petTargetX[idx] = params.x;
    this.petTargetY[idx] = params.y;
    this.petFacing[idx] = 1;
    this.petAnimPhase[idx] = 0;
    this.petAlertTicks[idx] = 0;
    this.petMood[idx] = 85;
    this.petRngState[idx] = (params.rngSeed >>> 0) || (idx + 17) * 2654435761;
    if (idx >= this.petCount) this.petCount = idx + 1;
    return idx;
  }

  spawnWildlife(params: {
    species: WildlifeSpecies;
    x: number;
    y: number;
    packId: number;
    rngSeed: number;
  }): number {
    let idx = -1;
    for (let i = 0; i < MAX_WILDLIFE; i++) {
      if ((this.wildActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;
    this.wildActive[idx] = 1;
    this.wildSpecies[idx] = params.species;
    this.wildX[idx] = params.x;
    this.wildY[idx] = params.y;
    this.wildTargetX[idx] = params.x;
    this.wildTargetY[idx] = params.y;
    this.wildFacing[idx] = 1;
    this.wildAnimPhase[idx] = 0;
    this.wildHealth[idx] =
      params.species === WildlifeSpecies.Wolf ? 75 : params.species === WildlifeSpecies.Boar ? 65 : 50;
    this.wildHunger[idx] = 40;
    this.wildState[idx] = 0;
    this.wildPackId[idx] = params.packId;
    this.wildDrinking[idx] = 0;
    this.wildRngState[idx] = (params.rngSeed >>> 0) || (idx + 53) * 2654435761;
    if (idx >= this.wildlifeCount) this.wildlifeCount = idx + 1;
    return idx;
  }

  spawnRaider(params: {
    name: string;
    x: number;
    y: number;
    weapon: WeaponId;
    hasTorch: boolean;
    rngSeed: number;
  }): number {
    let idx = -1;
    for (let i = 0; i < MAX_RAIDERS; i++) {
      if ((this.raiderActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;
    this.raiderActive[idx] = 1;
    this.raiderNames[idx] = params.name;
    this.raiderX[idx] = params.x;
    this.raiderY[idx] = params.y;
    this.raiderVx[idx] = 0;
    this.raiderVy[idx] = 0;
    this.raiderTargetX[idx] = 0;
    this.raiderTargetY[idx] = 0;
    this.raiderFacing[idx] = params.x < 0 ? 1 : -1;
    this.raiderAnimPhase[idx] = 0;
    this.raiderActionSwing[idx] = 0;
    this.raiderHealth[idx] = 92;
    this.raiderWeapon[idx] = params.weapon;
    this.raiderHasTorch[idx] = params.hasTorch ? 1 : 0;
    this.raiderLootType[idx] = 0;
    this.raiderLootQty[idx] = 0;
    this.raiderState[idx] = 0;
    this.raiderRngState[idx] = (params.rngSeed >>> 0) || (idx + 131) * 2654435761;
    if (idx >= this.raiderCount) this.raiderCount = idx + 1;
    return idx;
  }

  spawnCarriage(x: number, y: number, mineId: number): number {
    let idx = -1;
    for (let i = 0; i < MAX_CARRIAGES; i++) {
      if ((this.cartActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;
    this.cartActive[idx] = 1;
    this.cartX[idx] = x;
    this.cartY[idx] = y;
    this.cartTargetX[idx] = x;
    this.cartTargetY[idx] = y;
    this.cartFacing[idx] = 1;
    this.cartWheelPhase[idx] = 0;
    this.cartHorsePhase[idx] = 0;
    this.cartCargoType[idx] = 0;
    this.cartCargoQty[idx] = 0;
    this.cartState[idx] = 0;
    this.cartMineId[idx] = mineId;
    this.cartDriverId[idx] = -1;
    this.cartLoadTicks[idx] = 0;
    if (idx >= this.carriageCount) this.carriageCount = idx + 1;
    return idx;
  }

  spawnWaterRipple(wx: number, wy: number, tick: number, strength = 1.0): void {
    const slot = this.rippleHead % MAX_WATER_RIPPLES;
    this.rippleHead = (this.rippleHead + 1) % MAX_WATER_RIPPLES;
    this.rippleX[slot] = wx;
    this.rippleY[slot] = wy;
    this.rippleTick[slot] = tick >>> 0;
    this.rippleStrength[slot] = Math.max(0.2, Math.min(2.0, strength));
  }

  spawnWaterDrop(x: number, y: number, z: number, vx: number, vy: number, vz: number, ttl = 14): void {
    const slot = this.dropHead % MAX_WATER_DROPS;
    this.dropHead = (this.dropHead + 1) % MAX_WATER_DROPS;
    this.dropActive[slot] = 1;
    this.dropX[slot] = x;
    this.dropY[slot] = y;
    this.dropZ[slot] = z;
    this.dropVx[slot] = vx;
    this.dropVy[slot] = vy;
    this.dropVz[slot] = vz;
    this.dropTtl[slot] = ttl;
  }

  spawnMarineCreature(species: MarineSpecies, x: number, y: number, vx: number, vy: number): number {
    let idx = -1;
    for (let i = 0; i < MAX_MARINE; i++) {
      if ((this.marineActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return -1;
    this.marineActive[idx] = 1;
    this.marineSpecies[idx] = species;
    this.marineX[idx] = x;
    this.marineY[idx] = y;
    this.marineVx[idx] = vx;
    this.marineVy[idx] = vy;
    this.marineFacing[idx] = vx >= 0 ? 1 : -1;
    this.marinePhase[idx] = (idx * 1.1) % (Math.PI * 2);
    this.marineJump[idx] = 0;
    if (idx >= this.marineCount) this.marineCount = idx + 1;
    return idx;
  }

  spawnProjectile(
    x: number,
    y: number,
    vx: number,
    vy: number,
    kind: number,
    ttl = 28,
    startZ = 1.05,
    startVz = 3.2,
  ): void {
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      if ((this.projActive[i] ?? 0) === 0) {
        this.projActive[i] = 1;
        this.projX[i] = x;
        this.projY[i] = y;
        this.projZ[i] = startZ;
        this.projVx[i] = vx;
        this.projVy[i] = vy;
        this.projVz[i] = startVz;
        this.projKind[i] = kind;
        this.projTtl[i] = ttl;
        return;
      }
    }
  }

  spawnFxBurst(kind: FxBurstKind, x: number, y: number, startTick: number, durationTicks: number): void {
    for (let i = 0; i < MAX_FX_BURSTS; i++) {
      if ((this.fxActive[i] ?? 0) === 0) {
        this.fxActive[i] = 1;
        this.fxKind[i] = kind;
        this.fxX[i] = x;
        this.fxY[i] = y;
        this.fxStartTick[i] = startTick >>> 0;
        this.fxEndTick[i] = (startTick + durationTicks) >>> 0;
        return;
      }
    }
  }

  spawnTribe(name: string, campX: number, campY: number, initialScore = 5): number {
    if (this.tribeCount >= MAX_TRIBES) return -1;
    const id = this.tribeCount++;
    this.tribeNames[id] = name;
    this.tribeCampX[id] = campX;
    this.tribeCampY[id] = campY;
    this.tribeStanceScore[id] = initialScore;
    this.tribeStance[id] = scoreToDiplomacy(initialScore);
    this.tribeTradeCooldown[id] = 0;
    this.tribeRaidCooldown[id] = 0;
    return id;
  }

  spawnTribeMember(params: {
    tribeId: number;
    name: string;
    role: number;
    x: number;
    y: number;
    rngSeed: number;
  }): number {
    let idx = -1;
    for (let i = 0; i < MAX_TRIBE_MEMBERS; i++) {
      if ((this.tribeMemberActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;
    this.tribeMemberActive[idx] = 1;
    this.tribeMemberTribeId[idx] = params.tribeId;
    this.tribeMemberNames[idx] = params.name;
    this.tribeMemberRole[idx] = params.role;
    this.tribeMemberX[idx] = params.x;
    this.tribeMemberY[idx] = params.y;
    this.tribeMemberTargetX[idx] = params.x;
    this.tribeMemberTargetY[idx] = params.y;
    this.tribeMemberFacing[idx] = 1;
    this.tribeMemberAnimPhase[idx] = 0;
    this.tribeMemberHealth[idx] = 90;
    this.tribeMemberState[idx] = 0;
    this.tribeMemberRngState[idx] = (params.rngSeed >>> 0) || (idx + 97) * 2654435761;
    if (idx >= this.tribeMemberCount) this.tribeMemberCount = idx + 1;
    return idx;
  }

  spawnBuilding(params: {
    kind: BuildingKind;
    x: number;
    y: number;
    stage: number;
    level?: number;
    ownerId: number;
    insidePerimeter: boolean;
    variant: number;
  }): number {
    let idx = -1;
    for (let i = 0; i < MAX_BUILDINGS; i++) {
      if ((this.bldActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;
    this.bldActive[idx] = 1;
    this.bldKind[idx] = params.kind;
    this.bldX[idx] = params.x;
    this.bldY[idx] = params.y;
    this.bldStage[idx] = params.stage;
    this.bldLevel[idx] = Math.max(1, params.level ?? 1);
    this.bldProgress[idx] = params.stage >= 3 ? 100 : params.stage * 34;
    this.bldOwnerId[idx] = params.ownerId;
    this.bldInside[idx] = params.insidePerimeter ? 1 : 0;
    this.bldVariant[idx] = params.variant;
    this.bldStockQty[idx] = 0;
    this.bldOccupants[idx] = 0;
    if (idx >= this.buildingCount) this.buildingCount = idx + 1;
    return idx;
  }

  setTerrainEdit(tx: number, ty: number, delta: number): void {
    const q = Math.round(Math.max(-2.2, Math.min(6.0, delta)) * 20) / 20;
    const key = `${tx},${ty}`;
    if (Math.abs(q) < 0.03) {
      this.terrainEditMap.delete(key);
      return;
    }
    if (!this.terrainEditMap.has(key) && this.terrainEditMap.size >= MAX_TERRAIN_EDITS) {
      const oldest = this.terrainEditMap.keys().next().value;
      if (oldest !== undefined) this.terrainEditMap.delete(oldest);
    }
    this.terrainEditMap.set(key, q);
  }

  getTerrainEdit(tx: number, ty: number): number {
    return this.terrainEditMap.get(`${tx},${ty}`) ?? 0;
  }

  startTheater(
    kind: TheaterKind,
    x: number,
    y: number,
    actorA: number,
    actorB: number,
    startTick: number,
    durationTicks: number,
  ): number {
    let slot = -1;
    for (let i = 0; i < MAX_THEATER_EVENTS; i++) {
      if ((this.theaterActive[i] ?? 0) === 0) {
        slot = i;
        break;
      }
    }
    if (slot === -1) return -1;
    this.theaterActive[slot] = 1;
    this.theaterKind[slot] = kind;
    this.theaterX[slot] = x;
    this.theaterY[slot] = y;
    this.theaterActorA[slot] = actorA;
    this.theaterActorB[slot] = actorB;
    this.theaterStartTick[slot] = startTick >>> 0;
    this.theaterEndTick[slot] = (startTick + durationTicks) >>> 0;
    if (actorA >= 0 && actorA < MAX_CITIZENS) this.citizenTheaterId[actorA] = slot;
    if (actorB >= 0 && actorB < MAX_CITIZENS) this.citizenTheaterId[actorB] = slot;
    return slot;
  }

  stepFootpath(wx: number, wy: number): void {
    const tx = Math.floor(wx);
    const ty = Math.floor(wy);
    const key = `${tx},${ty}`;
    const existing = this.footpathMap.get(key);
    if (existing) {
      existing.wear = Math.min(1, existing.wear + 0.018);
      return;
    }
    if (this.footpathMap.size >= MAX_FOOTPATH_CELLS) {
      let weakestKey: string | null = null;
      let weakestWear = 99;
      for (const [k, cell] of this.footpathMap.entries()) {
        if (cell.wear < weakestWear) {
          weakestWear = cell.wear;
          weakestKey = k;
        }
      }
      if (weakestKey !== null && weakestWear < 0.25) {
        this.footpathMap.delete(weakestKey);
      } else {
        return;
      }
    }
    this.footpathMap.set(key, { tx, ty, wear: 0.08 });
  }

  addChronicle(tick: number, day: number, text: string, tone: ChronicleEntry['tone'] = 'neutral'): void {
    this.chronicle.push({ tick, day, text, tone });
    if (this.chronicle.length > MAX_CHRONICLE_ENTRIES) {
      this.chronicle.shift();
    }
  }

  getHashViews(): ArrayBufferView[] {
    return [
      this.citizenActive,
      this.citizenX,
      this.citizenY,
      this.citizenTargetX,
      this.citizenTargetY,
      this.citizenRole,
      this.citizenHomeId,
      this.citizenInsideHome,
      this.citizenSpouseId,
      this.citizenCoin,
      this.citizenCarryType,
      this.citizenCarryQty,
      this.citizenHeldItem,
      this.citizenWeapon,
      this.citizenHasTorch,
      this.citizenReligion,
      this.citizenChosen,
      this.citizenExpeditionId,
      this.needHunger,
      this.needFatigue,
      this.needShelter,
      this.needWarmth,
      this.needSafety,
      this.needSocial,
      this.citizenHealth,
      this.citizenEmotion,
      this.citizenIntention,
      this.citizenRngState,
      this.affinity,
      this.mindGoal,
      this.mindGoalProgress,
      this.mindGoalSince,
      this.mindMorale,
      this.mindStreakIntent,
      this.mindStreakCount,
      ...this.memories.getHashViews(),
      this.petActive,
      this.petX,
      this.petY,
      this.petAlertTicks,
      this.petRngState,
      this.wildActive,
      this.wildX,
      this.wildY,
      this.wildHealth,
      this.wildState,
      this.wildDrinking,
      this.wildRngState,
      this.raiderActive,
      this.raiderX,
      this.raiderY,
      this.raiderHealth,
      this.raiderState,
      this.raiderImprisonedTicks,
      this.raiderRngState,
      this.liveActive,
      this.liveX,
      this.liveY,
      this.liveProdTicks,
      this.fireActive,
      this.fireTtl,
      this.cartActive,
      this.cartX,
      this.cartY,
      this.cartCargoType,
      this.cartCargoQty,
      this.cartState,
      this.tribeStance,
      this.tribeStanceScore,
      this.tribeMemberActive,
      this.tribeMemberX,
      this.tribeMemberY,
      this.tribeMemberState,
      this.bldActive,
      this.bldKind,
      this.bldX,
      this.bldY,
      this.bldStage,
      this.bldProgress,
      this.bldInside,
      this.theaterActive,
      this.theaterKind,
      this.theaterEndTick,
    ];
  }

  serializeCitizens(): SerializedCitizens {
    return {
      count: this.citizenCount,
      names: this.citizenNames.slice(0, this.citizenCount),
      active: Array.from(this.citizenActive),
      x: Array.from(this.citizenX),
      y: Array.from(this.citizenY),
      vx: Array.from(this.citizenVx),
      vy: Array.from(this.citizenVy),
      targetX: Array.from(this.citizenTargetX),
      targetY: Array.from(this.citizenTargetY),
      facing: Array.from(this.citizenFacing),
      animPhase: Array.from(this.citizenAnimPhase),
      actionSwing: Array.from(this.citizenActionSwing),
      sexAge: Array.from(this.citizenSexAge),
      ageTicks: Array.from(this.citizenAgeTicks),
      role: Array.from(this.citizenRole),
      homeId: Array.from(this.citizenHomeId),
      insideHome: Array.from(this.citizenInsideHome),
      activity: Array.from(this.citizenActivity),
      activityTicks: Array.from(this.citizenActivityTicks),
      waterLevel: Array.from(this.citizenWaterLevel),
      benchId: Array.from(this.citizenBenchId),
      ageYears: Array.from(this.citizenAgeYears),
      illness: Array.from(this.citizenIllness),
      imprisonedTicks: Array.from(this.citizenImprisonedTicks),
      skinGene: Array.from(this.citizenSkinGene),
      spouseId: Array.from(this.citizenSpouseId),
      coin: Array.from(this.citizenCoin),
      carryType: Array.from(this.citizenCarryType),
      carryQty: Array.from(this.citizenCarryQty),
      heldItem: Array.from(this.citizenHeldItem),
      weapon: Array.from(this.citizenWeapon),
      hasTorch: Array.from(this.citizenHasTorch),
      religion: Array.from(this.citizenReligion),
      chosen: Array.from(this.citizenChosen),
      expeditionId: Array.from(this.citizenExpeditionId),
      whimTick: Array.from(this.citizenWhimTick),
      moodMomentum: Array.from(this.citizenMoodMomentum),
      needHunger: Array.from(this.needHunger),
      needFatigue: Array.from(this.needFatigue),
      needShelter: Array.from(this.needShelter),
      needWarmth: Array.from(this.needWarmth),
      needSafety: Array.from(this.needSafety),
      needSocial: Array.from(this.needSocial),
      health: Array.from(this.citizenHealth),
      traitBrave: Array.from(this.traitBrave),
      traitDiligent: Array.from(this.traitDiligent),
      traitSociable: Array.from(this.traitSociable),
      traitFrugal: Array.from(this.traitFrugal),
      emotion: Array.from(this.citizenEmotion),
      intention: Array.from(this.citizenIntention),
      intentUntilTick: Array.from(this.citizenIntentUntil),
      llmIntention: Array.from(this.citizenLlmIntention),
      llmUntilTick: Array.from(this.citizenLlmUntil),
      llmSpeech: this.citizenLlmSpeech.slice(0, this.citizenCount),
      theaterId: Array.from(this.citizenTheaterId),
      rngState: Array.from(this.citizenRngState),
      speechTick: Array.from(this.citizenSpeechTick),
      affinity: Array.from(this.affinity),
      goal: Array.from(this.mindGoal),
      goalProgress: Array.from(this.mindGoalProgress),
      goalSince: Array.from(this.mindGoalSince),
      morale: Array.from(this.mindMorale),
      streakIntent: Array.from(this.mindStreakIntent),
      streakCount: Array.from(this.mindStreakCount),
      memories: this.memories.serialize(),
    };
  }

  deserializeCitizens(d: SerializedCitizens): void {
    this.citizenCount = d.count;
    this.citizenNames.fill('');
    d.names.forEach((n, i) => {
      if (i < MAX_CITIZENS) this.citizenNames[i] = n;
    });
    this.citizenLlmSpeech.fill('');
    d.llmSpeech.forEach((s, i) => {
      if (i < MAX_CITIZENS) this.citizenLlmSpeech[i] = s;
    });
    this.citizenActive.set(d.active);
    this.citizenX.set(d.x);
    this.citizenY.set(d.y);
    this.citizenVx.set(d.vx);
    this.citizenVy.set(d.vy);
    this.citizenTargetX.set(d.targetX);
    this.citizenTargetY.set(d.targetY);
    this.citizenFacing.set(d.facing);
    this.citizenAnimPhase.set(d.animPhase);
    if (d.actionSwing) this.citizenActionSwing.set(d.actionSwing);
    this.citizenSexAge.set(d.sexAge);
    this.citizenAgeTicks.set(d.ageTicks);
    this.citizenRole.set(d.role);
    this.citizenHomeId.set(d.homeId);
    if (d.insideHome) this.citizenInsideHome.set(d.insideHome);
    else this.citizenInsideHome.fill(0);
    if (d.activity) this.citizenActivity.set(d.activity);
    else this.citizenActivity.fill(0);
    if (d.activityTicks) this.citizenActivityTicks.set(d.activityTicks);
    else this.citizenActivityTicks.fill(0);
    if (d.waterLevel) this.citizenWaterLevel.set(d.waterLevel);
    else this.citizenWaterLevel.fill(0);
    if (d.benchId) this.citizenBenchId.set(d.benchId);
    else this.citizenBenchId.fill(-1);
    if (d.ageYears) this.citizenAgeYears.set(d.ageYears);
    else this.citizenAgeYears.fill(25);
    if (d.illness) this.citizenIllness.set(d.illness);
    else this.citizenIllness.fill(IllnessId.None);
    if (d.imprisonedTicks) this.citizenImprisonedTicks.set(d.imprisonedTicks);
    else this.citizenImprisonedTicks.fill(0);
    if (d.skinGene) this.citizenSkinGene.set(d.skinGene);
    this.citizenSpouseId.set(d.spouseId);
    this.citizenCoin.set(d.coin);
    this.citizenCarryType.set(d.carryType);
    this.citizenCarryQty.set(d.carryQty);
    if (d.heldItem) this.citizenHeldItem.set(d.heldItem);
    if (d.weapon) this.citizenWeapon.set(d.weapon);
    if (d.hasTorch) this.citizenHasTorch.set(d.hasTorch);
    if (d.religion) this.citizenReligion.set(d.religion);
    if (d.chosen) this.citizenChosen.set(d.chosen);
    if (d.expeditionId) this.citizenExpeditionId.set(d.expeditionId);
    if (d.whimTick) this.citizenWhimTick.set(d.whimTick);
    if (d.moodMomentum) this.citizenMoodMomentum.set(d.moodMomentum);
    this.needHunger.set(d.needHunger);
    this.needFatigue.set(d.needFatigue);
    this.needShelter.set(d.needShelter);
    this.needWarmth.set(d.needWarmth);
    this.needSafety.set(d.needSafety);
    this.needSocial.set(d.needSocial);
    this.citizenHealth.set(d.health);
    this.traitBrave.set(d.traitBrave);
    this.traitDiligent.set(d.traitDiligent);
    this.traitSociable.set(d.traitSociable);
    this.traitFrugal.set(d.traitFrugal);
    this.citizenEmotion.set(d.emotion);
    this.citizenIntention.set(d.intention);
    this.citizenIntentUntil.set(d.intentUntilTick);
    this.citizenLlmIntention.set(d.llmIntention);
    this.citizenLlmUntil.set(d.llmUntilTick);
    this.citizenTheaterId.set(d.theaterId);
    this.citizenRngState.set(d.rngState);
    this.citizenSpeechTick.set(d.speechTick);
    this.affinity.set(d.affinity);
    if (d.goal) this.mindGoal.set(d.goal);
    else this.mindGoal.fill(0);
    if (d.goalProgress) this.mindGoalProgress.set(d.goalProgress);
    else this.mindGoalProgress.fill(0);
    if (d.goalSince) this.mindGoalSince.set(d.goalSince);
    else this.mindGoalSince.fill(0);
    if (d.morale) this.mindMorale.set(d.morale);
    else this.mindMorale.fill(0);
    if (d.streakIntent) this.mindStreakIntent.set(d.streakIntent);
    else this.mindStreakIntent.fill(IntentionId.Pasear);
    if (d.streakCount) this.mindStreakCount.set(d.streakCount);
    else this.mindStreakCount.fill(0);
    this.memories.deserialize(d.memories);
  }

  serializePets(): SerializedPets {
    return {
      count: this.petCount,
      names: this.petNames.slice(0, this.petCount),
      active: Array.from(this.petActive),
      species: Array.from(this.petSpecies),
      ownerId: Array.from(this.petOwnerId),
      x: Array.from(this.petX),
      y: Array.from(this.petY),
      targetX: Array.from(this.petTargetX),
      targetY: Array.from(this.petTargetY),
      facing: Array.from(this.petFacing),
      animPhase: Array.from(this.petAnimPhase),
      alertTicks: Array.from(this.petAlertTicks),
      mood: Array.from(this.petMood),
      rngState: Array.from(this.petRngState),
    };
  }

  deserializePets(d: SerializedPets): void {
    this.petCount = d.count;
    this.petNames.fill('');
    d.names.forEach((n, i) => {
      if (i < MAX_PETS) this.petNames[i] = n;
    });
    this.petActive.set(d.active);
    this.petSpecies.set(d.species);
    this.petOwnerId.set(d.ownerId);
    this.petX.set(d.x);
    this.petY.set(d.y);
    this.petTargetX.set(d.targetX);
    this.petTargetY.set(d.targetY);
    this.petFacing.set(d.facing);
    this.petAnimPhase.set(d.animPhase);
    this.petAlertTicks.set(d.alertTicks);
    this.petMood.set(d.mood);
    this.petRngState.set(d.rngState);
  }

  serializeWildlife(): SerializedWildlife {
    return {
      count: this.wildlifeCount,
      active: Array.from(this.wildActive),
      species: Array.from(this.wildSpecies),
      x: Array.from(this.wildX),
      y: Array.from(this.wildY),
      targetX: Array.from(this.wildTargetX),
      targetY: Array.from(this.wildTargetY),
      facing: Array.from(this.wildFacing),
      animPhase: Array.from(this.wildAnimPhase),
      health: Array.from(this.wildHealth),
      hunger: Array.from(this.wildHunger),
      state: Array.from(this.wildState),
      packId: Array.from(this.wildPackId),
      drinking: Array.from(this.wildDrinking),
      rngState: Array.from(this.wildRngState),
    };
  }

  deserializeWildlife(d: SerializedWildlife): void {
    this.wildlifeCount = d.count;
    this.wildActive.set(d.active);
    this.wildSpecies.set(d.species);
    this.wildX.set(d.x);
    this.wildY.set(d.y);
    this.wildTargetX.set(d.targetX);
    this.wildTargetY.set(d.targetY);
    this.wildFacing.set(d.facing);
    this.wildAnimPhase.set(d.animPhase);
    this.wildHealth.set(d.health);
    this.wildHunger.set(d.hunger);
    this.wildState.set(d.state);
    this.wildPackId.set(d.packId);
    if (d.drinking) this.wildDrinking.set(d.drinking);
    this.wildRngState.set(d.rngState);
  }

  serializeRaiders(): SerializedRaiders {
    return {
      count: this.raiderCount,
      names: this.raiderNames.slice(0, this.raiderCount),
      active: Array.from(this.raiderActive),
      x: Array.from(this.raiderX),
      y: Array.from(this.raiderY),
      vx: Array.from(this.raiderVx),
      vy: Array.from(this.raiderVy),
      targetX: Array.from(this.raiderTargetX),
      targetY: Array.from(this.raiderTargetY),
      facing: Array.from(this.raiderFacing),
      animPhase: Array.from(this.raiderAnimPhase),
      actionSwing: Array.from(this.raiderActionSwing),
      health: Array.from(this.raiderHealth),
      weapon: Array.from(this.raiderWeapon),
      hasTorch: Array.from(this.raiderHasTorch),
      lootType: Array.from(this.raiderLootType),
      lootQty: Array.from(this.raiderLootQty),
      state: Array.from(this.raiderState),
      rngState: Array.from(this.raiderRngState),
    };
  }

  deserializeRaiders(d: SerializedRaiders): void {
    this.raiderCount = d.count;
    this.raiderNames.fill('');
    d.names.forEach((n, i) => {
      if (i < MAX_RAIDERS) this.raiderNames[i] = n;
    });
    this.raiderActive.set(d.active);
    this.raiderX.set(d.x);
    this.raiderY.set(d.y);
    this.raiderVx.set(d.vx);
    this.raiderVy.set(d.vy);
    this.raiderTargetX.set(d.targetX);
    this.raiderTargetY.set(d.targetY);
    this.raiderFacing.set(d.facing);
    this.raiderAnimPhase.set(d.animPhase);
    this.raiderActionSwing.set(d.actionSwing);
    this.raiderHealth.set(d.health);
    this.raiderWeapon.set(d.weapon);
    this.raiderHasTorch.set(d.hasTorch);
    this.raiderLootType.set(d.lootType);
    this.raiderLootQty.set(d.lootQty);
    this.raiderState.set(d.state);
    this.raiderRngState.set(d.rngState);
  }

  serializeCarriages(): SerializedCarriages {
    return {
      count: this.carriageCount,
      active: Array.from(this.cartActive),
      x: Array.from(this.cartX),
      y: Array.from(this.cartY),
      targetX: Array.from(this.cartTargetX),
      targetY: Array.from(this.cartTargetY),
      facing: Array.from(this.cartFacing),
      wheelPhase: Array.from(this.cartWheelPhase),
      horsePhase: Array.from(this.cartHorsePhase),
      cargoType: Array.from(this.cartCargoType),
      cargoQty: Array.from(this.cartCargoQty),
      state: Array.from(this.cartState),
      mineId: Array.from(this.cartMineId),
      driverId: Array.from(this.cartDriverId),
      loadTicks: Array.from(this.cartLoadTicks),
    };
  }

  deserializeCarriages(d: SerializedCarriages): void {
    this.carriageCount = d.count;
    this.cartActive.set(d.active);
    this.cartX.set(d.x);
    this.cartY.set(d.y);
    this.cartTargetX.set(d.targetX);
    this.cartTargetY.set(d.targetY);
    this.cartFacing.set(d.facing);
    this.cartWheelPhase.set(d.wheelPhase);
    this.cartHorsePhase.set(d.horsePhase);
    this.cartCargoType.set(d.cargoType);
    this.cartCargoQty.set(d.cargoQty);
    this.cartState.set(d.state);
    this.cartMineId.set(d.mineId);
    this.cartDriverId.set(d.driverId);
    this.cartLoadTicks.set(d.loadTicks);
  }

  serializeTribes(): SerializedTribes {
    return {
      tribeCount: this.tribeCount,
      tribeNames: this.tribeNames.slice(0, this.tribeCount),
      campX: Array.from(this.tribeCampX),
      campY: Array.from(this.tribeCampY),
      stance: Array.from(this.tribeStance),
      stanceScore: Array.from(this.tribeStanceScore),
      tradeCooldown: Array.from(this.tribeTradeCooldown),
      raidCooldown: Array.from(this.tribeRaidCooldown),
      memberCount: this.tribeMemberCount,
      memberNames: this.tribeMemberNames.slice(0, this.tribeMemberCount),
      memberActive: Array.from(this.tribeMemberActive),
      memberTribeId: Array.from(this.tribeMemberTribeId),
      memberRole: Array.from(this.tribeMemberRole),
      memberX: Array.from(this.tribeMemberX),
      memberY: Array.from(this.tribeMemberY),
      memberTargetX: Array.from(this.tribeMemberTargetX),
      memberTargetY: Array.from(this.tribeMemberTargetY),
      memberFacing: Array.from(this.tribeMemberFacing),
      memberAnimPhase: Array.from(this.tribeMemberAnimPhase),
      memberHealth: Array.from(this.tribeMemberHealth),
      memberState: Array.from(this.tribeMemberState),
      memberRngState: Array.from(this.tribeMemberRngState),
    };
  }

  deserializeTribes(d: SerializedTribes): void {
    this.tribeCount = d.tribeCount;
    this.tribeNames.fill('');
    d.tribeNames.forEach((n, i) => {
      if (i < MAX_TRIBES) this.tribeNames[i] = n;
    });
    this.tribeCampX.set(d.campX);
    this.tribeCampY.set(d.campY);
    this.tribeStance.set(d.stance);
    this.tribeStanceScore.set(d.stanceScore);
    this.tribeTradeCooldown.set(d.tradeCooldown);
    this.tribeRaidCooldown.set(d.raidCooldown);

    this.tribeMemberCount = d.memberCount;
    this.tribeMemberNames.fill('');
    d.memberNames.forEach((n, i) => {
      if (i < MAX_TRIBE_MEMBERS) this.tribeMemberNames[i] = n;
    });
    this.tribeMemberActive.set(d.memberActive);
    this.tribeMemberTribeId.set(d.memberTribeId);
    this.tribeMemberRole.set(d.memberRole);
    this.tribeMemberX.set(d.memberX);
    this.tribeMemberY.set(d.memberY);
    this.tribeMemberTargetX.set(d.memberTargetX);
    this.tribeMemberTargetY.set(d.memberTargetY);
    this.tribeMemberFacing.set(d.memberFacing);
    this.tribeMemberAnimPhase.set(d.memberAnimPhase);
    this.tribeMemberHealth.set(d.memberHealth);
    this.tribeMemberState.set(d.memberState);
    this.tribeMemberRngState.set(d.memberRngState);
  }

  serializeBuildings(): SerializedBuildings {
    return {
      count: this.buildingCount,
      active: Array.from(this.bldActive),
      kind: Array.from(this.bldKind),
      x: Array.from(this.bldX),
      y: Array.from(this.bldY),
      stage: Array.from(this.bldStage),
      level: Array.from(this.bldLevel),
      progress: Array.from(this.bldProgress),
      ownerId: Array.from(this.bldOwnerId),
      insidePerimeter: Array.from(this.bldInside),
      variant: Array.from(this.bldVariant),
      stockQty: Array.from(this.bldStockQty),
      occupants: Array.from(this.bldOccupants),
    };
  }

  deserializeBuildings(d: SerializedBuildings): void {
    this.buildingCount = d.count;
    this.bldActive.set(d.active);
    this.bldKind.set(d.kind);
    this.bldX.set(d.x);
    this.bldY.set(d.y);
    this.bldStage.set(d.stage);
    this.bldLevel.fill(1);
    if (d.level) this.bldLevel.set(d.level);
    this.bldProgress.set(d.progress);
    this.bldOwnerId.set(d.ownerId);
    this.bldInside.set(d.insidePerimeter);
    this.bldVariant.set(d.variant);
    this.bldStockQty.set(d.stockQty);
    this.bldOccupants.set(d.occupants);
  }

  spawnLivestock(params: {
    name: string;
    species: LivestockSpecies;
    ownerId: number;
    x: number;
    y: number;
    rngSeed: number;
  }): number {
    let idx = -1;
    for (let i = 0; i < MAX_LIVESTOCK; i++) {
      if ((this.liveActive[i] ?? 0) === 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return -1;
    this.liveActive[idx] = 1;
    this.liveNames[idx] = params.name;
    this.liveSpecies[idx] = params.species;
    this.liveOwnerId[idx] = params.ownerId;
    this.liveX[idx] = params.x;
    this.liveY[idx] = params.y;
    this.liveTargetX[idx] = params.x;
    this.liveTargetY[idx] = params.y;
    this.liveFacing[idx] = 1;
    this.liveAnimPhase[idx] = 0;
    this.liveProdTicks[idx] = 0;
    this.liveRngState[idx] = params.rngSeed >>> 0 || 1;
    if (idx >= this.livestockCount) this.livestockCount = idx + 1;
    return idx;
  }

  spawnFire(x: number, y: number, intensity = 0.8, ttl = 280): number {
    for (let i = 0; i < MAX_FIRES; i++) {
      if ((this.fireActive[i] ?? 0) === 1) {
        if (Math.hypot((this.fireX[i] ?? 0) - x, (this.fireY[i] ?? 0) - y) < 0.9) {
          this.fireIntensity[i] = Math.min(1, Math.max(this.fireIntensity[i] ?? 0, intensity));
          this.fireTtl[i] = Math.max(this.fireTtl[i] ?? 0, ttl);
          return i;
        }
      }
    }
    for (let i = 0; i < MAX_FIRES; i++) {
      if ((this.fireActive[i] ?? 0) === 0) {
        this.fireActive[i] = 1;
        this.fireX[i] = x;
        this.fireY[i] = y;
        this.fireIntensity[i] = Math.max(0.2, Math.min(1, intensity));
        this.fireTtl[i] = ttl;
        return i;
      }
    }
    return -1;
  }

  setFloorEdit(tx: number, ty: number, kind: FloorTileKind): void {
    const key = `${tx},${ty}`;
    if (kind === FloorTileKind.None) {
      this.floorEditMap.delete(key);
      return;
    }
    if (!this.floorEditMap.has(key) && this.floorEditMap.size >= MAX_FLOOR_EDITS) {
      const oldest = this.floorEditMap.keys().next().value;
      if (oldest !== undefined) this.floorEditMap.delete(oldest);
    }
    this.floorEditMap.set(key, kind);
  }

  serializeLivestock(): SerializedLivestock {
    return {
      count: this.livestockCount,
      names: this.liveNames.slice(0, this.livestockCount),
      active: Array.from(this.liveActive),
      species: Array.from(this.liveSpecies),
      ownerId: Array.from(this.liveOwnerId),
      x: Array.from(this.liveX),
      y: Array.from(this.liveY),
      targetX: Array.from(this.liveTargetX),
      targetY: Array.from(this.liveTargetY),
      facing: Array.from(this.liveFacing),
      animPhase: Array.from(this.liveAnimPhase),
      prodTicks: Array.from(this.liveProdTicks),
      rngState: Array.from(this.liveRngState),
    };
  }

  deserializeLivestock(d: SerializedLivestock): void {
    this.livestockCount = d.count;
    this.liveNames.fill('');
    d.names.forEach((n, i) => {
      if (i < MAX_LIVESTOCK) this.liveNames[i] = n;
    });
    this.liveActive.set(d.active);
    this.liveSpecies.set(d.species);
    this.liveOwnerId.set(d.ownerId);
    this.liveX.set(d.x);
    this.liveY.set(d.y);
    this.liveTargetX.set(d.targetX);
    this.liveTargetY.set(d.targetY);
    this.liveFacing.set(d.facing);
    this.liveAnimPhase.set(d.animPhase);
    this.liveProdTicks.set(d.prodTicks);
    this.liveRngState.set(d.rngState);
  }

  serializeFires(): SerializedFires {
    return {
      active: Array.from(this.fireActive),
      x: Array.from(this.fireX),
      y: Array.from(this.fireY),
      intensity: Array.from(this.fireIntensity),
      ttl: Array.from(this.fireTtl),
    };
  }

  deserializeFires(d: SerializedFires): void {
    this.fireActive.set(d.active);
    this.fireX.set(d.x);
    this.fireY.set(d.y);
    this.fireIntensity.set(d.intensity);
    this.fireTtl.set(d.ttl);
  }

  serializeTheaters(): SerializedTheaters {
    return {
      active: Array.from(this.theaterActive),
      kind: Array.from(this.theaterKind),
      x: Array.from(this.theaterX),
      y: Array.from(this.theaterY),
      actorA: Array.from(this.theaterActorA),
      actorB: Array.from(this.theaterActorB),
      startTick: Array.from(this.theaterStartTick),
      endTick: Array.from(this.theaterEndTick),
    };
  }

  deserializeTheaters(d: SerializedTheaters): void {
    this.theaterActive.set(d.active);
    this.theaterKind.set(d.kind);
    this.theaterX.set(d.x);
    this.theaterY.set(d.y);
    this.theaterActorA.set(d.actorA);
    this.theaterActorB.set(d.actorB);
    this.theaterStartTick.set(d.startTick);
    this.theaterEndTick.set(d.endTick);
  }
}

export function defaultWeaponForRole(role: RoleId): WeaponId {
  if (role === RoleId.Guardia) return WeaponId.Spear;
  if (role === RoleId.Cazador) return WeaponId.Bow;
  if (role === RoleId.Constructor || role === RoleId.Recolector) return WeaponId.Club;
  return WeaponId.None;
}

export function scoreToDiplomacy(score: number): DiplomacyId {
  if (score >= 35) return DiplomacyId.Aliada;
  if (score >= -10) return DiplomacyId.Neutral;
  if (score >= -45) return DiplomacyId.Recelosa;
  return DiplomacyId.Hostil;
}

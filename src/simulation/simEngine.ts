import { computeValdecuervoDate } from '../core/calendar.ts';
import {
  BUILDING_LABELS,
  BodyBuild,
  BuildingKind,
  CHILD_NAMES,
  ChosenPowerId,
  CitizenActivity,
  DiplomacyId,
  FEMALE_NAMES,
  FLOOR_TILE_LABELS,
  FloorTileKind,
  FxBurstKind,
  GRAVITY_MPS2,
  INITIAL_PALISADE_RADIUS,
  IllnessId,
  LIVESTOCK_LABELS,
  LivestockSpecies,
  MALE_NAMES,
  MAX_FIRES,
  MAX_FX_BURSTS,
  MAX_PROJECTILES,
  MAX_WATER_DROPS,
  MAX_WATER_RIPPLES,
  MarineSpecies,
  MemoryKind,
  PET_CAT_NAMES,
  PET_DOG_NAMES,
  PetSpecies,
  ReligionId,
  ResourceId,
  RoleId,
  SIM_DT,
  SURNAMES,
  type SculptMode,
  SexAge,
  TICKS_PER_DAY,
  TownPlanId,
  WeaponId,
  WeatherKind,
  ageYearsToLifeStage,
} from '../core/constants.ts';
import { hashTypedArrays } from '../core/hash.ts';
import { SeededRng } from '../core/rng.ts';
import type {
  ActionFeedback,
  AiConversationSnapshot,
  AudioCue,
  BuildingSnapshot,
  CarriageSnapshot,
  CitizenSnapshot,
  FireSnapshot,
  FloorEditCell,
  FootpathCell,
  FxBurstSnapshot,
  LivestockSnapshot,
  LlmVillageDirectives,
  MarineCreatureSnapshot,
  PetSnapshot,
  ProjectileSnapshot,
  RaiderSnapshot,
  SerializedSimState,
  SpeakerSnapshot,
  TerrainEditCell,
  TheaterSnapshot,
  TribeMemberSnapshot,
  TribeSummary,
  WaterDropSnapshot,
  WaterRippleSnapshot,
  WildlifeSnapshot,
  WorldSnapshot,
} from '../core/types.ts';
import { ResourceLedger, type SerializedLedger } from '../economy/ledger.ts';
import { MarketSystem } from '../economy/market.ts';
import { pickLivestockName, seedStarterLivestock, stepLivestockEcology } from '../ecology/livestock.ts';
import { seedRiverMarineLife, stepRiverMarineLife } from '../ecology/marine.ts';
import { stepPetsEcology } from '../ecology/pets.ts';
import { countActiveRaiders, spawnRaiderParty, stepRaiders } from '../ecology/raiders.ts';
import { adjustTribeDiplomacy, seedInitialTribes, stepRivalTribes } from '../ecology/tribes.ts';
import { seedInitialWildlife, stepWildlifeEcology } from '../ecology/wildlife.ts';
import {
  clearRiverReclaim,
  reclaimRiverArea,
  restoreRiverReclaim,
  serializeRiverReclaim,
} from '../world/riverReclaim.ts';
import { ChunkManager } from '../world/chunkManager.ts';
import { SpatialGrid } from '../world/spatialGrid.ts';
import {
  clearPlayerNatureAt,
  demolishPlayerAt,
  foundVillageAt,
  movePlayerBuilding,
  paintPlayerFloor,
  placePlayerBuilding,
  placePlayerWallBatch,
  sculptPlayerTerrain,
  upgradePlayerBuilding,
  type WallBatchResult,
} from './buildingActions.ts';
import { resolveEntityCollisions } from './collisions.ts';
import {
  EcsWorld,
  type SerializedBuildings,
  type SerializedCarriages,
  type SerializedCitizens,
  type SerializedFires,
  type SerializedLivestock,
  type SerializedPets,
  type SerializedRaiders,
  type SerializedTheaters,
  type SerializedTribes,
  type SerializedWildlife,
} from './ecs.ts';
import {
  launchGroupMineExpedition,
  seedMinesAndCarriages,
  stepExpeditionsAndCarriages,
} from './expeditions.ts';
import { stepSmartFireAndLava } from './fireSystem.ts';
import {
  _pickSpeaker,
  collectMunicipalTaxes,
  rebalanceCitizenRoles,
  syncDiegeticStockpiles,
  type ActiveSpeakerState,
} from './governance.ts';
import {
  buildPalisadeRing,
  countFrontierHomesteads,
  tryExpandKingdomWard,
  tryRepairOrAddPalisadeSegment,
} from './housing.ts';
import { evaluateVillagePlan, stepLocalBrain } from './localBrain.ts';
import {
  stepFunctionalBuildings,
  stepOrganicPopulationGrowth,
  stepPioneerExpedition,
  summonSettlerCouple,
} from './kingdomSystems.ts';
import {
  castChosenPower,
  getChosenCitizenIds,
  getReligionCounts,
  proclaimSettlementReligion,
  stepReligionAndSmithing,
  toggleChosenCitizen,
  type ReligionState,
} from './religion.ts';
import { stepCitizensSimulation } from './utilityAi.ts';

export class SimEngine {
  readonly ecs = new EcsWorld();
  readonly ledger = new ResourceLedger();
  readonly market = new MarketSystem();
  readonly spatial = new SpatialGrid(4);
  chunks: ChunkManager;
  worldRng: SeededRng;

  seed: number;
  tick = 0;
  speed = 1;
  settlementName = 'Valdecuervo';
  founded = false;
  pioneerTargetX = 0;
  pioneerTargetY = 0;
  settlementX = 0;
  settlementY = 0;
  weather: WeatherKind = WeatherKind.Clear;
  weatherTimer = 1100;
  weatherIntensity = 0;
  windAngle = 0.65;
  lightningFlash = 0;
  mayorPlan: TownPlanId = TownPlanId.Construccion;
  taxRate = 10;
  palisadeRadius = INITIAL_PALISADE_RADIUS;
  wardLevel = 1;
  religionState: ReligionState = {
    faith: 42,
    dominantReligion: ReligionId.CultoDelAlba,
  };
  nextRaidTick = 1650;

  cameraFocusX = 0;
  cameraFocusY = 0;
  lastTickMs = 0;

  private activeSpeakerState: ActiveSpeakerState = {
    citizenId: -1,
    text: '',
    untilTick: 0,
    cooldownUntilTick: 15,
  };
  private currentSpeakerSnapshot: SpeakerSnapshot | null = null;
  private activeConversation: AiConversationSnapshot | null = null;
  private actionFeedback: ActionFeedback | null = null;
  private feedbackSeq = 1;
  private marineRng = new SeededRng(149207);
  powerFuelPct = 65;
  powerGridOnline = false;
  holidayUntilDay = 0;
  private readonly pendingAudio: AudioCue[] = [];

  constructor(seed = 149207, startMode: 'pioneer' | 'established' = 'pioneer') {
    this.seed = seed >>> 0;
    this.worldRng = new SeededRng(this.seed);
    this.chunks = new ChunkManager(this.seed);
    this.bootstrapNewWorld(this.seed, startMode);
  }

  bootstrapNewWorld(seed: number, startMode: 'pioneer' | 'established' = 'pioneer'): void {
    this.seed = seed >>> 0;
    this.tick = 0;
    this.speed = 1;
    this.mayorPlan = TownPlanId.Construccion;
    this.taxRate = 10;
    this.palisadeRadius = INITIAL_PALISADE_RADIUS;
    this.wardLevel = 1;
    this.founded = startMode === 'established';
    this.pioneerTargetX = 0;
    this.pioneerTargetY = 0;
    this.settlementX = 0;
    this.settlementY = 0;
    this.weather = WeatherKind.Clear;
    this.weatherTimer = 1100;
    this.weatherIntensity = 0;
    this.windAngle = 0.65;
    this.lightningFlash = 0;
    this.religionState = {
      faith: 42,
      dominantReligion: ReligionId.CultoDelAlba,
    };
    this.nextRaidTick = startMode === 'pioneer' ? 3200 : 1650;
    this.cameraFocusX = 0;
    this.cameraFocusY = 0;
    this.activeSpeakerState = {
      citizenId: -1,
      text: '',
      untilTick: 0,
      cooldownUntilTick: 20,
    };
    this.currentSpeakerSnapshot = null;
    this.activeConversation = null;
    this.actionFeedback = null;
    this.powerFuelPct = 65;
    this.powerGridOnline = false;
    this.holidayUntilDay = 0;
    this.marineRng = new SeededRng((this.seed ^ 0x4f1bbcdc) >>> 0);
    this.pendingAudio.length = 0;

    this.worldRng = new SeededRng(this.seed);
    this.ecs.reset();
    clearRiverReclaim();
    this.chunks = new ChunkManager(this.seed);
    this.chunks.ensureRegion(0, 0, 2, 0);

    if (startMode === 'pioneer') {
      this.bootstrapPioneerExpedition();
      return;
    }

    this.bootstrapEstablishedTown();
  }

  /**
   * True Start-From-Zero Pioneer Expedition:
   * - ZERO pre-built village structures (only distant wild mines, rival tribe camp & wildlife).
   * - 2 Bonded Founding Couples (Mateo & Clara, Rodrigo & Inés) + Dog + Cat + Loaded Horse Supply Wagon.
   * - Player guides the two couples across the wild valley and founds the settlement wherever they choose!
   */
  private bootstrapPioneerExpedition(): void {
    const freshLedger = new ResourceLedger();
    // Starting pioneer wagon supplies (100% double-entry balanced)
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Madera, 64);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Piedra, 38);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Hierro, 12);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Carne, 12);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Pescado, 10);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Comida, 40);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Pieles, 8);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Monedas, 180);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Gasolina, 10);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Vino, 8);

    freshLedger.seedInitial('MARKET_STALL', ResourceId.Madera, 0);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Piedra, 0);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Hierro, 0);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Carne, 0);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Pescado, 0);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Comida, 0);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Pieles, 0);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Monedas, 20);
    this.ledger.deserialize(freshLedger.serialize());

    // Distant frontier iron mines & the Pioneers' loaded Horse Supply Wagon
    seedMinesAndCarriages(this.ecs, this.chunks);
    if (this.ecs.carriageCount > 0) {
      this.ecs.cartX[0] = -1.9;
      this.ecs.cartY[0] = -1.2;
      this.ecs.cartTargetX[0] = -1.9;
      this.ecs.cartTargetY[0] = -1.2;
      this.ecs.cartCargoQty[0] = 12;
    }

    // The 2 Founding Couples (4 pioneers: 2 married/bonded pairs)
    const pioneers: readonly {
      name: string;
      sexAge: SexAge;
      role: RoleId;
      x: number;
      y: number;
      coin: number;
      weapon: WeaponId;
      religion: ReligionId;
    }[] = [
      { name: 'Mateo del Valle', sexAge: SexAge.Man, role: RoleId.Constructor, x: -0.9, y: 0.7, coin: 22, weapon: WeaponId.Club, religion: ReligionId.CultoDelAlba },
      { name: 'Clara del Valle', sexAge: SexAge.Woman, role: RoleId.Recolector, x: 0.15, y: 0.9, coin: 22, weapon: WeaponId.None, religion: ReligionId.CultoDelAlba },
      { name: 'Rodrigo Montoro', sexAge: SexAge.Man, role: RoleId.Cazador, x: -0.6, y: -0.5, coin: 22, weapon: WeaponId.Spear, religion: ReligionId.SendaDelRoble },
      { name: 'Inés Montoro', sexAge: SexAge.Woman, role: RoleId.Comerciante, x: 0.65, y: -0.4, coin: 22, weapon: WeaponId.None, religion: ReligionId.OrdenDelHierro },
    ];

    let totalCoins = 0;
    for (const p of pioneers) {
      const cid = this.ecs.spawnCitizen({
        name: p.name,
        sexAge: p.sexAge,
        role: p.role,
        x: p.x,
        y: p.y,
        coin: p.coin,
        brave: this.worldRng.int(58, 92),
        diligent: this.worldRng.int(65, 96),
        sociable: this.worldRng.int(55, 92),
        frugal: this.worldRng.int(45, 84),
        religion: p.religion,
        rngSeed: this.worldRng.int(1, 0x7fffffff),
      });
      if (cid >= 0) {
        this.ecs.citizenWeapon[cid] = p.weapon;
        totalCoins += p.coin;
      }
    }
    this.ledger.seedInitial('CITIZEN_WALLET', ResourceId.Monedas, totalCoins);

    // Bond Couple 1 (Mateo & Clara) and Couple 2 (Rodrigo & Inés) deeply!
    this.ecs.citizenSpouseId[0] = 1;
    this.ecs.citizenSpouseId[1] = 0;
    this.ecs.citizenSpouseId[2] = 3;
    this.ecs.citizenSpouseId[3] = 2;
    this.ecs.adjustAffinity(0, 1, 82);
    this.ecs.adjustAffinity(2, 3, 82);
    this.ecs.adjustAffinity(0, 2, 42);
    this.ecs.adjustAffinity(1, 3, 46);
    this.ecs.adjustAffinity(0, 3, 32);
    this.ecs.adjustAffinity(1, 2, 32);

    // 1 Loyal Pioneer Dog + 1 Pioneer Cat traveling alongside the couples
    this.ecs.spawnPet({
      name: PET_DOG_NAMES[0],
      species: PetSpecies.Dog,
      ownerId: 0,
      x: 1.45,
      y: 0.6,
      rngSeed: this.worldRng.int(1, 0x7fffffff),
    });
    this.ecs.spawnPet({
      name: PET_CAT_NAMES[0],
      species: PetSpecies.Cat,
      ownerId: 1,
      x: -1.3,
      y: -0.9,
      rngSeed: this.worldRng.int(1, 0x7fffffff),
    });

    seedInitialWildlife(this.ecs, this.chunks, this.worldRng);
    seedInitialTribes(this.ecs, this.chunks, this.worldRng);
    seedRiverMarineLife(this.ecs, this.chunks, this.marineRng, 0, 0);
    this.market.recomputePrices(this.ledger);

    this.ecs.addChronicle(
      0,
      1,
      'Dos parejas pioneras (Mateo y Clara, Rodrigo e Inés) llegan al valle virgen.',
      'positive',
    );
    this.ecs.addChronicle(
      0,
      1,
      'Guía a las parejas tocando el terreno y pulsa Fundar Aldea cuando elijas tu hogar.',
      'neutral',
    );
  }

  private bootstrapEstablishedTown(): void {

    // Closed-loop double-entry initial stocks (including mined Hierro!)
    const freshLedger = new ResourceLedger();
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Madera, 68);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Piedra, 46);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Hierro, 18);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Carne, 14);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Pescado, 14);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Comida, 26);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Pieles, 8);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Monedas, 160);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Gasolina, 10);
    freshLedger.seedInitial('TOWN_TREASURY', ResourceId.Vino, 8);

    freshLedger.seedInitial('MARKET_STALL', ResourceId.Madera, 14);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Piedra, 8);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Hierro, 4);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Carne, 10);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Pescado, 10);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Comida, 18);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Pieles, 6);
    freshLedger.seedInitial('MARKET_STALL', ResourceId.Monedas, 140);

    this.ledger.deserialize(freshLedger.serialize());

    // Civic Core + Shrine + Smithy
    this.ecs.spawnBuilding({
      kind: BuildingKind.TownHall,
      x: 0.5,
      y: -0.5,
      stage: 3,
      ownerId: 0,
      insidePerimeter: true,
      variant: 0,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.Granary,
      x: -3.5,
      y: -2.5,
      stage: 3,
      ownerId: -1,
      insidePerimeter: true,
      variant: 0,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.LumberYard,
      x: -3.5,
      y: 3.5,
      stage: 3,
      ownerId: -1,
      insidePerimeter: true,
      variant: 0,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.Shrine,
      x: -1.5,
      y: -5.2,
      stage: 3,
      ownerId: -1,
      insidePerimeter: true,
      variant: 0,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.Smithy,
      x: -5.4,
      y: -4.2,
      stage: 3,
      ownerId: -1,
      insidePerimeter: true,
      variant: 0,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.MarketStall,
      x: 3.5,
      y: 1.5,
      stage: 3,
      ownerId: 3,
      insidePerimeter: true,
      variant: 0,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.MarketStall,
      x: 3.5,
      y: -2.2,
      stage: 3,
      ownerId: 4,
      insidePerimeter: true,
      variant: 1,
    });
    // Medieval plaza street braziers / lanterns
    this.ecs.spawnBuilding({
      kind: BuildingKind.TorchPost,
      x: -1.5,
      y: 2.2,
      stage: 3,
      ownerId: -1,
      insidePerimeter: true,
      variant: 0,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.TorchPost,
      x: 2.5,
      y: 2.2,
      stage: 3,
      ownerId: -1,
      insidePerimeter: true,
      variant: 1,
    });

    // Starter Houses (2 inside palisade, 1 frontier cabin, 1 active stage-1 construction)
    const h0 = this.ecs.spawnBuilding({
      kind: BuildingKind.House,
      x: -5.4,
      y: 0.6,
      stage: 3,
      ownerId: 0,
      insidePerimeter: true,
      variant: 0,
    });
    const h1 = this.ecs.spawnBuilding({
      kind: BuildingKind.House,
      x: 2.2,
      y: -5.2,
      stage: 3,
      ownerId: 3,
      insidePerimeter: true,
      variant: 1,
    });
    const h2 = this.ecs.spawnBuilding({
      kind: BuildingKind.House,
      x: -11.5,
      y: 3.5,
      stage: 3,
      ownerId: 7,
      insidePerimeter: false,
      variant: 2,
    });
    this.ecs.spawnBuilding({
      kind: BuildingKind.House,
      x: 1.5,
      y: 5.2,
      stage: 1,
      ownerId: 5,
      insidePerimeter: true,
      variant: 0,
    });

    buildPalisadeRing(this.ecs, this.chunks, this.palisadeRadius, true, 0);

    // Frontier Mines & Horse-Drawn Carriage
    seedMinesAndCarriages(this.ecs, this.chunks);

    // 16 starting citizens across roles, ages, genders, and 3 emergent religions
    const roster: readonly { role: RoleId; sexAge: SexAge; coin: number; homeId: number }[] = [
      { role: RoleId.Alcalde, sexAge: SexAge.Man, coin: 24, homeId: h0 },
      { role: RoleId.Guardia, sexAge: SexAge.Man, coin: 16, homeId: h0 },
      { role: RoleId.Guardia, sexAge: SexAge.Woman, coin: 16, homeId: h1 },
      { role: RoleId.Comerciante, sexAge: SexAge.Woman, coin: 22, homeId: h1 },
      { role: RoleId.Comerciante, sexAge: SexAge.Man, coin: 20, homeId: -1 },
      { role: RoleId.Constructor, sexAge: SexAge.Man, coin: 15, homeId: -1 },
      { role: RoleId.Constructor, sexAge: SexAge.Woman, coin: 14, homeId: -1 },
      { role: RoleId.Cazador, sexAge: SexAge.Man, coin: 15, homeId: h2 },
      { role: RoleId.Cazador, sexAge: SexAge.Woman, coin: 14, homeId: h2 },
      { role: RoleId.Pescador, sexAge: SexAge.Man, coin: 14, homeId: -1 },
      { role: RoleId.Pescador, sexAge: SexAge.Woman, coin: 14, homeId: -1 },
      { role: RoleId.Recolector, sexAge: SexAge.Man, coin: 13, homeId: -1 },
      { role: RoleId.Recolector, sexAge: SexAge.Woman, coin: 13, homeId: -1 },
      { role: RoleId.Recolector, sexAge: SexAge.Man, coin: 12, homeId: -1 },
      { role: RoleId.Aprendiz, sexAge: SexAge.Child, coin: 6, homeId: h0 },
      { role: RoleId.Aprendiz, sexAge: SexAge.Child, coin: 6, homeId: h1 },
    ];

    let maleIdx = 0;
    let femaleIdx = 0;
    let childIdx = 0;
    let totalCitizenCoins = 0;

    roster.forEach((spec, idx) => {
      const firstName =
        spec.sexAge === SexAge.Man
          ? MALE_NAMES[maleIdx++ % MALE_NAMES.length] ?? 'Mateo'
          : spec.sexAge === SexAge.Woman
            ? FEMALE_NAMES[femaleIdx++ % FEMALE_NAMES.length] ?? 'Clara'
            : CHILD_NAMES[childIdx++ % CHILD_NAMES.length] ?? 'Alba';
      const surname = SURNAMES[(idx * 3 + this.worldRng.int(0, 4)) % SURNAMES.length] ?? 'del Valle';
      const ang = (idx / roster.length) * Math.PI * 2;
      const dist = spec.homeId === h2 ? 10.5 : 2.2 + (idx % 3) * 1.4;
      const cid = this.ecs.spawnCitizen({
        name: `${firstName} ${surname}`,
        sexAge: spec.sexAge,
        role: spec.role,
        x: Math.cos(ang) * dist,
        y: Math.sin(ang) * dist,
        coin: spec.coin,
        brave: this.worldRng.int(35, 92),
        diligent: this.worldRng.int(40, 95),
        sociable: this.worldRng.int(35, 92),
        frugal: this.worldRng.int(30, 88),
        religion: (idx % 3) as ReligionId,
        rngSeed: this.worldRng.int(1, 0x7fffffff),
      });
      if (cid >= 0) {
        totalCitizenCoins += spec.coin;
        if (spec.homeId >= 0) {
          this.ecs.citizenHomeId[cid] = spec.homeId;
          this.ecs.bldOccupants[spec.homeId] = (this.ecs.bldOccupants[spec.homeId] ?? 0) + 1;
        }
      }
    });

    this.ledger.seedInitial('CITIZEN_WALLET', ResourceId.Monedas, totalCitizenCoins);

    for (let a = 0; a < this.ecs.citizenCount; a++) {
      for (let b = a + 1; b < this.ecs.citizenCount; b++) {
        this.ecs.adjustAffinity(a, b, this.worldRng.int(-5, 38));
      }
    }
    this.ecs.adjustAffinity(5, 6, 35);
    this.ecs.adjustAffinity(9, 10, 30);

    // 2 Dogs + 2 Cats
    this.ecs.spawnPet({
      name: PET_DOG_NAMES[0],
      species: PetSpecies.Dog,
      ownerId: 1,
      x: 2.2,
      y: 2.2,
      rngSeed: this.worldRng.int(1, 0x7fffffff),
    });
    this.ecs.spawnPet({
      name: PET_DOG_NAMES[1],
      species: PetSpecies.Dog,
      ownerId: 7,
      x: -9.8,
      y: 3.1,
      rngSeed: this.worldRng.int(1, 0x7fffffff),
    });
    this.ecs.spawnPet({
      name: PET_CAT_NAMES[0],
      species: PetSpecies.Cat,
      ownerId: -1,
      x: -3.1,
      y: -1.8,
      rngSeed: this.worldRng.int(1, 0x7fffffff),
    });
    this.ecs.spawnPet({
      name: PET_CAT_NAMES[1],
      species: PetSpecies.Cat,
      ownerId: 0,
      x: -4.4,
      y: 1.0,
      rngSeed: this.worldRng.int(1, 0x7fffffff),
    });

    seedInitialWildlife(this.ecs, this.chunks, this.worldRng);
    seedInitialTribes(this.ecs, this.chunks, this.worldRng);
    seedRiverMarineLife(this.ecs, this.chunks, this.marineRng, 0, 0);
    seedStarterLivestock(this.ecs, this.chunks, this.worldRng, 0, 0, 0);

    for (let i = -3; i <= 3; i++) {
      this.ecs.stepFootpath(i, 0);
      this.ecs.stepFootpath(i, 0);
      this.ecs.stepFootpath(0, i);
      this.ecs.stepFootpath(0, i);
    }

    this.market.recomputePrices(this.ledger);
    syncDiegeticStockpiles(this.ecs, this.ledger);

    this.ecs.addChronicle(0, 1, 'Fundación de Valdecuervo. El Santuario y la Herrería abren sus fuegos.', 'positive');
    this.ecs.addChronicle(0, 1, 'Se descubren vetas de hierro en las minas de la frontera.', 'neutral');
  }

  getDay(): number {
    return Math.floor((this.tick + Math.floor(TICKS_PER_DAY * 0.34)) / TICKS_PER_DAY) + 1;
  }

  getDayTime(): number {
    const shifted = this.tick + Math.floor(TICKS_PER_DAY * 0.34);
    return (((shifted % TICKS_PER_DAY) + TICKS_PER_DAY) % TICKS_PER_DAY) / TICKS_PER_DAY;
  }

  setDayTime(dayTime: number): void {
    const norm = ((dayTime % 1) + 1) % 1;
    const shift = Math.floor(TICKS_PER_DAY * 0.34);
    const curShifted = this.tick + shift;
    const dayStart = Math.floor(curShifted / TICKS_PER_DAY) * TICKS_PER_DAY;
    const targetTick = dayStart + Math.floor(norm * TICKS_PER_DAY) - shift;
    this.tick = targetTick >= this.tick ? targetTick : targetTick + TICKS_PER_DAY;
  }

  getSeason(): number {
    return computeValdecuervoDate(this.getDay(), this.getDayTime()).seasonIndex;
  }

  step(): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.tick++;

    const day = this.getDay();
    const dayTime = this.getDayTime();
    const season = this.getSeason();

    if (this.tick % 20 === 0) {
      this.chunks.ensureRegion(this.cameraFocusX, this.cameraFocusY, 2, this.tick);
    }
    this.chunks.tickEcologyRegeneration(this.tick);

    // Step projectiles, animated bucket water droplets, river marine life & FX bursts
    this.stepProjectilesAndFx();
    stepRiverMarineLife(this.ecs, this.chunks, this.tick, this.marineRng);

    const isHoliday = day % 3 === 0 || day <= this.holidayUntilDay;

    if (!this.founded) {
      stepPioneerExpedition(this.ecs, this.chunks, this.pioneerTargetX, this.pioneerTargetY, this.tick);
      stepWildlifeEcology(this.ecs, this.chunks, this.tick, 4.0, dayTime, this.worldRng);
      stepRivalTribes(this.ecs, this.chunks, this.ledger, this.tick, day, 4.0);
    } else {
      if (this.tick % 40 === 0) {
        stepLocalBrain(this.ecs, this.tick, this.weather, isHoliday);
      }
      stepCitizensSimulation(
        this.ecs,
        this.chunks,
        this.spatial,
        this.ledger,
        this.market,
        this.tick,
        day,
        dayTime,
        season,
        this.mayorPlan,
        this.taxRate,
        this.palisadeRadius,
        this.pendingAudio,
        isHoliday,
        this.powerFuelPct,
      );

      stepExpeditionsAndCarriages(this.ecs, this.chunks, this.ledger, this.tick, day, this.pendingAudio);
      stepPetsEcology(this.ecs, this.chunks, this.tick, this.pendingAudio);
      stepLivestockEcology(this.ecs, this.chunks, this.ledger, this.tick, dayTime, this.pendingAudio);
      stepWildlifeEcology(this.ecs, this.chunks, this.tick, this.palisadeRadius, dayTime, this.worldRng);
      stepRivalTribes(this.ecs, this.chunks, this.ledger, this.tick, day, this.palisadeRadius);
      stepRaiders(this.ecs, this.chunks, this.ledger, this.tick, day, this.palisadeRadius, this.pendingAudio);
      stepReligionAndSmithing(this.ecs, this.ledger, this.religionState, this.tick, day, dayTime);
      const powerStatus = stepFunctionalBuildings(
        this.ecs,
        this.ledger,
        this.tick,
        day,
        this.pendingAudio,
        this.powerFuelPct,
        this.weatherIntensity,
        isHoliday,
      );
      this.powerGridOnline = powerStatus.powerGridOnline;
      this.powerFuelPct = powerStatus.powerFuelPct;
      stepOrganicPopulationGrowth(
        this.ecs,
        this.chunks,
        this.ledger,
        this.worldRng,
        this.tick,
        day,
        this.settlementX,
        this.settlementY,
        this.pendingAudio,
      );

      // Periodic frontier bandit raids (only after settlement is established!)
      if (this.tick >= this.nextRaidTick && countActiveRaiders(this.ecs) === 0) {
        spawnRaiderParty(this.ecs, this.chunks, this.worldRng, this.palisadeRadius, this.tick, day, 3);
        this.nextRaidTick = this.tick + 2100 + this.worldRng.int(0, 700);
      }

      if (this.tick % 400 === 0) {
        rebalanceCitizenRoles(this.ecs, this.ledger, this.tick, day);
      }
      if (this.tick % 600 === 0) {
        const foodTotal =
          this.ledger.getBalance('TOWN_TREASURY', ResourceId.Comida) +
          this.ledger.getBalance('TOWN_TREASURY', ResourceId.Pescado) +
          this.ledger.getBalance('TOWN_TREASURY', ResourceId.Carne) +
          this.ledger.getBalance('MARKET_STALL', ResourceId.Comida) +
          this.ledger.getBalance('MARKET_STALL', ResourceId.Pescado) +
          this.ledger.getBalance('MARKET_STALL', ResourceId.Carne);
        this.mayorPlan = evaluateVillagePlan(
          this.ecs,
          foodTotal,
          this.ledger.getBalance('TOWN_TREASURY', ResourceId.Madera),
          this.ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra),
          this.religionState.faith,
          this.mayorPlan,
        );
        if (this.mayorPlan === TownPlanId.Cercar && this.ecs.buildingCount >= 8) {
          tryRepairOrAddPalisadeSegment(this.ecs, this.chunks, this.ledger, this.palisadeRadius, this.tick);
        }
        if (countFrontierHomesteads(this.ecs) >= 3) {
          const res = tryExpandKingdomWard(
            this.ecs,
            this.chunks,
            this.ledger,
            this.palisadeRadius,
            this.wardLevel,
            this.tick,
            day,
          );
          if (res.expanded) {
            this.palisadeRadius = res.nextRadius;
            this.wardLevel = res.nextWardLevel;
          }
        }
      }

      if (this.tick % TICKS_PER_DAY === 600) {
        collectMunicipalTaxes(this.ecs, this.ledger, this.taxRate, this.tick, day);
      }

      if (this.tick % 20 === 0) {
        let hasTradeHall = false;
        for (let b = 0; b < this.ecs.buildingCount; b++) {
          if ((this.ecs.bldActive[b] ?? 0) === 1 && (this.ecs.bldKind[b] ?? 0) === BuildingKind.TradeHall) {
            hasTradeHall = true;
            break;
          }
        }
        this.market.recomputePrices(this.ledger, hasTradeHall, this.powerGridOnline);
        syncDiegeticStockpiles(this.ecs, this.ledger);
      }
    }

    this.stepWeather();
    stepSmartFireAndLava(
      this.ecs,
      this.chunks,
      this.worldRng,
      this.tick,
      this.weather,
      this.weatherIntensity,
      this.pendingAudio,
    );
    resolveEntityCollisions(this.ecs, this.chunks, this.tick);

    // Advance live 2-citizen AI conversation turns (Turn 0 = Speaker A -> Turn 1 = Speaker B replying!)
    if (this.activeConversation) {
      const conv = this.activeConversation;
      if (this.tick >= conv.untilTick) {
        this.activeConversation = null;
      } else {
        const halfMark = conv.untilTick - 76;
        conv.activeTurn = this.tick >= halfMark ? 1 : 0;
        const focusId = conv.activeTurn === 0 ? conv.speakerAId : conv.speakerBId;
        if ((this.ecs.citizenActive[focusId] ?? 0) === 1) {
          conv.x = this.ecs.citizenX[focusId] ?? conv.x;
          conv.y = this.ecs.citizenY[focusId] ?? conv.y;
        }
      }
    }

    this.currentSpeakerSnapshot = _pickSpeaker(
      this.ecs,
      this.activeSpeakerState,
      this.tick,
      this.cameraFocusX,
      this.cameraFocusY,
      this.resolveMemoryOtherName,
      this.pendingAudio,
      this.weather,
      dayTime,
      isHoliday,
    );

    if (typeof performance !== 'undefined') {
      this.lastTickMs = performance.now() - t0;
    }
  }

  private stepWeather(): void {
    this.lightningFlash = Math.max(0, this.lightningFlash - 0.14);
    this.windAngle = (this.windAngle + 0.0005) % (Math.PI * 2);

    const targetIntensity =
      this.weather === WeatherKind.Storm
        ? 1.0
        : this.weather === WeatherKind.Rain
          ? 0.72
          : this.weather === WeatherKind.Overcast
            ? 0.35
            : this.weather === WeatherKind.Breeze
              ? 0.18
              : 0.0;
    this.weatherIntensity += (targetIntensity - this.weatherIntensity) * 0.055;

    this.weatherTimer--;
    if (this.weatherTimer <= 0) {
      const season = this.getSeason();
      const roll = this.worldRng.next();
      if (this.weather === WeatherKind.Rain || this.weather === WeatherKind.Storm) {
        // Rain never persists endlessly; clears back into overcast or sunny skies
        this.weather = roll < 0.55 ? WeatherKind.Clear : WeatherKind.Breeze;
        this.weatherTimer = 1400 + this.worldRng.int(0, 1200);
      } else if (this.weather === WeatherKind.Overcast) {
        const rainChance = season === 1 ? 0.28 : 0.55;
        if (roll < rainChance * 0.3) {
          this.weather = WeatherKind.Storm;
          this.weatherTimer = 520 + this.worldRng.int(0, 320);
          this.ecs.addChronicle(this.tick, this.getDay(), 'Se desata una tormenta sobre el valle.', 'caution');
        } else if (roll < rainChance) {
          this.weather = WeatherKind.Rain;
          this.weatherTimer = 700 + this.worldRng.int(0, 480);
          this.ecs.addChronicle(this.tick, this.getDay(), 'Comienza a caer lluvia fresca sobre las cosechas.', 'neutral');
        } else {
          this.weather = WeatherKind.Clear;
          this.weatherTimer = 1500 + this.worldRng.int(0, 900);
        }
      } else {
        if (roll < 0.52) {
          this.weather = WeatherKind.Clear;
          this.weatherTimer = 1300 + this.worldRng.int(0, 1000);
        } else if (roll < 0.80) {
          this.weather = WeatherKind.Breeze;
          this.weatherTimer = 900 + this.worldRng.int(0, 700);
        } else {
          this.weather = WeatherKind.Overcast;
          this.weatherTimer = 600 + this.worldRng.int(0, 500);
        }
      }
    }

    // Raindrops organically create gentle concentric ripples across nearby river surfaces
    if (
      (this.weather === WeatherKind.Rain || this.weather === WeatherKind.Storm) &&
      this.tick % (this.weather === WeatherKind.Storm ? 5 : 9) === 0
    ) {
      const rx = this.cameraFocusX + this.worldRng.range(-12, 12);
      const ry = this.cameraFocusY + this.worldRng.range(-12, 12);
      if (this.chunks.isWater(rx, ry, this.tick)) {
        this.ecs.spawnWaterRipple(rx, ry, this.tick, 0.52);
      }
    }

    // Occasional lightning flash + thunder rumble during storms
    if (this.weather === WeatherKind.Storm && this.tick % 110 === 0 && this.worldRng.next() < 0.42) {
      this.lightningFlash = 1.0;
      this.pendingAudio.push({ kind: 'thunder', intensity: 0.85 });
    }
  }

  private stepProjectilesAndFx(): void {
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      if ((this.ecs.projActive[i] ?? 0) === 0) continue;
      const ttl = (this.ecs.projTtl[i] ?? 1) - 1;
      const nx = (this.ecs.projX[i] ?? 0) + (this.ecs.projVx[i] ?? 0) * SIM_DT;
      const ny = (this.ecs.projY[i] ?? 0) + (this.ecs.projVy[i] ?? 0) * SIM_DT;
      const pKind = this.ecs.projKind[i] ?? 0;
      const gravScale = pKind === 2 ? 0.08 : 1.0;
      const vz = (this.ecs.projVz[i] ?? 0) - GRAVITY_MPS2 * gravScale * SIM_DT;
      const nz = (this.ecs.projZ[i] ?? 1.0) + vz * SIM_DT;
      this.ecs.projX[i] = nx;
      this.ecs.projY[i] = ny;
      this.ecs.projZ[i] = Math.max(0, nz);
      this.ecs.projVz[i] = vz;
      this.ecs.projTtl[i] = ttl;

      if (ttl <= 0 || nz <= 0.05) {
        this.ecs.projActive[i] = 0;
        if (this.chunks.isWater(nx, ny, this.tick)) {
          this.ecs.spawnWaterRipple(nx, ny, this.tick, 1.0);
        }
      }
    }

    for (let i = 0; i < MAX_FX_BURSTS; i++) {
      if ((this.ecs.fxActive[i] ?? 0) === 1 && this.tick >= (this.ecs.fxEndTick[i] ?? 0)) {
        this.ecs.fxActive[i] = 0;
      }
    }

    // Real gravity-driven falling water droplets poured from water buckets onto crops!
    for (let i = 0; i < MAX_WATER_DROPS; i++) {
      if ((this.ecs.dropActive[i] ?? 0) === 0) continue;
      const ttl = (this.ecs.dropTtl[i] ?? 1) - 1;
      const vz = (this.ecs.dropVz[i] ?? 0) - GRAVITY_MPS2 * 0.68 * SIM_DT;
      const nz = (this.ecs.dropZ[i] ?? 0.5) + vz * SIM_DT;
      this.ecs.dropX[i] = (this.ecs.dropX[i] ?? 0) + (this.ecs.dropVx[i] ?? 0) * SIM_DT;
      this.ecs.dropY[i] = (this.ecs.dropY[i] ?? 0) + (this.ecs.dropVy[i] ?? 0) * SIM_DT;
      this.ecs.dropZ[i] = Math.max(0.02, nz);
      this.ecs.dropVz[i] = vz;
      this.ecs.dropTtl[i] = ttl;
      if (ttl <= 0 || nz <= 0.04) {
        this.ecs.dropActive[i] = 0;
      }
    }
  }

  private readonly resolveMemoryOtherName = (kind: MemoryKind, otherId: number): string | undefined => {
    if (otherId < 0) return undefined;
    if (kind === MemoryKind.TribeTrade || kind === MemoryKind.TribeSkirmish || kind === MemoryKind.GiftReceived) {
      return this.ecs.tribeNames[otherId];
    }
    if (kind === MemoryKind.PetBond) {
      return this.ecs.petNames[otherId];
    }
    return this.ecs.citizenNames[otherId];
  };

  toggleChosen(citizenId: number): { ok: boolean; isChosen: boolean; reason?: string } {
    return toggleChosenCitizen(this.ecs, citizenId, this.tick, this.getDay(), this.pendingAudio);
  }

  castChosenPower(citizenId: number, power: ChosenPowerId): boolean {
    return castChosenPower(
      this.ecs,
      this.ledger,
      this.religionState,
      citizenId,
      power,
      this.tick,
      this.getDay(),
      this.pendingAudio,
      () => {
        launchGroupMineExpedition(this.ecs, this.tick, this.getDay(), this.pendingAudio);
      },
    );
  }

  setSettlementReligion(religion: ReligionId): void {
    proclaimSettlementReligion(this.ecs, this.religionState, religion, this.tick, this.getDay());
  }

  launchMineExpedition(): boolean {
    return launchGroupMineExpedition(this.ecs, this.tick, this.getDay(), this.pendingAudio);
  }

  summonSettlers(): boolean {
    if (!this.founded) return false;
    return summonSettlerCouple(
      this.ecs,
      this.chunks,
      this.ledger,
      this.worldRng,
      this.tick,
      this.getDay(),
      this.settlementX,
      this.settlementY,
      this.pendingAudio,
    );
  }

  triggerRaid(): number {
    return spawnRaiderParty(this.ecs, this.chunks, this.worldRng, this.palisadeRadius, this.tick, this.getDay(), 3);
  }

  spawnWaterSplash(worldX: number, worldY: number, strength = 1.2): void {
    if (this.chunks.isWater(worldX, worldY, this.tick)) {
      this.ecs.spawnWaterRipple(worldX, worldY, this.tick, strength);
      this.pendingAudio.push({ kind: 'splash', intensity: 0.45 });
    }
  }

  guidePioneers(worldX: number, worldY: number): boolean {
    if (this.founded) return false;
    if (this.chunks.isDeepWater(worldX, worldY, this.tick)) return false;
    this.pioneerTargetX = worldX;
    this.pioneerTargetY = worldY;
    this.chunks.ensureRegion(worldX, worldY, 2, this.tick);
    this.ecs.spawnFxBurst(FxBurstKind.Abundance, worldX, worldY, this.tick, 18);
    this.pendingAudio.push({ kind: 'voice', intensity: 0.4 });
    return true;
  }

  foundVillage(worldX?: number, worldY?: number): { ok: boolean; nextX: number; nextY: number } {
    let targetX = worldX;
    let targetY = worldY;
    if (targetX === undefined || targetY === undefined) {
      // Found right where the 2 pioneering couples are currently standing!
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (let c = 0; c < this.ecs.citizenCount; c++) {
        if ((this.ecs.citizenActive[c] ?? 0) === 1) {
          sx += this.ecs.citizenX[c] ?? 0;
          sy += this.ecs.citizenY[c] ?? 0;
          n++;
        }
      }
      targetX = n > 0 ? sx / n : this.pioneerTargetX;
      targetY = n > 0 ? sy / n : this.pioneerTargetY;
    }

    const res = foundVillageAt(
      this.ecs,
      this.chunks,
      this.seed,
      targetX,
      targetY,
      this.settlementX,
      this.settlementY,
      this.founded,
      this.tick,
      this.getDay(),
      this.pendingAudio,
    );
    if (res.ok) {
      const firstFounding = !this.founded;
      this.founded = true;
      this.settlementX = res.nextX;
      this.settlementY = res.nextY;
      this.pioneerTargetX = res.nextX;
      this.pioneerTargetY = res.nextY;
      if (firstFounding) {
        this.nextRaidTick = this.tick + 2400;
        if (this.ecs.livestockCount === 0) {
          seedStarterLivestock(this.ecs, this.chunks, this.worldRng, this.settlementX, this.settlementY, this.tick);
        }
      }
      this.chunks.ensureRegion(this.settlementX, this.settlementY, 3, this.tick);
    }
    return res;
  }

  private pushFeedback(text: string, tone: ActionFeedback['tone']): void {
    this.actionFeedback = { id: this.feedbackSeq++, text, tone };
  }

  placeBuilding(kind: BuildingKind, worldX: number, worldY: number, level = 1): { ok: boolean; buildingId: number; reason?: string } {
    const res = placePlayerBuilding(
      this.ecs,
      this.chunks,
      this.ledger,
      kind,
      worldX,
      worldY,
      level,
      this.settlementX,
      this.settlementY,
      this.palisadeRadius,
      this.tick,
      this.getDay(),
      this.pendingAudio,
    );
    if (!res.ok && res.reason) {
      this.pushFeedback(res.reason, 'error');
    } else if (res.ok) {
      if (kind === BuildingKind.PowerPlant && this.powerFuelPct < 40) {
        this.powerFuelPct = 65;
        this.powerGridOnline = true;
      }
      this.pushFeedback(
        kind === BuildingKind.House
          ? `${BUILDING_LABELS[kind]} iniciada: tus aldeanos la construirán bloque a bloque.`
          : `${BUILDING_LABELS[kind]} construida.`,
        'ok',
      );
    }
    return res;
  }

  declareHoliday(): void {
    const day = this.getDay();
    this.holidayUntilDay = day;
    this.mayorPlan = TownPlanId.Fiesta;
    for (let c = 0; c < this.ecs.citizenCount; c++) {
      if ((this.ecs.citizenActive[c] ?? 0) === 1) {
        this.ecs.needSocial[c] = Math.min(100, (this.ecs.needSocial[c] ?? 65) + 18);
        this.ecs.citizenIntentUntil[c] = 0;
      }
    }
    this.ecs.addChronicle(this.tick, day, '¡Día de Fiesta declarado! Los vecinos brindan con vino en la plaza y taberna.', 'positive');
    this.pendingAudio.push({ kind: 'feast', intensity: 0.85 });
    this.pushFeedback('¡Día de Fiesta declarado! Los aldeanos se reúnen a brindar y celebrar.', 'ok');
  }

  applyAiConversation(
    speakerAId: number,
    speakerBId: number,
    lineA: string,
    lineB: string,
    source: 'remote' | 'local',
  ): void {
    if ((this.ecs.citizenActive[speakerAId] ?? 0) === 0 || (this.ecs.citizenActive[speakerBId] ?? 0) === 0) return;
    if ((this.ecs.citizenInsideHome[speakerAId] ?? 0) === 1 || (this.ecs.citizenInsideHome[speakerBId] ?? 0) === 1) return;
    this.ecs.adjustAffinity(speakerAId, speakerBId, 4);
    this.ecs.needSocial[speakerAId] = Math.min(100, (this.ecs.needSocial[speakerAId] ?? 70) + 10);
    this.ecs.needSocial[speakerBId] = Math.min(100, (this.ecs.needSocial[speakerBId] ?? 70) + 10);
    this.activeConversation = {
      speakerAId,
      speakerAName: this.ecs.citizenNames[speakerAId] ?? 'Vecino',
      speakerBId,
      speakerBName: this.ecs.citizenNames[speakerBId] ?? 'Vecina',
      lineA,
      lineB,
      activeTurn: 0,
      source,
      x: this.ecs.citizenX[speakerAId] ?? 0,
      y: this.ecs.citizenY[speakerAId] ?? 0,
      untilTick: this.tick + 152,
    };
    this.ecs.citizenActivity[speakerAId] = CitizenActivity.Converse;
    this.ecs.citizenActivityTicks[speakerAId] = 152;
    this.ecs.citizenActivity[speakerBId] = CitizenActivity.Converse;
    this.ecs.citizenActivityTicks[speakerBId] = 152;
    this.pendingAudio.push({ kind: 'voice', intensity: 0.32 });
  }

  placeWallBatch(cells: readonly { x: number; y: number }[], level = 1): WallBatchResult {
    return placePlayerWallBatch(
      this.ecs,
      this.chunks,
      this.ledger,
      cells,
      level,
      this.settlementX,
      this.settlementY,
      this.palisadeRadius,
      this.tick,
      this.getDay(),
      this.pendingAudio,
    );
  }

  moveBuilding(buildingId: number, worldX: number, worldY: number): { ok: boolean; reason?: string } {
    return movePlayerBuilding(
      this.ecs,
      this.chunks,
      buildingId,
      worldX,
      worldY,
      this.settlementX,
      this.settlementY,
      this.palisadeRadius,
      this.tick,
      this.getDay(),
      this.pendingAudio,
    );
  }

  upgradeBuilding(buildingId: number): { ok: boolean; newLevel: number; reason?: string } {
    return upgradePlayerBuilding(this.ecs, this.ledger, buildingId, this.tick, this.getDay(), this.pendingAudio);
  }

  demolishAt(worldX: number, worldY: number, buildingId?: number): { ok: boolean; demolishedKind: string } {
    return demolishPlayerAt(
      this.ecs,
      this.chunks,
      this.ledger,
      worldX,
      worldY,
      buildingId,
      this.tick,
      this.getDay(),
      this.pendingAudio,
    );
  }

  clearNatureAt(worldX: number, worldY: number, radius = 2.2): number {
    return clearPlayerNatureAt(
      this.ecs,
      this.chunks,
      this.ledger,
      worldX,
      worldY,
      radius,
      this.tick,
      this.pendingAudio,
    );
  }

  sculptTerrain(mode: SculptMode, worldX: number, worldY: number, radius = 3.2): number {
    const edited = sculptPlayerTerrain(this.ecs, this.seed, mode, worldX, worldY, radius, this.tick, this.pendingAudio);
    if (edited > 0 && (mode === 'raise' || mode === 'flatten')) {
      // Automatically reclaim submerged river tiles when player raises or flattens them into dry land!
      let reclaimed = 0;
      const cx = Math.round(worldX);
      const cy = Math.round(worldY);
      const rCeil = Math.ceil(Math.max(1.5, Math.min(6.0, radius)));
      for (let dy = -rCeil; dy <= rCeil; dy++) {
        for (let dx = -rCeil; dx <= rCeil; dx++) {
          if (dx * dx + dy * dy > radius * radius) continue;
          const tx = cx + dx;
          const ty = cy + dy;
          if (this.chunks.isWater(tx + 0.5, ty + 0.5, this.tick) && this.ecs.getTerrainEdit(tx, ty) > 0.45) {
            reclaimed += reclaimRiverArea(tx + 0.5, ty + 0.5, 0.4);
          }
        }
      }
      if (reclaimed > 0) this.chunks.refreshRiverReclaim();
    }
    return edited;
  }

  /** Fills a circular chunk of the river with dry meadow so the player can build there. */
  reclaimRiver(worldX: number, worldY: number, radius = 2.6): number {
    const added = reclaimRiverArea(worldX, worldY, radius);
    // Also neutralize any sunken carved terrain deltas under the reclaimed patch so ground stays dry & buildable!
    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    const rCeil = Math.ceil(radius);
    for (let dy = -rCeil; dy <= rCeil; dy++) {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (this.ecs.getTerrainEdit(tx, ty) < 0) {
          this.ecs.setTerrainEdit(tx, ty, 0);
        }
      }
    }
    if (added <= 0) {
      this.pushFeedback('Ese tramo del río ya está rellenado.', 'warn');
      return 0;
    }
    this.chunks.refreshRiverReclaim();
    this.pushFeedback(
      `Tramo de río quitado (${added} celdas). Ya puedes construir sobre él.`,
      'ok',
    );
    this.pendingAudio.push({ kind: 'splash', intensity: 0.8 });
    this.pendingAudio.push({ kind: 'hammer', intensity: 0.6 });
    return added;
  }

  /** QA-only: drops a citizen at an exact spot so swim behaviour can be observed live. */
  debugTeleportCitizen(citizenId: number, worldX: number, worldY: number): boolean {
    const max = this.ecs.citizenActive.length;
    if (!Number.isFinite(citizenId) || citizenId < 0 || citizenId >= max) return false;
    if ((this.ecs.citizenActive[citizenId] ?? 0) !== 1) return false;
    this.ecs.citizenX[citizenId] = worldX;
    this.ecs.citizenY[citizenId] = worldY;
    this.ecs.citizenVx[citizenId] = 0;
    this.ecs.citizenVy[citizenId] = 0;
    this.ecs.citizenIntentUntil[citizenId] = 0;
    this.ecs.citizenInsideHome[citizenId] = 0;
    return true;
  }

  /** QA: commit a citizen to an explicit errand target (used to prove river crossings end-to-end). */
  debugOrderCitizenTo(citizenId: number, worldX: number, worldY: number): boolean {
    const max = this.ecs.citizenActive.length;
    if (!Number.isFinite(citizenId) || citizenId < 0 || citizenId >= max) return false;
    if (!Number.isFinite(worldX) || !Number.isFinite(worldY)) return false;
    if ((this.ecs.citizenActive[citizenId] ?? 0) !== 1) return false;
    this.ecs.citizenInsideHome[citizenId] = 0;
    this.ecs.citizenTargetX[citizenId] = worldX;
    this.ecs.citizenTargetY[citizenId] = worldY;
    this.ecs.citizenIntentUntil[citizenId] = this.tick + 600;
    // Keep the forced errand alive: no urgent need can hijack the decision step mid-walk.
    this.ecs.needHunger[citizenId] = 100;
    this.ecs.needFatigue[citizenId] = 100;
    this.ecs.needSafety[citizenId] = 100;
    this.ecs.needSocial[citizenId] = 100;
    this.ecs.needWarmth[citizenId] = 100;
    return true;
  }

  paintFloor(floorKind: FloorTileKind, worldX: number, worldY: number, radius = 0): number {
    const res = paintPlayerFloor(
      this.ecs,
      this.chunks,
      floorKind,
      worldX,
      worldY,
      radius,
      this.tick,
      this.pendingAudio,
    );
    if (res.painted > 0) {
      const label = FLOOR_TILE_LABELS[floorKind] ?? res.label;
      this.pushFeedback(
        floorKind === FloorTileKind.None ? 'Piso despejado.' : `${label} colocado (${res.painted} losa${res.painted > 1 ? 's' : ''}).`,
        'ok',
      );
    }
    return res.painted;
  }

  spawnPlayerLivestock(species: LivestockSpecies, worldX: number, worldY: number): boolean {
    if (!this.chunks.isWalkable(worldX, worldY, this.tick)) {
      this.pushFeedback('Coloca el animal en terreno firme o dentro de un corral.', 'error');
      return false;
    }
    const cost = species === LivestockSpecies.Cow || species === LivestockSpecies.Pig ? 8 : 4;
    if (this.ledger.getBalance('TOWN_TREASURY', ResourceId.Monedas) < cost) {
      this.pushFeedback(`Necesitas ${cost} CV en tesorería para criar ${LIVESTOCK_LABELS[species]}.`, 'error');
      return false;
    }
    this.ledger.transfer('TOWN_TREASURY', 'WORLD_SINK', ResourceId.Monedas, cost, this.tick, `Compra de ${LIVESTOCK_LABELS[species]}`);
    const ownerId = this.ecs.citizenCount > 0 ? this.ecs.livestockCount % this.ecs.citizenCount : -1;
    const id = this.ecs.spawnLivestock({
      name: pickLivestockName(species, this.ecs.livestockCount + this.tick),
      species,
      ownerId,
      x: worldX,
      y: worldY,
      rngSeed: this.worldRng.int(1, 0x7fffffff),
    });
    if (id < 0) {
      this.pushFeedback('Límite máximo de ganado alcanzado.', 'error');
      return false;
    }
    const cueKind =
      species === LivestockSpecies.Rooster
        ? 'rooster'
        : species === LivestockSpecies.Cow
          ? 'cow'
          : species === LivestockSpecies.Sheep
            ? 'sheep'
            : species === LivestockSpecies.Pig
              ? 'pig'
              : 'chicken';
    this.pendingAudio.push({ kind: cueKind, intensity: 0.6 });
    this.ecs.addChronicle(this.tick, this.getDay(), `Se incorpora un nuevo ejemplar de ${LIVESTOCK_LABELS[species]} al corral.`, 'positive');
    this.pushFeedback(`${LIVESTOCK_LABELS[species]} añadido al corral.`, 'ok');
    return true;
  }

  cycleWeather(): WeatherKind {
    this.weather = ((this.weather + 1) % 5) as WeatherKind;
    this.weatherTimer = 950;
    if (this.weather === WeatherKind.Storm) {
      this.lightningFlash = 1.0;
      this.pendingAudio.push({ kind: 'thunder', intensity: 0.85 });
    }
    return this.weather;
  }

  setMayorPlan(plan: TownPlanId): void {
    this.mayorPlan = plan;
    this.ecs.addChronicle(this.tick, this.getDay(), 'El concejo promulga un nuevo rumbo para la villa.', 'neutral');
  }

  setTaxRate(rate: number): void {
    const clamped = Math.max(0, Math.min(25, Math.round(rate)));
    if (clamped === this.taxRate) return;
    const raised = clamped > this.taxRate;
    this.taxRate = clamped;
    for (let c = 0; c < this.ecs.citizenCount; c++) {
      if ((this.ecs.citizenActive[c] ?? 0) === 1) {
        this.ecs.memories.addCitizenMemory(c, this.tick, MemoryKind.TaxHike, -1, raised ? -3 : 3, clamped);
      }
    }
    this.ecs.addChronicle(
      this.tick,
      this.getDay(),
      `Tributo del recinto ajustado al ${clamped}%.`,
      raised ? 'caution' : 'positive',
    );
  }

  requestWardExpansion(): boolean {
    const res = tryExpandKingdomWard(
      this.ecs,
      this.chunks,
      this.ledger,
      this.palisadeRadius,
      this.wardLevel,
      this.tick,
      this.getDay(),
      true,
    );
    if (res.expanded) {
      this.palisadeRadius = res.nextRadius;
      this.wardLevel = res.nextWardLevel;
      return true;
    }
    return false;
  }

  sendGiftToTribe(tribeId: number): boolean {
    if (tribeId < 0 || tribeId >= this.ecs.tribeCount) return false;
    if (this.ledger.getBalance('TOWN_TREASURY', ResourceId.Comida) < 6) return false;
    this.ledger.transfer('TOWN_TREASURY', 'TRIBE_TRADE', ResourceId.Comida, 6, this.tick, 'Ofrenda diplomática');
    adjustTribeDiplomacy(
      this.ecs,
      tribeId,
      18,
      this.tick,
      this.getDay(),
      MemoryKind.GiftReceived,
      -1,
      6,
    );
    this.ecs.addChronicle(
      this.tick,
      this.getDay(),
      `Se enviaron víveres como gesto de paz a ${this.ecs.tribeNames[tribeId] ?? 'la tribu vecina'}.`,
      'positive',
    );
    return true;
  }

  applyLlmDirectives(directives: LlmVillageDirectives): void {
    if (directives.plan !== TownPlanId.Ninguno) {
      this.mayorPlan = directives.plan;
    }
    for (const item of directives.aldeanos) {
      const idx = item.id;
      if (idx < 0 || idx >= this.ecs.citizenCount || (this.ecs.citizenActive[idx] ?? 0) === 0) continue;
      this.ecs.citizenLlmIntention[idx] = item.intencion;
      this.ecs.citizenLlmUntil[idx] = this.tick + 180;
      if (item.dice.length > 0) {
        this.ecs.citizenLlmSpeech[idx] = item.dice;
      }
    }
  }

  recordPlayerChat(targetKind: 'citizen' | 'tribeMember', targetId: number): void {
    if (targetKind === 'citizen' && targetId >= 0 && targetId < this.ecs.citizenCount) {
      this.ecs.needSocial[targetId] = Math.min(100, (this.ecs.needSocial[targetId] ?? 70) + 12);
    } else if (targetKind === 'tribeMember' && targetId >= 0 && targetId < this.ecs.tribeMemberCount) {
      const tribeId = this.ecs.tribeMemberTribeId[targetId] ?? 0;
      adjustTribeDiplomacy(this.ecs, tribeId, 4, this.tick, this.getDay(), MemoryKind.TribeTrade, -1, 1);
    }
  }

  computeDeterminismChecksum(): string {
    return hashTypedArrays([
      Uint32Array.of(
        this.seed,
        this.tick,
        this.mayorPlan,
        this.taxRate,
        this.wardLevel,
        this.religionState.dominantReligion,
        this.nextRaidTick,
        this.worldRng.getState(),
      ),
      Float32Array.of(this.palisadeRadius, this.religionState.faith),
      ...this.ecs.getHashViews(),
    ]);
  }

  buildSnapshot(): WorldSnapshot {
    const citizens: CitizenSnapshot[] = [];
    let homelessCount = 0;
    let sickCount = 0;
    let prisonerCount = 0;
    for (let c = 0; c < this.ecs.citizenCount; c++) {
      if ((this.ecs.citizenActive[c] ?? 0) === 0) continue;
      const homeId = this.ecs.citizenHomeId[c] ?? -1;
      if (homeId < 0 && (this.ecs.citizenSexAge[c] ?? 0) !== SexAge.Child) homelessCount++;
      const illness = (this.ecs.citizenIllness[c] ?? IllnessId.None) as IllnessId;
      if (illness !== IllnessId.None) sickCount++;
      const imprisoned = (this.ecs.citizenImprisonedTicks[c] ?? 0) > 0;
      if (imprisoned) prisonerCount++;
      const ageYears = this.ecs.citizenAgeYears[c] ?? 24;
      const skinGene = this.ecs.citizenSkinGene[c] ?? (c * 2654435761) >>> 0;
      const bodyBuild = ((skinGene >>> 8) % 5) as BodyBuild;
      citizens.push({
        id: c,
        name: this.ecs.citizenNames[c] ?? 'Vecino',
        sexAge: (this.ecs.citizenSexAge[c] ?? 0) as SexAge,
        ageYears,
        lifeStage: ageYearsToLifeStage(ageYears),
        illness,
        imprisoned,
        skinGene,
        bodyBuild,
        role: (this.ecs.citizenRole[c] ?? 0) as RoleId,
        x: this.ecs.citizenX[c] ?? 0,
        y: this.ecs.citizenY[c] ?? 0,
        targetX: this.ecs.citizenTargetX[c] ?? 0,
        targetY: this.ecs.citizenTargetY[c] ?? 0,
        facing: this.ecs.citizenFacing[c] ?? 1,
        animPhase: this.ecs.citizenAnimPhase[c] ?? 0,
        actionSwing: this.ecs.citizenActionSwing[c] ?? 0,
        emotion: (this.ecs.citizenEmotion[c] ?? 1) as CitizenSnapshot['emotion'],
        intention: (this.ecs.citizenIntention[c] ?? 9) as CitizenSnapshot['intention'],
        homeId,
        insideHome: (this.ecs.citizenInsideHome[c] ?? 0) === 1,
        spouseId: this.ecs.citizenSpouseId[c] ?? -1,
        coin: this.ecs.citizenCoin[c] ?? 0,
        carryType: this.ecs.citizenCarryType[c] ?? 0,
        carryQty: this.ecs.citizenCarryQty[c] ?? 0,
        heldItem: (this.ecs.citizenHeldItem[c] ?? 0) as CitizenSnapshot['heldItem'],
        weapon: (this.ecs.citizenWeapon[c] ?? 0) as CitizenSnapshot['weapon'],
        hasTorch: (this.ecs.citizenHasTorch[c] ?? 0) === 1,
        religion: (this.ecs.citizenReligion[c] ?? 0) as ReligionId,
        isChosen: (this.ecs.citizenChosen[c] ?? 0) === 1,
        expeditionId: this.ecs.citizenExpeditionId[c] ?? -1,
        health: Math.round(this.ecs.citizenHealth[c] ?? 100),
        needs: [
          Math.round(this.ecs.needHunger[c] ?? 0),
          Math.round(this.ecs.needFatigue[c] ?? 0),
          Math.round(this.ecs.needShelter[c] ?? 0),
          Math.round(this.ecs.needWarmth[c] ?? 0),
          Math.round(this.ecs.needSafety[c] ?? 0),
          Math.round(this.ecs.needSocial[c] ?? 0),
        ],
        traits: [
          this.ecs.traitBrave[c] ?? 50,
          this.ecs.traitDiligent[c] ?? 50,
          this.ecs.traitSociable[c] ?? 50,
          this.ecs.traitFrugal[c] ?? 50,
        ],
        theaterId: this.ecs.citizenTheaterId[c] ?? -1,
        activity: (this.ecs.citizenActivity[c] ?? CitizenActivity.None) as CitizenActivity,
        activityPhase: this.ecs.citizenActivityTicks[c] ?? 0,
        waterLevel: this.ecs.citizenWaterLevel[c] ?? 0,
        swimming: (this.ecs.citizenSwimming[c] ?? 0) === 1,
        benchId: this.ecs.citizenBenchId[c] ?? -1,
        recentMemories: this.ecs.memories.getCitizenMemories(c, 5, this.resolveMemoryOtherName),
        goal: this.ecs.mindGoal[c] ?? 0,
        morale: this.ecs.mindMorale[c] ?? 0,
      });
    }

    const pets: PetSnapshot[] = [];
    for (let p = 0; p < this.ecs.petCount; p++) {
      if ((this.ecs.petActive[p] ?? 0) === 0) continue;
      pets.push({
        id: p,
        name: this.ecs.petNames[p] ?? 'Animal',
        species: (this.ecs.petSpecies[p] ?? 0) as PetSpecies,
        ownerId: this.ecs.petOwnerId[p] ?? -1,
        x: this.ecs.petX[p] ?? 0,
        y: this.ecs.petY[p] ?? 0,
        facing: this.ecs.petFacing[p] ?? 1,
        animPhase: this.ecs.petAnimPhase[p] ?? 0,
        alertTicks: this.ecs.petAlertTicks[p] ?? 0,
        mood: Math.round(this.ecs.petMood[p] ?? 80),
      });
    }

    const wildlife: WildlifeSnapshot[] = [];
    for (let w = 0; w < this.ecs.wildlifeCount; w++) {
      if ((this.ecs.wildActive[w] ?? 0) === 0) continue;
      wildlife.push({
        id: w,
        species: (this.ecs.wildSpecies[w] ?? 0) as WildlifeSnapshot['species'],
        x: this.ecs.wildX[w] ?? 0,
        y: this.ecs.wildY[w] ?? 0,
        facing: this.ecs.wildFacing[w] ?? 1,
        animPhase: this.ecs.wildAnimPhase[w] ?? 0,
        health: Math.round(this.ecs.wildHealth[w] ?? 50),
        state: this.ecs.wildState[w] ?? 0,
        drinking: (this.ecs.wildDrinking[w] ?? 0) === 1,
      });
    }

    const raiders: RaiderSnapshot[] = [];
    for (let r = 0; r < this.ecs.raiderCount; r++) {
      if ((this.ecs.raiderActive[r] ?? 0) === 0) continue;
      if ((this.ecs.raiderState[r] ?? 0) === 4) prisonerCount++;
      const rx = this.ecs.raiderX[r] ?? 0;
      const ry = this.ecs.raiderY[r] ?? 0;
      const rState = this.ecs.raiderState[r] ?? 0;
      const rSwim = rState !== 4 && this.chunks.isWater(rx, ry, this.tick);
      raiders.push({
        id: r,
        name: this.ecs.raiderNames[r] ?? 'Saqueador',
        x: rx,
        y: ry,
        facing: this.ecs.raiderFacing[r] ?? 1,
        animPhase: this.ecs.raiderAnimPhase[r] ?? 0,
        actionSwing: this.ecs.raiderActionSwing[r] ?? 0,
        health: Math.round(this.ecs.raiderHealth[r] ?? 80),
        weapon: (this.ecs.raiderWeapon[r] ?? 1) as RaiderSnapshot['weapon'],
        hasTorch: !rSwim && (this.ecs.raiderHasTorch[r] ?? 0) === 1,
        lootType: this.ecs.raiderLootType[r] ?? 0,
        lootQty: this.ecs.raiderLootQty[r] ?? 0,
        state: rState,
        swimming: rSwim,
      });
    }

    const carriages: CarriageSnapshot[] = [];
    let expeditionActive = false;
    for (let i = 0; i < this.ecs.carriageCount; i++) {
      if ((this.ecs.cartActive[i] ?? 0) === 0) continue;
      const st = this.ecs.cartState[i] ?? 0;
      if (st > 0) expeditionActive = true;
      let escortCount = 0;
      for (let c = 0; c < this.ecs.citizenCount; c++) {
        if ((this.ecs.citizenActive[c] ?? 0) === 1 && (this.ecs.citizenExpeditionId[c] ?? -1) === i) escortCount++;
      }
      carriages.push({
        id: i,
        x: this.ecs.cartX[i] ?? 0,
        y: this.ecs.cartY[i] ?? 0,
        facing: this.ecs.cartFacing[i] ?? 1,
        wheelPhase: this.ecs.cartWheelPhase[i] ?? 0,
        horsePhase: this.ecs.cartHorsePhase[i] ?? 0,
        cargoType: this.ecs.cartCargoType[i] ?? 0,
        cargoQty: this.ecs.cartCargoQty[i] ?? 0,
        state: st,
        driverId: this.ecs.cartDriverId[i] ?? -1,
        escortCount,
      });
    }

    const waterRipples: WaterRippleSnapshot[] = [];
    for (let i = 0; i < MAX_WATER_RIPPLES; i++) {
      const str = this.ecs.rippleStrength[i] ?? 0;
      const rTick = this.ecs.rippleTick[i] ?? 0;
      if (str > 0 && this.tick - rTick < 75) {
        waterRipples.push({
          x: this.ecs.rippleX[i] ?? 0,
          y: this.ecs.rippleY[i] ?? 0,
          tick: rTick,
          strength: str,
        });
      }
    }

    const projectiles: ProjectileSnapshot[] = [];
    for (let i = 0; i < MAX_PROJECTILES; i++) {
      if ((this.ecs.projActive[i] ?? 0) === 0) continue;
      projectiles.push({
        x: this.ecs.projX[i] ?? 0,
        y: this.ecs.projY[i] ?? 0,
        z: this.ecs.projZ[i] ?? 0.9,
        vx: this.ecs.projVx[i] ?? 0,
        vy: this.ecs.projVy[i] ?? 0,
        vz: this.ecs.projVz[i] ?? 0,
        kind: this.ecs.projKind[i] ?? 0,
      });
    }

    const fxBursts: FxBurstSnapshot[] = [];
    for (let i = 0; i < MAX_FX_BURSTS; i++) {
      if ((this.ecs.fxActive[i] ?? 0) === 0) continue;
      fxBursts.push({
        kind: (this.ecs.fxKind[i] ?? 0) as FxBurstSnapshot['kind'],
        x: this.ecs.fxX[i] ?? 0,
        y: this.ecs.fxY[i] ?? 0,
        startTick: this.ecs.fxStartTick[i] ?? 0,
        endTick: this.ecs.fxEndTick[i] ?? 0,
      });
    }

    const tribeMembers: TribeMemberSnapshot[] = [];
    const tribeMemberCounts = new Uint16Array(Math.max(1, this.ecs.tribeCount));
    for (let m = 0; m < this.ecs.tribeMemberCount; m++) {
      if ((this.ecs.tribeMemberActive[m] ?? 0) === 0) continue;
      const tid = this.ecs.tribeMemberTribeId[m] ?? 0;
      tribeMemberCounts[tid] = (tribeMemberCounts[tid] ?? 0) + 1;
      tribeMembers.push({
        id: m,
        tribeId: tid,
        tribeName: this.ecs.tribeNames[tid] ?? 'Tribu vecina',
        name: this.ecs.tribeMemberNames[m] ?? 'Explorador',
        role: this.ecs.tribeMemberRole[m] ?? 0,
        x: this.ecs.tribeMemberX[m] ?? 0,
        y: this.ecs.tribeMemberY[m] ?? 0,
        facing: this.ecs.tribeMemberFacing[m] ?? 1,
        animPhase: this.ecs.tribeMemberAnimPhase[m] ?? 0,
        health: Math.round(this.ecs.tribeMemberHealth[m] ?? 90),
        stance: (this.ecs.tribeStance[tid] ?? DiplomacyId.Neutral) as DiplomacyId,
        stanceScore: Math.round(this.ecs.tribeStanceScore[tid] ?? 0),
        recentMemories: this.ecs.memories.getTribeMemories(tid, 4, this.resolveMemoryOtherName),
      });
    }

    const tribes: TribeSummary[] = [];
    for (let t = 0; t < this.ecs.tribeCount; t++) {
      tribes.push({
        id: t,
        name: this.ecs.tribeNames[t] ?? 'Tribu',
        campX: this.ecs.tribeCampX[t] ?? -32,
        campY: this.ecs.tribeCampY[t] ?? -22,
        stance: (this.ecs.tribeStance[t] ?? DiplomacyId.Neutral) as DiplomacyId,
        stanceScore: Math.round(this.ecs.tribeStanceScore[t] ?? 0),
        memberCount: tribeMemberCounts[t] ?? 0,
      });
    }

    const buildings: BuildingSnapshot[] = [];
    for (let b = 0; b < this.ecs.buildingCount; b++) {
      if ((this.ecs.bldActive[b] ?? 0) === 0) continue;
      buildings.push({
        id: b,
        kind: (this.ecs.bldKind[b] ?? 0) as BuildingKind,
        x: this.ecs.bldX[b] ?? 0,
        y: this.ecs.bldY[b] ?? 0,
        stage: this.ecs.bldStage[b] ?? 0,
        level: Math.max(1, this.ecs.bldLevel[b] ?? 1),
        progress: Math.round(this.ecs.bldProgress[b] ?? 0),
        ownerId: this.ecs.bldOwnerId[b] ?? -1,
        insidePerimeter: (this.ecs.bldInside[b] ?? 0) === 1,
        variant: this.ecs.bldVariant[b] ?? 0,
        occupants: this.ecs.bldOccupants[b] ?? 0,
        stockQty: this.ecs.bldStockQty[b] ?? 0,
      });
    }

    const theaters: TheaterSnapshot[] = [];
    for (let t = 0; t < 16; t++) {
      if ((this.ecs.theaterActive[t] ?? 0) === 0) continue;
      theaters.push({
        id: t,
        kind: (this.ecs.theaterKind[t] ?? 0) as TheaterSnapshot['kind'],
        x: this.ecs.theaterX[t] ?? 0,
        y: this.ecs.theaterY[t] ?? 0,
        actorA: this.ecs.theaterActorA[t] ?? -1,
        actorB: this.ecs.theaterActorB[t] ?? -1,
        startTick: this.ecs.theaterStartTick[t] ?? 0,
        endTick: this.ecs.theaterEndTick[t] ?? 0,
      });
    }

    const footpaths: FootpathCell[] = Array.from(this.ecs.footpathMap.values());
    const terrainEdits: TerrainEditCell[] = [];
    for (const [k, delta] of this.ecs.terrainEditMap.entries()) {
      const parts = k.split(',');
      terrainEdits.push({ tx: Number(parts[0] ?? 0), ty: Number(parts[1] ?? 0), delta });
    }
    const audioEvents = this.pendingAudio.splice(0, this.pendingAudio.length);
    const riverReclaim = serializeRiverReclaim();

    const windSpeed =
      this.weather === WeatherKind.Storm
        ? 2.2
        : this.weather === WeatherKind.Rain
          ? 1.55
          : this.weather === WeatherKind.Overcast
            ? 1.15
            : this.weather === WeatherKind.Breeze
              ? 0.95
              : 0.45;

    const marine: MarineCreatureSnapshot[] = [];
    for (let i = 0; i < this.ecs.marineCount; i++) {
      if ((this.ecs.marineActive[i] ?? 0) === 0) continue;
      marine.push({
        id: i,
        species: (this.ecs.marineSpecies[i] ?? 0) as MarineSpecies,
        x: this.ecs.marineX[i] ?? 0,
        y: this.ecs.marineY[i] ?? 0,
        facing: this.ecs.marineFacing[i] ?? 1,
        phase: this.ecs.marinePhase[i] ?? 0,
        jump: this.ecs.marineJump[i] ?? 0,
      });
    }

    const waterDrops: WaterDropSnapshot[] = [];
    for (let i = 0; i < MAX_WATER_DROPS; i++) {
      if ((this.ecs.dropActive[i] ?? 0) === 0) continue;
      waterDrops.push({
        x: this.ecs.dropX[i] ?? 0,
        y: this.ecs.dropY[i] ?? 0,
        z: this.ecs.dropZ[i] ?? 0.3,
      });
    }

    const livestock: LivestockSnapshot[] = [];
    for (let i = 0; i < this.ecs.livestockCount; i++) {
      if ((this.ecs.liveActive[i] ?? 0) === 0) continue;
      livestock.push({
        id: i,
        name: this.ecs.liveNames[i] ?? 'Ganado',
        species: (this.ecs.liveSpecies[i] ?? 0) as LivestockSpecies,
        ownerId: this.ecs.liveOwnerId[i] ?? -1,
        x: this.ecs.liveX[i] ?? 0,
        y: this.ecs.liveY[i] ?? 0,
        facing: this.ecs.liveFacing[i] ?? 1,
        animPhase: this.ecs.liveAnimPhase[i] ?? 0,
        readyPct: Math.min(100, Math.round(((this.ecs.liveProdTicks[i] ?? 0) / 600) * 100)),
      });
    }

    const fires: FireSnapshot[] = [];
    for (let i = 0; i < MAX_FIRES; i++) {
      if ((this.ecs.fireActive[i] ?? 0) === 0) continue;
      fires.push({
        x: this.ecs.fireX[i] ?? 0,
        y: this.ecs.fireY[i] ?? 0,
        intensity: this.ecs.fireIntensity[i] ?? 0.6,
      });
    }

    const floorEdits: FloorEditCell[] = [];
    for (const [k, kind] of this.ecs.floorEditMap.entries()) {
      const comma = k.indexOf(',');
      floorEdits.push({
        tx: Number(k.slice(0, comma)),
        ty: Number(k.slice(comma + 1)),
        kind,
      });
    }

    const dayNow = this.getDay();
    const dayTimeNow = this.getDayTime();
    const calendar = computeValdecuervoDate(dayNow, dayTimeNow);
    const isHoliday = dayNow % 3 === 0 || dayNow <= this.holidayUntilDay;
    const holidayNames = ['Feria del Vino', 'Día del Alba', 'Fiesta de la Cosecha', 'Verbena del Río'];
    const holidayName = isHoliday ? (holidayNames[dayNow % holidayNames.length] ?? 'Día de Fiesta') : '';

    return {
      seed: this.seed,
      tick: this.tick,
      day: dayNow,
      dayTime: dayTimeNow,
      season: calendar.seasonIndex,
      calendar,
      speed: this.speed,
      settlementName: this.settlementName,
      founded: this.founded,
      pioneerTargetX: this.pioneerTargetX,
      pioneerTargetY: this.pioneerTargetY,
      settlementX: this.settlementX,
      settlementY: this.settlementY,
      weather: this.weather,
      weatherIntensity: this.weatherIntensity,
      windSpeed,
      windAngle: this.windAngle,
      lightningFlash: this.lightningFlash,
      mayorPlan: this.mayorPlan,
      taxRate: this.taxRate,
      palisadeRadius: this.palisadeRadius,
      wardLevel: this.wardLevel,
      canExpandWard:
        this.ledger.getBalance('TOWN_TREASURY', ResourceId.Madera) >= 24 &&
        this.ledger.getBalance('TOWN_TREASURY', ResourceId.Piedra) >= 10,
      frontierHomesteads: countFrontierHomesteads(this.ecs),
      population: citizens.length,
      homelessCount,
      faith: Math.round(this.religionState.faith),
      dominantReligion: this.religionState.dominantReligion,
      religionCounts: getReligionCounts(this.ecs),
      chosenIds: getChosenCitizenIds(this.ecs),
      activeRaidCount: raiders.length,
      expeditionActive,
      treasury: this.ledger.getAccountSnapshot('TOWN_TREASURY'),
      marketStock: this.ledger.getAccountSnapshot('MARKET_STALL'),
      marketPrices: this.market.getPricesSnapshot(),
      totalStock: this.ledger.getSettlementTotals(),
      activeSpeaker: this.currentSpeakerSnapshot,
      activeConversation: this.activeConversation ? { ...this.activeConversation } : null,
      actionFeedback: this.actionFeedback,
      powerGridOnline: this.powerGridOnline,
      powerFuelPct: Math.round(this.powerFuelPct),
      currencyValue: this.market.currencyValue,
      currencySymbol: 'CV',
      isHoliday,
      holidayName,
      citizens,
      pets,
      livestock,
      wildlife,
      marine,
      waterDrops,
      fires,
      raiders,
      carriages,
      waterRipples,
      projectiles,
      fxBursts,
      tribeMembers,
      tribes,
      buildings,
      theaters,
      footpaths,
      terrainEdits,
      riverReclaim,
      floorEdits,
      prisonerCount,
      sickCount,
      clearedProps: this.chunks.getVisualPropOverrides(),
      chronicle: this.ecs.chronicle.slice(-24).reverse(),
      recentLedger: this.ledger.getHistory().slice(-20).reverse(),
      audioEvents,
      lastTickMs: this.lastTickMs,
      cachedChunks: this.chunks.getCachedCount(),
    };
  }

  serialize(): SerializedSimState {
    return {
      seed: this.seed,
      tick: this.tick,
      speed: this.speed,
      settlementName: this.settlementName,
      mayorPlan: this.mayorPlan,
      taxRate: this.taxRate,
      palisadeRadius: this.palisadeRadius,
      wardLevel: this.wardLevel,
      faith: this.religionState.faith,
      dominantReligion: this.religionState.dominantReligion,
      nextRaidTick: this.nextRaidTick,
      settlementX: this.settlementX,
      settlementY: this.settlementY,
      founded: this.founded,
      pioneerTargetX: this.pioneerTargetX,
      pioneerTargetY: this.pioneerTargetY,
      pioneerSchemaVersion: 4,
      weather: this.weather,
      weatherTimer: this.weatherTimer,
      weatherIntensity: this.weatherIntensity,
      windAngle: this.windAngle,
      terrainEditsJson: JSON.stringify(Array.from(this.ecs.terrainEditMap.entries())),
      riverReclaimJson: JSON.stringify(serializeRiverReclaim()),
      worldRngState: this.worldRng.getState(),
      ledgerJson: JSON.stringify(this.ledger.serialize()),
      citizensJson: JSON.stringify(this.ecs.serializeCitizens()),
      petsJson: JSON.stringify(this.ecs.serializePets()),
      wildlifeJson: JSON.stringify(this.ecs.serializeWildlife()),
      raidersJson: JSON.stringify(this.ecs.serializeRaiders()),
      carriagesJson: JSON.stringify(this.ecs.serializeCarriages()),
      tribesJson: JSON.stringify(this.ecs.serializeTribes()),
      buildingsJson: JSON.stringify(this.ecs.serializeBuildings()),
      theatersJson: JSON.stringify(this.ecs.serializeTheaters()),
      footpathsJson: JSON.stringify(Array.from(this.ecs.footpathMap.values())),
      chronicleJson: JSON.stringify(this.ecs.chronicle),
      speakerJson: JSON.stringify(this.activeSpeakerState),
      chunkOverridesJson: JSON.stringify(this.chunks.serializeOverrides()),
      powerFuel: this.powerFuelPct,
      currencyValue: this.market.currencyValue,
      tradeVolumeWindow: this.market.tradeVolumeWindow,
      holidayUntilDay: this.holidayUntilDay,
      livestockJson: JSON.stringify(this.ecs.serializeLivestock()),
      firesJson: JSON.stringify(this.ecs.serializeFires()),
      floorEditsJson: JSON.stringify(Array.from(this.ecs.floorEditMap.entries())),
    };
  }

  deserialize(state: SerializedSimState): void {
    this.seed = state.seed >>> 0;
    this.tick = state.tick >>> 0;
    this.speed = state.speed;
    this.settlementName = state.settlementName || 'Valdecuervo';
    this.mayorPlan = state.mayorPlan;
    this.taxRate = state.taxRate;
    this.palisadeRadius = state.palisadeRadius;
    this.wardLevel = state.wardLevel;
    this.religionState = {
      faith: typeof state.faith === 'number' ? state.faith : 40,
      dominantReligion: state.dominantReligion ?? ReligionId.CultoDelAlba,
    };
    this.nextRaidTick = typeof state.nextRaidTick === 'number' ? state.nextRaidTick : this.tick + 1650;
    this.settlementX = typeof state.settlementX === 'number' ? state.settlementX : 0;
    this.settlementY = typeof state.settlementY === 'number' ? state.settlementY : 0;
    this.founded = typeof state.founded === 'boolean' ? state.founded : true;
    this.pioneerTargetX = typeof state.pioneerTargetX === 'number' ? state.pioneerTargetX : this.settlementX;
    this.pioneerTargetY = typeof state.pioneerTargetY === 'number' ? state.pioneerTargetY : this.settlementY;
    this.weather = state.weather ?? WeatherKind.Clear;
    this.weatherTimer = typeof state.weatherTimer === 'number' ? state.weatherTimer : 1100;
    this.weatherIntensity = typeof state.weatherIntensity === 'number' ? state.weatherIntensity : 0;
    this.windAngle = typeof state.windAngle === 'number' ? state.windAngle : 0.65;
    this.lightningFlash = 0;
    this.worldRng = new SeededRng(this.seed);
    this.worldRng.setState(state.worldRngState);

    this.chunks = new ChunkManager(this.seed);
    if (state.chunkOverridesJson) {
      this.chunks.deserializeOverrides(
        JSON.parse(state.chunkOverridesJson) as Array<[string, { charges: number; regenTick: number }]>,
      );
    }
    this.chunks.ensureRegion(0, 0, 3, this.tick);

    this.ledger.deserialize(JSON.parse(state.ledgerJson) as SerializedLedger);
    this.ecs.deserializeCitizens(JSON.parse(state.citizensJson) as SerializedCitizens);
    this.ecs.deserializePets(JSON.parse(state.petsJson) as SerializedPets);
    this.ecs.deserializeWildlife(JSON.parse(state.wildlifeJson) as SerializedWildlife);
    if (state.raidersJson) {
      this.ecs.deserializeRaiders(JSON.parse(state.raidersJson) as SerializedRaiders);
    }
    if (state.carriagesJson) {
      this.ecs.deserializeCarriages(JSON.parse(state.carriagesJson) as SerializedCarriages);
    }
    this.ecs.deserializeTribes(JSON.parse(state.tribesJson) as SerializedTribes);
    this.ecs.deserializeBuildings(JSON.parse(state.buildingsJson) as SerializedBuildings);
    this.ecs.deserializeTheaters(JSON.parse(state.theatersJson) as SerializedTheaters);

    this.ecs.footpathMap.clear();
    const fps = JSON.parse(state.footpathsJson) as FootpathCell[];
    for (const cell of fps) {
      this.ecs.footpathMap.set(`${cell.tx},${cell.ty}`, cell);
    }

    this.ecs.terrainEditMap.clear();
    if (state.terrainEditsJson) {
      const edits = JSON.parse(state.terrainEditsJson) as Array<[string, number]>;
      for (const [k, v] of edits) {
        this.ecs.terrainEditMap.set(k, v);
      }
    }

    restoreRiverReclaim(
      state.riverReclaimJson
        ? (JSON.parse(state.riverReclaimJson) as Array<{ x: number; y: number }>)
        : [],
    );
    this.chunks.refreshRiverReclaim();

    if (state.livestockJson) {
      this.ecs.deserializeLivestock(JSON.parse(state.livestockJson) as SerializedLivestock);
    }
    if (state.firesJson) {
      this.ecs.deserializeFires(JSON.parse(state.firesJson) as SerializedFires);
    }
    this.ecs.floorEditMap.clear();
    if (state.floorEditsJson) {
      const fEdits = JSON.parse(state.floorEditsJson) as Array<[string, FloorTileKind]>;
      for (const [k, kind] of fEdits) {
        this.ecs.floorEditMap.set(k, kind);
        const comma = k.indexOf(',');
        this.chunks.setFloorOverride(Number(k.slice(0, comma)), Number(k.slice(comma + 1)), kind);
      }
    }

    this.ecs.chronicle.length = 0;
    const ch = JSON.parse(state.chronicleJson) as typeof this.ecs.chronicle;
    for (const entry of ch) this.ecs.chronicle.push(entry);

    this.activeSpeakerState = JSON.parse(state.speakerJson) as ActiveSpeakerState;
    this.powerFuelPct = typeof state.powerFuel === 'number' ? state.powerFuel : 65;
    this.holidayUntilDay = typeof state.holidayUntilDay === 'number' ? state.holidayUntilDay : 0;
    this.marineRng = new SeededRng((this.seed ^ 0x4f1bbcdc) >>> 0);
    seedRiverMarineLife(this.ecs, this.chunks, this.marineRng, this.settlementX, this.settlementY);
    this.market.recomputePrices(this.ledger);
    this.market.currencyValue = typeof state.currencyValue === 'number' ? state.currencyValue : 1.0;
    this.market.tradeVolumeWindow = typeof state.tradeVolumeWindow === 'number' ? state.tradeVolumeWindow : 0;
    syncDiegeticStockpiles(this.ecs, this.ledger);
  }
}

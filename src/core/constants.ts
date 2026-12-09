export const SIM_HZ = 20;
export const SIM_DT = 1 / SIM_HZ;
export const SNAPSHOT_INTERVAL_TICKS = 2; // 10 Hz snapshots to renderer

export const TICKS_PER_DAY = 4800; // 240 seconds (4 full minutes) at 1x speed for rich sunrise/sunset & living routines
export const DAYS_PER_SEASON = 6;

export const CHUNK_SIZE = 16;
export const CHUNK_TILE_COUNT = CHUNK_SIZE * CHUNK_SIZE;
export const MAX_CACHED_CHUNKS = 49;

export const MAX_CITIZENS = 128;
export const MAX_PETS = 32;
export const MAX_LIVESTOCK = 36;
export const MAX_WILDLIFE = 96;
export const MAX_FIRES = 24;
export const MAX_FLOOR_EDITS = 2048;
export const MAX_TRIBES = 4;
export const MAX_TRIBE_MEMBERS = 48;
export const MAX_RAIDERS = 24;
export const MAX_CARRIAGES = 6;
export const MAX_BUILDINGS = 640;
export const MAX_TERRAIN_EDITS = 2048;
export const GRAVITY_MPS2 = 9.81;
export const MEMORY_SLOTS = 32;
export const MAX_THEATER_EVENTS = 16;
export const MAX_CHRONICLE_ENTRIES = 64;
export const MAX_LEDGER_HISTORY = 64;
export const MAX_FOOTPATH_CELLS = 512;
export const MAX_WATER_RIPPLES = 16;
export const MAX_MARINE = 28;
export const MAX_WATER_DROPS = 40;
export const MAX_PROJECTILES = 24;
export const MAX_FX_BURSTS = 16;
export const MAX_CHOSEN = 2;

export const TILE_W = 48;
export const TILE_H = 38; // ~52.3 degree oblique 2.5D tilt

export const ROLES = [
  'Alcalde',
  'Guardia',
  'Comerciante',
  'Constructor',
  'Cazador',
  'Recolector',
  'Pescador',
  'Aprendiz',
] as const;
export type RoleName = (typeof ROLES)[number];

export const EMOTIONS = [
  'Alegre',
  'Sereno',
  'Triste',
  'Enfadado',
  'Enamorado',
  'Cansado',
  'Hambriento',
  'Inquieto',
  'Orgulloso',
  'Pensativo',
  'Esperanzado',
] as const;
export type EmotionName = (typeof EMOTIONS)[number];

export const INTENTIONS = [
  'trabajar',
  'pescar',
  'cazar',
  'construir',
  'patrullar',
  'descansar',
  'charlar',
  'cortejar',
  'ayudar',
  'pasear',
  'pelear',
  'celebrar',
] as const;
export type IntentionName = (typeof INTENTIONS)[number];

export const TOWN_PLANS = [
  'construccion',
  'pesca',
  'cercar',
  'fiesta',
  'guardia',
  'ninguno',
] as const;
export type TownPlanName = (typeof TOWN_PLANS)[number];

export const RESOURCES = [
  'Madera',
  'Piedra',
  'Hierro',
  'Carne',
  'Pescado',
  'Comida',
  'Pieles',
  'Monedas',
  'Gasolina',
  'Vino',
] as const;
export type ResourceName = (typeof RESOURCES)[number];
export const RESOURCE_COUNT = RESOURCES.length;

export const enum ResourceId {
  Madera = 0,
  Piedra = 1,
  Hierro = 2,
  Carne = 3,
  Pescado = 4,
  Comida = 5,
  Pieles = 6,
  Monedas = 7,
  Gasolina = 8,
  Vino = 9,
}

export const RELIGIONS = [
  'Culto del Alba',
  'Senda del Roble',
  'Orden del Hierro',
] as const;
export type ReligionName = (typeof RELIGIONS)[number];

export const enum ReligionId {
  CultoDelAlba = 0,
  SendaDelRoble = 1,
  OrdenDelHierro = 2,
}

export const RELIGION_DESCRIPTIONS: Record<ReligionId, string> = {
  [ReligionId.CultoDelAlba]: 'Venera el sol naciente; fortalece salud, cosecha y concordia.',
  [ReligionId.SendaDelRoble]: 'Honra el bosque vivo; afina caza, pesca y vínculo natural.',
  [ReligionId.OrdenDelHierro]: 'Consagra la forja y la mina; eleva coraje, armas y resistencia.',
};

export const WEAPONS = [
  'Sin arma',
  'Garrote',
  'Lanza',
  'Espada',
  'Arco',
  'Báculo Sagrado',
  'Pistola',
  'Rifle',
] as const;
export type WeaponName = (typeof WEAPONS)[number];

export const enum WeaponId {
  None = 0,
  Club = 1,
  Spear = 2,
  Sword = 3,
  Bow = 4,
  SacredStaff = 5,
  Pistol = 6,
  Rifle = 7,
}

export const enum HeldItemKind {
  None = 0,
  Wood = 1,
  Stone = 2,
  Iron = 3,
  Meat = 4,
  Fish = 5,
  Food = 6,
  Pelts = 7,
  Torch = 8,
  Axe = 9,
  Pickaxe = 10,
  Mallet = 11,
  Sword = 12,
  Spear = 13,
  Bow = 14,
  SacredStaff = 15,
  FishingRod = 16,
  WaterBucket = 17,
  FuelCan = 18,
  WineGoblet = 19,
  Pistol = 20,
  Rifle = 21,
}

export const HELD_ITEM_LABELS: Record<HeldItemKind, string> = {
  [HeldItemKind.None]: 'Manos libres',
  [HeldItemKind.Wood]: 'Troncos de madera',
  [HeldItemKind.Stone]: 'Bloques de piedra',
  [HeldItemKind.Iron]: 'Mena de hierro',
  [HeldItemKind.Meat]: 'Pieza de carne',
  [HeldItemKind.Fish]: 'Trucha fresca',
  [HeldItemKind.Food]: 'Cesta de víveres',
  [HeldItemKind.Pelts]: 'Fardo de pieles',
  [HeldItemKind.Torch]: 'Antorcha encendida',
  [HeldItemKind.Axe]: 'Hacha de leñador',
  [HeldItemKind.Pickaxe]: 'Pico minero',
  [HeldItemKind.Mallet]: 'Martillo de obra',
  [HeldItemKind.Sword]: 'Espada forjada',
  [HeldItemKind.Spear]: 'Lanza de guardia',
  [HeldItemKind.Bow]: 'Arco recurvo',
  [HeldItemKind.SacredStaff]: 'Báculo del Elegido',
  [HeldItemKind.FishingRod]: 'Caña de pescar',
  [HeldItemKind.WaterBucket]: 'Cubo de agua',
  [HeldItemKind.FuelCan]: 'Bidón de gasolina',
  [HeldItemKind.WineGoblet]: 'Copa de vino',
  [HeldItemKind.Pistol]: 'Pistola de guardia',
  [HeldItemKind.Rifle]: 'Rifle de frontera',
};

export const enum CitizenActivity {
  None = 0,
  EatFast = 1,
  EatSlow = 2,
  FishEasy = 3,
  FishHard = 4,
  WaterCrops = 5,
  SitBench = 6,
  DrinkWine = 7,
  RefuelPlant = 8,
  Converse = 9,
}

export const CITIZEN_ACTIVITY_LABELS: Record<CitizenActivity, string> = {
  [CitizenActivity.None]: '',
  [CitizenActivity.EatFast]: 'Comiendo rápido',
  [CitizenActivity.EatSlow]: 'Comiendo con calma',
  [CitizenActivity.FishEasy]: 'Pescando tranquilo',
  [CitizenActivity.FishHard]: 'Luchando con un pez grande',
  [CitizenActivity.WaterCrops]: 'Regando cultivos con cubo',
  [CitizenActivity.SitBench]: 'Sentado en un banco',
  [CitizenActivity.DrinkWine]: 'Brindando con vino',
  [CitizenActivity.RefuelPlant]: 'Repostando planta eléctrica',
  [CitizenActivity.Converse]: 'Conversando con un vecino',
};

export const enum MarineSpecies {
  Trout = 0,
  Carp = 1,
  RiverTurtle = 2,
  RiverCrab = 3,
}

export const enum ChosenPowerId {
  DawnHeal = 0,
  WarRally = 1,
  SacredFire = 2,
  AbundanceBlessing = 3,
}

export const CHOSEN_POWERS: readonly {
  id: ChosenPowerId;
  name: string;
  costFaith: number;
  summary: string;
}[] = [
  {
    id: ChosenPowerId.DawnHeal,
    name: 'Sanación del Alba',
    costFaith: 18,
    summary: 'Sana heridas, calma hambre y devuelve vigor a los cercanos.',
  },
  {
    id: ChosenPowerId.WarRally,
    name: 'Llamado de Guerra',
    costFaith: 15,
    summary: 'Convoca defensores, forja coraje y frena amenazas.',
  },
  {
    id: ChosenPowerId.SacredFire,
    name: 'Fuego Sagrado',
    costFaith: 22,
    summary: 'Desata llamas puras con empuje físico contra saqueadores y lobos.',
  },
  {
    id: ChosenPowerId.AbundanceBlessing,
    name: 'Bendición de Obra',
    costFaith: 20,
    summary: 'Acelera obras, ilumina antorchas y lanza expedición minera.',
  },
];

export const enum RoleId {
  Alcalde = 0,
  Guardia = 1,
  Comerciante = 2,
  Constructor = 3,
  Cazador = 4,
  Recolector = 5,
  Pescador = 6,
  Aprendiz = 7,
}

export const enum EmotionId {
  Alegre = 0,
  Sereno = 1,
  Triste = 2,
  Enfadado = 3,
  Enamorado = 4,
  Cansado = 5,
  Hambriento = 6,
  Inquieto = 7,
  Orgulloso = 8,
  Pensativo = 9,
  Esperanzado = 10,
}

export const enum IntentionId {
  Trabajar = 0,
  Pescar = 1,
  Cazar = 2,
  Construir = 3,
  Patrullar = 4,
  Descansar = 5,
  Charlar = 6,
  Cortejar = 7,
  Ayudar = 8,
  Pasear = 9,
  Pelear = 10,
  Celebrar = 11,
}

/** Long-lived personal arc assigned by the local brain. */
export const enum LifeGoal {
  None = 0,
  Hogar = 1,
  Fortuna = 2,
  Amor = 3,
  Oficio = 4,
  Fe = 5,
  Proteccion = 6,
  Familia = 7,
  Exploracion = 8,
}

export const LIFE_GOAL_LABELS: Record<LifeGoal, string> = {
  [LifeGoal.None]: 'Sin rumbo fijo',
  [LifeGoal.Hogar]: 'Levantar su propio hogar',
  [LifeGoal.Fortuna]: 'Hacer fortuna en el valle',
  [LifeGoal.Amor]: 'Encontrar pareja',
  [LifeGoal.Oficio]: 'Dominar su oficio',
  [LifeGoal.Fe]: 'Servir a su fe',
  [LifeGoal.Proteccion]: 'Proteger la aldea',
  [LifeGoal.Familia]: 'Cuidar de los suyos',
  [LifeGoal.Exploracion]: 'Explorar la frontera',
};

export const enum TownPlanId {
  Construccion = 0,
  Pesca = 1,
  Cercar = 2,
  Fiesta = 3,
  Guardia = 4,
  Ninguno = 5,
}

export const SEASONS = ['Primavera', 'Verano', 'Otono', 'Invierno'] as const;
export const SEASON_LABELS = ['Primavera', 'Verano', 'Otoño', 'Invierno'] as const;
export type SeasonName = (typeof SEASON_LABELS)[number];

export const DIPLOMACY_STANCES = ['Aliada', 'Neutral', 'Recelosa', 'Hostil'] as const;
export type DiplomacyStance = (typeof DIPLOMACY_STANCES)[number];

export const enum DiplomacyId {
  Aliada = 0,
  Neutral = 1,
  Recelosa = 2,
  Hostil = 3,
}

export const enum SexAge {
  Man = 0,
  Woman = 1,
  Child = 2,
}

export const enum PetSpecies {
  Dog = 0,
  Cat = 1,
}

export const enum WildlifeSpecies {
  Deer = 0,
  Boar = 1,
  Wolf = 2,
}

export const enum LivestockSpecies {
  Hen = 0,
  Rooster = 1,
  Cow = 2,
  Sheep = 3,
  Pig = 4,
}

export const LIVESTOCK_LABELS: Record<LivestockSpecies, string> = {
  [LivestockSpecies.Hen]: 'Gallina',
  [LivestockSpecies.Rooster]: 'Gallo',
  [LivestockSpecies.Cow]: 'Vaca',
  [LivestockSpecies.Sheep]: 'Oveja',
  [LivestockSpecies.Pig]: 'Cerdo',
};

export const LIVESTOCK_BENEFITS: Record<LivestockSpecies, string> = {
  [LivestockSpecies.Hen]: 'Pone huevos frescos que nutren la despensa comunal.',
  [LivestockSpecies.Rooster]: 'Canta al alba y duplica la puesta de las gallinas cercanas.',
  [LivestockSpecies.Cow]: 'Produce leche diaria y fortalece la salud de la aldea.',
  [LivestockSpecies.Sheep]: 'Aporta lana y pieles cálidas para el invierno y el comercio.',
  [LivestockSpecies.Pig]: 'Abona las granjas cercanas y rinde carne abundante.',
};

export const enum IllnessId {
  None = 0,
  Fever = 1,
  ValleyCough = 2,
  Wounded = 3,
}

export const ILLNESS_LABELS: Record<IllnessId, string> = {
  [IllnessId.None]: 'Sano',
  [IllnessId.Fever]: 'Fiebre del valle',
  [IllnessId.ValleyCough]: 'Tos húmeda',
  [IllnessId.Wounded]: 'Herido',
};

export const enum BodyBuild {
  Slim = 0,
  Athletic = 1,
  Sturdy = 2,
  Tall = 3,
  Short = 4,
}

export const BODY_BUILD_LABELS: Record<BodyBuild, string> = {
  [BodyBuild.Slim]: 'Delgado',
  [BodyBuild.Athletic]: 'Atlético',
  [BodyBuild.Sturdy]: 'Corpulento',
  [BodyBuild.Tall]: 'Alto',
  [BodyBuild.Short]: 'Bajo',
};

export const enum LifeStage {
  Child = 0,
  Youth = 1,
  Adult = 2,
  MiddleAged = 3,
  Elder = 4,
}

export const LIFE_STAGE_LABELS: Record<LifeStage, string> = {
  [LifeStage.Child]: 'Niño',
  [LifeStage.Youth]: 'Joven',
  [LifeStage.Adult]: 'Adulto',
  [LifeStage.MiddleAged]: 'Edad media',
  [LifeStage.Elder]: 'Anciano',
};

export function ageYearsToLifeStage(ageYears: number): LifeStage {
  if (ageYears < 15) return LifeStage.Child;
  if (ageYears < 27) return LifeStage.Youth;
  if (ageYears < 46) return LifeStage.Adult;
  if (ageYears < 64) return LifeStage.MiddleAged;
  return LifeStage.Elder;
}

export const enum BuildingKind {
  TownHall = 0,
  Granary = 1,
  LumberYard = 2,
  MarketStall = 3,
  House = 4,
  Palisade = 5,
  Gate = 6,
  TribeTent = 7,
  TribeFire = 8,
  Shrine = 9,
  MineEntrance = 10,
  Smithy = 11,
  TorchPost = 12,
  WheatFarm = 13,
  Windmill = 14,
  Well = 15,
  Watchtower = 16,
  Tavern = 17,
  Bridge = 18,
  PowerPlant = 19,
  ElectricLamp = 20,
  Headquarters = 21,
  TradeHall = 22,
  Bench = 23,
  Hospital = 24,
  Prison = 25,
  MiniFence = 26,
  MiniGate = 27,
}

export const BUILDING_LABELS: Record<BuildingKind, string> = {
  [BuildingKind.TownHall]: 'Concejo / Campamento',
  [BuildingKind.Granary]: 'Granero Comunal',
  [BuildingKind.LumberYard]: 'Aserradero',
  [BuildingKind.MarketStall]: 'Puesto de Mercado',
  [BuildingKind.House]: 'Vivienda',
  [BuildingKind.Palisade]: 'Muralla',
  [BuildingKind.Gate]: 'Puerta Fortificada',
  [BuildingKind.TribeTent]: 'Tienda Tribal',
  [BuildingKind.TribeFire]: 'Hoguera Tribal',
  [BuildingKind.Shrine]: 'Santuario del Valle',
  [BuildingKind.MineEntrance]: 'Mina de Frontera',
  [BuildingKind.Smithy]: 'Herrería y Armería',
  [BuildingKind.TorchPost]: 'Farol Medieval',
  [BuildingKind.WheatFarm]: 'Granja de Trigo',
  [BuildingKind.Windmill]: 'Molino de Viento',
  [BuildingKind.Well]: 'Pozo de Piedra',
  [BuildingKind.Watchtower]: 'Torre de Vigía',
  [BuildingKind.Tavern]: 'Taberna del Cuervo',
  [BuildingKind.Bridge]: 'Puente Medieval',
  [BuildingKind.PowerPlant]: 'Planta Eléctrica',
  [BuildingKind.ElectricLamp]: 'Farola Eléctrica',
  [BuildingKind.Headquarters]: 'Cuartel General',
  [BuildingKind.TradeHall]: 'Lonja de Trueque',
  [BuildingKind.Bench]: 'Banco de Madera',
  [BuildingKind.Hospital]: 'Hospital del Valle',
  [BuildingKind.Prison]: 'Centro de Retención',
  [BuildingKind.MiniFence]: 'Valla de Corral',
  [BuildingKind.MiniGate]: 'Puertita de Corral',
};

export const TOWNHALL_TIERS: readonly {
  level: number;
  name: string;
  wood: number;
  stone: number;
  iron: number;
  coin: number;
}[] = [
  { level: 1, name: 'Campamento Pionero', wood: 0, stone: 0, iron: 0, coin: 0 },
  { level: 2, name: 'Concejo de Madera', wood: 14, stone: 8, iron: 0, coin: 16 },
  { level: 3, name: 'Casa Consistorial', wood: 16, stone: 16, iron: 4, coin: 34 },
  { level: 4, name: 'Ciudadela Real', wood: 20, stone: 24, iron: 10, coin: 68 },
];

export const WATCHTOWER_TIERS: readonly {
  level: number;
  name: string;
  wood: number;
  stone: number;
  iron: number;
  coin: number;
  range: number;
  damage: number;
}[] = [
  { level: 1, name: 'Torre de Madera', wood: 8, stone: 2, iron: 0, coin: 6, range: 11.5, damage: 22 },
  { level: 2, name: 'Torreón de Piedra', wood: 6, stone: 10, iron: 2, coin: 14, range: 14.0, damage: 32 },
  { level: 3, name: 'Atalaya de Hierro y Oro', wood: 4, stone: 12, iron: 6, coin: 28, range: 16.5, damage: 46 },
];

export const WALL_TIERS: readonly {
  level: number;
  name: string;
  wood: number;
  stone: number;
  iron: number;
  coin: number;
  hp: number;
}[] = [
  { level: 1, name: 'Empalizada de Madera', wood: 1, stone: 0, iron: 0, coin: 0, hp: 100 },
  { level: 2, name: 'Muro de Piedra', wood: 0, stone: 2, iron: 0, coin: 1, hp: 180 },
  { level: 3, name: 'Piedra Fortificada', wood: 0, stone: 4, iron: 1, coin: 3, hp: 280 },
  { level: 4, name: 'Muralla de Hierro', wood: 0, stone: 3, iron: 3, coin: 8, hp: 420 },
  { level: 5, name: 'Bastión de Oro Real', wood: 0, stone: 4, iron: 3, coin: 18, hp: 580 },
  { level: 6, name: 'Muralla de Obsidiana Áurea', wood: 0, stone: 5, iron: 4, coin: 32, hp: 820 },
];

export const HOUSE_TIERS: readonly {
  level: number;
  name: string;
  wood: number;
  stone: number;
  iron: number;
  coin: number;
  capacity: number;
}[] = [
  { level: 1, name: 'Cabaña de Frontera', wood: 8, stone: 3, iron: 0, coin: 4, capacity: 2 },
  { level: 2, name: 'Casa Entramada', wood: 7, stone: 5, iron: 0, coin: 10, capacity: 3 },
  { level: 3, name: 'Casona de Dos Pisos', wood: 8, stone: 8, iron: 2, coin: 18, capacity: 4 },
  { level: 4, name: 'Mansión Noble con Torre', wood: 10, stone: 12, iron: 4, coin: 36, capacity: 6 },
];

export const enum WeatherKind {
  Clear = 0,
  Breeze = 1,
  Overcast = 2,
  Rain = 3,
  Storm = 4,
}

export const WEATHER_LABELS: readonly string[] = [
  'Despejado',
  'Brisa suave',
  'Nublado',
  'Lluvia',
  'Tormenta',
];

export type SculptMode = 'flatten' | 'raise' | 'lower';

export type WallShapeMode = 'line' | 'rect' | 'circle' | 'octagon' | 'freehand';

export const WALL_SHAPE_LABELS: readonly { id: WallShapeMode; label: string; hint: string }[] = [
  { id: 'line', label: 'Línea', hint: 'Arrastra de un punto a otro para trazar una muralla continua sin huecos.' },
  { id: 'rect', label: 'Cuadrado', hint: 'Arrastra de esquina a esquina para rodear tu aldea en cuadrado o rectángulo.' },
  { id: 'circle', label: 'Redondo', hint: 'Arrastra desde el centro hacia afuera para levantar una muralla circular.' },
  { id: 'octagon', label: 'Octógono', hint: 'Arrastra desde el centro y gira para trazar una fortaleza octagonal.' },
  { id: 'freehand', label: 'Libre', hint: 'Arrastra libremente dibujando curvas o la geometría que quieras.' },
];

export type ArchitectTool =
  | 'explore'
  | 'found'
  | 'build_house'
  | 'build_granary'
  | 'build_lumber'
  | 'build_farm'
  | 'build_windmill'
  | 'build_well'
  | 'build_tavern'
  | 'build_bridge'
  | 'build_wall'
  | 'build_gate'
  | 'build_tower'
  | 'build_lantern'
  | 'build_market'
  | 'build_smithy'
  | 'build_shrine'
  | 'build_powerplant'
  | 'build_electric_lamp'
  | 'build_hq'
  | 'build_tradehall'
  | 'build_bench'
  | 'build_hospital'
  | 'build_prison'
  | 'build_mini_fence'
  | 'build_mini_gate'
  | 'spawn_hen'
  | 'spawn_rooster'
  | 'spawn_cow'
  | 'spawn_sheep'
  | 'spawn_pig'
  | 'floor_wood'
  | 'floor_stone'
  | 'floor_grass'
  | 'floor_dirt'
  | 'floor_mud'
  | 'floor_sand'
  | 'floor_lava'
  | 'floor_clear'
  | 'sculpt_flatten'
  | 'sculpt_raise'
  | 'sculpt_lower'
  | 'reclaim_river'
  | 'chop_tree'
  | 'move'
  | 'upgrade'
  | 'demolish';

export const enum TheaterKind {
  Wedding = 0,
  Fishing = 1,
  Sparring = 2,
  Helping = 3,
  Crafting = 4,
  Feast = 5,
  Prayer = 6,
  Miracle = 7,
}

export const enum FxBurstKind {
  DawnHeal = 0,
  WarRally = 1,
  SacredFire = 2,
  Abundance = 3,
  Clash = 4,
  Splash = 5,
}

export const enum MemoryKind {
  TradeFair = 0,
  TradeUnfair = 1,
  Helped = 2,
  WolfAttack = 3,
  HouseBuilt = 4,
  TaxHike = 5,
  Wedding = 6,
  Spar = 7,
  FishCatch = 8,
  HuntSuccess = 9,
  TribeTrade = 10,
  TribeSkirmish = 11,
  ScoutDiscovery = 12,
  GiftReceived = 13,
  WardExpanded = 14,
  PetBond = 15,
  Miracle = 16,
  RaidDefended = 17,
  MineExpedition = 18,
  FaithRitual = 19,
  ChosenAppointed = 20,
  WeaponForged = 21,
}

export const enum TileKind {
  DeepWater = 0,
  ShallowWater = 1,
  Sand = 2,
  Grass = 3,
  Meadow = 4,
  ForestFloor = 5,
  Highland = 6,
  Cliff = 7,
  Desert = 8,
  Mud = 9,
  StoneFloor = 10,
  Dirt = 11,
  VolcanicRock = 12,
  Lava = 13,
  Waterfall = 14,
}

export const enum FloorTileKind {
  None = 0,
  WoodDeck = 1,
  StonePaving = 2,
  GrassTurf = 3,
  DirtSoil = 4,
  MudPath = 5,
  SandDesert = 6,
  LavaChannel = 7,
}

export const FLOOR_TILE_LABELS: Record<FloorTileKind, string> = {
  [FloorTileKind.None]: 'Terreno natural',
  [FloorTileKind.WoodDeck]: 'Entablado de Madera',
  [FloorTileKind.StonePaving]: 'Empedrado de Piedra',
  [FloorTileKind.GrassTurf]: 'Pasto Verde',
  [FloorTileKind.DirtSoil]: 'Tierra Fértil',
  [FloorTileKind.MudPath]: 'Barro y Arcilla',
  [FloorTileKind.SandDesert]: 'Arena Dorada',
  [FloorTileKind.LavaChannel]: 'Canal de Lava',
};

export const enum RegionBiome {
  Meadow = 0,
  Forest = 1,
  Desert = 2,
  Mudland = 3,
  StonePlateau = 4,
  FertileDirt = 5,
  Volcanic = 6,
}

export const REGION_BIOME_LABELS: Record<RegionBiome, string> = {
  [RegionBiome.Meadow]: 'Pradera Viva',
  [RegionBiome.Forest]: 'Bosque Ancestral',
  [RegionBiome.Desert]: 'Desierto Dorado',
  [RegionBiome.Mudland]: 'Vega de Barro',
  [RegionBiome.StonePlateau]: 'Meseta de Piedra',
  [RegionBiome.FertileDirt]: 'Tierra Fértil',
  [RegionBiome.Volcanic]: 'Caldera Volcánica',
};

export const enum PropKind {
  None = 0,
  OakTree = 1,
  PineTree = 2,
  BirchTree = 3,
  RockOutcrop = 4,
  BerryBush = 5,
  Stump = 6,
}

export const INTENTION_LABELS: Record<IntentionId, string> = {
  [IntentionId.Trabajar]: 'Trabajando en el oficio',
  [IntentionId.Pescar]: 'Pescando junto al río',
  [IntentionId.Cazar]: 'Cazando en la frontera',
  [IntentionId.Construir]: 'Levantando obra',
  [IntentionId.Patrullar]: 'Patrullando el perímetro',
  [IntentionId.Descansar]: 'Descansando al resguardo',
  [IntentionId.Charlar]: 'Conversando con vecinos',
  [IntentionId.Cortejar]: 'Cortejando en la plaza',
  [IntentionId.Ayudar]: 'Asistiendo a un vecino',
  [IntentionId.Pasear]: 'Recorriendo y explorando',
  [IntentionId.Pelear]: 'Combatiendo una amenaza',
  [IntentionId.Celebrar]: 'En rito o celebración',
};

export const TOWN_PLAN_LABELS: Record<TownPlanId, string> = {
  [TownPlanId.Construccion]: 'Impulsar viviendas',
  [TownPlanId.Pesca]: 'Campaña de pesca',
  [TownPlanId.Cercar]: 'Reforzar empalizada',
  [TownPlanId.Fiesta]: 'Fiesta y ritos',
  [TownPlanId.Guardia]: 'Alerta de guardia',
  [TownPlanId.Ninguno]: 'Curso natural',
};

export const MALE_NAMES = [
  'Mateo',
  'Álvaro',
  'Martín',
  'Gonzalo',
  'Rodrigo',
  'Sancho',
  'Nuño',
  'Esteban',
  'Pelayo',
  'Fermín',
  'Braulio',
  'Tomás',
  'Lope',
  'Íñigo',
  'Ramiro',
  'Blas',
] as const;

export const FEMALE_NAMES = [
  'Clara',
  'Inés',
  'Aldonza',
  'Jimena',
  'Elvira',
  'Beatriz',
  'Mencía',
  'Urraca',
  'Sancha',
  'Teresa',
  'Lucía',
  'Blanca',
  'Catalina',
  'Marina',
  'Sol',
  'Leonor',
] as const;

export const CHILD_NAMES = [
  'Nicolás',
  'Alba',
  'Gael',
  'Nora',
  'Teo',
  'Vega',
  'Hugo',
  'Celia',
] as const;

export const SURNAMES = [
  'del Valle',
  'Montoro',
  'Ribera',
  'Castaño',
  'Herrero',
  'Pardo',
  'Solís',
  'Navas',
  'Robles',
  'Sierra',
  'Arias',
  'Molina',
  'Vega',
  'Salas',
] as const;

export const PET_DOG_NAMES = ['Tizón', 'Bruma', 'Lobo', 'Risco', 'Norte', 'Pardo'] as const;
export const PET_CAT_NAMES = ['Ceniza', 'Miel', 'Zarza', 'Sombra', 'Lino', 'Chispa'] as const;

export const TRIBE_NAMES = [
  'Clan del Brezo',
  'Gentes del Aliso',
  'Tribu del Barranco',
  'Senda del Ciervo',
] as const;

export const TRIBE_MEMBER_NAMES = [
  'Arán',
  'Breda',
  'Cael',
  'Dara',
  'Eder',
  'Fara',
  'Garo',
  'Iria',
  'Koldo',
  'Lúa',
  'Mael',
  'Naia',
] as const;

export const RAIDER_NAMES = [
  'Cuervo Negro',
  'Vasco el Tuerto',
  'Roldán Ceniza',
  'Loba de Hierro',
  'Garfio del Monte',
  'Tarik el Errante',
  'Morga',
  'Bram',
] as const;

export const HOUSE_COST_WOOD = 12;
export const HOUSE_COST_STONE = 6;
export const HOUSE_COST_COIN = 10;
export const PALISADE_COST_WOOD = 4;
export const PALISADE_COST_STONE = 1;
export const WARD_EXPANSION_WOOD = 24;
export const WARD_EXPANSION_STONE = 10;
export const WEAPON_FORGE_IRON = 3;
export const WEAPON_FORGE_WOOD = 2;
export const INITIAL_PALISADE_RADIUS = 8.5;

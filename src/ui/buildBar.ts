import {
  type ArchitectTool,
  WALL_SHAPE_LABELS,
  WALL_TIERS,
  type WallShapeMode,
  WEATHER_LABELS,
  WeatherKind,
} from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';

export interface BuildBarCallbacks {
  onSelectTool: (tool: ArchitectTool) => void;
  onSelectWallLevel: (level: number) => void;
  onSelectWallShape: (shape: WallShapeMode) => void;
  onCycleWeather: () => void;
  onSummonSettlers: () => void;
  onFoundHere: () => void;
  onClose: () => void;
}

type BuildCategory = 'aldea' | 'produccion' | 'defensa' | 'pisos' | 'terreno' | 'gestion';

const CATEGORIES: readonly { id: BuildCategory; label: string }[] = [
  { id: 'aldea', label: 'Aldea' },
  { id: 'produccion', label: 'Granja' },
  { id: 'defensa', label: 'Defensa' },
  { id: 'pisos', label: 'Pisos' },
  { id: 'terreno', label: 'Terreno' },
  { id: 'gestion', label: 'Gestión' },
];

const TOOL_BUTTONS: readonly { id: ArchitectTool; label: string; cat: BuildCategory; hint: string }[] = [
  // Aldea
  { id: 'build_house', label: 'Casa', cat: 'aldea', hint: 'Casa construida bloque a bloque con cama, mesa, sillas y horno (8 Ma, 3 Pi, 4 CV). Crece con la riqueza del dueño.' },
  { id: 'build_hospital', label: 'Hospital', cat: 'aldea', hint: 'Hospital del Valle (10 Ma, 10 Pi, 2 Hi, 16 CV). Cura enfermedades y sana heridos para salvar a los aldeanos mortales.' },
  { id: 'build_bench', label: 'Banco', cat: 'aldea', hint: 'Banco de Madera (2 Ma, 1 CV). Los aldeanos se sientan a descansar, charlar y brindar con vino.' },
  { id: 'build_well', label: 'Pozo', cat: 'aldea', hint: 'Pozo de Piedra (2 Ma, 6 Pi, 4 CV). Apaga incendios cercanos y llena cubos de agua para regar cultivos.' },
  { id: 'build_tavern', label: 'Taberna', cat: 'aldea', hint: 'Taberna del Cuervo (12 Ma, 8 Pi, 1 Hi, 16 CV). Elabora Vino, reúne vecinos en días festivos y atrae colonos.' },
  { id: 'build_lantern', label: 'Farol', cat: 'aldea', hint: 'Farol Medieval (2 Ma, 1 Pi). Fuego voxel brillante que ilumina calles y caminos por la noche.' },
  { id: 'build_electric_lamp', label: 'Farola Eléctrica', cat: 'aldea', hint: 'Farola Eléctrica (1 Ma, 1 Pi, 2 Hi, 4 CV). Luz nocturna de gran alcance alimentada por la Planta Eléctrica.' },
  { id: 'build_shrine', label: 'Santuario', cat: 'aldea', hint: 'Santuario del Valle (4 Ma, 10 Pi, 14 CV). Genera Fe para los 2 Elegidos inmortales.' },
  { id: 'build_bridge', label: 'Puente', cat: 'aldea', hint: 'Puente Medieval (6 Ma, 4 Pi, 4 CV). Colócalo SOBRE el río para cruzar a la otra orilla.' },
  // Producción & Ganado
  { id: 'build_farm', label: 'Granja', cat: 'produccion', hint: 'Granja de Trigo (5 Ma, 4 CV). Los aldeanos riegan con cubo de agua gota a gota hasta la cosecha dorada.' },
  { id: 'build_mini_fence', label: 'Valla Corral', cat: 'produccion', hint: 'Valla Baja de Corral (1 Ma). Encierra gallinas, vacas, ovejas y cerdos alrededor de casas y granjas.' },
  { id: 'build_mini_gate', label: 'Puerta Corral', cat: 'produccion', hint: 'Puertita de Corral (1 Ma). Permite entrar a tus aldeanos y mantiene dentro al ganado.' },
  { id: 'spawn_hen', label: '+Gallina', cat: 'produccion', hint: 'Cría una Gallina (4 CV). Pone huevos frescos (+Comida); el doble si hay un Gallo cerca.' },
  { id: 'spawn_rooster', label: '+Gallo', cat: 'produccion', hint: 'Cría un Gallo (4 CV). Canta al amanecer y duplica la puesta de las gallinas cercanas.' },
  { id: 'spawn_cow', label: '+Vaca', cat: 'produccion', hint: 'Cría una Vaca (8 CV). Produce leche diaria (+2 Comida) para toda la colonia.' },
  { id: 'spawn_sheep', label: '+Oveja', cat: 'produccion', hint: 'Cría una Oveja (4 CV). Aporta lana y pieles cálidas (+1 Pieles) para comercio e invierno.' },
  { id: 'spawn_pig', label: '+Cerdo', cat: 'produccion', hint: 'Cría un Cerdo (8 CV). Abona granjas cercanas y rinde carne abundante (+2 Carne).' },
  { id: 'build_windmill', label: 'Molino', cat: 'produccion', hint: 'Molino de Viento (10 Ma, 6 Pi, 1 Hi, 12 CV). Duplica la cosecha de granjas cercanas.' },
  { id: 'build_powerplant', label: 'Planta Eléctrica', cat: 'produccion', hint: 'Planta Eléctrica (6 Ma, 10 Pi, 4 Hi, 16 CV). Funciona con Gasolina; da luz eléctrica a la aldea.' },
  { id: 'build_tradehall', label: 'Lonja Trueque', cat: 'produccion', hint: 'Lonja de Trueque (10 Ma, 8 Pi, 1 Hi, 14 CV). Trueque regional y moneda CV más fuerte.' },
  { id: 'build_granary', label: 'Granero', cat: 'produccion', hint: 'Granero Comunal (8 Ma, 4 Pi, 6 CV). Reserva de víveres y trigo.' },
  { id: 'build_lumber', label: 'Aserradero', cat: 'produccion', hint: 'Aserradero (7 Ma, 2 Pi, 5 CV). Acopio de madera, rocas y despacho de carretas.' },
  { id: 'build_market', label: 'Mercado', cat: 'produccion', hint: 'Puesto de Mercado (6 Ma, 1 Pi, 6 CV). Activa comercio diario y atrae viajeros.' },
  { id: 'build_smithy', label: 'Herrería', cat: 'produccion', hint: 'Herrería y Armería (6 Ma, 6 Pi, 2 Hi, 12 CV). Forja armas y herramientas.' },
  // Defensa
  { id: 'build_hq', label: 'Cuartel General', cat: 'defensa', hint: 'Cuartel General (10 Ma, 12 Pi, 3 Hi, 18 CV). Equipa a la guardia con Pistolas y Rifles de largo alcance.' },
  { id: 'build_prison', label: 'Retención', cat: 'defensa', hint: 'Centro de Retención (6 Ma, 12 Pi, 3 Hi, 14 CV). Los guardias arrestan y encierran saqueadores entre rejas.' },
  { id: 'build_wall', label: 'Muralla', cat: 'defensa', hint: 'Arrastra para trazar murallas en Línea, Cuadrado, Redondo, Octógono o Libre (N1-N6).' },
  { id: 'build_gate', label: 'Puerta', cat: 'defensa', hint: 'Puerta Fortificada (N1-N6). Tus aldeanos cruzan por las puertas automáticamente.' },
  { id: 'build_tower', label: 'Torre Vigía', cat: 'defensa', hint: 'Torre de Vigía N1-N3 (8 Ma, 2 Pi, 6 CV). Dispara flechas a lobos y saqueadores.' },
  // Pisos Sandbox (pinta incluso sobre ríos!)
  { id: 'floor_wood', label: 'Tarima Madera', cat: 'pisos', hint: 'Toca o arrastra (1 Ma) para poner tarima de madera incluso SOBRE RÍOS y crear muelles o separadores.' },
  { id: 'floor_stone', label: 'Piso Piedra', cat: 'pisos', hint: 'Toca o arrastra (1 Pi) para adoquinar caminos de piedra cortafuegos incluso sobre el río.' },
  { id: 'floor_grass', label: 'Pasto', cat: 'pisos', hint: 'Pinta pradera verde firme en cualquier celda (incluso sobre agua).' },
  { id: 'floor_dirt', label: 'Tierra', cat: 'pisos', hint: 'Pinta suelo de tierra fértil cortafuegos en cualquier lugar.' },
  { id: 'floor_mud', label: 'Barro', cat: 'pisos', hint: 'Pinta barro húmedo ignífugo (frena propagación de fuego).' },
  { id: 'floor_sand', label: 'Arena', cat: 'pisos', hint: 'Pinta arena de desierto ignífuga.' },
  { id: 'floor_lava', label: 'Lava', cat: 'pisos', hint: 'Canal de Lava (2 Pi): ilumina y enciende solo madera/pasto adyacente con propagación inteligente controlada.' },
  { id: 'floor_clear', label: 'Quitar Piso', cat: 'pisos', hint: 'Limpia el piso pintado y restaura el terreno o río natural debajo.' },
  // Terreno
  { id: 'sculpt_flatten', label: 'Aplanar', cat: 'terreno', hint: 'Toca el suelo para aplanar una meseta uniforme lista para edificar.' },
  { id: 'sculpt_raise', label: 'Montaña', cat: 'terreno', hint: 'Toca repetidamente para elevar colinas voxel y picos nevados.' },
  { id: 'sculpt_lower', label: 'Cavar', cat: 'terreno', hint: 'Toca para cavar valles o fosos hasta el nivel del agua.' },
  { id: 'reclaim_river', label: 'Quitar Río', cat: 'terreno', hint: 'Toca o arrastra sobre cualquier tramo del río para quitarlo y convertirlo en tierra firme edificable.' },
  { id: 'chop_tree', label: 'Talar Árbol', cat: 'terreno', hint: 'Toca o arrastra sobre árboles, rocas o arbustos para demolerlos y ganar +2 Madera.' },
  // Gestión
  { id: 'explore', label: 'Explorar', cat: 'gestion', hint: 'Toca aldeanos, edificios o el río.' },
  { id: 'upgrade', label: 'Mejorar', cat: 'gestion', hint: 'Toca Campamento/Concejo (N1-N4), Casa (N1-N4), Torre (N1-N3) o Muralla (N1-N6).' },
  { id: 'move', label: 'Mover', cat: 'gestion', hint: 'Toca primero el edificio a mover y luego su nuevo emplazamiento.' },
  { id: 'demolish', label: 'Demoler', cat: 'gestion', hint: 'Toca edificios, murallas, árboles o rocas para demolerlos y recuperar materiales.' },
  { id: 'found', label: 'Trasladar', cat: 'gestion', hint: 'Traslada tu aldea a una nueva meseta.' },
];

/**
 * Sleek native-mobile Pioneer Founding Bar (start from 0 with 2 couples!)
 * + 5-Category Architect Studio Dock for building an entire living medieval voxel kingdom!
 */
export class BuildBar {
  private readonly pioneerBannerEl: HTMLDivElement;
  private readonly pioneerSubEl: HTMLDivElement;
  private readonly rootEl: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private readonly wallShapeRowEl: HTMLDivElement;
  private readonly wallRowEl: HTMLDivElement;
  private readonly stripEl: HTMLDivElement;
  private readonly weatherBtn: HTMLButtonElement;
  private readonly callbacks: BuildBarCallbacks;

  private open = false;
  private founded = false;
  private activeCat: BuildCategory = 'aldea';
  private activeTool: ArchitectTool = 'explore';
  private wallLevel = 1;
  private wallShape: WallShapeMode = 'line';
  private wallDragSummary: string | null = null;
  private movingBuildingLabel = '';

  constructor(mount: HTMLElement, callbacks: BuildBarCallbacks) {
    this.callbacks = callbacks;

    // 1. Pre-Founding Pioneer Expedition Floating Banner (hidden automatically once founded!)
    this.pioneerBannerEl = document.createElement('div');
    this.pioneerBannerEl.className = 'pioneer-banner is-visible';
    this.pioneerBannerEl.innerHTML = `
      <div class="pioneer-banner-copy">
        <div class="pioneer-title">Expedición Pionera · 2 Parejas</div>
        <div class="pioneer-sub" data-k="psub">Toca cualquier terreno para guiar a Mateo, Clara, Rodrigo e Inés.</div>
      </div>
      <div class="pioneer-actions">
        <button type="button" class="pioneer-btn-sec" data-pact="flatten">Aplanar</button>
        <button type="button" class="pioneer-btn-main" data-pact="found">Fundar Aldea Aquí</button>
      </div>
    `;
    mount.appendChild(this.pioneerBannerEl);
    this.pioneerSubEl = this.pioneerBannerEl.querySelector('[data-k="psub"]') as HTMLDivElement;

    this.pioneerBannerEl.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-pact]');
      if (!btn) return;
      if (btn.dataset.pact === 'found') {
        this.callbacks.onFoundHere();
      } else if (btn.dataset.pact === 'flatten') {
        if (this.activeTool === 'sculpt_flatten') {
          this.setTool('explore');
          this.callbacks.onSelectTool('explore');
          btn.classList.remove('is-active');
          this.pioneerSubEl.textContent = 'Toca cualquier terreno para guiar a Mateo, Clara, Rodrigo e Inés.';
        } else {
          this.setTool('sculpt_flatten');
          this.callbacks.onSelectTool('sculpt_flatten');
          btn.classList.add('is-active');
          this.pioneerSubEl.textContent = 'Modo Aplanar activo: toca el suelo para nivelar tu valle antes de fundar.';
        }
      }
    });

    // 2. Categorized Architect Studio Dock
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'build-dock';
    this.rootEl.setAttribute('aria-label', 'Herramientas de Arquitectura y Terreno');

    const catsHtml = CATEGORIES.map(
      (c) => `<button type="button" class="build-cat-tab ${c.id === 'aldea' ? 'is-active' : ''}" data-cat="${c.id}">${c.label}</button>`,
    ).join('');

    const wallShapesHtml = WALL_SHAPE_LABELS.map(
      (ws) =>
        `<button type="button" class="wall-shape-chip ${ws.id === 'line' ? 'is-active' : ''}" data-wshape="${ws.id}" title="${ws.hint}">${ws.label}</button>`,
    ).join('');

    const wallTiersHtml = WALL_TIERS.map(
      (wt) =>
        `<button type="button" class="wall-tier-chip ${wt.level === 1 ? 'is-active' : ''}" data-wlevel="${wt.level}" title="${wt.name}">N${wt.level} ${wt.name.split(' ').pop() ?? wt.name}</button>`,
    ).join('');

    this.rootEl.innerHTML = `
      <div class="build-dock-top">
        <div class="build-cat-row">${catsHtml}</div>
        <div class="build-top-actions">
          <button type="button" class="build-mini-btn" data-act="summon" title="Llamar 2 colonos trabajadores (6 Comida, 8 Mo)">+2 Colonos</button>
          <button type="button" class="build-mini-btn" data-act="weather" title="Alternar clima">Clima</button>
          <button type="button" class="build-mini-btn" data-act="close" aria-label="Cerrar arquitectura">Cerrar</button>
        </div>
      </div>
      <div class="build-hint" data-k="hint">Selecciona una obra o herramienta.</div>
      <div class="wall-shape-row" data-k="wallShapeRow" hidden>${wallShapesHtml}</div>
      <div class="wall-tier-row" data-k="wallRow" hidden>${wallTiersHtml}</div>
      <div class="build-chip-strip" data-k="strip"></div>
    `;

    mount.appendChild(this.rootEl);

    this.hintEl = this.rootEl.querySelector('[data-k="hint"]') as HTMLDivElement;
    this.wallShapeRowEl = this.rootEl.querySelector('[data-k="wallShapeRow"]') as HTMLDivElement;
    this.wallRowEl = this.rootEl.querySelector('[data-k="wallRow"]') as HTMLDivElement;
    this.stripEl = this.rootEl.querySelector('[data-k="strip"]') as HTMLDivElement;
    this.weatherBtn = this.rootEl.querySelector('[data-act="weather"]') as HTMLButtonElement;

    this.renderCategoryChips();

    this.rootEl.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
        '[data-cat], [data-tool], [data-wlevel], [data-wshape], [data-act]',
      );
      if (!target) return;
      if (target.dataset.act === 'close') {
        this.close();
        this.callbacks.onClose();
      } else if (target.dataset.act === 'weather') {
        this.callbacks.onCycleWeather();
      } else if (target.dataset.act === 'summon') {
        this.callbacks.onSummonSettlers();
      } else if (target.dataset.cat) {
        this.setCategory(target.dataset.cat as BuildCategory);
      } else if (target.dataset.tool) {
        this.setTool(target.dataset.tool as ArchitectTool);
        this.callbacks.onSelectTool(this.activeTool);
      } else if (target.dataset.wlevel) {
        this.setWallLevel(Number(target.dataset.wlevel));
        this.callbacks.onSelectWallLevel(this.wallLevel);
      } else if (target.dataset.wshape) {
        this.setWallShape(target.dataset.wshape as WallShapeMode);
        this.callbacks.onSelectWallShape(this.wallShape);
      }
    });
  }

  private setCategory(cat: BuildCategory): void {
    this.activeCat = cat;
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.cat === cat);
    });
    this.renderCategoryChips();
  }

  private renderCategoryChips(): void {
    const items = TOOL_BUTTONS.filter((t) => t.cat === this.activeCat);
    this.stripEl.innerHTML = items
      .map(
        (t) =>
          `<button type="button" class="build-chip ${t.id === this.activeTool ? 'is-active' : ''}" data-tool="${t.id}">${t.label}</button>`,
      )
      .join('');
  }

  isOpen(): boolean {
    return this.open;
  }

  getTool(): ArchitectTool {
    return this.activeTool;
  }

  getWallLevel(): number {
    return this.wallLevel;
  }

  getWallShape(): WallShapeMode {
    return this.wallShape;
  }

  setWallShape(shape: WallShapeMode): void {
    this.wallShape = shape;
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-wshape]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.wshape === shape);
    });
    this.refreshHint();
  }

  setWallDragSummary(summary: string | null): void {
    this.wallDragSummary = summary;
    this.refreshHint();
  }

  setPioneerBannerObscured(obscured: boolean): void {
    this.pioneerBannerEl.classList.toggle('is-obscured', obscured);
  }

  toggle(): boolean {
    this.open = !this.open;
    this.rootEl.classList.toggle('is-open', this.open);
    this.pioneerBannerEl.classList.toggle('is-obscured', this.open);
    if (!this.open && this.activeTool !== 'explore') {
      this.setTool('explore');
      this.callbacks.onSelectTool('explore');
    }
    return this.open;
  }

  openWithTool(tool: ArchitectTool): void {
    this.open = true;
    this.rootEl.classList.add('is-open');
    const found = TOOL_BUTTONS.find((t) => t.id === tool);
    if (found) this.setCategory(found.cat);
    this.setTool(tool);
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.rootEl.classList.remove('is-open');
    this.setTool('explore');
  }

  setMovingTarget(label: string): void {
    this.movingBuildingLabel = label;
    this.refreshHint();
  }

  setTool(tool: ArchitectTool): void {
    this.activeTool = tool;
    if (tool !== 'move') this.movingBuildingLabel = '';
    this.stripEl.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tool === tool);
    });
    const showWallTiers = tool === 'build_wall' || tool === 'build_gate';
    this.wallShapeRowEl.hidden = tool !== 'build_wall';
    this.wallRowEl.hidden = !showWallTiers;
    if (tool !== 'build_wall') this.wallDragSummary = null;
    this.refreshHint();
  }

  setWallLevel(level: number): void {
    this.wallLevel = Math.max(1, Math.min(WALL_TIERS.length, level));
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-wlevel]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.wlevel) === this.wallLevel);
    });
    this.refreshHint();
  }

  updateSnapshot(snapshot: WorldSnapshot): void {
    const label = WEATHER_LABELS[snapshot.weather] ?? 'Despejado';
    this.weatherBtn.textContent = label;
    this.weatherBtn.classList.toggle(
      'is-active',
      snapshot.weather === WeatherKind.Rain || snapshot.weather === WeatherKind.Storm,
    );

    if (snapshot.founded !== this.founded) {
      this.founded = snapshot.founded;
      this.pioneerBannerEl.classList.toggle('is-visible', !this.founded);
      if (this.founded) {
        const flatBtn = this.pioneerBannerEl.querySelector('[data-pact="flatten"]');
        flatBtn?.classList.remove('is-active');
      }
    }
  }

  private refreshHint(): void {
    if (this.wallDragSummary) {
      this.hintEl.textContent = this.wallDragSummary;
      this.hintEl.classList.add('is-live-drag');
      return;
    }
    this.hintEl.classList.remove('is-live-drag');
    if (this.activeTool === 'move' && this.movingBuildingLabel) {
      this.hintEl.textContent = `Moviendo ${this.movingBuildingLabel}: toca el nuevo terreno donde ubicarlo.`;
      return;
    }
    if (this.activeTool === 'build_wall' || this.activeTool === 'build_gate') {
      const tier = WALL_TIERS[this.wallLevel - 1];
      if (tier) {
        const parts: string[] = [];
        if (tier.wood > 0) parts.push(`${tier.wood} Ma`);
        if (tier.stone > 0) parts.push(`${tier.stone} Pi`);
        if (tier.iron > 0) parts.push(`${tier.iron} Hi`);
        if (tier.coin > 0) parts.push(`${tier.coin} Mo`);
        if (this.activeTool === 'build_wall') {
          const shapeInfo = WALL_SHAPE_LABELS.find((s) => s.id === this.wallShape);
          this.hintEl.textContent = `${tier.name} (${parts.join(', ')}/tramo) · ${shapeInfo?.hint ?? 'Arrastra para construir muralla.'}`;
        } else {
          this.hintEl.textContent = `Puerta ${tier.name} (${parts.join(', ')}): toca una muralla o el suelo para abrir entrada.`;
        }
        return;
      }
    }
    const found = TOOL_BUTTONS.find((t) => t.id === this.activeTool);
    this.hintEl.textContent = found?.hint ?? 'Selecciona una obra o herramienta.';
  }
}

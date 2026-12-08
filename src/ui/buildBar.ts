import {
  type ArchitectTool,
  WALL_TIERS,
  WEATHER_LABELS,
  WeatherKind,
} from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';

export interface BuildBarCallbacks {
  onSelectTool: (tool: ArchitectTool) => void;
  onSelectWallLevel: (level: number) => void;
  onCycleWeather: () => void;
  onClose: () => void;
}

const TOOL_BUTTONS: readonly { id: ArchitectTool; label: string; group: string; hint: string }[] = [
  { id: 'explore', label: 'Explorar', group: 'modo', hint: 'Toca aldeanos, edificios o el río.' },
  { id: 'found', label: 'Fundar', group: 'modo', hint: 'Toca tierra firme para fundar y aplanar tu aldea ahí.' },
  { id: 'build_house', label: 'Casa', group: 'obra', hint: 'Toca el terreno para construir una Vivienda (8 Ma, 3 Pi, 4 Mo).' },
  { id: 'build_wall', label: 'Muralla', group: 'obra', hint: 'Toca casillas contiguas para levantar murallas conectadas sin huecos.' },
  { id: 'build_gate', label: 'Puerta', group: 'obra', hint: 'Toca una casilla para colocar Puerta Fortificada (permite paso aliado).' },
  { id: 'build_lantern', label: 'Farol', group: 'obra', hint: 'Coloca un Farol Medieval con fuego real y luz cálida (2 Ma, 1 Pi).' },
  { id: 'build_market', label: 'Puesto', group: 'obra', hint: 'Coloca un Puesto de Mercado (6 Ma, 1 Pi, 6 Mo).' },
  { id: 'build_smithy', label: 'Herrería', group: 'obra', hint: 'Coloca una Herrería y Armería (6 Ma, 6 Pi, 2 Hi, 12 Mo).' },
  { id: 'build_shrine', label: 'Santuario', group: 'obra', hint: 'Coloca un Santuario del Valle (4 Ma, 10 Pi, 14 Mo).' },
  { id: 'sculpt_flatten', label: 'Aplanar', group: 'terreno', hint: 'Toca el suelo para aplanar una meseta uniforme.' },
  { id: 'sculpt_raise', label: 'Montaña', group: 'terreno', hint: 'Toca repetidamente para elevar colinas y picos nevados.' },
  { id: 'sculpt_lower', label: 'Cavar', group: 'terreno', hint: 'Toca para cavar valles o fosos hasta el nivel del agua.' },
  { id: 'move', label: 'Mover', group: 'gest', hint: 'Toca primero el edificio a mover y luego el nuevo emplazamiento.' },
  { id: 'upgrade', label: 'Mejorar', group: 'gest', hint: 'Toca una Casa (N1-N4) o Muralla/Puerta (N1-N6) para mejorarla.' },
  { id: 'demolish', label: 'Demoler', group: 'gest', hint: 'Toca cualquier edificio, muralla, árbol o roca para quitarlo.' },
];

/**
 * Sleek transient native-mobile Architect Dock for Building, 6-Tier Connected Walls,
 * Terrain Sculpting (Flatten / Mountain / Dig), Village Founding, Moving, Upgrading & Demolishing.
 */
export class BuildBar {
  private readonly rootEl: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private readonly wallRowEl: HTMLDivElement;
  private readonly weatherBtn: HTMLButtonElement;
  private readonly callbacks: BuildBarCallbacks;

  private open = false;
  private activeTool: ArchitectTool = 'explore';
  private wallLevel = 1;
  private movingBuildingLabel = '';

  constructor(mount: HTMLElement, callbacks: BuildBarCallbacks) {
    this.callbacks = callbacks;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'build-dock';
    this.rootEl.setAttribute('aria-label', 'Herramientas de Arquitectura y Terreno');

    const toolsHtml = TOOL_BUTTONS.map(
      (t) =>
        `<button type="button" class="build-chip ${t.id === 'explore' ? 'is-active' : ''}" data-tool="${t.id}">${t.label}</button>`,
    ).join('');

    const wallTiersHtml = WALL_TIERS.map(
      (wt) =>
        `<button type="button" class="wall-tier-chip ${wt.level === 1 ? 'is-active' : ''}" data-wlevel="${wt.level}" title="${wt.name}">N${wt.level} ${wt.name.split(' ').pop() ?? wt.name}</button>`,
    ).join('');

    this.rootEl.innerHTML = `
      <div class="build-dock-top">
        <div class="build-hint" data-k="hint">Toca aldeanos, edificios o el río.</div>
        <div class="build-top-actions">
          <button type="button" class="build-mini-btn" data-act="weather" title="Alternar clima">Clima</button>
          <button type="button" class="build-mini-btn" data-act="close" aria-label="Cerrar arquitectura">Cerrar</button>
        </div>
      </div>
      <div class="wall-tier-row" data-k="wallRow" hidden>${wallTiersHtml}</div>
      <div class="build-chip-strip" data-k="strip">${toolsHtml}</div>
    `;

    mount.appendChild(this.rootEl);

    this.hintEl = this.rootEl.querySelector('[data-k="hint"]') as HTMLDivElement;
    this.wallRowEl = this.rootEl.querySelector('[data-k="wallRow"]') as HTMLDivElement;
    this.weatherBtn = this.rootEl.querySelector('[data-act="weather"]') as HTMLButtonElement;

    this.rootEl.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-tool], [data-wlevel], [data-act]');
      if (!target) return;
      if (target.dataset.act === 'close') {
        this.close();
        this.callbacks.onClose();
      } else if (target.dataset.act === 'weather') {
        this.callbacks.onCycleWeather();
      } else if (target.dataset.tool) {
        this.setTool(target.dataset.tool as ArchitectTool);
        this.callbacks.onSelectTool(this.activeTool);
      } else if (target.dataset.wlevel) {
        this.setWallLevel(Number(target.dataset.wlevel));
        this.callbacks.onSelectWallLevel(this.wallLevel);
      }
    });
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

  toggle(): boolean {
    this.open = !this.open;
    this.rootEl.classList.toggle('is-open', this.open);
    if (!this.open && this.activeTool !== 'explore') {
      this.setTool('explore');
      this.callbacks.onSelectTool('explore');
    }
    return this.open;
  }

  openWithTool(tool: ArchitectTool): void {
    this.open = true;
    this.rootEl.classList.add('is-open');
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
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tool === tool);
    });
    const showWallTiers = tool === 'build_wall' || tool === 'build_gate';
    this.wallRowEl.hidden = !showWallTiers;
    this.refreshHint();
  }

  setWallLevel(level: number): void {
    this.wallLevel = Math.max(1, Math.min(WALL_TIERS.length, level));
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-wlevel]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.wlevel) === this.wallLevel);
    });
    this.refreshHint();
  }

  updateWeather(snapshot: WorldSnapshot): void {
    const label = WEATHER_LABELS[snapshot.weather] ?? 'Despejado';
    this.weatherBtn.textContent = label;
    this.weatherBtn.classList.toggle(
      'is-active',
      snapshot.weather === WeatherKind.Rain || snapshot.weather === WeatherKind.Storm,
    );
  }

  private refreshHint(): void {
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
        this.hintEl.textContent = `${tier.name} (${parts.join(', ') || 'Gratis'}): toca casillas para unir muralla.`;
        return;
      }
    }
    const found = TOOL_BUTTONS.find((t) => t.id === this.activeTool);
    this.hintEl.textContent = found ? found.hint : '';
  }
}

import { RESOURCES, ResourceId, SEASON_LABELS, WEATHER_LABELS, WeatherKind } from '../core/constants.ts';
import type { WorldSnapshot } from '../core/types.ts';

export interface HudCallbacks {
  onCycleSpeed: () => void;
  onRecenter: () => void;
  onToggleSpaceOrbit: () => void;
  onToggleBuildDock: () => void;
  onToggleKingdomDrawer: () => void;
}

function formatClock(dayTime: number): string {
  const totalMins = Math.floor(((dayTime % 1) + 1) % 1 * 24 * 60);
  const hh = Math.floor(totalMins / 60).toString().padStart(2, '0');
  const mm = (Math.floor(totalMins % 60 / 10) * 10).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

export class HudController {
  private readonly topBar: HTMLElement;
  private readonly leftCapsule: HTMLButtonElement;
  private readonly rightCapsule: HTMLDivElement;
  private readonly popover: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly recenterBtn: HTMLButtonElement;
  private readonly spaceBtn: HTMLButtonElement;
  private readonly buildBtn: HTMLButtonElement;
  private readonly kingdomBtn: HTMLButtonElement;

  private readonly popVal: HTMLSpanElement;
  private readonly foodVal: HTMLSpanElement;
  private readonly woodVal: HTMLSpanElement;
  private readonly coinVal: HTMLSpanElement;

  private readonly clockVal: HTMLSpanElement;
  private readonly seasonVal: HTMLSpanElement;
  private readonly speedBtn: HTMLButtonElement;

  private readonly popTitle: HTMLHeadingElement;
  private readonly popSub: HTMLSpanElement;
  private readonly popGrid: HTMLDivElement;

  private popoverOpen = false;
  private lastToastTick = -1;
  private toastTimer = 0;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.topBar = document.createElement('div');
    this.topBar.className = 'hud-top-bar';

    // Top-Left Capsule (Settlement crest + population + compact tabular resources)
    this.leftCapsule = document.createElement('button');
    this.leftCapsule.type = 'button';
    this.leftCapsule.className = 'hud-capsule hud-capsule-btn';
    this.leftCapsule.setAttribute('aria-label', 'Resumen de recursos de la villa');
    this.leftCapsule.setAttribute('aria-expanded', 'false');
    this.leftCapsule.innerHTML = `
      <span class="hud-crest" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M12 3L4 7v6c0 4.5 3.4 7.7 8 9 4.6-1.3 8-4.5 8-9V7l-8-4z"/>
          <path d="M9 12l2 2 4-4"/>
        </svg>
      </span>
      <span class="hud-metrics-row">
        <span class="hud-stat"><span class="hud-stat-label">Pob</span><span class="hud-stat-val" data-k="pop">16</span></span>
        <span class="hud-divider"></span>
        <span class="hud-stat"><span class="hud-stat-label">Ví</span><span class="hud-stat-val" data-k="food">0</span></span>
        <span class="hud-stat hide-narrow"><span class="hud-stat-label">Ma</span><span class="hud-stat-val" data-k="wood">0</span></span>
        <span class="hud-stat"><span class="hud-stat-label">CV</span><span class="hud-stat-val" data-k="coin">0</span></span>
      </span>
    `;

    // Top-Right Capsule (Day/night clock, season badge, single-tap speed cycler)
    this.rightCapsule = document.createElement('div');
    this.rightCapsule.className = 'hud-capsule';
    this.rightCapsule.innerHTML = `
      <span class="hud-clock-group">
        <span class="hud-stat-val" data-k="clock">D1 08:00</span>
        <span class="hud-season" data-k="season">Primavera</span>
      </span>
      <button type="button" class="speed-btn" data-k="speed" aria-label="Cambiar velocidad de simulación">1x</button>
    `;

    this.topBar.append(this.leftCapsule, this.rightCapsule);

    // Transient Resource Breakdown Popover
    this.popover = document.createElement('div');
    this.popover.className = 'resource-popover';
    this.popover.innerHTML = `
      <div class="popover-head">
        <h2 class="popover-title" data-k="ptitle">Valdecuervo</h2>
        <span class="popover-sub" data-k="psub">Barrio 1</span>
      </div>
      <div class="res-grid" data-k="pgrid"></div>
    `;

    // Bottom-Left Centrar Button (48 x 48 px)
    this.recenterBtn = document.createElement('button');
    this.recenterBtn.type = 'button';
    this.recenterBtn.className = 'hud-corner-btn hud-corner-left';
    this.recenterBtn.setAttribute('aria-label', 'Centrar cámara');
    this.recenterBtn.title = 'Centrar';
    this.recenterBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="12" r="7"/>
        <circle cx="12" cy="12" r="2"/>
        <path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>
      </svg>
    `;

    // Bottom-Left Orbital Planet / JordGlob Space View Toggle (48 x 48 px)
    this.spaceBtn = document.createElement('button');
    this.spaceBtn.type = 'button';
    this.spaceBtn.className = 'hud-corner-btn hud-corner-space';
    this.spaceBtn.setAttribute('aria-label', 'Vista espacial del planeta');
    this.spaceBtn.title = 'Órbita Espacial';
    this.spaceBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="12" cy="12" r="9"/>
        <ellipse cx="12" cy="12" rx="4" ry="9"/>
        <path d="M3.6 9h16.8M3.6 15h16.8"/>
      </svg>
    `;

    // Bottom-Right Architect Build/Sculpt Toggle (48 x 48 px, tucked beside Reino)
    this.buildBtn = document.createElement('button');
    this.buildBtn.type = 'button';
    this.buildBtn.className = 'hud-corner-btn hud-corner-build';
    this.buildBtn.setAttribute('aria-label', 'Construir y esculpir terreno');
    this.buildBtn.title = 'Arquitectura';
    this.buildBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
      </svg>
    `;

    // Bottom-Right Reino Button (48 x 48 px)
    this.kingdomBtn = document.createElement('button');
    this.kingdomBtn.type = 'button';
    this.kingdomBtn.className = 'hud-corner-btn hud-corner-right';
    this.kingdomBtn.setAttribute('aria-label', 'Abrir Reino');
    this.kingdomBtn.title = 'Reino';
    this.kingdomBtn.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M3 18h18v2H3zM4 16l2-9 6 4 6-4 2 9H4z"/>
      </svg>
    `;

    // Transient Placement & Action Feedback Toast (never blocks touch!)
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'action-toast';
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');

    root.append(this.topBar, this.toastEl, this.popover, this.recenterBtn, this.spaceBtn, this.buildBtn, this.kingdomBtn);

    this.popVal = this.leftCapsule.querySelector('[data-k="pop"]') as HTMLSpanElement;
    this.foodVal = this.leftCapsule.querySelector('[data-k="food"]') as HTMLSpanElement;
    this.woodVal = this.leftCapsule.querySelector('[data-k="wood"]') as HTMLSpanElement;
    this.coinVal = this.leftCapsule.querySelector('[data-k="coin"]') as HTMLSpanElement;
    this.clockVal = this.rightCapsule.querySelector('[data-k="clock"]') as HTMLSpanElement;
    this.seasonVal = this.rightCapsule.querySelector('[data-k="season"]') as HTMLSpanElement;
    this.speedBtn = this.rightCapsule.querySelector('[data-k="speed"]') as HTMLButtonElement;
    this.popTitle = this.popover.querySelector('[data-k="ptitle"]') as HTMLHeadingElement;
    this.popSub = this.popover.querySelector('[data-k="psub"]') as HTMLSpanElement;
    this.popGrid = this.popover.querySelector('[data-k="pgrid"]') as HTMLDivElement;

    this.leftCapsule.addEventListener('click', () => {
      this.popoverOpen = !this.popoverOpen;
      this.popover.classList.toggle('is-open', this.popoverOpen);
      this.leftCapsule.setAttribute('aria-expanded', String(this.popoverOpen));
    });

    this.speedBtn.addEventListener('click', () => callbacks.onCycleSpeed());
    this.recenterBtn.addEventListener('click', () => callbacks.onRecenter());
    this.spaceBtn.addEventListener('click', () => callbacks.onToggleSpaceOrbit());
    this.buildBtn.addEventListener('click', () => {
      this.closePopover();
      callbacks.onToggleBuildDock();
    });
    this.kingdomBtn.addEventListener('click', () => {
      this.closePopover();
      callbacks.onToggleKingdomDrawer();
    });
  }

  setBuildActive(active: boolean): void {
    this.buildBtn.classList.toggle('is-active', active);
  }

  setSpaceActive(active: boolean): void {
    this.spaceBtn.classList.toggle('is-active', active);
  }

  closePopover(): void {
    if (!this.popoverOpen) return;
    this.popoverOpen = false;
    this.popover.classList.remove('is-open');
    this.leftCapsule.setAttribute('aria-expanded', 'false');
  }

  update(snapshot: WorldSnapshot): void {
    const foodTotal =
      (snapshot.totalStock[ResourceId.Comida] ?? 0) +
      (snapshot.totalStock[ResourceId.Carne] ?? 0) +
      (snapshot.totalStock[ResourceId.Pescado] ?? 0);
    const woodTotal = snapshot.totalStock[ResourceId.Madera] ?? 0;
    const coinTotal = snapshot.totalStock[ResourceId.Monedas] ?? 0;

    this.popVal.textContent = String(snapshot.population);
    this.foodVal.textContent = String(foodTotal);
    this.woodVal.textContent = String(woodTotal);
    this.coinVal.textContent = String(coinTotal);

    const cal = snapshot.calendar;
    this.clockVal.textContent = cal
      ? `${cal.weekdayName} ${cal.dayOfMonth} ${cal.monthName} · ${cal.clockText}`
      : `D${snapshot.day} ${formatClock(snapshot.dayTime)}`;
    const seasonName = SEASON_LABELS[snapshot.season] ?? 'Primavera';
    const yearTag = cal ? `A${cal.year} · ` : '';
    const weatherSuffix =
      snapshot.weather === WeatherKind.Rain || snapshot.weather === WeatherKind.Storm
        ? ` · ${WEATHER_LABELS[snapshot.weather]}`
        : '';
    const holidaySuffix = snapshot.isHoliday ? ' · Fiesta' : '';
    const powerSuffix = snapshot.powerGridOnline ? ' · Luz ON' : '';
    const offlineSuffix = typeof navigator !== 'undefined' && navigator.onLine === false ? ' · Offline' : '';
    this.seasonVal.textContent = `${yearTag}${seasonName}${weatherSuffix}${holidaySuffix}${powerSuffix}${offlineSuffix}`;

    const speedLabel = snapshot.speed === 0 ? 'Pausa' : `${snapshot.speed}x`;
    this.speedBtn.textContent = speedLabel;
    this.speedBtn.classList.toggle('is-paused', snapshot.speed === 0);

    // Clear placement/action feedback toast so the player always knows why a build succeeded or failed!
    if (snapshot.actionFeedback && snapshot.actionFeedback.id !== this.lastToastTick) {
      this.lastToastTick = snapshot.actionFeedback.id;
      this.toastEl.textContent = snapshot.actionFeedback.text;
      this.toastEl.classList.toggle('is-ok', snapshot.actionFeedback.tone === 'ok');
      this.toastEl.classList.toggle('is-error', snapshot.actionFeedback.tone !== 'ok');
      this.toastEl.classList.add('is-visible');
      if (this.toastTimer) window.clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => {
        this.toastEl.classList.remove('is-visible');
      }, 3400);
    }

    if (this.popoverOpen) {
      this.popTitle.textContent = snapshot.settlementName;
      const gridTxt = snapshot.powerGridOnline ? `Luz ${snapshot.powerFuelPct}%` : 'Luz OFF';
      const healthTxt = snapshot.sickCount > 0 ? ` · ${snapshot.sickCount} enferm.` : '';
      const jailTxt = snapshot.prisonerCount > 0 ? ` · ${snapshot.prisonerCount} presos` : '';
      this.popSub.textContent = `Barrio ${snapshot.wardLevel} · ${snapshot.currencyValue.toFixed(2)} ${snapshot.currencySymbol} · ${gridTxt}${healthTxt}${jailTxt}`;
      this.popGrid.innerHTML = RESOURCES.map((name, idx) => {
        const val = snapshot.totalStock[idx] ?? 0;
        return `<div class="res-cell"><span class="res-cell-name">${name}</span><span class="mono-num">${val}</span></div>`;
      }).join('');
    }
  }

  /**
   * Computes exact screen area covered by persistent HUD elements (for empirical < 8% verification).
   */
  measurePersistentHudAreaPx(): number {
    const rects = [
      this.leftCapsule.getBoundingClientRect(),
      this.rightCapsule.getBoundingClientRect(),
      this.recenterBtn.getBoundingClientRect(),
      this.spaceBtn.getBoundingClientRect(),
      this.buildBtn.getBoundingClientRect(),
      this.kingdomBtn.getBoundingClientRect(),
    ];
    let total = 0;
    for (const r of rects) {
      total += Math.max(0, r.width) * Math.max(0, r.height);
    }
    return Math.round(total);
  }
}

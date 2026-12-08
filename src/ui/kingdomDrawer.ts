import {
  DIPLOMACY_STANCES,
  MAX_CHOSEN,
  RELIGIONS,
  RELIGION_DESCRIPTIONS,
  RESOURCES,
  ReligionId,
  ResourceId,
  TOWN_PLAN_LABELS,
  TownPlanId,
} from '../core/constants.ts';
import type { VoiceEngineMode } from '../art/simlishVoice.ts';
import type { LlmConfig, WorldSnapshot } from '../core/types.ts';

type DrawerTab = 'cronica' | 'mercado' | 'fe' | 'edictos' | 'ajustes';

export interface KingdomDrawerCallbacks {
  onSetMayorPlan: (plan: TownPlanId) => void;
  onSetTaxRate: (taxRate: number) => void;
  onExpandWard: () => void;
  onDeclareHoliday: () => void;
  onSetReligion: (religion: ReligionId) => void;
  onFocusCitizen: (citizenId: number) => void;
  onLaunchMineExpedition: () => void;
  onTriggerRaid: () => void;
  onSaveNow: () => Promise<string>;
  onLoadNow: () => Promise<string>;
  onCloudUpload: (syncCode: string) => Promise<string>;
  onCloudDownload: (syncCode: string) => Promise<string>;
  onExportJson: () => Promise<string>;
  onImportJson: (rawJson: string) => Promise<string>;
  getWorldSyncCode: () => string;
  onUpdateVoiceConfig: (mode: VoiceEngineMode, elevenKey: string) => void;
  getVoiceConfig: () => { mode: VoiceEngineMode; elevenKey: string };
  onResetWorld: () => void;
  onToggleAudio: () => boolean;
  onUpdateLlmConfig: (config: LlmConfig) => Promise<void>;
  getLlmConfig: () => LlmConfig;
  getLlmSource: () => 'remote' | 'local';
  isAudioMuted: () => boolean;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export class KingdomDrawer {
  private readonly drawer: HTMLElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly callbacks: KingdomDrawerCallbacks;

  private open = false;
  private activeTab: DrawerTab = 'cronica';
  private lightChronicle = false;
  private statusMessage = '';
  private lastSnapshot: WorldSnapshot | null = null;
  private lastRenderSig = '';

  constructor(root: HTMLElement, callbacks: KingdomDrawerCallbacks) {
    this.callbacks = callbacks;

    this.drawer = document.createElement('aside');
    this.drawer.className = 'kingdom-drawer';
    this.drawer.setAttribute('aria-label', 'Panel del Reino');
    this.drawer.innerHTML = `
      <div class="drawer-header">
        <h2 class="drawer-title">Reino</h2>
        <button type="button" class="icon-close-btn" data-act="close" aria-label="Cerrar Reino">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>
      <div class="drawer-tabs drawer-tabs-5" role="tablist">
        <button type="button" class="drawer-tab is-active" data-tab="cronica" role="tab">Crónica</button>
        <button type="button" class="drawer-tab" data-tab="mercado" role="tab">Mercado</button>
        <button type="button" class="drawer-tab" data-tab="fe" role="tab">Fe</button>
        <button type="button" class="drawer-tab" data-tab="edictos" role="tab">Edictos</button>
        <button type="button" class="drawer-tab" data-tab="ajustes" role="tab">Ajustes</button>
      </div>
      <div class="drawer-body" data-k="body"></div>
    `;

    root.appendChild(this.drawer);

    this.tabsEl = this.drawer.querySelector('.drawer-tabs') as HTMLDivElement;
    this.bodyEl = this.drawer.querySelector('[data-k="body"]') as HTMLDivElement;

    this.drawer.querySelector('[data-act="close"]')?.addEventListener('click', () => this.close());

    this.tabsEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = (btn.dataset.tab as DrawerTab) ?? 'cronica';
        this.tabsEl.querySelectorAll('.drawer-tab').forEach((el) => el.classList.remove('is-active'));
        btn.classList.add('is-active');
        this.lastRenderSig = '';
        this.renderBody(true);
      });
    });
  }

  toggle(snapshot: WorldSnapshot | null): void {
    this.lastSnapshot = snapshot;
    this.open = !this.open;
    this.drawer.classList.toggle('is-open', this.open);
    if (this.open) {
      this.lastRenderSig = '';
      this.renderBody(true);
    }
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.drawer.classList.remove('is-open');
    this.lastRenderSig = '';
  }

  isOpen(): boolean {
    return this.open;
  }

  update(snapshot: WorldSnapshot): void {
    this.lastSnapshot = snapshot;
    if (this.open && this.activeTab !== 'ajustes') {
      this.renderBody(false);
    }
  }

  private computeSig(snap: WorldSnapshot): string {
    if (this.activeTab === 'cronica') {
      const firstTick = snap.chronicle[0]?.tick ?? -1;
      const tribeSig = snap.tribes.map((t) => `${t.stance}:${t.stanceScore}`).join(',');
      return `cron:${this.lightChronicle}:${snap.chronicle.length}:${firstTick}:${tribeSig}:${snap.activeRaidCount}`;
    }
    if (this.activeTab === 'mercado') {
      const lastMove = snap.recentLedger[0]?.tick ?? -1;
      return `mkt:${this.lightChronicle}:${snap.treasury.join(',')}:${snap.marketStock.join(',')}:${snap.marketPrices.join(',')}:${snap.currencyValue}:${snap.powerGridOnline}:${snap.powerFuelPct}:${lastMove}`;
    }
    if (this.activeTab === 'fe') {
      return `fe:${snap.faith}:${snap.dominantReligion}:${snap.religionCounts.join(',')}:${snap.chosenIds.join(',')}:${snap.expeditionActive}:${snap.activeRaidCount}`;
    }
    if (this.activeTab === 'edictos') {
      return `edi:${snap.mayorPlan}:${snap.taxRate}:${snap.wardLevel}:${snap.frontierHomesteads}:${snap.canExpandWard}:${snap.isHoliday}`;
    }
    return `aju:${this.statusMessage}:${this.callbacks.getLlmSource()}`;
  }

  private renderBody(force = false): void {
    const snap = this.lastSnapshot;
    if (!snap) return;

    const sig = this.computeSig(snap);
    if (!force && sig === this.lastRenderSig) return;
    this.lastRenderSig = sig;

    const applyLight = this.lightChronicle && (this.activeTab === 'cronica' || this.activeTab === 'mercado');
    this.drawer.classList.toggle('theme-light', applyLight);

    if (this.activeTab === 'cronica') {
      const tribeRows = snap.tribes
        .map(
          (t) =>
            `<div class="res-cell"><span class="res-cell-name">${escapeHtml(t.name)}</span><span class="tag">${DIPLOMACY_STANCES[t.stance]} (${t.stanceScore})</span></div>`,
        )
        .join('');
      const raidNote =
        snap.activeRaidCount > 0
          ? `<div class="chronicle-item tone-negative">Alerta activa: ${snap.activeRaidCount} saqueadores en el valle.</div>`
          : '';
      const entries = snap.chronicle
        .slice(0, 14)
        .map(
          (c) =>
            `<div class="chronicle-item tone-${c.tone}"><span class="chronicle-day">D${c.day}</span>${escapeHtml(c.text)}</div>`,
        )
        .join('');

      this.bodyEl.innerHTML = `
        <div class="setting-row-inline">
          <span class="section-kicker">Diplomacia y sucesos</span>
          <button type="button" class="action-btn" data-act="toggleTheme">${this.lightChronicle ? 'Tema oscuro' : 'Tema claro'}</button>
        </div>
        ${raidNote}
        ${tribeRows}
        ${entries || '<div class="chronicle-item">La crónica aguarda los primeros sucesos.</div>'}
      `;
      this.bodyEl.querySelector('[data-act="toggleTheme"]')?.addEventListener('click', () => {
        this.lightChronicle = !this.lightChronicle;
        this.renderBody(true);
      });
      return;
    }

    if (this.activeTab === 'mercado') {
      const rows = RESOURCES.map((name, idx) => {
        const treas = snap.treasury[idx] ?? 0;
        const mkt = snap.marketStock[idx] ?? 0;
        const price = snap.marketPrices[idx] ?? 1;
        return `
          <tr>
            <td>${name}</td>
            <td class="num">${treas}</td>
            <td class="num">${mkt}</td>
            <td class="num">${idx === ResourceId.Monedas ? '—' : `${price} ${snap.currencySymbol}`}</td>
          </tr>
        `;
      }).join('');

      const recentMoves = snap.recentLedger
        .slice(0, 6)
        .map(
          (l) =>
            `<div class="chronicle-item"><span class="chronicle-day">${RESOURCES[l.resource]} ×${l.amount}</span>${escapeHtml(l.reason)}</div>`,
        )
        .join('');

      const cvCls = snap.currencyValue >= 1.05 ? 'tag-positive' : snap.currencyValue < 0.9 ? 'tag-negative' : 'tag-accent';
      const powerCls = snap.powerGridOnline ? 'tag-positive' : 'tag-caution';
      const powerLabel = snap.powerGridOnline ? `Activa · ${snap.powerFuelPct}% Gasolina` : `Apagada · ${snap.powerFuelPct}%`;

      this.bodyEl.innerHTML = `
        <div class="setting-row-inline">
          <span class="section-kicker">Economía regional y red eléctrica</span>
          <button type="button" class="action-btn" data-act="toggleTheme">${this.lightChronicle ? 'Tema oscuro' : 'Tema claro'}</button>
        </div>
        <div class="res-cell">
          <span class="res-cell-name">Corona de Valdecuervo (${snap.currencySymbol})</span>
          <span class="tag ${cvCls} mono-num">${snap.currencyValue.toFixed(2)} ${snap.currencySymbol}</span>
        </div>
        <div class="res-cell">
          <span class="res-cell-name">Red Eléctrica</span>
          <span class="tag ${powerCls}">${powerLabel}</span>
        </div>
        <table class="ledger-table">
          <thead><tr><th>Bien</th><th class="num">Arca</th><th class="num">Lonja</th><th class="num">Precio</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="section-kicker">Últimos asientos del libro mayor</div>
        ${recentMoves || '<div class="chronicle-item">Sin transacciones recientes.</div>'}
      `;
      this.bodyEl.querySelector('[data-act="toggleTheme"]')?.addEventListener('click', () => {
        this.lightChronicle = !this.lightChronicle;
        this.renderBody(true);
      });
      return;
    }

    if (this.activeTab === 'fe') {
      const chosenRows =
        snap.chosenIds.length > 0
          ? snap.chosenIds
              .map((id) => {
                const c = snap.citizens.find((it) => it.id === id);
                if (!c) return '';
                return `<div class="res-cell"><span class="res-cell-name">${escapeHtml(c.name)}</span><button type="button" class="action-btn" data-focus-cid="${c.id}">Poderes</button></div>`;
              })
              .join('')
          : '<div class="chronicle-item">Toca cualquier habitante en el mapa y elige «Nombrar Elegido» (máximo 2) para darle poderes.</div>';

      const relBtns = ([ReligionId.CultoDelAlba, ReligionId.SendaDelRoble, ReligionId.OrdenDelHierro] as const)
        .map(
          (rid) =>
            `<button type="button" class="edict-btn ${snap.dominantReligion === rid ? 'is-selected' : ''}" data-rel="${rid}" title="${escapeHtml(RELIGION_DESCRIPTIONS[rid])}">
              ${RELIGIONS[rid]} (${snap.religionCounts[rid]})
            </button>`,
        )
        .join('');

      this.bodyEl.innerHTML = `
        <div class="setting-row-inline">
          <span class="section-kicker">Elegidos al mando (${snap.chosenIds.length}/${MAX_CHOSEN})</span>
          <span class="tag tag-caution mono-num">Fe ${snap.faith}</span>
        </div>
        ${chosenRows}
        <div class="section-kicker">Doctrinas y Religiones del Santuario</div>
        <div class="edict-grid">${relBtns}</div>
        <div class="section-kicker">Minas, Carruaje y Frontera</div>
        <div class="edict-grid">
          <button type="button" class="action-btn is-primary" data-act="launchExp" ${snap.expeditionActive ? 'disabled' : ''}>
            ${snap.expeditionActive ? 'Expedición en curso' : 'Enviar carruaje a mina'}
          </button>
          <button type="button" class="action-btn" data-act="triggerRaid">
            ${snap.activeRaidCount > 0 ? `Saqueadores (${snap.activeRaidCount})` : 'Simular incursión'}
          </button>
        </div>
      `;

      this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-focus-cid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onFocusCitizen(Number(btn.dataset.focusCid ?? -1));
          this.close();
        });
      });
      this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-rel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onSetReligion(Number(btn.dataset.rel) as ReligionId);
        });
      });
      this.bodyEl.querySelector('[data-act="launchExp"]')?.addEventListener('click', () => {
        this.callbacks.onLaunchMineExpedition();
        this.close();
      });
      this.bodyEl.querySelector('[data-act="triggerRaid"]')?.addEventListener('click', () => {
        this.callbacks.onTriggerRaid();
        this.close();
      });
      return;
    }

    if (this.activeTab === 'edictos') {
      const plans: TownPlanId[] = [
        TownPlanId.Construccion,
        TownPlanId.Pesca,
        TownPlanId.Cercar,
        TownPlanId.Fiesta,
        TownPlanId.Guardia,
        TownPlanId.Ninguno,
      ];
      const planBtns = plans
        .map(
          (p) =>
            `<button type="button" class="edict-btn ${snap.mayorPlan === p ? 'is-selected' : ''}" data-plan="${p}">${TOWN_PLAN_LABELS[p]}</button>`,
        )
        .join('');

      this.bodyEl.innerHTML = `
        <div class="section-kicker">Plan del Concejo</div>
        <div class="edict-grid">${planBtns}</div>
        <div class="setting-row">
          <div class="setting-row-inline">
            <span class="section-kicker">Tributo dentro de la empalizada</span>
            <span class="mono-num" data-k="taxLabel">${snap.taxRate}%</span>
          </div>
          <input type="range" min="0" max="25" step="1" value="${snap.taxRate}" data-k="taxRange" aria-label="Tasa de tributo municipal" />
        </div>
        <div class="setting-row">
          <div class="section-kicker">Días Festivos y Vino (${snap.isHoliday ? escapeHtml(snap.holidayName) : 'Jornada laboral'})</div>
          <button type="button" class="action-btn is-primary" data-act="holiday">
            ${snap.isHoliday ? 'Fiesta en curso · Prolongar brindis' : 'Declarar Día de Fiesta (Vino y descanso)'}
          </button>
        </div>
        <div class="setting-row">
          <div class="section-kicker">Expansión orgánica de barrios (Granjas fuera: ${snap.frontierHomesteads})</div>
          <button type="button" class="action-btn is-primary" data-act="expand" ${snap.canExpandWard ? '' : 'disabled'}>
            Incorporar Barrio ${snap.wardLevel + 1} (24 Madera, 10 Piedra)
          </button>
        </div>
      `;

      this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-plan]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.callbacks.onSetMayorPlan(Number(btn.dataset.plan) as TownPlanId);
          this.close();
        });
      });

      const range = this.bodyEl.querySelector<HTMLInputElement>('[data-k="taxRange"]');
      const label = this.bodyEl.querySelector<HTMLSpanElement>('[data-k="taxLabel"]');
      range?.addEventListener('input', () => {
        if (label) label.textContent = `${range.value}%`;
      });
      range?.addEventListener('change', () => {
        this.callbacks.onSetTaxRate(Number(range.value));
      });

      this.bodyEl.querySelector('[data-act="holiday"]')?.addEventListener('click', () => {
        this.callbacks.onDeclareHoliday();
        this.close();
      });
      this.bodyEl.querySelector('[data-act="expand"]')?.addEventListener('click', () => {
        this.callbacks.onExpandWard();
        this.close();
      });
      return;
    }

    // Ajustes tab
    const cfg = this.callbacks.getLlmConfig();
    const muted = this.callbacks.isAudioMuted();
    const aiSource = this.callbacks.getLlmSource();
    const syncCode = this.callbacks.getWorldSyncCode();
    const voiceCfg = this.callbacks.getVoiceConfig();
    const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;

    this.bodyEl.innerHTML = `
      <div class="section-kicker">Partida local y modo sin internet (PWA)</div>
      <div class="edict-grid">
        <button type="button" class="action-btn is-primary" data-act="save">Guardar local</button>
        <button type="button" class="action-btn" data-act="load">Cargar local</button>
        <button type="button" class="action-btn" data-act="audio">${muted ? 'Activar sonido' : 'Silenciar'}</button>
        <button type="button" class="action-btn" data-act="reset">Nueva villa</button>
      </div>
      <div class="status-banner" data-k="status">${escapeHtml(this.statusMessage)}</div>

      <div class="setting-row-inline">
        <span class="section-kicker">Nube Supabase (PC ↔ Teléfono)</span>
        <span class="tag ${isOnline ? 'tag-positive' : 'tag-caution'}">${isOnline ? 'En línea' : 'Offline listo'}</span>
      </div>
      <div class="setting-row">
        <label class="res-cell-name" for="sync-code">Código de tu Mundo (usa el mismo en PC y móvil)</label>
        <input id="sync-code" class="text-input mono-num" type="text" maxlength="12" value="${escapeHtml(syncCode)}" placeholder="Ej. VC492A" />
      </div>
      <div class="edict-grid">
        <button type="button" class="action-btn is-primary" data-act="cloudUp">Subir a Nube</button>
        <button type="button" class="action-btn" data-act="cloudDown">Cargar de Nube</button>
        <button type="button" class="action-btn" data-act="exportJson">Exportar JSON</button>
        <button type="button" class="action-btn" data-act="importJson">Importar JSON</button>
      </div>
      <input type="file" id="import-json-file" accept=".json,application/json" hidden />

      <div class="setting-row-inline">
        <span class="section-kicker">Voces en Idioma Valdecuervo (Simlish / ElevenLabs)</span>
        <span class="tag tag-accent">${voiceCfg.mode === 'elevenlabs' ? 'ElevenLabs' : 'Simlish Offline'}</span>
      </div>
      <div class="edict-grid">
        <button type="button" class="edict-btn ${voiceCfg.mode === 'simlish' ? 'is-selected' : ''}" data-vmode="simlish">Simlish (Offline)</button>
        <button type="button" class="edict-btn ${voiceCfg.mode === 'elevenlabs' ? 'is-selected' : ''}" data-vmode="elevenlabs">ElevenLabs (Voz IA)</button>
      </div>
      <div class="setting-row">
        <label class="res-cell-name" for="el-key">Clave ElevenLabs (opcional, o desde Vercel Env)</label>
        <input id="el-key" class="text-input" type="password" value="${escapeHtml(voiceCfg.elevenKey)}" placeholder="sk_... (vacío usa el servidor)" />
      </div>
      <button type="button" class="action-btn" data-act="saveVoice">Guardar configuración de voces</button>

      <div class="setting-row-inline">
        <span class="section-kicker">Orquestador IA (TokenRouter)</span>
        <span class="tag ${aiSource === 'remote' ? 'tag-positive' : 'tag-accent'}">${aiSource === 'remote' ? 'IA Remota Activa' : 'Proxy / Local Listo'}</span>
      </div>
      <div class="setting-row">
        <label class="res-cell-name" for="llm-base">Endpoint API</label>
        <input id="llm-base" class="text-input" type="text" value="${escapeHtml(cfg.apiBase)}" />
      </div>
      <div class="setting-row">
        <label class="res-cell-name" for="llm-model">Modelo</label>
        <input id="llm-model" class="text-input" type="text" value="${escapeHtml(cfg.model)}" />
      </div>
      <div class="setting-row">
        <label class="res-cell-name" for="llm-key">Clave API opcional (el proxy servidor ya autentica)</label>
        <input id="llm-key" class="text-input" type="password" value="${escapeHtml(cfg.apiKey)}" placeholder="Vacío = usa el servidor seguro" />
      </div>
      <button type="button" class="action-btn" data-act="saveLlm">Aplicar configuración IA</button>
    `;

    const setStatus = (txt: string): void => {
      this.statusMessage = txt;
      const el = this.bodyEl.querySelector('[data-k="status"]');
      if (el) el.textContent = txt;
    };

    this.bodyEl.querySelector('[data-act="save"]')?.addEventListener('click', () => {
      void this.callbacks.onSaveNow().then(setStatus);
    });
    this.bodyEl.querySelector('[data-act="load"]')?.addEventListener('click', () => {
      void this.callbacks.onLoadNow().then(setStatus);
    });
    this.bodyEl.querySelector('[data-act="cloudUp"]')?.addEventListener('click', () => {
      const code = (this.bodyEl.querySelector('#sync-code') as HTMLInputElement).value.trim();
      setStatus('Subiendo mundo a Supabase...');
      void this.callbacks.onCloudUpload(code).then(setStatus);
    });
    this.bodyEl.querySelector('[data-act="cloudDown"]')?.addEventListener('click', () => {
      const code = (this.bodyEl.querySelector('#sync-code') as HTMLInputElement).value.trim();
      setStatus('Descargando mundo desde Supabase...');
      void this.callbacks.onCloudDownload(code).then(setStatus);
    });
    this.bodyEl.querySelector('[data-act="exportJson"]')?.addEventListener('click', () => {
      void this.callbacks.onExportJson().then(setStatus);
    });
    const fileInput = this.bodyEl.querySelector('#import-json-file') as HTMLInputElement | null;
    this.bodyEl.querySelector('[data-act="importJson"]')?.addEventListener('click', () => {
      fileInput?.click();
    });
    fileInput?.addEventListener('change', () => {
      const f = fileInput.files?.[0];
      if (!f) return;
      void f.text().then((raw) => this.callbacks.onImportJson(raw)).then(setStatus);
    });
    let selectedVoiceMode: VoiceEngineMode = voiceCfg.mode;
    this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-vmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedVoiceMode = btn.dataset.vmode === 'elevenlabs' ? 'elevenlabs' : 'simlish';
        this.bodyEl.querySelectorAll('[data-vmode]').forEach((el) => el.classList.remove('is-selected'));
        btn.classList.add('is-selected');
      });
    });
    this.bodyEl.querySelector('[data-act="saveVoice"]')?.addEventListener('click', () => {
      const key = (this.bodyEl.querySelector('#el-key') as HTMLInputElement).value.trim();
      this.callbacks.onUpdateVoiceConfig(selectedVoiceMode, key);
      setStatus(
        selectedVoiceMode === 'elevenlabs'
          ? 'Voces ElevenLabs activadas (con respaldo Simlish offline).'
          : 'Voces Simlish offline activadas.',
      );
    });
    this.bodyEl.querySelector('[data-act="audio"]')?.addEventListener('click', () => {
      const nowMuted = this.callbacks.onToggleAudio();
      const btn = this.bodyEl.querySelector('[data-act="audio"]');
      if (btn) btn.textContent = nowMuted ? 'Activar sonido' : 'Silenciar';
    });
    this.bodyEl.querySelector('[data-act="reset"]')?.addEventListener('click', () => {
      this.callbacks.onResetWorld();
      this.close();
    });
    this.bodyEl.querySelector('[data-act="saveLlm"]')?.addEventListener('click', () => {
      const apiBase = (this.bodyEl.querySelector('#llm-base') as HTMLInputElement).value.trim() || '/api/llm/v1';
      const model = (this.bodyEl.querySelector('#llm-model') as HTMLInputElement).value.trim();
      const apiKey = (this.bodyEl.querySelector('#llm-key') as HTMLInputElement).value.trim();
      void this.callbacks
        .onUpdateLlmConfig({ apiBase, model, apiKey, enabled: apiBase.startsWith('/') || apiKey.length > 0 })
        .then(() => setStatus('Configuración IA actualizada.'));
    });
  }
}

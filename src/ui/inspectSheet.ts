import {
  BODY_BUILD_LABELS,
  BUILDING_LABELS,
  BuildingKind,
  CHOSEN_POWERS,
  CITIZEN_ACTIVITY_LABELS,
  ChosenPowerId,
  CitizenActivity,
  DIPLOMACY_STANCES,
  DiplomacyId,
  EMOTIONS,
  EmotionId,
  HELD_ITEM_LABELS,
  HOUSE_TIERS,
  ILLNESS_LABELS,
  INTENTION_LABELS,
  IllnessId,
  LIFE_STAGE_LABELS,
  LIVESTOCK_BENEFITS,
  LIVESTOCK_LABELS,
  MAX_CHOSEN,
  PetSpecies,
  RELIGIONS,
  RESOURCES,
  ROLES,
  SexAge,
  TOWNHALL_TIERS,
  WALL_TIERS,
  WATCHTOWER_TIERS,
  WEAPONS,
  WildlifeSpecies,
} from '../core/constants.ts';
import type { SelectionTarget, WorldSnapshot } from '../core/types.ts';

export interface InspectSheetCallbacks {
  onDismiss: () => void;
  onSendChat: (target: SelectionTarget, message: string) => Promise<{ reply: string; source: 'remote' | 'local' }>;
  onGiftTribe: (tribeId: number) => void;
  onToggleChosen: (citizenId: number) => void;
  onCastChosenPower: (citizenId: number, power: ChosenPowerId) => void;
  onUpgradeBuilding: (buildingId: number) => void;
  onStartMoveBuilding: (buildingId: number, label: string) => void;
  onDemolishBuilding: (buildingId: number) => void;
}

const NEED_LABELS = ['Hambre', 'Descanso', 'Cobijo', 'Calor', 'Seguridad', 'Vínculo'] as const;

function emotionTagClass(emotion: EmotionId): string {
  if (
    emotion === EmotionId.Alegre ||
    emotion === EmotionId.Orgulloso ||
    emotion === EmotionId.Esperanzado ||
    emotion === EmotionId.Enamorado
  ) {
    return 'tag tag-positive';
  }
  if (emotion === EmotionId.Hambriento || emotion === EmotionId.Enfadado || emotion === EmotionId.Inquieto) {
    return 'tag tag-negative';
  }
  if (emotion === EmotionId.Cansado || emotion === EmotionId.Triste) {
    return 'tag tag-caution';
  }
  return 'tag tag-accent';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class InspectSheet {
  private readonly sheet: HTMLElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly chatSection: HTMLDivElement;
  private readonly chatReplyEl: HTMLDivElement;
  private readonly chatForm: HTMLFormElement;
  private readonly chatInput: HTMLInputElement;
  private readonly chatSubmit: HTMLButtonElement;

  private target: SelectionTarget | null = null;
  private lastKey = '';
  private touchStartY = 0;
  private readonly callbacks: InspectSheetCallbacks;

  constructor(root: HTMLElement, callbacks: InspectSheetCallbacks) {
    this.callbacks = callbacks;

    this.sheet = document.createElement('section');
    this.sheet.className = 'bottom-sheet';
    this.sheet.setAttribute('aria-label', 'Inspector de entidad');
    this.sheet.innerHTML = `
      <div class="sheet-handle" aria-hidden="true"></div>
      <div data-k="body"></div>
      <div class="chat-box" data-k="chat" hidden>
        <div class="chat-reply" data-k="reply" hidden></div>
        <form class="chat-form" data-k="form">
          <input type="text" class="text-input" data-k="input" maxlength="120" autocomplete="off" placeholder="Habla con este habitante..." />
          <button type="submit" class="action-btn is-primary" data-k="submit">Hablar</button>
        </form>
      </div>
    `;

    root.appendChild(this.sheet);

    this.bodyEl = this.sheet.querySelector('[data-k="body"]') as HTMLDivElement;
    this.chatSection = this.sheet.querySelector('[data-k="chat"]') as HTMLDivElement;
    this.chatReplyEl = this.sheet.querySelector('[data-k="reply"]') as HTMLDivElement;
    this.chatForm = this.sheet.querySelector('[data-k="form"]') as HTMLFormElement;
    this.chatInput = this.sheet.querySelector('[data-k="input"]') as HTMLInputElement;
    this.chatSubmit = this.sheet.querySelector('[data-k="submit"]') as HTMLButtonElement;

    this.sheet.addEventListener(
      'touchstart',
      (ev) => {
        const t = ev.touches[0];
        if (t) this.touchStartY = t.clientY;
      },
      { passive: true },
    );
    this.sheet.addEventListener(
      'touchend',
      (ev) => {
        const t = ev.changedTouches[0];
        if (t && t.clientY - this.touchStartY > 56 && this.sheet.scrollTop <= 2) {
          this.callbacks.onDismiss();
        }
      },
      { passive: true },
    );

    this.chatForm.addEventListener('submit', (ev) => {
      ev.preventDefault();
      void this.handleChatSubmit();
    });

    // Single delegated listener prevents click drops during live snapshot updates
    this.bodyEl.addEventListener('click', (ev) => {
      const el = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-act], [data-power]');
      if (!el) return;
      if (el.dataset.act === 'close') {
        this.callbacks.onDismiss();
      } else if (el.dataset.act === 'gift') {
        this.callbacks.onGiftTribe(Number(el.dataset.tribe ?? 0));
      } else if (el.dataset.act === 'toggleChosen') {
        this.callbacks.onToggleChosen(Number(el.dataset.cid ?? -1));
      } else if (el.dataset.act === 'upgradeBld') {
        this.callbacks.onUpgradeBuilding(Number(el.dataset.bid ?? -1));
      } else if (el.dataset.act === 'moveBld') {
        this.callbacks.onStartMoveBuilding(Number(el.dataset.bid ?? -1), el.dataset.blabel ?? 'Edificio');
      } else if (el.dataset.act === 'demolishBld') {
        this.callbacks.onDemolishBuilding(Number(el.dataset.bid ?? -1));
      } else if (el.dataset.power !== undefined) {
        const cid = Number(el.dataset.cid ?? -1);
        const power = Number(el.dataset.power) as ChosenPowerId;
        this.callbacks.onCastChosenPower(cid, power);
      }
    });
  }

  private async handleChatSubmit(): Promise<void> {
    if (!this.target) return;
    const text = this.chatInput.value.trim();
    if (!text) return;

    this.chatSubmit.disabled = true;
    this.chatInput.value = '';
    this.chatReplyEl.hidden = false;
    this.chatReplyEl.textContent = 'Pensando...';

    try {
      const res = await this.callbacks.onSendChat(this.target, text);
      this.chatReplyEl.textContent = res.reply;
    } catch {
      this.chatReplyEl.textContent = 'No puedo responder en este instante.';
    } finally {
      this.chatSubmit.disabled = false;
    }
  }

  setTarget(target: SelectionTarget | null, snapshot: WorldSnapshot | null): void {
    const prevKey = this.target ? `${this.target.kind}:${this.target.id}` : '';
    const nextKey = target ? `${target.kind}:${target.id}` : '';
    this.target = target;

    if (!target || !snapshot) {
      this.sheet.classList.remove('is-open');
      this.lastKey = '';
      return;
    }

    if (prevKey !== nextKey) {
      this.chatReplyEl.hidden = true;
      this.chatReplyEl.textContent = '';
      this.chatInput.value = '';
    }

    this.sheet.classList.add('is-open');
    this.render(snapshot);
  }

  isOpen(): boolean {
    return this.target !== null;
  }

  render(snapshot: WorldSnapshot): void {
    if (!this.target) return;

    const closeBtnHtml = `
      <button type="button" class="icon-close-btn" data-act="close" aria-label="Cerrar inspector">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M18 6L6 18M6 6l12 12"/>
        </svg>
      </button>
    `;

    if (this.target.kind === 'citizen') {
      const c = snapshot.citizens.find((it) => it.id === this.target?.id);
      if (!c) {
        this.callbacks.onDismiss();
        return;
      }
      const affordMask = CHOSEN_POWERS.reduce(
        (mask, p, idx) => (snapshot.faith >= p.costFaith ? mask | (1 << idx) : mask),
        0,
      );
      const sig = `c:${c.id}:${c.emotion}:${c.intention}:${c.activity}:${c.insideHome}:${c.coin}:${c.isChosen}:${c.heldItem}:${c.weapon}:${c.religion}:${c.ageYears}:${c.illness}:${c.imprisoned}:${c.health}:${snapshot.chosenIds.length}:${affordMask}:${c.recentMemories.length}`;
      if (sig === this.lastKey) {
        // Update live numbers in-place without destroying clickable DOM buttons
        const faithEl = this.bodyEl.querySelector('[data-k="faith-val"]');
        if (faithEl) faithEl.textContent = String(Math.round(snapshot.faith));
        for (let idx = 0; idx < 6; idx++) {
          const val = c.needs[idx] ?? 0;
          const numEl = this.bodyEl.querySelector(`[data-need-num="${idx}"]`);
          if (numEl) numEl.textContent = String(val);
          const barEl = this.bodyEl.querySelector<HTMLDivElement>(`[data-need-bar="${idx}"]`);
          if (barEl) {
            barEl.style.width = `${val}%`;
            barEl.className = val < 30 ? 'need-fill is-low' : val < 55 ? 'need-fill is-warn' : 'need-fill';
          }
        }
        return;
      }
      this.lastKey = sig;

      const needsHtml = c.needs
        .map((val, idx) => {
          const fillCls = val < 30 ? 'need-fill is-low' : val < 55 ? 'need-fill is-warn' : 'need-fill';
          return `
            <div class="need-row">
              <div class="need-head"><span>${NEED_LABELS[idx]}</span><span class="mono-num" data-need-num="${idx}">${val}</span></div>
              <div class="need-track"><div class="${fillCls}" data-need-bar="${idx}" style="width:${val}%"></div></div>
            </div>
          `;
        })
        .join('');

      const canAppoint = c.isChosen || snapshot.chosenIds.length < MAX_CHOSEN;
      const chosenBtnLabel = c.isChosen
        ? 'Revocar Elegido'
        : snapshot.chosenIds.length >= MAX_CHOSEN
          ? `Límite Elegidos (${MAX_CHOSEN}/${MAX_CHOSEN})`
          : `Nombrar Elegido (${snapshot.chosenIds.length}/${MAX_CHOSEN})`;

      const powersHtml = c.isChosen
        ? `
          <div>
            <div class="section-kicker">Poderes del Elegido · Fe disponible: <span data-k="faith-val">${Math.round(snapshot.faith)}</span></div>
            <div class="power-grid">
              ${CHOSEN_POWERS.map(
                (p) =>
                  `<button type="button" class="power-btn" data-power="${p.id}" data-cid="${c.id}" ${snapshot.faith >= p.costFaith ? '' : 'disabled'} title="${escapeHtml(p.summary)}">
                    <span>${escapeHtml(p.name)}</span>
                    <span class="mono-num">${p.costFaith} Fe</span>
                  </button>`,
              ).join('')}
            </div>
          </div>
        `
        : '';

      const memHtml =
        c.recentMemories.length > 0
          ? c.recentMemories
              .slice(0, 3)
              .map(
                (m) =>
                  `<li class="memory-item ${m.valence > 0 ? 'is-pos' : m.valence < 0 ? 'is-neg' : ''}">${escapeHtml(m.text)}</li>`,
              )
              .join('')
          : '<li class="memory-item">Sin sucesos recientes destacados.</li>';

      const sexTxt = c.sexAge === SexAge.Woman ? 'Mujer' : c.sexAge === SexAge.Child ? 'Menor' : 'Hombre';
      const buildTxt = BODY_BUILD_LABELS[c.bodyBuild] ?? 'Atlético';
      const stageTxt = LIFE_STAGE_LABELS[c.lifeStage] ?? 'Adulto';

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">${escapeHtml(c.name)}</h2>
            <div class="sheet-meta">
              <span class="tag">${ROLES[c.role]}</span>
              <span class="tag">${sexTxt} · ${c.ageYears}a (${stageTxt}) · ${buildTxt}</span>
              ${c.isChosen ? '<span class="tag tag-caution">Elegido Inmortal</span>' : ''}
              ${c.illness !== IllnessId.None ? `<span class="tag tag-negative">${ILLNESS_LABELS[c.illness]}</span>` : ''}
              ${c.imprisoned ? '<span class="tag tag-negative">Detenido</span>' : ''}
              ${c.insideHome ? '<span class="tag tag-positive">Durmiendo en casa</span>' : ''}
              <span class="${emotionTagClass(c.emotion)}">${EMOTIONS[c.emotion]}</span>
              <span class="tag">${RELIGIONS[c.religion]}</span>
              <span class="mono-num">HP ${c.health} · ${c.coin} ${snapshot.currencySymbol}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
        <div class="setting-row-inline">
          <span class="sheet-meta">${c.insideHome ? 'Durmiendo en su vivienda' : c.activity !== CitizenActivity.None ? escapeHtml(CITIZEN_ACTIVITY_LABELS[c.activity]) : escapeHtml(INTENTION_LABELS[c.intention])} · Mano: ${escapeHtml(HELD_ITEM_LABELS[c.heldItem])} · Arma: ${WEAPONS[c.weapon]}</span>
          <button type="button" class="action-btn ${c.isChosen ? '' : 'is-primary'}" data-act="toggleChosen" data-cid="${c.id}" ${canAppoint ? '' : 'disabled'}>${chosenBtnLabel}</button>
        </div>
        ${powersHtml}
        <div class="needs-grid">${needsHtml}</div>
        <div>
          <div class="section-kicker">Memoria episódica</div>
          <ul class="memory-list">${memHtml}</ul>
        </div>
      `;

      this.chatSection.hidden = false;
      this.chatInput.placeholder = `Habla con ${c.name.split(' ')[0] ?? c.name}...`;
      this.bindBodyActions();
      return;
    }

    if (this.target.kind === 'raider') {
      const r = snapshot.raiders.find((it) => it.id === this.target?.id);
      if (!r) {
        this.callbacks.onDismiss();
        return;
      }
      const sig = `r:${r.id}:${r.health}:${r.state}:${r.lootQty}`;
      if (sig === this.lastKey) return;
      this.lastKey = sig;

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">${escapeHtml(r.name)}</h2>
            <div class="sheet-meta">
              <span class="tag tag-negative">Saqueador hostil</span>
              <span class="tag">${WEAPONS[r.weapon]}</span>
              <span class="mono-num">Salud ${r.health}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
        <div class="sheet-meta">
          ${r.state === 4 ? 'Encerrado en el Centro de Retención bajo custodia de la guardia.' : r.state === 3 ? 'Huyendo hacia el monte.' : 'Acecha los puestos y graneros con antorcha y acero.'}
          ${r.lootQty > 0 ? ` · Botín: ${r.lootQty} ${RESOURCES[r.lootType] ?? ''}` : ''}
        </div>
      `;
      this.chatSection.hidden = true;
      this.bindBodyActions();
      return;
    }

    if (this.target.kind === 'carriage') {
      const cart = snapshot.carriages.find((it) => it.id === this.target?.id);
      if (!cart) {
        this.callbacks.onDismiss();
        return;
      }
      const sig = `cart:${cart.id}:${cart.state}:${cart.cargoQty}:${cart.escortCount}`;
      if (sig === this.lastKey) return;
      this.lastKey = sig;
      const stateText =
        cart.state === 1
          ? 'Marchando hacia la mina con antorchas'
          : cart.state === 2
            ? 'Cargando hierro y piedra en la mina'
            : cart.state === 3
              ? 'Regresando escoltado al aserradero'
              : 'Estacionado junto al aserradero';

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">Carruaje de Caballos</h2>
            <div class="sheet-meta">
              <span class="tag tag-accent">${stateText}</span>
              <span class="mono-num">Carga ${cart.cargoQty}</span>
              <span class="mono-num">Escolta ${cart.escortCount}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
      `;
      this.chatSection.hidden = true;
      this.bindBodyActions();
      return;
    }

    if (this.target.kind === 'tribeMember') {
      const m = snapshot.tribeMembers.find((it) => it.id === this.target?.id);
      if (!m) {
        this.callbacks.onDismiss();
        return;
      }
      const stanceText = DIPLOMACY_STANCES[m.stance] ?? 'Neutral';
      const stanceClass =
        m.stance === DiplomacyId.Aliada
          ? 'tag tag-positive'
          : m.stance === DiplomacyId.Hostil
            ? 'tag tag-negative'
            : m.stance === DiplomacyId.Recelosa
              ? 'tag tag-caution'
              : 'tag tag-accent';
      const roleWord = m.role === 2 ? 'Enviado' : m.role === 1 ? 'Cazador tribal' : 'Explorador tribal';
      const sig = `tm:${m.id}:${m.stance}:${m.stanceScore}:${m.recentMemories.length}`;
      if (sig === this.lastKey) return;
      this.lastKey = sig;

      const memHtml =
        m.recentMemories.length > 0
          ? m.recentMemories
              .slice(0, 3)
              .map((mem) => `<li class="memory-item ${mem.valence > 0 ? 'is-pos' : 'is-neg'}">${escapeHtml(mem.text)}</li>`)
              .join('')
          : '<li class="memory-item">Primeros avistamientos en la frontera.</li>';

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">${escapeHtml(m.name)}</h2>
            <div class="sheet-meta">
              <span class="tag">${escapeHtml(m.tribeName)}</span>
              <span class="${stanceClass}">${stanceText}</span>
              <span>${roleWord}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
        <div class="setting-row-inline">
          <span class="sheet-meta">Confianza diplomática: <strong class="mono-num">${m.stanceScore}</strong></span>
          <button type="button" class="action-btn" data-act="gift" data-tribe="${m.tribeId}">Ofrecer 6 Comida</button>
        </div>
        <div>
          <div class="section-kicker">Memoria compartida</div>
          <ul class="memory-list">${memHtml}</ul>
        </div>
      `;

      this.chatSection.hidden = false;
      this.chatInput.placeholder = `Dialoga con ${m.name}...`;
      this.bindBodyActions();
      return;
    }

    if (this.target.kind === 'pet') {
      const p = snapshot.pets.find((it) => it.id === this.target?.id);
      if (!p) {
        this.callbacks.onDismiss();
        return;
      }
      const sig = `p:${p.id}:${p.alertTicks}:${p.ownerId}`;
      if (sig === this.lastKey) return;
      this.lastKey = sig;

      const ownerName =
        p.ownerId >= 0
          ? snapshot.citizens.find((c) => c.id === p.ownerId)?.name ?? 'Guardia de la villa'
          : 'Granero y hogares';
      const roleDesc =
        p.species === PetSpecies.Dog
          ? p.alertTicks > 0
            ? 'Ladrando en alerta ante lobos o saqueadores cercanos.'
            : 'Acompaña rondas y vigila amenazas en la frontera.'
          : 'Patrulla el granero, espanta plagas y anima a los vecinos.';

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">${escapeHtml(p.name)}</h2>
            <div class="sheet-meta">
              <span class="tag tag-positive">${p.species === PetSpecies.Dog ? 'Perro guardián' : 'Gato doméstico'}</span>
              <span>Vínculo: ${escapeHtml(ownerName)}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
        <div class="sheet-meta">${roleDesc}</div>
      `;
      this.chatSection.hidden = true;
      this.bindBodyActions();
      return;
    }

    if (this.target.kind === 'livestock') {
      const l = snapshot.livestock.find((it) => it.id === this.target?.id);
      if (!l) {
        this.callbacks.onDismiss();
        return;
      }
      const sig = `live:${l.id}:${l.species}:${l.ownerId}`;
      if (sig === this.lastKey) return;
      this.lastKey = sig;

      const ownerName =
        l.ownerId >= 0 ? snapshot.citizens.find((c) => c.id === l.ownerId)?.name ?? 'Corral comunal' : 'Corral comunal';
      const speciesLabel = LIVESTOCK_LABELS[l.species] ?? 'Ganado';
      const benefit = LIVESTOCK_BENEFITS[l.species] ?? 'Aporta víveres al reino.';

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">${escapeHtml(l.name)} · ${speciesLabel}</h2>
            <div class="sheet-meta">
              <span class="tag tag-positive">Ganado de granja</span>
              <span>Dueño: ${escapeHtml(ownerName)}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
        <div class="sheet-meta">${escapeHtml(benefit)}</div>
      `;
      this.chatSection.hidden = true;
      this.bindBodyActions();
      return;
    }

    if (this.target.kind === 'wildlife') {
      const w = snapshot.wildlife.find((it) => it.id === this.target?.id);
      if (!w) {
        this.callbacks.onDismiss();
        return;
      }
      const sig = `w:${w.id}:${w.health}:${w.state}:${w.drinking}`;
      if (sig === this.lastKey) return;
      this.lastKey = sig;

      const title =
        w.species === WildlifeSpecies.Deer
          ? 'Ciervo del Valle'
          : w.species === WildlifeSpecies.Boar
            ? 'Jabalí Montés'
            : 'Lobo de Frontera';
      const stateWord = w.drinking
        ? 'Bebiendo en la orilla del río'
        : w.state === 2
          ? 'Al acecho'
          : w.state === 1
            ? 'Huyendo'
            : 'Pastando en el bosque';

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">${title}</h2>
            <div class="sheet-meta">
              <span class="tag ${w.species === WildlifeSpecies.Wolf ? 'tag-negative' : 'tag-accent'}">Fauna salvaje</span>
              <span>${stateWord}</span>
              <span class="mono-num">Salud ${w.health}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
      `;
      this.chatSection.hidden = true;
      this.bindBodyActions();
      return;
    }

    if (this.target.kind === 'building') {
      const b = snapshot.buildings.find((it) => it.id === this.target?.id);
      if (!b) {
        this.callbacks.onDismiss();
        return;
      }
      const sig = `b:${b.id}:${b.stage}:${b.level}:${b.progress}:${b.stockQty}:${b.occupants}:${b.insidePerimeter}`;
      if (sig === this.lastKey) return;
      this.lastKey = sig;

      const ownerName =
        b.ownerId >= 0 ? snapshot.citizens.find((c) => c.id === b.ownerId)?.name ?? 'Concejo' : 'Bien comunal';
      const zoneTag = b.insidePerimeter
        ? '<span class="tag tag-accent">Recinto amurallado · Con tributo</span>'
        : '<span class="tag tag-caution">Frontera libre · Sin tributo</span>';
      const stageText =
        b.kind === BuildingKind.WheatFarm
          ? b.stage <= 0
            ? 'Tierra arada (requiere riego)'
            : b.stage === 1
              ? 'Brotes regados'
              : b.stage === 2
                ? 'Trigo en crecimiento'
                : 'Trigo maduro para cosecha'
          : b.kind === BuildingKind.PowerPlant
            ? snapshot.powerGridOnline
              ? `Red activa · ${snapshot.powerFuelPct}% Gasolina`
              : `Sin gasolina (${snapshot.powerFuelPct}%)`
            : b.kind === BuildingKind.ElectricLamp
              ? snapshot.powerGridOnline
                ? 'Iluminando (Red ON)'
                : 'Apagada (requiere Planta Eléctrica)'
              : b.stage >= 3
                ? 'Obra terminada'
                : `Construyendo bloque a bloque (${b.progress}%)`;

      let tierLabel = BUILDING_LABELS[b.kind];
      let upgradeBtnHtml = '';
      if (b.kind === BuildingKind.House) {
        const cur = HOUSE_TIERS[Math.max(0, Math.min(HOUSE_TIERS.length - 1, b.level - 1))]!;
        tierLabel = `${cur.name} · N${b.level}`;
        if (b.level < HOUSE_TIERS.length) {
          const nxt = HOUSE_TIERS[b.level]!;
          upgradeBtnHtml = `<button type="button" class="action-btn is-primary" data-act="upgradeBld" data-bid="${b.id}">Mejorar a N${nxt.level} (${nxt.wood}Ma ${nxt.stone}Pi ${nxt.coin}Mo)</button>`;
        }
      } else if (b.kind === BuildingKind.TownHall) {
        const cur = TOWNHALL_TIERS[Math.max(0, Math.min(TOWNHALL_TIERS.length - 1, b.level - 1))]!;
        tierLabel = `${cur.name} · N${b.level}`;
        if (b.level < TOWNHALL_TIERS.length) {
          const nxt = TOWNHALL_TIERS[b.level]!;
          const cParts: string[] = [];
          if (nxt.wood > 0) cParts.push(`${nxt.wood}Ma`);
          if (nxt.stone > 0) cParts.push(`${nxt.stone}Pi`);
          if (nxt.iron > 0) cParts.push(`${nxt.iron}Hi`);
          if (nxt.coin > 0) cParts.push(`${nxt.coin}Mo`);
          upgradeBtnHtml = `<button type="button" class="action-btn is-primary" data-act="upgradeBld" data-bid="${b.id}">Mejorar a ${escapeHtml(nxt.name)} (${cParts.join(' ')})</button>`;
        }
      } else if (b.kind === BuildingKind.Watchtower) {
        const cur = WATCHTOWER_TIERS[Math.max(0, Math.min(WATCHTOWER_TIERS.length - 1, b.level - 1))]!;
        tierLabel = `${cur.name} · N${b.level}`;
        if (b.level < WATCHTOWER_TIERS.length) {
          const nxt = WATCHTOWER_TIERS[b.level]!;
          const cParts: string[] = [];
          if (nxt.wood > 0) cParts.push(`${nxt.wood}Ma`);
          if (nxt.stone > 0) cParts.push(`${nxt.stone}Pi`);
          if (nxt.iron > 0) cParts.push(`${nxt.iron}Hi`);
          if (nxt.coin > 0) cParts.push(`${nxt.coin}Mo`);
          upgradeBtnHtml = `<button type="button" class="action-btn is-primary" data-act="upgradeBld" data-bid="${b.id}">Mejorar a ${escapeHtml(nxt.name)} (${cParts.join(' ')})</button>`;
        }
      } else if (b.kind === BuildingKind.Palisade || b.kind === BuildingKind.Gate) {
        const cur = WALL_TIERS[Math.max(0, Math.min(WALL_TIERS.length - 1, b.level - 1))]!;
        tierLabel = `${b.kind === BuildingKind.Gate ? 'Puerta' : cur.name} · N${b.level}`;
        if (b.level < WALL_TIERS.length) {
          const nxt = WALL_TIERS[b.level]!;
          const cParts: string[] = [];
          if (nxt.wood > 0) cParts.push(`${nxt.wood}Ma`);
          if (nxt.stone > 0) cParts.push(`${nxt.stone}Pi`);
          if (nxt.iron > 0) cParts.push(`${nxt.iron}Hi`);
          if (nxt.coin > 0) cParts.push(`${nxt.coin}Mo`);
          upgradeBtnHtml = `<button type="button" class="action-btn is-primary" data-act="upgradeBld" data-bid="${b.id}">Mejorar a ${escapeHtml(nxt.name)} (${cParts.join(' ')})</button>`;
        }
      }

      const canMove = b.kind !== BuildingKind.TribeTent && b.kind !== BuildingKind.TribeFire;
      const canDemolish = b.kind !== BuildingKind.TownHall && canMove;

      this.bodyEl.innerHTML = `
        <div class="sheet-header">
          <div class="sheet-title-wrap">
            <h2 class="sheet-title">${escapeHtml(tierLabel)}</h2>
            <div class="sheet-meta">
              ${zoneTag}
              <span class="tag">${stageText}</span>
            </div>
          </div>
          ${closeBtnHtml}
        </div>
        <div class="sheet-meta">
          <span>Titular: ${escapeHtml(ownerName)}</span>
          <span>· Moradores: <strong class="mono-num">${b.occupants}</strong></span>
          ${b.stockQty > 0 ? `<span>· Acopio visible: <strong class="mono-num">${b.stockQty}</strong></span>` : ''}
        </div>
        <div class="bld-actions-row">
          ${upgradeBtnHtml}
          ${canMove ? `<button type="button" class="action-btn" data-act="moveBld" data-bid="${b.id}" data-blabel="${escapeHtml(tierLabel)}">Mover</button>` : ''}
          ${canDemolish ? `<button type="button" class="action-btn is-danger" data-act="demolishBld" data-bid="${b.id}">Demoler</button>` : ''}
        </div>
      `;
      this.chatSection.hidden = true;
      this.bindBodyActions();
    }
  }

  private bindBodyActions(): void {
    // Handled via single delegated click listener on this.bodyEl
  }
}

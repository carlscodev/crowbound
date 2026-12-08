import './ui/styles.css';

import { VillageBrain } from './ai/villageBrain.ts';
import { AmbientAudio } from './art/ambientAudio.ts';
import {
  type LlmConfig,
  type SelectionTarget,
  type SerializedSimState,
  type WorkerInMessage,
  type WorkerOutMessage,
  type WorldSnapshot,
} from './core/types.ts';
import { DioramaCamera } from './render/camera.ts';
import { pickEntityAtScreen3D, screenToWorld3D } from './render/projection.ts';
import { WorldRenderer } from './render/worldRenderer.ts';
import { SaveManager } from './save/saveManager.ts';
import { FrameMetrics, type FrameTelemetrySnapshot } from './telemetry/frameMetrics.ts';
import { HudController } from './ui/hudController.ts';
import { InspectSheet } from './ui/inspectSheet.ts';
import { KingdomDrawer } from './ui/kingdomDrawer.ts';

const SPEED_CYCLE = [1, 2, 4, 0] as const;
const DEFAULT_SEED = 149207;

declare global {
  interface Window {
    __CROWNBOUND_QA__?: {
      getTelemetry: () => FrameTelemetrySnapshot;
      getSnapshot: () => WorldSnapshot | null;
      getHudCoverageRatio: () => { hudPx: number; viewportPx: number; unobstructedPct: number };
      selectEntity: (target: SelectionTarget | null) => void;
      toggleKingdomDrawer: () => void;
      setSpeed: (speed: number) => void;
      recenter: () => void;
      launchExpedition: () => void;
      triggerRaid: () => void;
      toggleChosen: (citizenId: number) => void;
      splashWater: (wx: number, wy: number) => void;
      orbitCamera: (deltaYaw: number, deltaPitch?: number) => void;
      zoomCamera: (distance: number) => void;
    };
  }
}

async function boot(): Promise<void> {
  const canvasMount = document.getElementById('game-canvas-mount');
  const hudRoot = document.getElementById('hud-root');
  if (!canvasMount || !hudRoot) {
    throw new Error('Contenedores principales no encontrados en DOM');
  }

  const qaMode = new URLSearchParams(window.location.search).get('qa') === '1';

  const renderer = new WorldRenderer();
  const canvas = await renderer.init(canvasMount);

  const audio = new AmbientAudio();
  const saveManager = new SaveManager();
  const villageBrain = new VillageBrain();
  const metrics = new FrameMetrics();

  const storedLlm = await saveManager.loadLlmConfig();
  if (storedLlm) {
    villageBrain.llm.setConfig({
      apiBase: storedLlm.apiBase ?? villageBrain.llm.getConfig().apiBase,
      model: storedLlm.model ?? villageBrain.llm.getConfig().model,
      apiKey: storedLlm.apiKey ?? villageBrain.llm.getConfig().apiKey,
      enabled: storedLlm.enabled ?? villageBrain.llm.getConfig().enabled,
    });
  }

  const worker = new Worker(new URL('./simulation/simWorker.ts', import.meta.url), { type: 'module' });
  const postWorker = (msg: WorkerInMessage): void => worker.postMessage(msg);

  let latestSnapshot: WorldSnapshot | null = null;
  let selection: SelectionTarget | null = null;
  let speedIndex = 0;
  let saveRequestSeq = 1;
  const pendingSaves = new Map<number, (state: SerializedSimState) => void>();

  const requestSerializedState = (): Promise<SerializedSimState> =>
    new Promise<SerializedSimState>((resolve) => {
      const id = saveRequestSeq++;
      pendingSaves.set(id, resolve);
      postWorker({ type: 'requestSave', requestId: id });
    });

  let inspectSheet!: InspectSheet;
  let kingdomDrawer!: KingdomDrawer;
  let hud!: HudController;

  const camera = new DioramaCamera(
    canvas,
    (sx, sy) => {
      hud.closePopover();
      if (kingdomDrawer.isOpen()) {
        kingdomDrawer.close();
        return;
      }
      if (!latestSnapshot) return;
      const picked = pickEntityAtScreen3D(
        sx,
        sy,
        camera,
        renderer.screenWidth,
        renderer.screenHeight,
        latestSnapshot,
      );
      if (!picked) {
        // Tapping 3D river water directly splashes physical 3D concentric ripples!
        const wpos = screenToWorld3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight);
        postWorker({ type: 'spawnWaterSplash', worldX: wpos.wx, worldY: wpos.wy, strength: 1.35 });
      }
      selection = picked;
      inspectSheet.setTarget(picked, latestSnapshot);
    },
    () => {
      audio.unlock();
    },
  );

  hud = new HudController(hudRoot, {
    onCycleSpeed: () => {
      speedIndex = (speedIndex + 1) % SPEED_CYCLE.length;
      postWorker({ type: 'setSpeed', speed: SPEED_CYCLE[speedIndex] ?? 1 });
    },
    onRecenter: () => {
      camera.recenterOn(0, 0);
    },
    onToggleKingdomDrawer: () => {
      if (inspectSheet.isOpen()) {
        selection = null;
        inspectSheet.setTarget(null, null);
      }
      kingdomDrawer.toggle(latestSnapshot);
    },
  });

  inspectSheet = new InspectSheet(hudRoot, {
    onDismiss: () => {
      selection = null;
      inspectSheet.setTarget(null, null);
    },
    onSendChat: async (target, message) => {
      if (!latestSnapshot) {
        return { reply: 'La villa aún despierta.', source: 'local' };
      }
      if (target.kind === 'citizen') {
        const citizen = latestSnapshot.citizens.find((c) => c.id === target.id);
        if (!citizen) return { reply: 'El vecino se ha marchado.', source: 'local' };
        const result = await villageBrain.llm.converseWithCitizen(citizen, latestSnapshot, message);
        postWorker({
          type: 'recordPlayerChat',
          targetKind: 'citizen',
          targetId: citizen.id,
          playerText: message,
          replyText: result.reply,
        });
        return result;
      }
      if (target.kind === 'tribeMember') {
        const member = latestSnapshot.tribeMembers.find((m) => m.id === target.id);
        if (!member) return { reply: 'El enviado regresó a su campamento.', source: 'local' };
        const result = await villageBrain.llm.converseWithTribeMember(member, latestSnapshot, message);
        postWorker({
          type: 'recordPlayerChat',
          targetKind: 'tribeMember',
          targetId: member.id,
          playerText: message,
          replyText: result.reply,
        });
        return result;
      }
      return { reply: 'Solo guarda silencio.', source: 'local' };
    },
    onGiftTribe: (tribeId) => {
      postWorker({ type: 'giftTribe', tribeId });
    },
    onToggleChosen: (citizenId) => {
      postWorker({ type: 'toggleChosen', citizenId });
    },
    onCastChosenPower: (citizenId, power) => {
      postWorker({ type: 'castChosenPower', citizenId, power });
    },
  });

  kingdomDrawer = new KingdomDrawer(hudRoot, {
    onSetMayorPlan: (plan) => postWorker({ type: 'setMayorPlan', plan }),
    onSetTaxRate: (taxRate) => postWorker({ type: 'setTaxRate', taxRate }),
    onExpandWard: () => postWorker({ type: 'expandWard' }),
    onSetReligion: (religion) => postWorker({ type: 'setSettlementReligion', religion }),
    onFocusCitizen: (citizenId) => {
      const c = latestSnapshot?.citizens.find((it) => it.id === citizenId);
      if (c) {
        camera.recenterOn(c.x, c.y);
        selection = { kind: 'citizen', id: c.id };
        inspectSheet.setTarget(selection, latestSnapshot);
      }
    },
    onLaunchMineExpedition: () => postWorker({ type: 'launchMineExpedition' }),
    onTriggerRaid: () => postWorker({ type: 'triggerRaidTest' }),
    onSaveNow: async () => {
      const state = await requestSerializedState();
      await saveManager.saveAtomic(state);
      return 'Partida guardada con verificación atómica.';
    },
    onLoadNow: async () => {
      const res = await saveManager.loadWithRecovery();
      if (res.envelope) {
        postWorker({ type: 'loadState', state: res.envelope.payload });
      }
      return res.message;
    },
    onResetWorld: () => {
      selection = null;
      inspectSheet.setTarget(null, null);
      postWorker({ type: 'resetWorld', seed: (Date.now() & 0x7fffffff) || DEFAULT_SEED });
      camera.recenterOn(0, 0);
    },
    onToggleAudio: () => {
      const nextMuted = !audio.isMuted();
      audio.setMuted(nextMuted);
      return audio.isMuted();
    },
    onUpdateLlmConfig: async (cfg: LlmConfig) => {
      villageBrain.llm.setConfig(cfg);
      await saveManager.saveLlmConfig(cfg);
    },
    getLlmConfig: () => villageBrain.llm.getConfig(),
    getLlmSource: () => villageBrain.llm.getLastSource(),
    isAudioMuted: () => audio.isMuted(),
  });

  let qaEl: HTMLDivElement | null = null;
  if (qaMode) {
    qaEl = document.createElement('div');
    qaEl.className = 'qa-telemetry';
    qaEl.textContent = 'QA INIT';
    hudRoot.appendChild(qaEl);
  }

  worker.onmessage = (ev: MessageEvent<WorkerOutMessage>): void => {
    const msg = ev.data;
    if (msg.type === 'snapshot') {
      latestSnapshot = msg.snapshot;
      hud.update(msg.snapshot);
      if (selection) inspectSheet.render(msg.snapshot);
      if (kingdomDrawer.isOpen()) kingdomDrawer.update(msg.snapshot);
      audio.update(msg.snapshot.dayTime, msg.snapshot.audioEvents);
      villageBrain.tick(msg.snapshot, (directives) => {
        postWorker({ type: 'applyLlmDirectives', directives });
      });
    } else if (msg.type === 'saveReady') {
      const resolver = pendingSaves.get(msg.requestId);
      if (resolver) {
        pendingSaves.delete(msg.requestId);
        resolver(msg.state);
      }
    }
  };

  let initialSavedState: SerializedSimState | undefined;
  try {
    const loaded = await saveManager.loadWithRecovery();
    if (loaded.envelope) {
      initialSavedState = loaded.envelope.payload;
    }
  } catch {
    initialSavedState = undefined;
  }

  postWorker({ type: 'init', seed: DEFAULT_SEED, savedState: initialSavedState });

  setInterval(() => {
    if (!latestSnapshot || latestSnapshot.speed === 0) return;
    void requestSerializedState()
      .then((state) => saveManager.saveAtomic(state))
      .catch(() => {});
  }, 60000);

  setInterval(() => {
    const focus = camera.getWorldFocus();
    postWorker({ type: 'setCameraFocus', worldX: focus.wx, worldY: focus.wy });
  }, 500);

  let lastNow = performance.now();
  const startNow = lastNow;
  let qaFrameTick = 0;

  const tickRenderLoop = (): void => {
    requestAnimationFrame(tickRenderLoop);
    const now = performance.now();
    const dtSec = Math.min(0.1, (now - lastNow) / 1000);
    lastNow = now;

    camera.update(dtSec);
    renderer.render(latestSnapshot, camera, selection, (now - startNow) / 1000);

    const entityCount = latestSnapshot
      ? latestSnapshot.citizens.length +
        latestSnapshot.pets.length +
        latestSnapshot.wildlife.length +
        latestSnapshot.raiders.length +
        latestSnapshot.carriages.length +
        latestSnapshot.tribeMembers.length +
        latestSnapshot.buildings.length
      : 0;

    metrics.recordFrame(
      now,
      renderer.getLastDrawCalls(),
      entityCount,
      latestSnapshot?.lastTickMs ?? 0,
      latestSnapshot?.cachedChunks ?? 0,
    );

    const tele = metrics.getSnapshot();
    document.body.classList.toggle('no-blur', tele.blurDegraded);

    if (qaEl && ++qaFrameTick % 12 === 0) {
      qaEl.textContent = `3D | FPS ${tele.fps} | p50 ${tele.p50FrameMs}ms | p95 ${tele.p95FrameMs}ms | DC ${tele.drawCalls} | ENT ${tele.activeEntities} | TICK ${tele.tickMs}ms`;
    }
  };
  requestAnimationFrame(tickRenderLoop);

  window.__CROWNBOUND_QA__ = {
    getTelemetry: () => metrics.getSnapshot(),
    getSnapshot: () => latestSnapshot,
    getHudCoverageRatio: () => {
      const hudPx = hud.measurePersistentHudAreaPx();
      const viewportPx = Math.max(1, window.innerWidth * window.innerHeight);
      const unobstructedPct = Math.round((1 - hudPx / viewportPx) * 1000) / 10;
      return { hudPx, viewportPx, unobstructedPct };
    },
    selectEntity: (target) => {
      selection = target;
      inspectSheet.setTarget(target, latestSnapshot);
    },
    toggleKingdomDrawer: () => {
      kingdomDrawer.toggle(latestSnapshot);
    },
    setSpeed: (speed) => {
      postWorker({ type: 'setSpeed', speed });
    },
    recenter: () => {
      camera.recenterOn(0, 0);
    },
    launchExpedition: () => {
      postWorker({ type: 'launchMineExpedition' });
    },
    triggerRaid: () => {
      postWorker({ type: 'triggerRaidTest' });
    },
    toggleChosen: (citizenId) => {
      postWorker({ type: 'toggleChosen', citizenId });
    },
    splashWater: (wx, wy) => {
      postWorker({ type: 'spawnWaterSplash', worldX: wx, worldY: wy, strength: 1.4 });
    },
    orbitCamera: (deltaYaw, deltaPitch = 0) => {
      camera.orbitBy(deltaYaw, deltaPitch);
    },
    zoomCamera: (distance) => {
      camera.distance = Math.max(camera.minDistance, Math.min(camera.maxDistance, distance));
    },
  };
}

void boot();

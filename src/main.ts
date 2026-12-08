import './ui/styles.css';

import { VillageBrain } from './ai/villageBrain.ts';
import { AmbientAudio } from './art/ambientAudio.ts';
import {
  type ArchitectTool,
  BUILDING_LABELS,
  BuildingKind,
  type SculptMode,
} from './core/constants.ts';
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
import { BuildBar } from './ui/buildBar.ts';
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
      placeBuilding: (kind: BuildingKind, wx: number, wy: number, level?: number) => void;
      upgradeBuilding: (buildingId: number) => void;
      moveBuilding: (buildingId: number, wx: number, wy: number) => void;
      demolishAt: (wx: number, wy: number, buildingId?: number) => void;
      sculptTerrain: (mode: SculptMode, wx: number, wy: number, radius?: number) => void;
      foundVillage: (wx?: number, wy?: number) => void;
      guidePioneers: (wx: number, wy: number) => void;
      summonSettlers: () => void;
      cycleWeather: () => void;
      toggleBuildDock: () => void;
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
  let buildBar!: BuildBar;

  let activeTool: ArchitectTool = 'explore';
  let movingBuildingId = -1;
  let hoverWorld: { wx: number; wz: number } | null = null;

  const camera = new DioramaCamera(
    canvas,
    (sx, sy) => {
      hud.closePopover();
      if (kingdomDrawer.isOpen()) {
        kingdomDrawer.close();
        return;
      }
      if (!latestSnapshot) return;

      const wpos = screenToWorld3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight);
      hoverWorld = { wx: wpos.wx, wz: wpos.wy };

      // Architect Mode Actions (Found / Build / Sculpt / Move / Upgrade / Demolish)
      if (activeTool !== 'explore') {
        if (activeTool === 'found') {
          postWorker({ type: 'foundVillage', worldX: wpos.wx, worldY: wpos.wy });
          camera.recenterOn(Math.round(wpos.wx), Math.round(wpos.wy));
          buildBar.setTool('explore');
          activeTool = 'explore';
          return;
        }
        if (activeTool === 'build_house') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.House, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_granary') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Granary, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_lumber') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.LumberYard, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_farm') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.WheatFarm, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_windmill') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Windmill, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_well') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Well, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_tavern') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Tavern, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_bridge') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Bridge, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_tower') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Watchtower, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_wall') {
          postWorker({
            type: 'placeBuilding',
            kind: BuildingKind.Palisade,
            worldX: wpos.wx,
            worldY: wpos.wy,
            level: buildBar.getWallLevel(),
          });
          return;
        }
        if (activeTool === 'build_gate') {
          postWorker({
            type: 'placeBuilding',
            kind: BuildingKind.Gate,
            worldX: wpos.wx,
            worldY: wpos.wy,
            level: buildBar.getWallLevel(),
          });
          return;
        }
        if (activeTool === 'build_lantern') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.TorchPost, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_market') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.MarketStall, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_smithy') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Smithy, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_shrine') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Shrine, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'sculpt_flatten') {
          postWorker({ type: 'sculptTerrain', mode: 'flatten', worldX: wpos.wx, worldY: wpos.wy, radius: 3.4 });
          return;
        }
        if (activeTool === 'sculpt_raise') {
          postWorker({ type: 'sculptTerrain', mode: 'raise', worldX: wpos.wx, worldY: wpos.wy, radius: 3.4 });
          return;
        }
        if (activeTool === 'sculpt_lower') {
          postWorker({ type: 'sculptTerrain', mode: 'lower', worldX: wpos.wx, worldY: wpos.wy, radius: 3.0 });
          return;
        }
        if (activeTool === 'demolish') {
          const picked = pickEntityAtScreen3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight, latestSnapshot);
          const bId = picked?.kind === 'building' ? picked.id : undefined;
          postWorker({ type: 'demolishAt', worldX: wpos.wx, worldY: wpos.wy, buildingId: bId });
          return;
        }
        if (activeTool === 'upgrade') {
          const picked = pickEntityAtScreen3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight, latestSnapshot);
          if (picked?.kind === 'building') {
            postWorker({ type: 'upgradeBuilding', buildingId: picked.id });
          }
          return;
        }
        if (activeTool === 'move') {
          if (movingBuildingId < 0) {
            const picked = pickEntityAtScreen3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight, latestSnapshot);
            if (picked?.kind === 'building') {
              const b = latestSnapshot.buildings.find((it) => it.id === picked.id);
              if (b) {
                movingBuildingId = b.id;
                buildBar.setMovingTarget(BUILDING_LABELS[b.kind]);
              }
            }
          } else {
            postWorker({ type: 'moveBuilding', buildingId: movingBuildingId, worldX: wpos.wx, worldY: wpos.wy });
            movingBuildingId = -1;
            buildBar.setMovingTarget('');
          }
          return;
        }
      }

      const picked = pickEntityAtScreen3D(
        sx,
        sy,
        camera,
        renderer.screenWidth,
        renderer.screenHeight,
        latestSnapshot,
      );
      if (!picked) {
        if (!latestSnapshot.founded) {
          // Pre-founding Pioneer Expedition: tapping terrain guides the 2 couples & supply wagon there!
          postWorker({ type: 'guidePioneers', worldX: wpos.wx, worldY: wpos.wy });
        } else {
          postWorker({ type: 'spawnWaterSplash', worldX: wpos.wx, worldY: wpos.wy, strength: 1.35 });
        }
      }
      selection = picked;
      inspectSheet.setTarget(picked, latestSnapshot);
    },
    () => {
      audio.unlock();
    },
  );

  canvas.addEventListener('pointermove', (ev) => {
    if (activeTool === 'explore') {
      hoverWorld = null;
      return;
    }
    const wp = screenToWorld3D(ev.clientX, ev.clientY, camera, renderer.screenWidth, renderer.screenHeight);
    hoverWorld = { wx: wp.wx, wz: wp.wy };
  });

  hud = new HudController(hudRoot, {
    onCycleSpeed: () => {
      speedIndex = (speedIndex + 1) % SPEED_CYCLE.length;
      postWorker({ type: 'setSpeed', speed: SPEED_CYCLE[speedIndex] ?? 1 });
    },
    onRecenter: () => {
      camera.recenterOn(latestSnapshot?.settlementX ?? 0, latestSnapshot?.settlementY ?? 0);
    },
    onToggleBuildDock: () => {
      if (kingdomDrawer.isOpen()) kingdomDrawer.close();
      if (inspectSheet.isOpen()) {
        selection = null;
        inspectSheet.setTarget(null, null);
      }
      const openNow = buildBar.toggle();
      hud.setBuildActive(openNow);
      if (!openNow) {
        activeTool = 'explore';
        movingBuildingId = -1;
      }
    },
    onToggleKingdomDrawer: () => {
      if (inspectSheet.isOpen()) {
        selection = null;
        inspectSheet.setTarget(null, null);
      }
      if (buildBar.isOpen()) {
        buildBar.close();
        hud.setBuildActive(false);
        activeTool = 'explore';
        movingBuildingId = -1;
      }
      kingdomDrawer.toggle(latestSnapshot);
    },
  });

  buildBar = new BuildBar(hudRoot, {
    onSelectTool: (tool) => {
      activeTool = tool;
      movingBuildingId = -1;
      if (tool !== 'explore' && inspectSheet.isOpen()) {
        selection = null;
        inspectSheet.setTarget(null, null);
      }
    },
    onSelectWallLevel: () => {},
    onCycleWeather: () => {
      postWorker({ type: 'cycleWeather' });
    },
    onSummonSettlers: () => {
      postWorker({ type: 'summonSettlers' });
    },
    onFoundHere: () => {
      postWorker({ type: 'foundVillage' });
      activeTool = 'explore';
      buildBar.openWithTool('build_house');
      hud.setBuildActive(true);
    },
    onClose: () => {
      activeTool = 'explore';
      movingBuildingId = -1;
      hud.setBuildActive(false);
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
    onUpgradeBuilding: (buildingId) => {
      postWorker({ type: 'upgradeBuilding', buildingId });
    },
    onStartMoveBuilding: (buildingId, label) => {
      selection = null;
      inspectSheet.setTarget(null, null);
      movingBuildingId = buildingId;
      activeTool = 'move';
      buildBar.openWithTool('move');
      buildBar.setMovingTarget(label);
      hud.setBuildActive(true);
    },
    onDemolishBuilding: (buildingId) => {
      const b = latestSnapshot?.buildings.find((it) => it.id === buildingId);
      postWorker({ type: 'demolishAt', worldX: b?.x ?? 0, worldY: b?.y ?? 0, buildingId });
      selection = null;
      inspectSheet.setTarget(null, null);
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
      buildBar.updateSnapshot(msg.snapshot);
      if (selection) inspectSheet.render(msg.snapshot);
      if (kingdomDrawer.isOpen()) kingdomDrawer.update(msg.snapshot);
      const rainInt = Math.max(0, (msg.snapshot.weatherIntensity - 0.42) / 0.58);
      audio.update(msg.snapshot.dayTime, msg.snapshot.audioEvents, msg.snapshot.windSpeed, rainInt);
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
    renderer.render(
      latestSnapshot,
      camera,
      selection,
      (now - startNow) / 1000,
      dtSec,
      activeTool,
      hoverWorld,
    );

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

    document.body.classList.toggle('no-blur', metrics.isBlurDegraded());

    if (qaEl && ++qaFrameTick % 12 === 0) {
      const tele = metrics.getSnapshot();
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
    placeBuilding: (kind, wx, wy, level = 1) => {
      postWorker({ type: 'placeBuilding', kind, worldX: wx, worldY: wy, level });
    },
    upgradeBuilding: (buildingId) => {
      postWorker({ type: 'upgradeBuilding', buildingId });
    },
    moveBuilding: (buildingId, wx, wy) => {
      postWorker({ type: 'moveBuilding', buildingId, worldX: wx, worldY: wy });
    },
    demolishAt: (wx, wy, buildingId) => {
      postWorker({ type: 'demolishAt', worldX: wx, worldY: wy, buildingId });
    },
    sculptTerrain: (mode, wx, wy, radius = 3.4) => {
      postWorker({ type: 'sculptTerrain', mode, worldX: wx, worldY: wy, radius });
    },
    foundVillage: (wx, wy) => {
      postWorker({ type: 'foundVillage', worldX: wx, worldY: wy });
      if (wx !== undefined && wy !== undefined) {
        camera.recenterOn(Math.round(wx), Math.round(wy));
      }
    },
    guidePioneers: (wx, wy) => {
      postWorker({ type: 'guidePioneers', worldX: wx, worldY: wy });
    },
    summonSettlers: () => {
      postWorker({ type: 'summonSettlers' });
    },
    cycleWeather: () => {
      postWorker({ type: 'cycleWeather' });
    },
    toggleBuildDock: () => {
      const openNow = buildBar.toggle();
      hud.setBuildActive(openNow);
    },
  };
}

void boot();

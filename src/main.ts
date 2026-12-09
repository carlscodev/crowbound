import './ui/styles.css';

import { VillageBrain } from './ai/villageBrain.ts';
import { AmbientAudio } from './art/ambientAudio.ts';
import {
  type ArchitectTool,
  BUILDING_LABELS,
  BuildingKind,
  FloorTileKind,
  LivestockSpecies,
  ResourceId,
  type SculptMode,
  WALL_SHAPE_LABELS,
  WALL_TIERS,
  type WallShapeMode,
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
import type { WallPreviewCell } from './render/weather3d.ts';
import { WorldRenderer } from './render/worldRenderer.ts';
import {
  downloadWorldFromCloud,
  exportWorldToJsonFile,
  flushPendingCloudSaveIfOnline,
  getOrCreateWorldSyncCode,
  uploadWorldToCloud,
} from './save/cloudSync.ts';
import { SaveManager } from './save/saveManager.ts';
import { FrameMetrics, type FrameTelemetrySnapshot } from './telemetry/frameMetrics.ts';
import { BuildBar } from './ui/buildBar.ts';
import { HudController } from './ui/hudController.ts';
import { InspectSheet } from './ui/inspectSheet.ts';
import { KingdomDrawer } from './ui/kingdomDrawer.ts';
import { riverSignedDistance } from './world/noise.ts';
import { isRiverReclaimed } from './world/riverReclaim.ts';
import { generateWallShapeCells, type WallGridCell } from './world/wallGeometry.ts';

const SPEED_CYCLE = [1, 2, 4, 0] as const;
const DEFAULT_SEED = 149207;

declare global {
  interface Window {
    __CROWNBOUND_QA__?: {
      getTelemetry: () => FrameTelemetrySnapshot;
      getRenderStats: () => ReturnType<WorldRenderer['getRenderStats']>;
      getQuality: () => ReturnType<WorldRenderer['getQuality']>;
      getFrameCost: () => { renderCpuMs: number; loopCpuMs: number; renderCpuPeakMs: number };
      debugSetFx: (flags: Partial<Record<'grass' | 'water' | 'weather' | 'entities' | 'shadows' | 'ridges' | 'clouds' | 'stars', boolean>>) => void;
      debugForceScale: (scale: number) => void;
      debugProfile: (on: boolean) => void;
      getPhaseProfile: () => Record<string, number>;
      debugRebuildTerrain: () => void;
      debugEntityParts: () => { name: string; visible: boolean; children: number }[];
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
      placeWallShape: (
        shape: WallShapeMode,
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        level?: number,
        freehand?: WallGridCell[],
      ) => number;
      previewWallShape: (
        shape: WallShapeMode,
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        freehand?: WallGridCell[],
      ) => number;
      clearWallPreview: () => void;
      upgradeBuilding: (buildingId: number) => void;
      moveBuilding: (buildingId: number, wx: number, wy: number) => void;
      demolishAt: (wx: number, wy: number, buildingId?: number) => void;
      clearNatureAt: (wx: number, wy: number, radius?: number) => void;
      sculptTerrain: (mode: SculptMode, wx: number, wy: number, radius?: number) => void;
      reclaimRiverAt: (wx: number, wy: number, radius?: number) => void;
      teleportCitizen: (citizenId: number, wx: number, wy: number) => void;
      orderCitizenTo: (citizenId: number, wx: number, wy: number) => void;
      riverDistanceAt: (wx: number, wy: number) => number;
      probeTile: (wx: number, wy: number) => { water: boolean; walkable: boolean };
      saveNow: () => Promise<boolean>;
      paintFloor: (floorKind: FloorTileKind, wx: number, wy: number, radius?: number) => void;
      spawnLivestock: (species: LivestockSpecies, wx: number, wy: number) => void;
      toggleSpaceOrbit: () => boolean;
      getSpaceInfo: () => { distance: number; spaceBlend: number; inSpace: boolean };
      foundVillage: (wx?: number, wy?: number) => void;
      guidePioneers: (wx: number, wy: number) => void;
      summonSettlers: () => void;
      declareHoliday: () => void;
      setDayTime: (dayTime: number) => void;
      triggerConversation: () => Promise<boolean>;
      cycleWeather: () => void;
      toggleBuildDock: () => void;
      getVoiceDebug: () => ReturnType<AmbientAudio['getVoiceDebug']>;
      getAudioDebug: () => {
        muted: boolean;
        context: ReturnType<AmbientAudio['getContextState']>;
        voice: ReturnType<AmbientAudio['getVoiceDebug']>;
      };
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

  // Register Offline-First PWA Service Worker so Valdecuervo plays 100% without internet!
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !qaMode) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
  window.addEventListener('online', () => {
    void flushPendingCloudSaveIfOnline();
  });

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
  let wallDragState: {
    shape: WallShapeMode;
    start: WallGridCell;
    end: WallGridCell;
    freehand: WallGridCell[];
  } | null = null;
  let wallPreviewCells: WallPreviewCell[] = [];

  const evaluateWallPreview = (cells: readonly WallGridCell[], shape: WallShapeMode, level: number): WallPreviewCell[] => {
    const snap = latestSnapshot;
    const tier = WALL_TIERS[Math.max(0, Math.min(WALL_TIERS.length - 1, level - 1))]!;
    let remWood = snap
      ? (snap.treasury[ResourceId.Madera] ?? 0) + (snap.marketStock[ResourceId.Madera] ?? 0)
      : 9999;
    let remStone = snap
      ? (snap.treasury[ResourceId.Piedra] ?? 0) + (snap.marketStock[ResourceId.Piedra] ?? 0)
      : 9999;
    let remIron = snap
      ? (snap.treasury[ResourceId.Hierro] ?? 0) + (snap.marketStock[ResourceId.Hierro] ?? 0)
      : 9999;
    let remCoin = snap
      ? (snap.treasury[ResourceId.Monedas] ?? 0) + (snap.marketStock[ResourceId.Monedas] ?? 0)
      : 9999;

    const preview: WallPreviewCell[] = [];
    let affordableCount = 0;
    let blockedCount = 0;
    let chargeableCount = 0;

    for (const c of cells) {
      let blocked = false;
      let alreadyCovered = false;
      if (snap) {
        const distOrigin = Math.hypot(c.x, c.y);
        const rDist = riverSignedDistance(snap.seed, c.x, c.y);
        const effRiver = distOrigin < 8.4 || isRiverReclaimed(c.x, c.y) ? Math.max(rDist, 1.4) : rDist;
        if (effRiver < 0) blocked = true;
        if (!blocked) {
          for (const b of snap.buildings) {
            const dist = Math.hypot(c.x - b.x, c.y - b.y);
            if (b.kind === BuildingKind.Palisade || b.kind === BuildingKind.Gate) {
              if (dist < 0.65) {
                if (b.level >= level) alreadyCovered = true;
                break;
              }
            } else if (dist < 1.35) {
              blocked = true;
              break;
            }
          }
        }
      }

      if (blocked) {
        blockedCount++;
        preview.push({ x: c.x, y: c.y, status: 'blocked' });
        continue;
      }
      if (alreadyCovered) {
        preview.push({ x: c.x, y: c.y, status: 'ok' });
        continue;
      }

      chargeableCount++;
      if (remWood >= tier.wood && remStone >= tier.stone && remIron >= tier.iron && remCoin >= tier.coin) {
        remWood -= tier.wood;
        remStone -= tier.stone;
        remIron -= tier.iron;
        remCoin -= tier.coin;
        affordableCount++;
        preview.push({ x: c.x, y: c.y, status: 'ok' });
      } else {
        preview.push({ x: c.x, y: c.y, status: 'funds' });
      }
    }

    const shapeLabel = WALL_SHAPE_LABELS.find((s) => s.id === shape)?.label ?? 'Muralla';
    const totalWood = chargeableCount * tier.wood;
    const totalStone = chargeableCount * tier.stone;
    const totalIron = chargeableCount * tier.iron;
    const totalCoin = chargeableCount * tier.coin;
    const costParts: string[] = [];
    if (totalWood > 0) costParts.push(`${totalWood} Ma`);
    if (totalStone > 0) costParts.push(`${totalStone} Pi`);
    if (totalIron > 0) costParts.push(`${totalIron} Hi`);
    if (totalCoin > 0) costParts.push(`${totalCoin} Mo`);
    const costStr = costParts.length > 0 ? ` (${costParts.join(', ')})` : '';
    const extraInfo =
      affordableCount < chargeableCount
        ? ` · Alcanza para ${affordableCount}/${chargeableCount} ahora`
        : blockedCount > 0
          ? ` · ${blockedCount} sobre agua/obra`
          : ' · Suelta para construir';
    buildBar.setWallDragSummary(`${shapeLabel} · ${cells.length} tramos${costStr}${extraInfo}`);
    return preview;
  };

  const toolToFloorKind = (tool: ArchitectTool): FloorTileKind | null => {
    switch (tool) {
      case 'floor_wood':
        return FloorTileKind.WoodDeck;
      case 'floor_stone':
        return FloorTileKind.StonePaving;
      case 'floor_grass':
        return FloorTileKind.GrassTurf;
      case 'floor_dirt':
        return FloorTileKind.DirtSoil;
      case 'floor_mud':
        return FloorTileKind.MudPath;
      case 'floor_sand':
        return FloorTileKind.SandDesert;
      case 'floor_lava':
        return FloorTileKind.LavaChannel;
      case 'floor_clear':
        return FloorTileKind.None;
      default:
        return null;
    }
  };

  const toolToLivestockSpecies = (tool: ArchitectTool): LivestockSpecies | null => {
    switch (tool) {
      case 'spawn_hen':
        return LivestockSpecies.Hen;
      case 'spawn_rooster':
        return LivestockSpecies.Rooster;
      case 'spawn_cow':
        return LivestockSpecies.Cow;
      case 'spawn_sheep':
        return LivestockSpecies.Sheep;
      case 'spawn_pig':
        return LivestockSpecies.Pig;
      default:
        return null;
    }
  };

  const clearWallDrag = (): void => {
    wallDragState = null;
    wallPreviewCells = [];
    buildBar.setWallDragSummary(null);
  };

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
        if (activeTool === 'build_powerplant') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.PowerPlant, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_electric_lamp') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.ElectricLamp, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_hq') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Headquarters, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_tradehall') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.TradeHall, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_bench') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Bench, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_hospital') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Hospital, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_prison') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.Prison, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_mini_fence') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.MiniFence, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        if (activeTool === 'build_mini_gate') {
          postWorker({ type: 'placeBuilding', kind: BuildingKind.MiniGate, worldX: wpos.wx, worldY: wpos.wy, level: 1 });
          return;
        }
        const floorKind = toolToFloorKind(activeTool);
        if (floorKind !== null) {
          postWorker({ type: 'paintFloor', floorKind, worldX: wpos.wx, worldY: wpos.wy, radius: 0 });
          return;
        }
        const liveSpecies = toolToLivestockSpecies(activeTool);
        if (liveSpecies !== null) {
          postWorker({ type: 'spawnLivestock', species: liveSpecies, worldX: wpos.wx, worldY: wpos.wy });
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
        if (activeTool === 'reclaim_river') {
          postWorker({ type: 'reclaimRiver', worldX: wpos.wx, worldY: wpos.wy, radius: 2.6 });
          return;
        }
        if (activeTool === 'chop_tree') {
          postWorker({ type: 'clearNatureAt', worldX: wpos.wx, worldY: wpos.wy, radius: 2.2 });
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
      buildBar.setPioneerBannerObscured(Boolean(picked));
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

  // Tactile drag-to-draw walls, continuous sandbox floor painting, drag-sweep river removal & tree clearing!
  let lastChopX = Number.NaN;
  let lastChopY = Number.NaN;
  let lastReclaimX = Number.NaN;
  let lastReclaimY = Number.NaN;
  let lastPaintTx = Number.NaN;
  let lastPaintTy = Number.NaN;
  camera.setPrimaryDragHooks({
    shouldCapture: () =>
      (activeTool === 'build_wall' ||
        activeTool === 'chop_tree' ||
        activeTool === 'reclaim_river' ||
        toolToFloorKind(activeTool) !== null) &&
      !kingdomDrawer.isOpen() &&
      latestSnapshot !== null,
    onStart: (sx, sy) => {
      hud.closePopover();
      const wp = screenToWorld3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight);
      const fk = toolToFloorKind(activeTool);
      if (fk !== null) {
        lastPaintTx = Math.floor(wp.wx);
        lastPaintTy = Math.floor(wp.wy);
        postWorker({ type: 'paintFloor', floorKind: fk, worldX: wp.wx, worldY: wp.wy, radius: 0 });
        return;
      }
      if (activeTool === 'reclaim_river') {
        lastReclaimX = wp.wx;
        lastReclaimY = wp.wy;
        postWorker({ type: 'reclaimRiver', worldX: wp.wx, worldY: wp.wy, radius: 2.6 });
        return;
      }
      if (activeTool === 'chop_tree') {
        lastChopX = wp.wx;
        lastChopY = wp.wy;
        postWorker({ type: 'clearNatureAt', worldX: wp.wx, worldY: wp.wy, radius: 2.2 });
        return;
      }
      const startCell: WallGridCell = { x: Math.round(wp.wx), y: Math.round(wp.wy) };
      const shape = buildBar.getWallShape();
      wallDragState = {
        shape,
        start: startCell,
        end: startCell,
        freehand: [startCell],
      };
      wallPreviewCells = evaluateWallPreview([startCell], shape, buildBar.getWallLevel());
    },
    onMove: (sx, sy) => {
      const wp = screenToWorld3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight);
      hoverWorld = { wx: wp.wx, wz: wp.wy };
      const fk = toolToFloorKind(activeTool);
      if (fk !== null) {
        const tx = Math.floor(wp.wx);
        const ty = Math.floor(wp.wy);
        if (tx !== lastPaintTx || ty !== lastPaintTy) {
          lastPaintTx = tx;
          lastPaintTy = ty;
          postWorker({ type: 'paintFloor', floorKind: fk, worldX: wp.wx, worldY: wp.wy, radius: 0 });
        }
        return;
      }
      if (activeTool === 'reclaim_river') {
        if (!Number.isFinite(lastReclaimX) || Math.hypot(wp.wx - lastReclaimX, wp.wy - lastReclaimY) >= 1.2) {
          lastReclaimX = wp.wx;
          lastReclaimY = wp.wy;
          postWorker({ type: 'reclaimRiver', worldX: wp.wx, worldY: wp.wy, radius: 2.6 });
        }
        return;
      }
      if (activeTool === 'chop_tree') {
        if (!Number.isFinite(lastChopX) || Math.hypot(wp.wx - lastChopX, wp.wy - lastChopY) >= 1.15) {
          lastChopX = wp.wx;
          lastChopY = wp.wy;
          postWorker({ type: 'clearNatureAt', worldX: wp.wx, worldY: wp.wy, radius: 2.2 });
        }
        return;
      }
      if (!wallDragState) return;
      const curCell: WallGridCell = { x: Math.round(wp.wx), y: Math.round(wp.wy) };
      if (wallDragState.shape === 'freehand') {
        const last = wallDragState.freehand[wallDragState.freehand.length - 1];
        if (!last || last.x !== curCell.x || last.y !== curCell.y) {
          wallDragState.freehand.push(curCell);
          wallDragState.end = curCell;
        }
      } else {
        if (wallDragState.end.x === curCell.x && wallDragState.end.y === curCell.y) return;
        wallDragState.end = curCell;
      }
      const cells = generateWallShapeCells(
        wallDragState.shape,
        wallDragState.start,
        wallDragState.end,
        wallDragState.freehand,
      );
      wallPreviewCells = evaluateWallPreview(cells, wallDragState.shape, buildBar.getWallLevel());
    },
    onEnd: (sx, sy) => {
      if (toolToFloorKind(activeTool) !== null) {
        lastPaintTx = Number.NaN;
        lastPaintTy = Number.NaN;
        return;
      }
      if (activeTool === 'reclaim_river') {
        lastReclaimX = Number.NaN;
        lastReclaimY = Number.NaN;
        return;
      }
      if (activeTool === 'chop_tree') {
        lastChopX = Number.NaN;
        lastChopY = Number.NaN;
        return;
      }
      if (!wallDragState) return;
      const wp = screenToWorld3D(sx, sy, camera, renderer.screenWidth, renderer.screenHeight);
      const endCell: WallGridCell = { x: Math.round(wp.wx), y: Math.round(wp.wy) };
      wallDragState.end = endCell;
      if (wallDragState.shape === 'freehand') {
        const last = wallDragState.freehand[wallDragState.freehand.length - 1];
        if (!last || last.x !== endCell.x || last.y !== endCell.y) {
          wallDragState.freehand.push(endCell);
        }
      }
      const cells = generateWallShapeCells(
        wallDragState.shape,
        wallDragState.start,
        wallDragState.end,
        wallDragState.freehand,
      );
      const level = buildBar.getWallLevel();
      clearWallDrag();
      if (cells.length === 1) {
        const only = cells[0]!;
        postWorker({
          type: 'placeBuilding',
          kind: BuildingKind.Palisade,
          worldX: only.x,
          worldY: only.y,
          level,
        });
      } else if (cells.length > 1) {
        postWorker({
          type: 'placeWallBatch',
          cells,
          level,
        });
      }
    },
    onCancel: () => {
      lastChopX = Number.NaN;
      lastChopY = Number.NaN;
      clearWallDrag();
    },
  });

  hud = new HudController(hudRoot, {
    onCycleSpeed: () => {
      speedIndex = (speedIndex + 1) % SPEED_CYCLE.length;
      postWorker({ type: 'setSpeed', speed: SPEED_CYCLE[speedIndex] ?? 1 });
    },
    onRecenter: () => {
      camera.recenterOn(latestSnapshot?.settlementX ?? 0, latestSnapshot?.settlementY ?? 0);
    },
    onToggleSpaceOrbit: () => {
      const enteringSpace = camera.toggleSpaceOrbit(latestSnapshot?.settlementX ?? 0, latestSnapshot?.settlementY ?? 0);
      hud.setSpaceActive(enteringSpace);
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
      buildBar.setPioneerBannerObscured(kingdomDrawer.isOpen());
    },
  });

  buildBar = new BuildBar(hudRoot, {
    onSelectTool: (tool) => {
      activeTool = tool;
      movingBuildingId = -1;
      clearWallDrag();
      if (tool !== 'explore' && inspectSheet.isOpen()) {
        selection = null;
        inspectSheet.setTarget(null, null);
      }
    },
    onSelectWallLevel: () => {},
    onSelectWallShape: () => {
      clearWallDrag();
    },
    onCycleWeather: () => {
      postWorker({ type: 'cycleWeather' });
    },
    onSummonSettlers: () => {
      postWorker({ type: 'summonSettlers' });
    },
    onFoundHere: () => {
      if (inspectSheet.isOpen()) {
        selection = null;
        inspectSheet.setTarget(null, null);
      }
      if (kingdomDrawer.isOpen()) kingdomDrawer.close();
      postWorker({ type: 'foundVillage' });
      activeTool = 'explore';
      clearWallDrag();
      buildBar.setPioneerBannerObscured(false);
      buildBar.openWithTool('build_house');
      hud.setBuildActive(true);
    },
    onClose: () => {
      activeTool = 'explore';
      movingBuildingId = -1;
      clearWallDrag();
      hud.setBuildActive(false);
    },
  });

  inspectSheet = new InspectSheet(hudRoot, {
    onDismiss: () => {
      selection = null;
      inspectSheet.setTarget(null, null);
      buildBar.setPioneerBannerObscured(buildBar.isOpen() || kingdomDrawer.isOpen());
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
    onDeclareHoliday: () => postWorker({ type: 'declareHoliday' }),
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
    onCloudUpload: async (syncCode) => {
      const state = await requestSerializedState();
      await saveManager.saveAtomic(state);
      const res = await uploadWorldToCloud(syncCode, state, {
        settlementName: latestSnapshot?.settlementName ?? 'Valdecuervo',
        day: latestSnapshot?.day ?? 1,
        population: latestSnapshot?.population ?? 4,
      });
      return res.message;
    },
    onCloudDownload: async (syncCode) => {
      const res = await downloadWorldFromCloud(syncCode);
      if (res.ok && res.state) {
        await saveManager.saveAtomic(res.state);
        postWorker({ type: 'loadState', state: res.state });
      }
      return res.message;
    },
    onExportJson: async () => {
      const state = await requestSerializedState();
      const code = getOrCreateWorldSyncCode(state.seed);
      exportWorldToJsonFile(state, code);
      return `Archivo valdecuervo-${code.toLowerCase()}.json descargado para compartir sin internet.`;
    },
    onImportJson: async (rawJson) => {
      try {
        const parsed = JSON.parse(rawJson) as SerializedSimState;
        if (!parsed || typeof parsed.seed !== 'number' || typeof parsed.citizensJson !== 'string') {
          return 'Archivo JSON de mundo inválido.';
        }
        await saveManager.saveAtomic(parsed);
        postWorker({ type: 'loadState', state: parsed });
        return `Mundo importado correctamente (Día ${Math.floor((parsed.tick ?? 0) / 1200) + 1}).`;
      } catch {
        return 'Error al leer el archivo JSON.';
      }
    },
    getWorldSyncCode: () => getOrCreateWorldSyncCode(latestSnapshot?.seed ?? DEFAULT_SEED),
    onUpdateVoiceConfig: (mode, elevenKey) => {
      audio.voiceEngine.setMode(mode);
      audio.voiceEngine.setCustomApiKey(elevenKey);
    },
    getVoiceConfig: () => ({
      mode: audio.voiceEngine.getMode(),
      elevenKey: audio.voiceEngine.getCustomApiKey(),
    }),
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

  let lastSpokenKey = '';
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

      // Trigger expressive Simlish / ElevenLabs villager speech synced to live speech balloons!
      const conv = msg.snapshot.activeConversation;
      if (conv && msg.snapshot.tick <= conv.untilTick) {
        const spId = conv.activeTurn === 1 ? conv.speakerBId : conv.speakerAId;
        const line = conv.activeTurn === 1 ? conv.lineB : conv.lineA;
        const spKey = `conv:${conv.untilTick}:${conv.activeTurn}`;
        if (spKey !== lastSpokenKey) {
          lastSpokenKey = spKey;
          const cit = msg.snapshot.citizens.find((it) => it.id === spId);
          if (cit) {
            audio.speakVillagerLine(line, {
              sexAge: cit.sexAge,
              ageYears: cit.ageYears,
              emotion: cit.emotion,
              seed: cit.id + conv.activeTurn,
              worldX: cit.x,
              worldY: cit.y,
              speakerId: cit.id,
            });
          }
        }
      } else if (msg.snapshot.activeSpeaker && msg.snapshot.activeSpeaker.text.length > 0) {
        const sp = msg.snapshot.activeSpeaker;
        const spKey = `sp:${sp.citizenId}:${sp.text}`;
        if (spKey !== lastSpokenKey) {
          lastSpokenKey = spKey;
          const cit = msg.snapshot.citizens.find((it) => it.id === sp.citizenId);
          if (cit) {
            audio.speakVillagerLine(sp.text, {
              sexAge: cit.sexAge,
              ageYears: cit.ageYears,
              emotion: cit.emotion,
              seed: cit.id,
              worldX: cit.x,
              worldY: cit.y,
              speakerId: cit.id,
            });
          }
        }
      }
      villageBrain.tick(
        msg.snapshot,
        (directives) => {
          postWorker({ type: 'applyLlmDirectives', directives });
        },
        (conv) => {
          postWorker({
            type: 'applyAiConversation',
            speakerAId: conv.speakerAId,
            speakerBId: conv.speakerBId,
            lineA: conv.lineA,
            lineB: conv.lineB,
            source: conv.source,
            factShared: conv.factShared,
          });
        },
      );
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
  let renderCpuEma = 0;
  let loopCpuEma = 0;
  let renderCpuPeak = 0;

  const tickRenderLoop = (): void => {
    requestAnimationFrame(tickRenderLoop);
    const loopStart = performance.now();
    const now = loopStart;
    const dtSec = Math.min(0.1, (now - lastNow) / 1000);
    lastNow = now;

    camera.update(dtSec);
    const focus = camera.getWorldFocus();
    audio.setListener(focus.wx, focus.wy, camera.yaw, camera.distance);
    hud.setSpaceActive(camera.isInSpace());
    const renderStart = performance.now();
    renderer.render(
      latestSnapshot,
      camera,
      selection,
      (now - startNow) / 1000,
      dtSec,
      activeTool,
      hoverWorld,
      wallPreviewCells,
    );
    const renderMs = performance.now() - renderStart;
    renderCpuEma = renderCpuEma === 0 ? renderMs : renderCpuEma * 0.9 + renderMs * 0.1;
    if (renderMs > renderCpuPeak) renderCpuPeak = renderMs;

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

    loopCpuEma = loopCpuEma === 0 ? performance.now() - loopStart : loopCpuEma * 0.9 + (performance.now() - loopStart) * 0.1;

    if (qaEl && ++qaFrameTick % 12 === 0) {
      const tele = metrics.getSnapshot();
      qaEl.textContent = `3D | FPS ${tele.fps} | p50 ${tele.p50FrameMs}ms | p95 ${tele.p95FrameMs}ms | DC ${tele.drawCalls} | ENT ${tele.activeEntities} | TICK ${tele.tickMs}ms`;
    }
  };
  requestAnimationFrame(tickRenderLoop);

  window.__CROWNBOUND_QA__ = {
    getTelemetry: () => metrics.getSnapshot(),
    getRenderStats: () => renderer.getRenderStats(),
    getQuality: () => renderer.getQuality(),
    getFrameCost: () => ({
      renderCpuMs: Math.round(renderCpuEma * 100) / 100,
      loopCpuMs: Math.round(loopCpuEma * 100) / 100,
      renderCpuPeakMs: Math.round(renderCpuPeak * 100) / 100,
    }),
    debugSetFx: (flags: Partial<Record<'grass' | 'water' | 'weather' | 'entities' | 'shadows' | 'ridges' | 'clouds' | 'stars', boolean>>) =>
      renderer.debugSetFx(flags),
    debugForceScale: (scale: number) => renderer.debugForceScale(scale),
    debugProfile: (on: boolean) => renderer.debugProfile(on),
    getPhaseProfile: () => renderer.getPhaseProfile(),
    debugRebuildTerrain: () => renderer.debugRebuildTerrain(),
    debugEntityParts: () => renderer.debugEntityParts(),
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
    placeWallShape: (shape, x0, y0, x1, y1, level = 1, freehand) => {
      const cells = generateWallShapeCells(shape, { x: x0, y: y0 }, { x: x1, y: y1 }, freehand);
      postWorker({ type: 'placeWallBatch', cells, level });
      return cells.length;
    },
    previewWallShape: (shape, x0, y0, x1, y1, freehand) => {
      const cells = generateWallShapeCells(shape, { x: x0, y: y0 }, { x: x1, y: y1 }, freehand);
      wallPreviewCells = evaluateWallPreview(cells, shape, buildBar.getWallLevel());
      return cells.length;
    },
    clearWallPreview: () => {
      clearWallDrag();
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
    clearNatureAt: (wx, wy, radius = 2.2) => {
      postWorker({ type: 'clearNatureAt', worldX: wx, worldY: wy, radius });
    },
    sculptTerrain: (mode, wx, wy, radius = 3.4) => {
      postWorker({ type: 'sculptTerrain', mode, worldX: wx, worldY: wy, radius });
    },
    reclaimRiverAt: (wx, wy, radius = 2.6) => {
      postWorker({ type: 'reclaimRiver', worldX: wx, worldY: wy, radius });
    },
    teleportCitizen: (citizenId, wx, wy) => {
      postWorker({ type: 'debugTeleportCitizen', citizenId, worldX: wx, worldY: wy });
    },
    orderCitizenTo: (citizenId, wx, wy) => {
      postWorker({ type: 'debugOrderCitizenTo', citizenId, worldX: wx, worldY: wy });
    },
    riverDistanceAt: (wx, wy) => {
      const seed = latestSnapshot?.seed ?? DEFAULT_SEED;
      return riverSignedDistance(seed, wx, wy);
    },
    probeTile: (wx, wy) => renderer.probeTile(wx, wy),
    saveNow: async () => {
      const state = await requestSerializedState();
      await saveManager.saveAtomic(state);
      return true;
    },
    paintFloor: (floorKind, wx, wy, radius = 0) => {
      postWorker({ type: 'paintFloor', floorKind, worldX: wx, worldY: wy, radius });
    },
    spawnLivestock: (species, wx, wy) => {
      postWorker({ type: 'spawnLivestock', species, worldX: wx, worldY: wy });
    },
    toggleSpaceOrbit: () => {
      const enteringSpace = camera.toggleSpaceOrbit(latestSnapshot?.settlementX ?? 0, latestSnapshot?.settlementY ?? 0);
      hud.setSpaceActive(enteringSpace);
      return enteringSpace;
    },
    getSpaceInfo: () => ({
      distance: Math.round(camera.distance * 10) / 10,
      spaceBlend: Math.round(camera.getSpaceBlend() * 100) / 100,
      inSpace: camera.isInSpace(),
    }),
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
    declareHoliday: () => {
      postWorker({ type: 'declareHoliday' });
    },
    setDayTime: (dayTime) => {
      postWorker({ type: 'setDayTime', dayTime });
    },
    triggerConversation: async () => {
      if (!latestSnapshot || latestSnapshot.citizens.length < 2) return false;
      const a = latestSnapshot.citizens[0]!;
      const b = latestSnapshot.citizens[1]!;
      villageBrain.minds.observeOwnExperience(latestSnapshot);
      const ctxA = villageBrain.minds.getPrivateContextLines(a);
      const ctxB = villageBrain.minds.getPrivateContextLines(b);
      const factShared = villageBrain.minds.shareKnowledgeBetween(a, b);
      const remote = villageBrain.llm.isRemoteReady()
        ? await villageBrain.llm.converseBetweenCitizens(a, b, ctxA, ctxB, latestSnapshot)
        : null;
      const lines = remote ?? villageBrain.minds.synthesizeLocalConversation(a, b, latestSnapshot);
      postWorker({
        type: 'applyAiConversation',
        speakerAId: a.id,
        speakerBId: b.id,
        lineA: lines.lineA,
        lineB: lines.lineB,
        source: remote ? 'remote' : 'local',
        factShared,
      });
      return true;
    },
    cycleWeather: () => {
      postWorker({ type: 'cycleWeather' });
    },
    toggleBuildDock: () => {
      const openNow = buildBar.toggle();
      hud.setBuildActive(openNow);
    },
    getVoiceDebug: () => audio.getVoiceDebug(),
    getAudioDebug: () => ({ muted: audio.isMuted(), context: audio.getContextState(), voice: audio.getVoiceDebug() }),
  };
}

void boot();

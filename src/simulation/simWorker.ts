import { LivestockSpecies, SIM_HZ, SNAPSHOT_INTERVAL_TICKS } from '../core/constants.ts';
import type { WorkerInMessage, WorkerOutMessage } from '../core/types.ts';
import { SimEngine } from './simEngine.ts';

let engine: SimEngine | null = null;
let timerId: ReturnType<typeof setInterval> | null = null;
let ticksSinceSnapshot = 0;

function post(msg: WorkerOutMessage): void {
  self.postMessage(msg);
}

function sendSnapshot(): void {
  if (!engine) return;
  post({ type: 'snapshot', snapshot: engine.buildSnapshot() });
}

function startLoop(): void {
  if (timerId !== null) clearInterval(timerId);
  const intervalMs = Math.round(1000 / SIM_HZ);

  timerId = setInterval(() => {
    if (!engine) return;
    if (engine.speed <= 0) return;

    const steps = Math.min(4, Math.max(1, Math.floor(engine.speed)));
    for (let i = 0; i < steps; i++) {
      engine.step();
    }
    ticksSinceSnapshot++;
    if (ticksSinceSnapshot >= SNAPSHOT_INTERVAL_TICKS) {
      ticksSinceSnapshot = 0;
      sendSnapshot();
    }
  }, intervalMs);
}

self.onmessage = (ev: MessageEvent<WorkerInMessage>): void => {
  const msg = ev.data;
  try {
    switch (msg.type) {
      case 'init': {
        engine = new SimEngine(msg.seed, 'pioneer');
        // Load saved world only if it belongs to the new Pioneer Zero-to-Kingdom schema
        if (msg.savedState && msg.savedState.pioneerSchemaVersion === 4) {
          engine.deserialize(msg.savedState);
        }
        startLoop();
        sendSnapshot();
        break;
      }
      case 'setSpeed': {
        if (!engine) break;
        engine.speed = msg.speed;
        sendSnapshot();
        break;
      }
      case 'setCameraFocus': {
        if (!engine) break;
        engine.cameraFocusX = msg.worldX;
        engine.cameraFocusY = msg.worldY;
        break;
      }
      case 'setMayorPlan': {
        if (!engine) break;
        engine.setMayorPlan(msg.plan);
        sendSnapshot();
        break;
      }
      case 'setTaxRate': {
        if (!engine) break;
        engine.setTaxRate(msg.taxRate);
        sendSnapshot();
        break;
      }
      case 'expandWard': {
        if (!engine) break;
        engine.requestWardExpansion();
        sendSnapshot();
        break;
      }
      case 'giftTribe': {
        if (!engine) break;
        engine.sendGiftToTribe(msg.tribeId);
        sendSnapshot();
        break;
      }
      case 'toggleChosen': {
        if (!engine) break;
        engine.toggleChosen(msg.citizenId);
        sendSnapshot();
        break;
      }
      case 'castChosenPower': {
        if (!engine) break;
        engine.castChosenPower(msg.citizenId, msg.power);
        sendSnapshot();
        break;
      }
      case 'setSettlementReligion': {
        if (!engine) break;
        engine.setSettlementReligion(msg.religion);
        sendSnapshot();
        break;
      }
      case 'launchMineExpedition': {
        if (!engine) break;
        engine.launchMineExpedition();
        sendSnapshot();
        break;
      }
      case 'triggerRaidTest': {
        if (!engine) break;
        engine.triggerRaid();
        sendSnapshot();
        break;
      }
      case 'spawnWaterSplash': {
        if (!engine) break;
        engine.spawnWaterSplash(msg.worldX, msg.worldY, msg.strength);
        break;
      }
      case 'guidePioneers': {
        if (!engine) break;
        engine.guidePioneers(msg.worldX, msg.worldY);
        sendSnapshot();
        break;
      }
      case 'foundVillage': {
        if (!engine) break;
        engine.foundVillage(msg.worldX, msg.worldY);
        sendSnapshot();
        break;
      }
      case 'summonSettlers': {
        if (!engine) break;
        engine.summonSettlers();
        sendSnapshot();
        break;
      }
      case 'placeBuilding': {
        if (!engine) break;
        engine.placeBuilding(msg.kind, msg.worldX, msg.worldY, msg.level ?? 1);
        sendSnapshot();
        break;
      }
      case 'placeWallBatch': {
        if (!engine) break;
        engine.placeWallBatch(msg.cells, msg.level ?? 1);
        sendSnapshot();
        break;
      }
      case 'moveBuilding': {
        if (!engine) break;
        engine.moveBuilding(msg.buildingId, msg.worldX, msg.worldY);
        sendSnapshot();
        break;
      }
      case 'upgradeBuilding': {
        if (!engine) break;
        engine.upgradeBuilding(msg.buildingId);
        sendSnapshot();
        break;
      }
      case 'demolishAt': {
        if (!engine) break;
        engine.demolishAt(msg.worldX, msg.worldY, msg.buildingId);
        sendSnapshot();
        break;
      }
      case 'clearNatureAt': {
        if (!engine) break;
        engine.clearNatureAt(msg.worldX, msg.worldY, msg.radius ?? 2.1);
        sendSnapshot();
        break;
      }
      case 'sculptTerrain': {
        if (!engine) break;
        engine.sculptTerrain(msg.mode, msg.worldX, msg.worldY, msg.radius);
        sendSnapshot();
        break;
      }
      case 'reclaimRiver': {
        if (!engine) break;
        engine.reclaimRiver(msg.worldX, msg.worldY, msg.radius);
        sendSnapshot();
        break;
      }
      case 'debugTeleportCitizen': {
        if (!engine) break;
        engine.debugTeleportCitizen(msg.citizenId, msg.worldX, msg.worldY);
        sendSnapshot();
        break;
      }
      case 'debugOrderCitizenTo': {
        if (!engine) break;
        engine.debugOrderCitizenTo(msg.citizenId, msg.worldX, msg.worldY);
        sendSnapshot();
        break;
      }
      case 'paintFloor': {
        if (!engine) break;
        engine.paintFloor(msg.floorKind, msg.worldX, msg.worldY, msg.radius ?? 0);
        sendSnapshot();
        break;
      }
      case 'spawnLivestock': {
        if (!engine) break;
        engine.spawnPlayerLivestock(
          msg.species ?? LivestockSpecies.Hen,
          msg.worldX ?? engine.settlementX,
          msg.worldY ?? engine.settlementY,
        );
        sendSnapshot();
        break;
      }
      case 'cycleWeather': {
        if (!engine) break;
        engine.cycleWeather();
        sendSnapshot();
        break;
      }
      case 'applyLlmDirectives': {
        if (!engine) break;
        engine.applyLlmDirectives(msg.directives);
        break;
      }
      case 'applyAiConversation': {
        if (!engine) break;
        engine.applyAiConversation(msg.speakerAId, msg.speakerBId, msg.lineA, msg.lineB, msg.source);
        sendSnapshot();
        break;
      }
      case 'declareHoliday': {
        if (!engine) break;
        engine.declareHoliday();
        sendSnapshot();
        break;
      }
      case 'setDayTime': {
        if (!engine) break;
        engine.setDayTime(msg.dayTime);
        sendSnapshot();
        break;
      }
      case 'recordPlayerChat': {
        if (!engine) break;
        engine.recordPlayerChat(msg.targetKind, msg.targetId);
        sendSnapshot();
        break;
      }
      case 'requestSave': {
        if (!engine) break;
        post({ type: 'saveReady', requestId: msg.requestId, state: engine.serialize() });
        break;
      }
      case 'loadState': {
        if (!engine) engine = new SimEngine(msg.state.seed);
        engine.deserialize(msg.state);
        sendSnapshot();
        break;
      }
      case 'resetWorld': {
        engine = new SimEngine(msg.seed, 'pioneer');
        sendSnapshot();
        break;
      }
    }
  } catch (err) {
    post({
      type: 'error',
      message: err instanceof Error ? err.message : 'Error interno en el motor de simulación',
    });
  }
};

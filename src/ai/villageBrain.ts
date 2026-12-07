import {
  IntentionId,
  ResourceId,
  TownPlanId,
} from '../core/constants.ts';
import type {
  LlmCitizenDirective,
  LlmConfig,
  LlmVillageDirectives,
  WorldSnapshot,
} from '../core/types.ts';
import { composeAmbientSpeech } from './dialogueComposer.ts';
import { LLM_BATCH_SIZE, LLM_INTERVAL_MS, LlmBrain } from './llmBrain.ts';

/**
 * Hybrid AI Orchestrator:
 * Periodically enriches village intentions & ambient Spanish speech asynchronously
 * via TokenRouter LlmBrain while guaranteeing an instant deterministic localPlan() fallback.
 */
export class VillageBrain {
  readonly llm: LlmBrain;
  private lastCycleMs = 0;
  private cursor = 0;

  constructor(config?: Partial<LlmConfig>, fetchImpl?: typeof fetch) {
    this.llm = new LlmBrain(config, fetchImpl);
  }

  localPlan(snapshot: WorldSnapshot): LlmVillageDirectives {
    const food =
      (snapshot.totalStock[ResourceId.Comida] ?? 0) +
      (snapshot.totalStock[ResourceId.Carne] ?? 0) +
      (snapshot.totalStock[ResourceId.Pescado] ?? 0);
    const wood = snapshot.totalStock[ResourceId.Madera] ?? 0;

    let plan = TownPlanId.Ninguno;
    if (snapshot.raiders.length > 0) {
      plan = TownPlanId.Guardia;
    } else if (food < snapshot.population * 2) {
      plan = TownPlanId.Pesca;
    } else if (snapshot.homelessCount >= 3 && wood >= 14) {
      plan = TownPlanId.Construccion;
    } else if (snapshot.dayTime > 0.78 || snapshot.dayTime < 0.2) {
      plan = TownPlanId.Guardia;
    }

    const aldeanos: LlmCitizenDirective[] = [];
    const total = snapshot.citizens.length;
    if (total > 0) {
      const count = Math.min(LLM_BATCH_SIZE, total);
      for (let i = 0; i < count; i++) {
        const c = snapshot.citizens[(this.cursor + i) % total];
        if (!c) continue;
        let intencion = c.intention;
        if (plan === TownPlanId.Pesca && c.needs[0] < 60) intencion = IntentionId.Pescar;
        else if (plan === TownPlanId.Construccion && c.homeId < 0) intencion = IntentionId.Construir;

        const dice = composeAmbientSpeech(
          intencion,
          c.emotion,
          snapshot.tick + c.id * 17,
          c.recentMemories[0],
        );
        aldeanos.push({
          id: c.id,
          intencion,
          emocion: c.emotion,
          dice,
        });
      }
      this.cursor = (this.cursor + count) % total;
    }

    return { plan, aldeanos, source: 'local' };
  }

  tick(snapshot: WorldSnapshot, onDirectives: (dir: LlmVillageDirectives) => void, nowMs = Date.now()): void {
    if (nowMs - this.lastCycleMs < LLM_INTERVAL_MS) return;
    if (this.llm.isInFlight()) return;
    this.lastCycleMs = nowMs;

    if (!this.llm.isRemoteReady()) {
      onDirectives(this.localPlan(snapshot));
      return;
    }

    void this.llm.requestVillagePlan(snapshot, nowMs).then((remote) => {
      if (remote) {
        onDirectives(remote);
      } else {
        onDirectives(this.localPlan(snapshot));
      }
    });
  }
}

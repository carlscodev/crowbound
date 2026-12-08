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
import { IndividualMindStore } from './individualMinds.ts';
import { LLM_BATCH_SIZE, LLM_INTERVAL_MS, LlmBrain } from './llmBrain.ts';

export interface LiveAiConversationPayload {
  speakerAId: number;
  speakerBId: number;
  lineA: string;
  lineB: string;
  source: 'remote' | 'local';
  factShared?: string;
}

/**
 * Hybrid Decentralized AI Orchestrator:
 * - Maintains private subjective knowledge per citizen (IndividualMindStore — NO shared hive mind!)
 * - Drives live 2-citizen back-and-forth AI conversations via real LLM (/api/llm) with instant rich local fallback
 * - Periodically enriches citizen intentions asynchronously without blocking the simulation.
 */
export class VillageBrain {
  readonly llm: LlmBrain;
  readonly minds = new IndividualMindStore();
  private lastCycleMs = 0;
  private lastConvoMs = 0;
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
    } else if (snapshot.isHoliday) {
      plan = TownPlanId.Fiesta;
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

  tick(
    snapshot: WorldSnapshot,
    onDirectives: (dir: LlmVillageDirectives) => void,
    onConversation?: (conv: LiveAiConversationPayload) => void,
    nowMs = Date.now(),
  ): void {
    this.minds.observeOwnExperience(snapshot);

    // 1. Live 2-citizen decentralized AI conversation whenever two distinct villagers meet!
    if (
      onConversation &&
      snapshot.founded &&
      !snapshot.activeConversation &&
      nowMs - this.lastConvoMs >= 8500 &&
      !this.llm.isInFlight()
    ) {
      const pair = this.minds.pickConversingPair(snapshot);
      if (pair) {
        this.lastConvoMs = nowMs;
        const ctxA = this.minds.getPrivateContextLines(pair.a);
        const ctxB = this.minds.getPrivateContextLines(pair.b);
        const factShared = this.minds.shareKnowledgeBetween(pair.a, pair.b);

        if (this.llm.isRemoteReady()) {
          void this.llm.converseBetweenCitizens(pair.a, pair.b, ctxA, ctxB, snapshot).then((remote) => {
            if (remote) {
              onConversation({
                speakerAId: pair.a.id,
                speakerBId: pair.b.id,
                lineA: remote.lineA,
                lineB: remote.lineB,
                source: 'remote',
                factShared,
              });
            } else {
              const local = this.minds.synthesizeLocalConversation(pair.a, pair.b, snapshot);
              onConversation({
                speakerAId: pair.a.id,
                speakerBId: pair.b.id,
                lineA: local.lineA,
                lineB: local.lineB,
                source: 'local',
                factShared,
              });
            }
          });
          return;
        }

        const local = this.minds.synthesizeLocalConversation(pair.a, pair.b, snapshot);
        onConversation({
          speakerAId: pair.a.id,
          speakerBId: pair.b.id,
          lineA: local.lineA,
          lineB: local.lineB,
          source: 'local',
          factShared,
        });
        return;
      }
    }

    // 2. Periodic village intention enrichment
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

import { fnv1aString } from '../core/hash.ts';
import type { SaveEnvelopeV2, SerializedSimState } from '../core/types.ts';

export const SAVE_SCHEMA_VERSION = 2 as const;

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  envelope?: SaveEnvelopeV2;
}

export function computePayloadChecksum(payload: SerializedSimState): string {
  return fnv1aString(JSON.stringify(payload));
}

export function createSaveEnvelope(payload: SerializedSimState, nowIso = new Date().toISOString()): SaveEnvelopeV2 {
  return {
    version: SAVE_SCHEMA_VERSION,
    savedAtIso: nowIso,
    checksum: computePayloadChecksum(payload),
    payload,
  };
}

function isSerializedSimState(obj: unknown): obj is SerializedSimState {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const r = obj as Record<string, unknown>;
  return (
    typeof r.seed === 'number' &&
    Number.isFinite(r.seed) &&
    typeof r.tick === 'number' &&
    r.tick >= 0 &&
    typeof r.speed === 'number' &&
    typeof r.settlementName === 'string' &&
    typeof r.mayorPlan === 'number' &&
    typeof r.taxRate === 'number' &&
    typeof r.palisadeRadius === 'number' &&
    typeof r.wardLevel === 'number' &&
    typeof r.worldRngState === 'number' &&
    typeof r.ledgerJson === 'string' &&
    typeof r.citizensJson === 'string' &&
    typeof r.petsJson === 'string' &&
    typeof r.wildlifeJson === 'string' &&
    typeof r.tribesJson === 'string' &&
    typeof r.buildingsJson === 'string' &&
    typeof r.theatersJson === 'string' &&
    typeof r.footpathsJson === 'string' &&
    typeof r.chronicleJson === 'string' &&
    typeof r.speakerJson === 'string'
  );
}

/**
 * Migrates legacy v1 payloads to v2 and strictly validates schema + FNV-1a checksum.
 */
export function validateAndMigrateSave(raw: unknown): ValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, reason: 'Registro de guardado no es un objeto válido.' };
  }
  const rec = raw as Record<string, unknown>;

  // Support v1 -> v2 migration if a legacy save is ever encountered
  if (rec.version === 1 && isSerializedSimState(rec.payload)) {
    const migrated = createSaveEnvelope(
      rec.payload,
      typeof rec.savedAtIso === 'string' ? rec.savedAtIso : new Date().toISOString(),
    );
    return { valid: true, envelope: migrated };
  }

  if (rec.version !== SAVE_SCHEMA_VERSION) {
    return { valid: false, reason: `Versión incompatible: ${String(rec.version)}` };
  }

  if (typeof rec.checksum !== 'string' || typeof rec.savedAtIso !== 'string') {
    return { valid: false, reason: 'Faltan metadatos de integridad.' };
  }

  if (!isSerializedSimState(rec.payload)) {
    return { valid: false, reason: 'Estructura de estado de simulación incompleta.' };
  }

  // Verify JSON parseability of embedded sub-buffers
  try {
    JSON.parse(rec.payload.ledgerJson);
    JSON.parse(rec.payload.citizensJson);
    JSON.parse(rec.payload.buildingsJson);
  } catch {
    return { valid: false, reason: 'Sub-bloques JSON dañados.' };
  }

  const expected = computePayloadChecksum(rec.payload);
  if (expected !== rec.checksum) {
    return { valid: false, reason: `Suma de verificación inválida (esperado ${expected}, recibido ${rec.checksum}).` };
  }

  return {
    valid: true,
    envelope: {
      version: SAVE_SCHEMA_VERSION,
      savedAtIso: rec.savedAtIso,
      checksum: rec.checksum,
      payload: rec.payload,
    },
  };
}

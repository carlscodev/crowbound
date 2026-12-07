import type { LlmConfig, SaveEnvelopeV2, SerializedSimState } from '../core/types.ts';
import { createSaveEnvelope, validateAndMigrateSave } from './saveMigrations.ts';

const DB_NAME = 'crownbound_storage_v2';
const STORE_NAME = 'slots';
const DB_VERSION = 1;

export const SLOT_ACTIVE = 'crownbound_save_active';
export const SLOT_TEMP = 'crownbound_save_temp';
export const SLOT_BACKUP = 'crownbound_save.backup';
export const SLOT_CORRUPT = 'crownbound_save_corrupt';
export const SLOT_LLM_CONFIG = 'crownbound_llm_config';

export interface LoadOutcome {
  status: 'ok' | 'recovered_backup' | 'empty' | 'quarantined';
  envelope?: SaveEnvelopeV2;
  message: string;
}

export class SaveManager {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly idbFactory: IDBFactory | null;

  constructor(idbFactory?: IDBFactory) {
    this.idbFactory = idbFactory ?? (typeof indexedDB !== 'undefined' ? indexedDB : null);
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    if (!this.idbFactory) {
      return Promise.reject(new Error('IndexedDB no disponible en este entorno'));
    }

    const factory = this.idbFactory;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Error abriendo IndexedDB'));
    });
    return this.dbPromise;
  }

  async getRawSlot(slot: string): Promise<unknown> {
    const db = await this.openDb();
    return new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(slot);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error(`Error leyendo ${slot}`));
    });
  }

  async putRawSlot(slot: string, value: unknown): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Error escribiendo ${slot}`));
    });
  }

  async deleteRawSlot(slot: string): Promise<void> {
    const db = await this.openDb();
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Error borrando ${slot}`));
    });
  }

  /**
   * Atomic write protocol:
   * 1. Serialize to temp slot
   * 2. Read back & verify schema + FNV-1a checksum
   * 3. Rotate existing active save to `.backup`
   * 4. Promote verified temp to active & clean temp
   */
  async saveAtomic(payload: SerializedSimState): Promise<SaveEnvelopeV2> {
    const envelope = createSaveEnvelope(payload);

    // Step 1: Write to temp slot
    await this.putRawSlot(SLOT_TEMP, envelope);

    // Step 2: Re-read temp and strictly verify integrity before touching active/backup
    const readBack = await this.getRawSlot(SLOT_TEMP);
    const check = validateAndMigrateSave(readBack);
    if (!check.valid || !check.envelope) {
      throw new Error(`Fallo de verificación al guardar: ${check.reason ?? 'desconocido'}`);
    }

    // Step 3: Rotate previous active save to `.backup` if valid
    const prevActive = await this.getRawSlot(SLOT_ACTIVE);
    if (prevActive !== undefined && prevActive !== null) {
      const prevCheck = validateAndMigrateSave(prevActive);
      if (prevCheck.valid && prevCheck.envelope) {
        await this.putRawSlot(SLOT_BACKUP, prevCheck.envelope);
      }
    }

    // Step 4: Promote verified temp to active
    await this.putRawSlot(SLOT_ACTIVE, check.envelope);
    await this.deleteRawSlot(SLOT_TEMP);
    return check.envelope;
  }

  /**
   * Loads active save. If active fails validation, quarantines it under `crownbound_save_corrupt`
   * (never silently deleting user data) and attempts automatic recovery from `.backup`.
   */
  async loadWithRecovery(): Promise<LoadOutcome> {
    const rawActive = await this.getRawSlot(SLOT_ACTIVE);

    if (rawActive !== undefined && rawActive !== null) {
      const check = validateAndMigrateSave(rawActive);
      if (check.valid && check.envelope) {
        return {
          status: 'ok',
          envelope: check.envelope,
          message: 'Partida cargada correctamente.',
        };
      }

      // Quarantine corrupted save without silently deleting it
      await this.putRawSlot(SLOT_CORRUPT, {
        quarantinedAtIso: new Date().toISOString(),
        reason: check.reason ?? 'Validación fallida',
        corruptedData: rawActive,
      });

      // Attempt recovery from `.backup`
      const rawBackup = await this.getRawSlot(SLOT_BACKUP);
      if (rawBackup !== undefined && rawBackup !== null) {
        const backupCheck = validateAndMigrateSave(rawBackup);
        if (backupCheck.valid && backupCheck.envelope) {
          await this.putRawSlot(SLOT_ACTIVE, backupCheck.envelope);
          return {
            status: 'recovered_backup',
            envelope: backupCheck.envelope,
            message: 'Guardado dañado aislado en cuarentena; copia de respaldo restaurada.',
          };
        }
      }

      return {
        status: 'quarantined',
        message: 'Guardado dañado aislado en cuarentena sin eliminar datos.',
      };
    }

    // Check if backup exists alone
    const rawBackup = await this.getRawSlot(SLOT_BACKUP);
    if (rawBackup !== undefined && rawBackup !== null) {
      const backupCheck = validateAndMigrateSave(rawBackup);
      if (backupCheck.valid && backupCheck.envelope) {
        return {
          status: 'recovered_backup',
          envelope: backupCheck.envelope,
          message: 'Copia de respaldo cargada.',
        };
      }
    }

    return {
      status: 'empty',
      message: 'Sin partida guardada.',
    };
  }

  async saveLlmConfig(config: LlmConfig): Promise<void> {
    await this.putRawSlot(SLOT_LLM_CONFIG, config);
  }

  async loadLlmConfig(): Promise<Partial<LlmConfig> | null> {
    try {
      const raw = await this.getRawSlot(SLOT_LLM_CONFIG);
      if (!raw || typeof raw !== 'object') return null;
      const r = raw as Record<string, unknown>;
      return {
        apiBase: typeof r.apiBase === 'string' ? r.apiBase : undefined,
        model: typeof r.model === 'string' ? r.model : undefined,
        apiKey: typeof r.apiKey === 'string' ? r.apiKey : undefined,
        enabled: typeof r.enabled === 'boolean' ? r.enabled : undefined,
      };
    } catch {
      return null;
    }
  }

  close(): void {
    if (this.dbPromise) {
      void this.dbPromise.then((db) => db.close()).catch(() => {});
      this.dbPromise = null;
    }
  }
}

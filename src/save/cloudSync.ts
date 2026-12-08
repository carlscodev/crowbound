import type { SerializedSimState } from '../core/types.ts';

const SYNC_CODE_STORAGE = 'crowbound_world_sync_code';
const PENDING_CLOUD_SYNC_KEY = 'crowbound_pending_cloud_sync';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeSyncCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function getOrCreateWorldSyncCode(seed: number): string {
  if (typeof window !== 'undefined') {
    const existing = window.localStorage.getItem(SYNC_CODE_STORAGE);
    if (existing && existing.length >= 4) return existing;
  }
  let h = ((seed >>> 0) ^ 0x5f3759df) >>> 0;
  let code = 'VC';
  for (let i = 0; i < 4; i++) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    code += CODE_ALPHABET[h % CODE_ALPHABET.length] ?? 'A';
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(SYNC_CODE_STORAGE, code);
  }
  return code;
}

export function setStoredWorldSyncCode(code: string): string {
  const clean = normalizeSyncCode(code);
  if (clean.length >= 4 && typeof window !== 'undefined') {
    window.localStorage.setItem(SYNC_CODE_STORAGE, clean);
  }
  return clean;
}

export interface CloudSyncResult {
  ok: boolean;
  queuedOffline?: boolean;
  configured?: boolean;
  syncCode: string;
  message: string;
  state?: SerializedSimState;
}

export async function uploadWorldToCloud(
  rawCode: string,
  state: SerializedSimState,
  meta: { settlementName: string; day: number; population: number },
): Promise<CloudSyncResult> {
  const syncCode = setStoredWorldSyncCode(rawCode) || getOrCreateWorldSyncCode(state.seed);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    queueOfflineCloudSave(syncCode, state, meta);
    return {
      ok: false,
      queuedOffline: true,
      syncCode,
      message: `Sin internet: guardado local en cola para subir cuando vuelva la conexión (${syncCode}).`,
    };
  }

  try {
    const res = await fetch('/api/saves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        syncCode,
        settlementName: meta.settlementName,
        day: meta.day,
        population: meta.population,
        state,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      configured?: boolean;
      error?: string;
    };

    if (res.ok && data.ok) {
      clearPendingOfflineCloudSave();
      return {
        ok: true,
        configured: true,
        syncCode,
        message: `Mundo guardado en la nube Supabase (Código: ${syncCode}). Ábrelo en tu teléfono con este código.`,
      };
    }

    if (res.status === 503 || data.configured === false) {
      queueOfflineCloudSave(syncCode, state, meta);
      return {
        ok: false,
        configured: false,
        syncCode,
        message: `Guardado localmente. Vincula Supabase en Vercel para activar la sincronización automática (${syncCode}).`,
      };
    }

    return {
      ok: false,
      configured: true,
      syncCode,
      message: data.error || `Error subiendo mundo (${res.status}).`,
    };
  } catch {
    queueOfflineCloudSave(syncCode, state, meta);
    return {
      ok: false,
      queuedOffline: true,
      syncCode,
      message: `Sin conexión al servidor: guardado local listo para sincronizar (${syncCode}).`,
    };
  }
}

export async function downloadWorldFromCloud(rawCode: string): Promise<CloudSyncResult> {
  const syncCode = normalizeSyncCode(rawCode);
  if (syncCode.length < 4) {
    return { ok: false, syncCode, message: 'Escribe un código de mundo de al menos 4 letras/números.' };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, queuedOffline: true, syncCode, message: 'Estás sin internet. Usa Importar JSON para cargar sin conexión.' };
  }

  try {
    const res = await fetch(`/api/saves?code=${encodeURIComponent(syncCode)}`, { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as {
      found?: boolean;
      configured?: boolean;
      error?: string;
      settlementName?: string;
      day?: number;
      state?: SerializedSimState;
    };

    if (res.ok && data.found && data.state) {
      setStoredWorldSyncCode(syncCode);
      return {
        ok: true,
        configured: true,
        syncCode,
        state: data.state,
        message: `Mundo "${data.settlementName ?? 'Valdecuervo'}" (Día ${data.day ?? 1}) cargado desde Supabase.`,
      };
    }

    return {
      ok: false,
      configured: data.configured,
      syncCode,
      message: data.error || 'No se encontró ningún mundo guardado con ese código.',
    };
  } catch {
    return { ok: false, syncCode, message: 'No se pudo contactar el servidor de nube Supabase.' };
  }
}

function queueOfflineCloudSave(
  syncCode: string,
  state: SerializedSimState,
  meta: { settlementName: string; day: number; population: number },
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PENDING_CLOUD_SYNC_KEY, JSON.stringify({ syncCode, meta, state }));
  } catch {
    // Storage quota exceeded: IndexedDB main save still holds the world safely
  }
}

function clearPendingOfflineCloudSave(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(PENDING_CLOUD_SYNC_KEY);
}

export async function flushPendingCloudSaveIfOnline(): Promise<CloudSyncResult | null> {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return null;
  }
  const raw = window.localStorage.getItem(PENDING_CLOUD_SYNC_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      syncCode: string;
      meta: { settlementName: string; day: number; population: number };
      state: SerializedSimState;
    };
    if (!parsed.syncCode || !parsed.state) return null;
    return await uploadWorldToCloud(parsed.syncCode, parsed.state, parsed.meta);
  } catch {
    clearPendingOfflineCloudSave();
    return null;
  }
}

export function exportWorldToJsonFile(state: SerializedSimState, syncCode: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `valdecuervo-${syncCode.toLowerCase()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Deterministic FNV-1a 32-bit hashing for byte-exact determinism verification
 * and save integrity checksums.
 */

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function fnv1aString(input: string): string {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function fnv1aBytes(bytes: Uint8Array, seed = FNV_OFFSET_BASIS): number {
  let hash = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i] ?? 0;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

const scratchF32 = new Float32Array(1);
const scratchU8 = new Uint8Array(scratchF32.buffer);

export function hashTypedArrays(buffers: readonly ArrayBufferView[]): string {
  let hash = FNV_OFFSET_BASIS;
  for (const view of buffers) {
    if (view instanceof Float32Array) {
      for (let i = 0; i < view.length; i++) {
        const v = view[i] ?? 0;
        scratchF32[0] = v === 0 ? 0 : v; // Canonicalize IEEE-754 -0.0 to +0.0
        hash = fnv1aBytes(scratchU8, hash);
      }
      continue;
    }
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    hash = fnv1aBytes(bytes, hash);
  }
  return hash.toString(16).padStart(8, '0');
}

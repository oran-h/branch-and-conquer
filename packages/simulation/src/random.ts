import type { GameState } from "@bac/shared";

/**
 * The match's deterministic random stream (xorshift32 over the serialized
 * `randomState`), in [0, 1). The only randomness simulation rules may use:
 * snapshots and replays reproduce it exactly.
 */
export function nextRandom(state: GameState): number {
  let x = state.randomState >>> 0 || 1;
  x ^= x << 13;
  x >>>= 0;
  x ^= x >>> 17;
  x ^= x << 5;
  x >>>= 0;
  state.randomState = x;
  // Mix the output (murmur3 finalizer): small seeds start xorshift with
  // tiny values, which would otherwise make every seed's first draw ~0.
  let h = x;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

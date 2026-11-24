const MAX_UINT32 = 0xffffffff;
const MIN_RANDOM_SEED = 100000;
const RANDOM_SEED_SPAN = 900000;

/** Parses an unsigned 32-bit decimal seed string, or returns null if invalid. */
export function parseMapSeed(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_UINT32)
    return null;
  return value >>> 0;
}

/** Reads an explicit `?seed=<uint32>` override from a URL search string. */
export function mapSeedFromUrl(search = window.location.search): number | null {
  return parseMapSeed(new URLSearchParams(search).get("seed"));
}

/**
 * Generates a fresh 6-digit browser seed for a new random skirmish.
 * Lives strictly in `apps/web`; the simulation itself stays deterministic.
 */
export function generateRandomMapSeed(): number {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    return MIN_RANDOM_SEED + (buffer[0]! % RANDOM_SEED_SPAN);
  }
  return MIN_RANDOM_SEED + (Date.now() % RANDOM_SEED_SPAN);
}

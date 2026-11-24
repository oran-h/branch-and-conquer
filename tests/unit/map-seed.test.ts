import { describe, expect, it } from "vitest";
import {
  generateRandomMapSeed,
  mapSeedFromUrl,
  parseMapSeed,
} from "../../apps/web/src/game/map-seed";

describe("map seed parsing and generation", () => {
  it("parses valid unsigned 32-bit decimal seeds and rejects invalid input", () => {
    expect(parseMapSeed("0")).toBe(0);
    expect(parseMapSeed("42")).toBe(42);
    expect(parseMapSeed("  2026 ")).toBe(2026);
    expect(parseMapSeed("4294967295")).toBe(4294967295);

    expect(parseMapSeed("")).toBeNull();
    expect(parseMapSeed("   ")).toBeNull();
    expect(parseMapSeed(null)).toBeNull();
    expect(parseMapSeed(undefined)).toBeNull();
    expect(parseMapSeed("-5")).toBeNull();
    expect(parseMapSeed("12.3")).toBeNull();
    expect(parseMapSeed("abc")).toBeNull();
    expect(parseMapSeed("4294967296")).toBeNull();
  });

  it("reads ?seed= from a query string when valid", () => {
    expect(mapSeedFromUrl("?seed=424242")).toBe(424242);
    expect(mapSeedFromUrl("?foo=1&seed=77")).toBe(77);
    expect(mapSeedFromUrl("?seed=invalid")).toBeNull();
    expect(mapSeedFromUrl("")).toBeNull();
  });

  it("generates 6-digit integer seeds in the expected range", () => {
    for (let i = 0; i < 20; i++) {
      const seed = generateRandomMapSeed();
      expect(Number.isSafeInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(100000);
      expect(seed).toBeLessThan(1000000);
    }
  });
});

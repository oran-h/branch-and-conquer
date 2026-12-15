import { describe, expect, it } from "vitest";
import { runExperiment } from "./territory-experiment";

/**
 * Smoke test for the corridor experiment (#365): the measurement itself runs
 * through `pnpm experiment:territory`; this only checks that it covers every
 * scenario, map and condition, stays in range, and is deterministic.
 */
describe("territory experiment", () => {
  it("runs both scenarios and conditions deterministically", () => {
    const options = { maxTicks: 400, handicaps: [0] };
    const rows = runExperiment(options);
    expect(rows).toHaveLength(8);
    const keys = rows.map((r) => `${r.scenario}/${r.map}/${r.condition}`);
    expect(new Set(keys).size).toBe(8);
    for (const row of rows) {
      for (const share of [...row.peakShare, ...row.finalShare]) {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(100);
      }
      expect(row.endTick).toBeLessThanOrEqual(400);
    }
    expect(runExperiment(options)).toEqual(rows);
  }, 30_000);
});

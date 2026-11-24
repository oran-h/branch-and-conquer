import { afterEach, describe, expect, it } from "vitest";
import { setSpatialIndexEnabled } from "../../simulation/src/spatial-index";
import {
  attackMove,
  crowdMove,
  legalCrowd,
  melee,
  skirmish,
  tickHashes,
} from "./crowd-scenarios";

// Each workload runs twice in the same process: once with a plain scan of
// every entity and once with the spatial index (#260). The state hash of every
// tick must match, so the test checks the whole run, not only the end, and it
// does not depend on the platform: a difference between macOS and Linux would
// show up in both runs alike and cancel out.
describe("the spatial index changes no tick (#260)", () => {
  afterEach(() => setSpatialIndexEnabled(true));

  it.each([crowdMove, legalCrowd, melee, attackMove, skirmish])(
    "$name",
    (scenario) => {
      setSpatialIndexEnabled(false);
      const plain = tickHashes(scenario);
      setSpatialIndexEnabled(true);
      const indexed = tickHashes(scenario);
      expect(plain).toHaveLength(scenario.ticks);
      // The first differing tick, not a 600-entry diff, is what a reader needs.
      const first = plain.findIndex((hash, tick) => hash !== indexed[tick]);
      expect(first).toBe(-1);
    },
  );
});

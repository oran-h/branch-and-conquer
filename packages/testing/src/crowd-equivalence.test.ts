import { describe, expect, it } from "vitest";
import {
  attackMove,
  crowdMove,
  legalCrowd,
  melee,
  runScenario,
  skirmish,
} from "./crowd-scenarios";

// Recorded on main 5c8af73, before the per-tick spatial index (#260). The
// digest folds the state hash of every tick, so it changes if any single tick
// differs, not only the final state. A pure speed-up must keep all of them.
describe("simulation results stay identical tick for tick (#260)", () => {
  it.each([
    {
      scenario: crowdMove,
      expected: { digest: "597b8f9f", final: "2b370314" },
    },
    {
      scenario: legalCrowd,
      expected: { digest: "1d035876", final: "c6995036" },
    },
    { scenario: melee, expected: { digest: "b9692f83", final: "ee934c61" } },
    {
      scenario: attackMove,
      expected: { digest: "87dc465b", final: "e16976bd" },
    },
    { scenario: skirmish, expected: { digest: "c6b18cfa", final: "c28f551f" } },
  ])("$scenario.name", ({ scenario, expected }) => {
    expect(runScenario(scenario)).toEqual(expected);
  });
});

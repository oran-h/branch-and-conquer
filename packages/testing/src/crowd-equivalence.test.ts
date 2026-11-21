import { describe, expect, it } from "vitest";
import {
  attackMove,
  crowdMove,
  legalCrowd,
  melee,
  runScenario,
  skirmish,
} from "./crowd-scenarios";

// Recorded on main 9018adb with the spatial index removed (#260), then
// checked with it: both give these exact values. The
// digest folds the state hash of every tick, so it changes if any single tick
// differs, not only the final state. A pure speed-up must keep all of them.
describe("simulation results stay identical tick for tick (#260)", () => {
  it.each([
    {
      scenario: crowdMove,
      expected: { digest: "6a7cd497", final: "8110c580" },
    },
    {
      scenario: legalCrowd,
      expected: { digest: "19837df3", final: "8f3dbeec" },
    },
    { scenario: melee, expected: { digest: "44093bdb", final: "80e7ef83" } },
    {
      scenario: attackMove,
      expected: { digest: "fdbead58", final: "7c5274b9" },
    },
    { scenario: skirmish, expected: { digest: "79b786a3", final: "6a9ac6a5" } },
  ])("$scenario.name", ({ scenario, expected }) => {
    expect(runScenario(scenario)).toEqual(expected);
  });
});

import { describe, expect, it } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import { headquarters, spawnEntity } from "../../packages/simulation/src/index";
import { engineersToCapture } from "../../apps/web/src/input/capture";
import { battlefield } from "../../packages/testing/src/building-capture-helpers";

// A right click with Engineers selected (#142).

describe("a right click with Engineers selected", () => {
  it("sends only the Engineers, and only at another player's building", () => {
    const state = battlefield();
    const at = tileCenter(20, 20);
    const engineer = spawnEntity(state, "engineer", 0, at);
    const sentinel = spawnEntity(state, "soldier", 0, at);
    const turret = spawnEntity(state, "turret", 1, tileCenter(24, 20));
    const own = spawnEntity(state, "turret", 0, tileCenter(24, 24));
    const enemyUnit = spawnEntity(state, "soldier", 1, tileCenter(26, 20));
    const units = [engineer, sentinel];
    expect(engineersToCapture(units, turret, 0)).toEqual([engineer]);
    // The headquarters is still sent: the command refuses it with a reason.
    expect(engineersToCapture(units, headquarters(state, 1), 0)).toEqual([
      engineer,
    ]);
    expect(engineersToCapture(units, own, 0)).toEqual([]);
    expect(engineersToCapture(units, enemyUnit, 0)).toEqual([]);
    expect(engineersToCapture(units, undefined, 0)).toEqual([]);
    expect(engineersToCapture([sentinel], turret, 0)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import { spawnEntity } from "../../packages/simulation/src/index";
import { engineersToCapture } from "../../apps/web/src/input/capture";
import { thievesToInfiltrate } from "../../apps/web/src/input/infiltrate";
import { battlefield } from "../../packages/testing/src/building-capture-helpers";

// A right click with Thieves selected (#830).

describe("a right click with Thieves selected", () => {
  it("sends only the Thieves, and only at a completed enemy Refinery", () => {
    const state = battlefield();
    const at = tileCenter(20, 20);
    const thief = spawnEntity(state, "thief", 0, at);
    const engineer = spawnEntity(state, "engineer", 0, at);
    const sentinel = spawnEntity(state, "soldier", 0, at);
    const refinery = spawnEntity(state, "refinery", 1, tileCenter(24, 20));
    refinery.construction = 0;
    const site = spawnEntity(state, "refinery", 1, tileCenter(24, 26));
    site.construction = 10;
    const own = spawnEntity(state, "refinery", 0, tileCenter(28, 24));
    own.construction = 0;
    const turret = spawnEntity(state, "turret", 1, tileCenter(30, 20));
    const enemyUnit = spawnEntity(state, "soldier", 1, tileCenter(26, 20));
    const units = [thief, engineer, sentinel];
    expect(thievesToInfiltrate(units, refinery, 0)).toEqual([thief]);
    expect(thievesToInfiltrate(units, site, 0)).toEqual([]);
    expect(thievesToInfiltrate(units, own, 0)).toEqual([]);
    expect(thievesToInfiltrate(units, turret, 0)).toEqual([]);
    expect(thievesToInfiltrate(units, enemyUnit, 0)).toEqual([]);
    expect(thievesToInfiltrate(units, undefined, 0)).toEqual([]);
    expect(thievesToInfiltrate([engineer, sentinel], refinery, 0)).toEqual([]);
  });

  it("leaves the Engineers' capture as it was", () => {
    const state = battlefield();
    const at = tileCenter(20, 20);
    const thief = spawnEntity(state, "thief", 0, at);
    const engineer = spawnEntity(state, "engineer", 0, at);
    const refinery = spawnEntity(state, "refinery", 1, tileCenter(24, 20));
    refinery.construction = 0;
    expect(engineersToCapture([thief, engineer], refinery, 0)).toEqual([
      engineer,
    ]);
    expect(engineersToCapture([thief], refinery, 0)).toEqual([]);
  });
});

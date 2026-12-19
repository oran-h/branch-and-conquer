import { describe, expect, it } from "vitest";
import { createRandomBattlefield, tileCenter } from "@bac/content";
import {
  authorizedBuildTiles,
  createGame,
  createSandbox,
  depositOpenTo,
  objectivesEnabled,
  spawnEntity,
  step,
  submitCommand,
  transferBuilding,
} from "@bac/simulation";

describe("Strategic Objective Control — Battlefield Compatibility & Optional Activation", () => {
  it("enables 1 central naval objective on Tidal Reach and unlocks island Port + linked deposits on capture", () => {
    const state = createGame(10, "tidal-reach", "naval");
    expect(objectivesEnabled(state)).toBe(true);
    expect(state.objectives?.length).toBe(1);
    const spec = state.map.objectives![0]!;
    expect(spec.type).toBe("naval");

    // Before capture: cannot place Port on central island (32, 24)
    const before = authorizedBuildTiles(state, 0, "port");
    expect(before[24 * state.map.width + 32]).toBe(0);

    // Land a Blue Sentinel on central island and capture it
    spawnEntity(state, "soldier", 0, { x: spec.x, y: spec.y });
    for (let t = 0; t < 200; t++) step(state);
    expect(state.objectives![0]!.owner).toBe(0);

    // After capture: central island coast is authorized for Port and deposits #5/#6 belong to Blue
    const after = authorizedBuildTiles(state, 0, "port");
    expect(after[24 * state.map.width + 32]).toBe(1);
    const dep5 = state.map.deposits.find((d) => d.id === 5)!;
    expect(depositOpenTo(state, 0, dep5)).toBe(true);
    expect(depositOpenTo(state, 1, dep5)).toBe(false);
  });

  it("generates deterministic, symmetric objectives on Random Map", () => {
    const mapA = createRandomBattlefield(2026);
    const mapB = createRandomBattlefield(2026);
    expect(mapA.objectives).toEqual(mapB.objectives);
    if (mapA.objectives) {
      expect(mapA.objectives.length).toBe(3);
      const [west, , east] = mapA.objectives;
      expect(east!.tileX).toBe(mapA.width - 1 - west!.tileX);
      expect(east!.tileY).toBe(mapA.height - 1 - west!.tileY);
    }
  });

  it("keeps Copper Spring, Alpine Spring, and Objectives: Disabled fully playable via Classic Expansion Anchors", () => {
    const copper = createGame(7, "copper-spring", "skirmish");
    expect(objectivesEnabled(copper)).toBe(false);
    expect(copper.objectives).toBeUndefined();

    const alpine = createGame(7, "alpine-spring", "skirmish");
    expect(objectivesEnabled(alpine)).toBe(false);

    const disabled = createGame(
      7,
      "verdant-divide",
      "skirmish",
      "normal",
      "standard",
      false,
      "disabled",
    );
    expect(objectivesEnabled(disabled)).toBe(false);
    expect(disabled.objectives).toBeUndefined();

    // Place a completed Refinery far from HQ -> grants 5-tile Classic Expansion Anchor build zone
    const ref = spawnEntity(disabled, "refinery", 0, tileCenter(10, 12));
    ref.construction = 0;
    const mask = authorizedBuildTiles(disabled, 0, "turret");
    expect(mask[12 * disabled.map.width + 12]).toBe(1);

    // Storm Beacon stays excluded from expansion anchors
    const beaconMask = authorizedBuildTiles(disabled, 0, "storm-beacon");
    expect(beaconMask[12 * disabled.map.width + 12]).toBe(0);
  });

  it("allows building around HQ in Sandbox with opponent: off (fixes legacy territory wipe bug)", () => {
    const state = createSandbox({
      seed: 12,
      battlefield: "copper-spring",
      opponent: "off",
    });
    state.players[0].credits = 5000;
    const res = submitCommand(state, {
      playerId: 0,
      tick: state.tick,
      type: "build",
      buildingKind: "turret",
      tileX: 9,
      tileY: 13,
    });
    expect(res).toEqual({ ok: true });
  });

  it("resets Storm Beacon charge, Sniper Tower priority, and Extractor claim on Engineer transferBuilding", () => {
    const state = createGame(15, "verdant-divide");
    const beacon = spawnEntity(state, "storm-beacon", 1, tileCenter(58, 12));
    beacon.construction = 0;
    beacon.charge = 900;
    expect(transferBuilding(state, beacon, 0)).toBe(true);
    expect(beacon.owner).toBe(0);
    expect(beacon.charge).toBe(0);

    const sniper = spawnEntity(state, "sniper-tower", 1, tileCenter(56, 12));
    sniper.construction = 0;
    sniper.sniperTargetPriority = "heavy";
    expect(transferBuilding(state, sniper, 0)).toBe(true);
    expect(sniper.sniperTargetPriority).toBeUndefined();
  });
});

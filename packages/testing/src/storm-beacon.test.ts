import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  observe,
  stormClocks,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  DEFINITIONS,
  STORM_CHARGE_TICKS,
  STORM_DAMAGE,
  STORM_WARNING_TICKS,
  tileCenter,
} from "@bac/content";
import { advance } from "./index";

const BEACON = DEFINITIONS["storm-beacon"];

/** A rich match with the owner's beacon site placed on a legal tile. */
function withBeaconSite(owner: PlayerId = 0) {
  const state = createGame(1);
  state.players[owner].credits = 10_000;
  const hq = headquarters(state, owner)!;
  const tileX = Math.floor(hq.x / 1000) + (owner === 0 ? 5 : -5);
  const tileY = Math.floor(hq.y / 1000) + 4;
  const result = submitCommand(state, {
    type: "build",
    playerId: owner,
    tick: state.tick,
    buildingKind: "storm-beacon",
    tileX,
    tileY,
  });
  expect(result).toEqual({ ok: true });
  step(state);
  const beacon = state.entities.find(
    (e) => e.kind === "storm-beacon" && e.owner === owner,
  )!;
  return { state, beacon, tileX, tileY };
}

/** A finished, fully charged beacon. */
function readyBeacon(owner: PlayerId = 0) {
  const setup = withBeaconSite(owner);
  setup.beacon.construction = 0;
  setup.beacon.charge = 0;
  return setup;
}

const call = (
  state: GameState,
  owner: PlayerId,
  beaconId: number,
  tileX: number,
  tileY: number,
) =>
  submitCommand(state, {
    type: "storm-strike",
    playerId: owner,
    tick: state.tick,
    beaconId,
    tileX,
    tileY,
  });

/** An empty field with the beacon only, so units placed later are alone. */
function clearUnits(state: GameState): void {
  state.entities = state.entities.filter(
    (e) => DEFINITIONS[e.kind].category === "building",
  );
}

describe("Storm Beacon construction and charge", () => {
  it("costs its price, builds, then charges for STORM_CHARGE_TICKS", () => {
    const { state, beacon } = withBeaconSite();
    expect(state.players[0].credits).toBe(10_000 - BEACON.cost);
    // The placing step already counts one tick of construction, as for Turrets.
    expect(beacon.construction).toBe(BEACON.buildTicks - 1);
    expect(beacon.charge).toBe(STORM_CHARGE_TICKS);
    advance(state, BEACON.buildTicks - 1);
    expect(beacon.construction).toBe(0);
    expect(beacon.charge).toBe(STORM_CHARGE_TICKS);
    advance(state, 100);
    expect(beacon.charge).toBe(STORM_CHARGE_TICKS - 100);
  });

  it.each([0, 1] as const)(
    "allows only one Storm Beacon for player %i, including a site",
    (owner) => {
      const { state } = withBeaconSite(owner);
      state.players[owner].nextBuildTick = 0;
      const hq = headquarters(state, owner)!;
      const result = submitCommand(state, {
        type: "build",
        playerId: owner,
        tick: state.tick,
        buildingKind: "storm-beacon",
        tileX: Math.floor(hq.x / 1000),
        tileY: Math.floor(hq.y / 1000) - 5,
      });
      expect(result).toEqual({
        ok: false,
        reason: "You can have only 1 Storm Beacon.",
      });
    },
  );

  it("cannot call a storm while building or charging", () => {
    const { state, beacon } = withBeaconSite();
    expect(call(state, 0, beacon.id, 20, 10)).toEqual({
      ok: false,
      reason: "The Storm Beacon is still under construction.",
    });
    beacon.construction = 0;
    expect(call(state, 0, beacon.id, 20, 10)).toEqual({
      ok: false,
      reason: "The Storm Beacon is still charging.",
    });
  });
});

describe("calling a storm", () => {
  it("marks the square, recharges the beacon and strikes after the warning", () => {
    const { state, beacon } = readyBeacon();
    clearUnits(state);
    const enemy = spawnEntity(state, "tank", 1, tileCenter(21, 11));
    const credits = state.players[0].credits;
    expect(call(state, 0, beacon.id, 20, 10)).toEqual({ ok: true });
    step(state);
    expect(state.storms).toHaveLength(1);
    expect(beacon.charge).toBe(STORM_CHARGE_TICKS - 1);
    expect(state.players[0].credits).toBe(credits);
    advance(state, STORM_WARNING_TICKS - 1);
    expect(enemy.health).toBe(enemy.maxHealth);
    step(state);
    expect(enemy.health).toBe(enemy.maxHealth - STORM_DAMAGE);
    expect(state.storms).toHaveLength(0);
    expect(state.events.some((e) => e.type === "storm-impact")).toBe(true);
  });

  it("strikes exactly the 3×3 square, friend and foe alike", () => {
    const { state, beacon } = readyBeacon();
    clearUnits(state);
    const at = (owner: PlayerId, x: number, y: number) =>
      spawnEntity(state, "tank", owner, tileCenter(x, y));
    const inside = [at(1, 19, 9), at(0, 21, 11), at(1, 20, 10)];
    const outside = [at(1, 22, 10), at(1, 20, 12), at(0, 18, 8)];
    for (const unit of [...inside, ...outside]) unit.order = { type: "idle" };
    // Keep the Tanks from firing on one another during this test.
    for (const unit of [...inside, ...outside]) unit.weapon!.nextAttack = 1e9;
    call(state, 0, beacon.id, 20, 10);
    advance(state, STORM_WARNING_TICKS + 1);
    for (const unit of inside)
      expect(unit.health).toBe(unit.maxHealth - STORM_DAMAGE);
    for (const unit of outside) expect(unit.health).toBe(unit.maxHealth);
  });

  it("damages a headquarters but cannot end the match on its own", () => {
    const { state, beacon } = readyBeacon();
    const red = headquarters(state, 1)!;
    call(
      state,
      0,
      beacon.id,
      Math.floor(red.x / 1000),
      Math.floor(red.y / 1000),
    );
    advance(state, STORM_WARNING_TICKS + 1);
    expect(red.health).toBe(red.maxHealth - STORM_DAMAGE);
    expect(state.outcome).toBe("playing");
  });

  it("spares units that leave the square during the warning", () => {
    const { state, beacon } = readyBeacon();
    clearUnits(state);
    const runner = spawnEntity(state, "soldier", 1, tileCenter(20, 10));
    call(state, 0, beacon.id, 20, 10);
    runner.order = { type: "move", destination: tileCenter(26, 10) };
    advance(state, STORM_WARNING_TICKS + 1);
    expect(runner.health).toBe(runner.maxHealth);
  });

  it("still lands when the beacon is destroyed after the call", () => {
    const { state, beacon } = readyBeacon();
    clearUnits(state);
    const enemy = spawnEntity(state, "tank", 1, tileCenter(20, 10));
    call(state, 0, beacon.id, 20, 10);
    step(state);
    beacon.health = 0;
    advance(state, STORM_WARNING_TICKS);
    expect(enemy.health).toBe(enemy.maxHealth - STORM_DAMAGE);
  });

  it.each([
    [
      "another player's beacon",
      1,
      undefined,
      20,
      10,
      "Select your Storm Beacon.",
    ],
    [
      "a tile outside the map",
      0,
      undefined,
      // Past the edge of any battlefield (the default map is 72 tiles wide).
      10_000,
      10,
      "Choose a tile inside the battlefield.",
    ],
    [
      "a fractional tile",
      0,
      undefined,
      1.5,
      10,
      "Choose a tile inside the battlefield.",
    ],
    ["an unknown beacon", 0, 99_999, 20, 10, "Select your Storm Beacon."],
  ] as const)("rejects %s", (_, owner, id, tileX, tileY, reason) => {
    const { state, beacon } = readyBeacon();
    expect(call(state, owner, id ?? beacon.id, tileX, tileY)).toEqual({
      ok: false,
      reason,
    });
    expect(state.commands).toHaveLength(0);
  });

  it("rejects a second call queued on the same tick", () => {
    const { state, beacon } = readyBeacon();
    expect(call(state, 0, beacon.id, 20, 10)).toEqual({ ok: true });
    expect(call(state, 0, beacon.id, 5, 5)).toEqual({
      ok: false,
      reason: "A storm is already being called.",
    });
  });

  it("gives the opponent the same command and rules", () => {
    const { state, beacon } = readyBeacon(1);
    clearUnits(state);
    const blue = spawnEntity(state, "tank", 0, tileCenter(12, 12));
    expect(call(state, 1, beacon.id, 12, 12)).toEqual({ ok: true });
    advance(state, STORM_WARNING_TICKS + 1);
    expect(blue.health).toBe(blue.maxHealth - STORM_DAMAGE);
  });
});

describe("Storm Beacon snapshots", () => {
  it("continues a pending storm identically after serialize and restore", () => {
    const { state, beacon } = readyBeacon();
    spawnEntity(state, "tank", 1, tileCenter(20, 10));
    call(state, 0, beacon.id, 20, 10);
    advance(state, 20);
    const copy = restore(serialize(state));
    advance(state, 80);
    advance(copy, 80);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("restores snapshots made before Storm Beacons with no storms", () => {
    const state = createGame(1);
    const old = JSON.parse(serialize(state)) as Partial<GameState>;
    delete old.storms;
    expect(restore(JSON.stringify(old)).storms).toEqual([]);
  });

  const corrupt = (change: (snapshot: GameState, beacon: Entity) => void) => {
    const { state, beacon } = readyBeacon();
    call(state, 0, beacon.id, 20, 10);
    step(state);
    const snapshot = JSON.parse(serialize(state)) as GameState;
    change(
      snapshot,
      snapshot.entities.find((e) => e.id === beacon.id)!,
    );
    return () => restore(JSON.stringify(snapshot));
  };

  it.each([
    ["a storm off the map", (s: GameState) => (s.storms[0]!.tileX = 99)],
    ["a storm already past", (s: GameState) => (s.storms[0]!.impactTick = 0)],
    [
      "a storm beyond the warning",
      (s: GameState) => (s.storms[0]!.impactTick = s.tick + 1000),
    ],
    [
      "an unknown owner",
      (s: GameState) => ((s.storms[0] as { owner: number }).owner = 2),
    ],
  ])("rejects %s", (_, change) => {
    expect(corrupt(change)).toThrow("Invalid pending storms");
  });

  it.each([
    ["a negative charge", (_: GameState, b: Entity) => (b.charge = -1)],
    [
      "a charge above the maximum",
      (_: GameState, b: Entity) => (b.charge = STORM_CHARGE_TICKS + 1),
    ],
    ["a missing charge", (_: GameState, b: Entity) => delete b.charge],
    ["a charge on another kind", (s: GameState) => (s.entities[0]!.charge = 5)],
  ])("rejects %s", (_, change) => {
    expect(corrupt(change)).toThrow("Invalid Storm Beacon charge");
  });
});

describe("Storm Beacon under fog of war", () => {
  it("publishes every beacon's countdown, but not its id or position", () => {
    const { state, beacon } = withBeaconSite(0);
    // Red has not scouted Blue's base, so the beacon itself stays hidden.
    expect(observe(state, 1).entities.some((e) => e.id === beacon.id)).toBe(
      false,
    );
    expect(stormClocks(state)).toEqual([
      { owner: 0, construction: beacon.construction, charge: beacon.charge },
    ]);
  });

  it("shows a called storm to the opponent even on ground it has not explored", () => {
    const { state, beacon } = readyBeacon();
    const blue = headquarters(state, 0)!;
    // Strike next to Blue's own base, far from anything Red has explored.
    call(state, 0, beacon.id, Math.floor(blue.x / 1000) + 3, 3);
    step(state);
    expect(observe(state, 1).storms).toEqual(state.storms);
  });
});

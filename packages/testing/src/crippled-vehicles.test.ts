import { describe, expect, it } from "vitest";
import {
  CLEAR_TICKS,
  CRIPPLED_SPEED_PERCENT,
  DEFINITIONS,
  MUD_SPEED_PERCENT,
  RAIN_SPEED_PERCENT,
  canBeCrippled,
  isCrippled,
  tileCenter,
} from "@bac/content";
import {
  TERRAIN_MUD,
  TILE,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  nearestWalkable,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";
import { createTunnelTestGame } from "./tunnel-fixtures";
import { exploreAll } from "./explore";

const OWNERS = [0, 1] as const;
const TICKS = 40;

function field() {
  const state = createTunnelTestGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** Spawns `kind` at `percent` health and orders it 20 tiles to the right. */
function mover(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  percent: number,
  row = 8,
) {
  const unit = spawnEntity(state, kind, owner, tileCenter(6, row));
  unit.order = { type: "idle" };
  unit.health = Math.floor((unit.maxHealth * percent) / 100);
  expect(
    submitCommand(state, {
      type: "move",
      playerId: owner,
      tick: state.tick,
      entityIds: [unit.id],
      destination: tileCenter(28, row),
    }).ok,
  ).toBe(true);
  return unit;
}

/** Distance `kind` covers in TICKS ticks at `percent` health. */
function travelled(
  kind: EntityKind,
  owner: PlayerId,
  percent: number,
  startTick = 0,
) {
  const state = field();
  state.tick = startTick;
  const unit = mover(state, kind, owner, percent);
  const start = unit.x;
  advance(state, TICKS);
  return unit.x - start;
}

describe("crippled vehicles (#829)", () => {
  it("only land combat vehicles can be crippled", () => {
    for (const kind of [
      "tank",
      "artillery",
      "flak-truck",
      "attack-jeep",
    ] as const)
      expect(canBeCrippled(kind)).toBe(true);
    for (const kind of [
      "harvester",
      "heavy-harvester",
      "gunboat",
      "warship",
      "soldier",
    ] as const)
      expect(canBeCrippled(kind)).toBe(false);
  });

  it.each(OWNERS)(
    "a Tank of player %i below 25%% health moves at the crippled speed",
    (owner) => {
      const healthy = travelled("tank", owner, 26);
      const crippled = travelled("tank", owner, 24);
      expect(healthy).toBeGreaterThan(0);
      expect(crippled).toBeLessThan(healthy);
      const ratio = (crippled * 100) / healthy;
      expect(Math.abs(ratio - CRIPPLED_SPEED_PERCENT)).toBeLessThan(2);
    },
  );

  it("a Tank at exactly 25% health still moves at full speed", () => {
    const state = field();
    const unit = spawnEntity(state, "tank", 0, tileCenter(6, 8));
    unit.health = unit.maxHealth / 4;
    expect(unit.health * 4).toBe(unit.maxHealth);
    expect(isCrippled(unit)).toBe(false);
    unit.health -= 1;
    expect(isCrippled(unit)).toBe(true);
  });

  it("repairing a crippled Tank above the threshold restores its speed", () => {
    const state = field();
    const unit = mover(state, "tank", 0, 24);
    advance(state, 5);
    unit.health = Math.ceil(unit.maxHealth * 0.26);
    const start = unit.x;
    advance(state, TICKS);
    expect(unit.x - start).toBe(travelled("tank", 0, 100));
  });

  it.each(["soldier", "harvester"] as const)(
    "a badly damaged %s is not slowed",
    (kind) => {
      expect(travelled(kind, 0, 10)).toBe(travelled(kind, 0, 100));
    },
  );

  it("stacks with rain instead of replacing it", () => {
    const inRain = CLEAR_TICKS + 10;
    const dry = travelled("tank", 0, 100);
    const rain = travelled("tank", 0, 100, inRain);
    const crippledRain = travelled("tank", 0, 24, inRain);
    expect(rain).toBeLessThan(dry);
    expect(crippledRain).toBeLessThan(rain);
  });

  it("one crippled Tank in a group doesn't slow down the healthy one", () => {
    const run = (secondHealth: number) => {
      const state = field();
      const a = spawnEntity(state, "tank", 0, tileCenter(6, 8));
      const b = spawnEntity(state, "tank", 0, tileCenter(6, 10));
      a.order = b.order = { type: "idle" };
      b.health = Math.floor((b.maxHealth * secondHealth) / 100);
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [a.id, b.id],
        destination: tileCenter(28, 9),
      });
      const start = a.x;
      advance(state, TICKS);
      return { healthy: a.x - start, healthyX: a.x, otherX: b.x };
    };
    const together = run(100);
    const withCrippled = run(20);
    // Two healthy Tanks bump into each other on the way, so the healthy one
    // can only do as well or better when its partner falls behind.
    expect(withCrippled.healthy).toBeGreaterThanOrEqual(together.healthy);
    expect(withCrippled.otherX).toBeLessThan(withCrippled.healthyX);
  });

  it("continues identically from a snapshot while crippled", () => {
    const state = field();
    mover(state, "tank", 1, 20);
    advance(state, 10);
    const copy = restore(serialize(state));
    advance(state, 30);
    advance(copy, 30);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it.each(OWNERS)(
    "in mud during rain, player %i's crippled Tank moves at the product of all three slowdowns",
    (owner) => {
      const state = field();
      state.tick = CLEAR_TICKS + 10;
      // The whole field, so the route can't step around the mud.
      state.map.terrain.fill(TERRAIN_MUD);
      const unit = mover(state, "tank", owner, 20);
      advance(state, 1);
      const start = unit.x;
      advance(state, 10);
      const expected = Math.round(
        (DEFINITIONS.tank.movement!.speed *
          MUD_SPEED_PERCENT *
          RAIN_SPEED_PERCENT *
          CRIPPLED_SPEED_PERCENT) /
          1_000_000,
      );
      expect(unit.x - start).toBe(10 * expected);
    },
  );

  it("a crippled Tank repaired in a real Repair Depot drives out at full speed", () => {
    const state = createGame(1);
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    exploreAll(state);
    const hq = headquarters(state, 0)!;
    const hx = Math.floor(hq.x / TILE),
      hy = Math.floor(hq.y / TILE);
    let site: { x: number; y: number } | undefined;
    for (let r = 5; r <= 7 && !site; r++)
      for (let dy = -r; dy <= r && !site; dy++)
        for (let dx = -r; dx <= r && !site; dx++)
          if (
            Math.max(Math.abs(dx), Math.abs(dy)) === r &&
            siteCheck(state, 0, "repair-depot", hx + dx, hy + dy).ok
          )
            site = { x: hx + dx, y: hy + dy };
    const depot = spawnEntity(
      state,
      "repair-depot",
      0,
      tileCenter(site!.x, site!.y),
    );
    depot.construction = 0;
    const tank = spawnEntity(
      state,
      "tank",
      0,
      nearestWalkable(state, { x: depot.x + 4 * TILE, y: depot.y })!,
    );
    tank.order = { type: "idle" };
    tank.health = Math.floor(tank.maxHealth * 0.2);
    expect(isCrippled(tank)).toBe(true);
    const credits = state.players[0].credits;
    expect(
      submitCommand(state, {
        type: "enter-repair-depot",
        playerId: 0,
        tick: state.tick,
        entityIds: [tank.id],
        depotId: depot.id,
      }).ok,
    ).toBe(true);
    let ticks = 0;
    const back = () =>
      state.entities.includes(tank) && tank.health === tank.maxHealth;
    while (!back() && ticks < 6000) {
      step(state);
      ticks++;
    }
    expect(ticks).toBeLessThan(6000);
    expect(isCrippled(tank)).toBe(false);
    expect(state.players[0].credits).toBe(credits);

    // Same drive from the same spot, repaired vs. still crippled.
    const drive = (game: GameState, unit: Entity) => {
      const from = { x: unit.x, y: unit.y };
      submitCommand(game, {
        type: "move",
        playerId: 0,
        tick: game.tick,
        entityIds: [unit.id],
        destination: nearestWalkable(game, {
          x: unit.x - 8 * TILE,
          y: unit.y,
        })!,
      });
      advance(game, 20);
      return Math.hypot(unit.x - from.x, unit.y - from.y);
    };
    const copy = restore(serialize(state));
    const damaged = copy.entities.find((e) => e.id === tank.id)!;
    damaged.health = Math.floor(damaged.maxHealth * 0.2);
    expect(drive(state, tank)).toBeGreaterThan(drive(copy, damaged));
  });
});

import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import { HEALING_CRATE, SUPPLY_DROP, tileCenter } from "@bac/content";
import {
  TILE,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  supplyDropKind,
  supplyDropSite,
} from "@bac/simulation";

// #421: every second supply crate heals the capturing side's combat units
// around it once, instead of paying credits.

const CAPTURE = SUPPLY_DROP.captureTicks;
/** Landing tick of drop `k` (0 is the first). */
const landTickOf = (k: number) =>
  SUPPLY_DROP.firstLandTick + k * SUPPLY_DROP.intervalTicks;

/** Only both headquarters remain, so nothing else captures, fights or earns. */
function battlefield(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** Puts drop `k` on its site, landed 20 ticks ago; returns the site centre. */
function landed(state: GameState, k: number): Point {
  const { tileX, tileY } = supplyDropSite(state.seed, k);
  state.tick = landTickOf(k) + 20;
  state.supplyDrop = {
    tileX,
    tileY,
    landTick: landTickOf(k),
    holder: null,
    progress: 0,
  };
  return tileCenter(tileX, tileY);
}

/** A piece that never fires, missing `missing` health. */
function hurt(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  at: Point,
  missing: number,
  dx = 0,
  dy = 0,
): Entity {
  const entity = spawnEntity(state, kind, owner, {
    x: at.x + dx,
    y: at.y + dy,
  });
  if (entity.weapon) entity.weapon.nextAttack = Number.MAX_SAFE_INTEGER;
  entity.order = { type: "idle" };
  entity.construction = 0;
  entity.health = entity.maxHealth - missing;
  return entity;
}

const credits = (state: GameState) => [
  state.players[0].credits,
  state.players[1].credits,
];

function stepTimes(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(state);
}

describe("healing supply crates (#421)", () => {
  it("makes every second crate a healing crate, starting with the one at 2:00", () => {
    expect(HEALING_CRATE).toEqual({ every: 2, amount: 60, radius: 3000 });
    const kinds = [0, 1, 2, 3, 4].map((k) =>
      supplyDropKind({ landTick: landTickOf(k) }),
    );
    expect(kinds).toEqual([
      "credits",
      "healing",
      "credits",
      "healing",
      "credits",
    ]);
    expect(landTickOf(1)).toBe(2 * 60 * 20);
    // The heal reaches past the capture ring, so a squad around the holder
    // recovers too.
    expect(HEALING_CRATE.radius).toBe(2 * SUPPLY_DROP.radius);
  });

  it.each([0, 1] as const)(
    "heals player %i's combat units near the crate once, up to their maximum, and pays nothing",
    (owner) => {
      const state = battlefield();
      const site = landed(state, 1);
      const enemy: PlayerId = owner === 0 ? 1 : 0;
      const holder = hurt(state, "soldier", owner, site, 80);
      const nearTank = hurt(state, "tank", owner, site, 200, 2400);
      const almostFull = hurt(state, "soldier", owner, site, 20, 0, 2400);
      const full = hurt(state, "soldier", owner, site, 0, -2400);
      const outside = hurt(state, "soldier", owner, site, 80, 3500);
      const harvester = hurt(state, "harvester", owner, site, 80, 0, -2400);
      const turret = hurt(state, "turret", owner, site, 80, -2000, -2000);
      // Outside the capture ring, so it does not contest, but in the
      // healing radius: the other side's units are never healed.
      const foe = hurt(state, "soldier", enemy, site, 80, -2000, 2000);
      const before = credits(state);
      const health = (e: Entity) => e.health;
      const pieces = [
        holder,
        nearTank,
        almostFull,
        full,
        outside,
        harvester,
        turret,
        foe,
      ];
      const start = pieces.map(health);

      stepTimes(state, CAPTURE - 1);
      expect(state.supplyDrop).toMatchObject({ holder: owner });
      expect(pieces.map(health)).toEqual(start);
      step(state);

      expect(state.supplyDrop).toBeNull();
      expect(credits(state)).toEqual(before);
      expect(holder.health).toBe(holder.maxHealth - 20);
      expect(nearTank.health).toBe(nearTank.maxHealth - 140);
      expect(almostFull.health).toBe(almostFull.maxHealth);
      expect(full.health).toBe(full.maxHealth);
      expect(outside.health).toBe(outside.maxHealth - 80);
      expect(harvester.health).toBe(harvester.maxHealth - 80);
      expect(turret.health).toBe(turret.maxHealth - 80);
      expect(foe.health).toBe(foe.maxHealth - 80);
      // One heal effect per unit that gained health.
      const healed = state.events
        .filter((e) => e.type === "heal")
        .map((e) => e.entityId)
        .sort((a, b) => a - b);
      expect(healed).toEqual(
        [holder.id, nearTank.id, almostFull.id].sort((a, b) => a - b),
      );

      // Once only: the crate is gone, nothing heals on later ticks.
      const after = pieces.map(health);
      stepTimes(state, 200);
      expect(pieces.map(health)).toEqual(after);
    },
  );

  it("still pays credits for the other crates and heals nobody", () => {
    for (const k of [0, 2]) {
      const state = battlefield();
      const site = landed(state, k);
      const holder = hurt(state, "soldier", 0, site, 80);
      const before = credits(state);
      stepTimes(state, CAPTURE);
      expect(state.supplyDrop).toBeNull();
      expect(credits(state)).toEqual([
        before[0]! + SUPPLY_DROP.reward,
        before[1],
      ]);
      expect(holder.health).toBe(holder.maxHealth - 80);
    }
  });

  it("heals nothing if the crate expires unclaimed", () => {
    const state = battlefield();
    const site = landed(state, 1);
    // Just outside the ring: no capture, but within healing reach.
    const waiting = hurt(state, "soldier", 0, site, 80, 1800);
    stepTimes(state, SUPPLY_DROP.lifetimeTicks);
    expect(state.supplyDrop).toBeNull();
    expect(waiting.health).toBe(waiting.maxHealth - 80);
  });

  it("plays out the same after a save and restore during the hold", () => {
    const state = battlefield();
    const site = landed(state, 1);
    hurt(state, "soldier", 0, site, 80);
    hurt(state, "tank", 0, site, 200, 0, 2 * TILE);
    stepTimes(state, CAPTURE / 2);
    const copy = restore(serialize(state));
    stepTimes(state, CAPTURE);
    stepTimes(copy, CAPTURE);
    expect(hashState(copy)).toBe(hashState(state));
    expect(serialize(copy)).toBe(serialize(state));
  });

  it("the computer opponent still sends a squad to a healing crate", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (e) =>
        e.kind === "headquarters" || (e.owner === 1 && e.kind === "soldier"),
    );
    state.players[1].credits = 0;
    const site = landed(state, 1);
    expect(supplyDropKind(state.supplyDrop!)).toBe("healing");
    const commands = new SkirmishOpponent().commands(state, 1);
    expect(
      commands.some(
        (c) =>
          c.type === "attack-move" &&
          Math.abs(c.destination.x - site.x) <= TILE &&
          Math.abs(c.destination.y - site.y) <= TILE,
      ),
    ).toBe(true);
  });
});

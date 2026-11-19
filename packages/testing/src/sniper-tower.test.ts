import { describe, expect, it } from "vitest";
import {
  BUILD_COOLDOWN_TICKS,
  DEFINITIONS,
  repairCost,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

const SNIPER = DEFINITIONS["sniper-tower"];
const TURRET = DEFINITIONS.turret;

const build = (
  s: GameState,
  playerId: PlayerId,
  tileX: number,
  tileY: number,
) =>
  submitCommand(s, {
    type: "build",
    playerId,
    tick: s.tick,
    buildingKind: "sniper-tower",
    tileX,
    tileY,
  });

const towers = (s: GameState, owner?: PlayerId) =>
  s.entities.filter(
    (e) =>
      e.kind === "sniper-tower" && (owner === undefined || e.owner === owner),
  );

/**
 * A battlefield with only the two headquarters, for isolated scenarios. It is
 * fully explored: these scenarios measure combat, not scouting.
 */
function emptyGame(): GameState {
  const s = createGame();
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return exploreAll(s);
}

/** Ticks at which `id` fired, from the step's battle events. */
function shotTicks(s: GameState, id: number, ticks: number): number[] {
  const fired: number[] = [];
  for (let i = 0; i < ticks; i++) {
    step(s);
    for (const e of s.events)
      if (e.type === "shot" && e.entityId === id && !fired.includes(e.tick))
        fired.push(e.tick);
  }
  return fired;
}

describe("Sniper Tower content", () => {
  it("outranges the Turret and Sentinel, hits harder and reloads slower", () => {
    expect(SNIPER.category).toBe("building");
    expect(SNIPER.behavior).toBe("defense");
    expect(SNIPER.range).toBeGreaterThan(TURRET.range);
    expect(SNIPER.range).toBeGreaterThan(DEFINITIONS.soldier.range);
    // Two shots kill a Sentinel, one does not.
    expect(SNIPER.damage).toBeLessThan(DEFINITIONS.soldier.health);
    expect(SNIPER.damage * 2).toBeGreaterThanOrEqual(
      DEFINITIONS.soldier.health,
    );
    expect(SNIPER.cooldown).toBeGreaterThan(TURRET.cooldown * 4);
    // Its damage per second is lower than the Turret's: it is not a strictly
    // better Turret, only a longer reaching one.
    expect(SNIPER.damage / SNIPER.cooldown).toBeLessThan(
      TURRET.damage / TURRET.cooldown,
    );
  });
});

describe("building a Sniper Tower", () => {
  it.each([
    [0, 10, 13],
    [1, 30, 15],
  ] as const)(
    "player %s builds one with the same command, cost and cooldown as a Turret",
    (owner, x, y) => {
      const s = createGame();
      const credits = s.players[owner].credits;
      expect(build(s, owner, x, y)).toEqual({ ok: true });
      step(s);
      const [tower] = towers(s, owner);
      expect(tower).toMatchObject({
        x: x * TILE + TILE / 2,
        y: y * TILE + TILE / 2,
        construction: SNIPER.buildTicks - 1,
      });
      expect(s.players[owner].credits).toBe(credits - SNIPER.cost);
      expect(s.players[owner].nextBuildTick).toBe(BUILD_COOLDOWN_TICKS);
      // The shared cooldown covers every building kind.
      expect(
        submitCommand(s, {
          type: "build",
          playerId: owner,
          tick: s.tick,
          buildingKind: "turret",
          tileX: x,
          tileY: y + 2,
        }).ok,
      ).toBe(false);
    },
  );

  it("uses the shared placement rules", () => {
    const s = createGame();
    const flag = s.entities.find((e) => e.kind === "headquarters")!.rally;
    const flagX = Math.floor(flag.x / TILE),
      flagY = Math.floor(flag.y / TILE);
    for (const [x, y] of [
      [flagX, flagY], // rally tile
      [6, 13], // headquarters clearance
      [20, 13], // outside the build radius
    ] as const)
      expect(siteCheck(s, 0, "sniper-tower", x, y)).toEqual(
        siteCheck(s, 0, "turret", x, y),
      );
    expect(siteCheck(s, 0, "sniper-tower", flagX, flagY).ok).toBe(false);
  });

  it("refunds the unbuilt part on cancel", () => {
    const s = createGame();
    const credits = s.players[0].credits;
    build(s, 0, 10, 13);
    step(s);
    const [site] = towers(s, 0);
    expect(
      submitCommand(s, {
        type: "cancel-build",
        playerId: 0,
        tick: s.tick,
        buildingId: site!.id,
      }).ok,
    ).toBe(true);
    step(s);
    expect(towers(s)).toEqual([]);
    const refund = Math.floor(
      (SNIPER.cost * (SNIPER.buildTicks - 1)) / SNIPER.buildTicks,
    );
    expect(s.players[0].credits).toBe(credits - SNIPER.cost + refund);
  });

  it("can be repaired at a price proportional to its own cost", () => {
    const s = createGame();
    const tower = spawnEntity(s, "sniper-tower", 0, tileCenter(10, 13));
    tower.health = SNIPER.health / 2;
    const credits = s.players[0].credits;
    expect(
      submitCommand(s, {
        type: "repair",
        playerId: 0,
        tick: s.tick,
        buildingId: tower.id,
      }).ok,
    ).toBe(true);
    step(s);
    expect(s.players[0].credits).toBe(
      credits - repairCost("sniper-tower", SNIPER.health / 2),
    );
    expect(tower.repair).not.toBeNull();
  });
});

describe("Sniper Tower combat", () => {
  it("is silent while under construction, then fires once per reload", () => {
    const s = emptyGame();
    build(s, 0, 10, 13);
    step(s);
    const [tower] = towers(s, 0);
    // Six tiles away: beyond a Turret's reach and a Sentinel's, inside its own.
    const enemy = spawnEntity(s, "soldier", 1, tileCenter(16, 13));
    enemy.health = 100_000;
    expect(shotTicks(s, tower!.id, SNIPER.buildTicks - 2)).toEqual([]);
    expect(tower!.construction).toBe(1);
    // One step finishes it; it fires from the next one, every reload.
    const fired = shotTicks(s, tower!.id, SNIPER.cooldown * 4 + 2);
    expect(fired).toHaveLength(5);
    for (let i = 1; i < fired.length; i++)
      expect(fired[i]! - fired[i - 1]!).toBe(SNIPER.cooldown);
    expect(enemy.health).toBe(100_000 - SNIPER.damage * 5);
    expect(tower).toMatchObject(tileCenter(10, 13));
  });

  it("reaches targets a Turret on the same tile cannot, and nothing beyond its range", () => {
    const fires = (kind: "sniper-tower" | "turret", tiles: number) => {
      const s = emptyGame();
      const tower = spawnEntity(s, kind, 0, tileCenter(10, 13));
      const enemy = spawnEntity(s, "soldier", 1, {
        x: tower.x + tiles * TILE,
        y: tower.y,
      });
      enemy.health = 100_000;
      return shotTicks(s, tower.id, 20).length > 0;
    };
    expect(fires("sniper-tower", 6)).toBe(true);
    expect(fires("turret", 6)).toBe(false);
    expect(fires("sniper-tower", SNIPER.range / TILE)).toBe(true);
    expect(fires("sniper-tower", SNIPER.range / TILE + 0.5)).toBe(false);
  });

  it("protects a Harvester from a lone raider the Turret could not reach", () => {
    // The raider shoots from three tiles north of the Harvester: five tiles
    // from the tower, past a Turret's reach but well inside the tower's.
    const raid = (kind: "sniper-tower" | "turret") => {
      const s = emptyGame();
      spawnEntity(s, kind, 0, tileCenter(10, 13));
      const harvester = spawnEntity(s, "harvester", 0, tileCenter(14, 13));
      harvester.order = { type: "idle" };
      const raider = spawnEntity(s, "soldier", 1, tileCenter(14, 21));
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: 0,
        entityIds: [raider.id],
        targetId: harvester.id,
      });
      advance(s, 600);
      return {
        harvester: s.entities.includes(harvester),
        raider: s.entities.includes(raider),
      };
    };
    expect(raid("sniper-tower")).toEqual({ harvester: true, raider: false });
    expect(raid("turret")).toEqual({ harvester: false, raider: true });
  });

  it("kills a lone attacker on the approach but falls to a group of three", () => {
    const results = [1, 2, 3, 4].map((count) => {
      const s = emptyGame();
      const tower = spawnEntity(s, "sniper-tower", 0, tileCenter(12, 13));
      const ids = Array.from(
        { length: count },
        (_, i) => spawnEntity(s, "soldier", 1, tileCenter(21, 11 + i)).id,
      );
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: 0,
        entityIds: ids,
        targetId: tower.id,
      });
      advance(s, 1500);
      return {
        destroyed: !s.entities.includes(tower),
        lost: count - s.entities.filter((e) => ids.includes(e.id)).length,
        health: tower.health,
      };
    });
    expect(results.map((r) => r.destroyed)).toEqual([false, false, true, true]);
    expect(results.map((r) => r.lost).slice(0, 2)).toEqual([1, 2]);
    // A lone Sentinel barely scratches it; two do real damage.
    expect(results[0]!.health).toBeGreaterThan(SNIPER.health * 0.8);
    expect(results[1]!.health).toBeLessThan(SNIPER.health * 0.6);
    // Three Sentinels cost less than the tower and win, losing one.
    expect(DEFINITIONS.soldier.cost * 3).toBeLessThan(SNIPER.cost);
    expect(results[2]!.lost).toBeLessThanOrEqual(1);
  });

  it("cannot make a base unassailable: a cheaper group destroys two side by side", () => {
    const s = emptyGame();
    const pair = [13, 14].map((y) =>
      spawnEntity(s, "sniper-tower", 0, tileCenter(12, y)),
    );
    // The largest group that costs no more than the two towers.
    const count = Math.floor((SNIPER.cost * 2) / DEFINITIONS.soldier.cost);
    expect(count * DEFINITIONS.soldier.cost).toBeLessThanOrEqual(
      SNIPER.cost * 2,
    );
    const ids = Array.from(
      { length: count },
      (_, i) => spawnEntity(s, "soldier", 1, tileCenter(21, 9 + i)).id,
    );
    for (const target of pair)
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: s.tick,
        entityIds: ids,
        targetId: target.id,
      });
    // The second order replaces the first; send the survivors on afterwards.
    advance(s, 1500);
    const left = pair.filter((t) => s.entities.includes(t));
    if (left.length)
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: s.tick,
        entityIds: ids.filter((id) => s.entities.some((e) => e.id === id)),
        targetId: left[0]!.id,
      });
    advance(s, 1500);
    expect(pair.filter((t) => s.entities.includes(t))).toEqual([]);
  });

  it("continues identically from a snapshot taken mid-reload", () => {
    const s = emptyGame();
    spawnEntity(s, "sniper-tower", 0, tileCenter(12, 13));
    const ids = [11, 12, 13].map(
      (y) => spawnEntity(s, "soldier", 1, tileCenter(21, y)).id,
    );
    submitCommand(s, {
      type: "attack-move",
      playerId: 1,
      tick: 0,
      entityIds: ids,
      destination: tileCenter(12, 13),
    });
    advance(s, 130);
    const copy = restore(serialize(s));
    advance(s, 400);
    advance(copy, 400);
    expect(hashState(copy)).toBe(hashState(s));
  });
});

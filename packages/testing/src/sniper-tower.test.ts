import { describe, expect, it } from "vitest";
import {
  BUILD_COOLDOWN_TICKS,
  DEFINITIONS,
  repairCost,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  siteCheck,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { exploreAll } from "./explore";

const SNIPER = DEFINITIONS["sniper-tower"];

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

describe("building a Sniper Tower", () => {
  it.each([
    [0, 13, 37],
    [1, 58, 10],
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
    build(s, 0, 13, 37);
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
    build(s, 0, 13, 37);
    step(s);
    const [tower] = towers(s, 0);
    // Six tiles away: beyond a Turret's reach and a Sentinel's, inside its own.
    const enemy = spawnEntity(s, "soldier", 1, tileCenter(19, 37));
    enemy.health = 100_000;
    expect(shotTicks(s, tower!.id, SNIPER.buildTicks - 2)).toEqual([]);
    expect(tower!.construction).toBe(1);
    // One step finishes it; it fires from the next one, every reload.
    const fired = shotTicks(s, tower!.id, SNIPER.weapon!.cooldown * 4 + 2);
    expect(fired).toHaveLength(5);
    for (let i = 1; i < fired.length; i++)
      expect(fired[i]! - fired[i - 1]!).toBe(SNIPER.weapon!.cooldown);
    expect(enemy.health).toBe(100_000 - SNIPER.weapon!.damage * 5);
    expect(tower).toMatchObject(tileCenter(13, 37));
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
    expect(fires("sniper-tower", SNIPER.weapon!.range / TILE)).toBe(true);
    expect(fires("sniper-tower", SNIPER.weapon!.range / TILE + 0.5)).toBe(
      false,
    );
  });
});

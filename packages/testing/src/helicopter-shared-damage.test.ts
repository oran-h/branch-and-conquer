import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import {
  createGame,
  protectedTunnel,
  shotDamage,
  spawnEntity,
} from "@bac/simulation";
import { fireShot } from "../../simulation/src/systems/combat";
import { resolveWrecks } from "../../simulation/src/systems/crashes";
import { exploreAll } from "./explore";
import { tunnelGame } from "./tunnel-fixtures";

/**
 * The Attack Helicopter's two area damage paths (#328), the rocket splash and the
 * landing wreck, against the rules the other damage paths already follow: a
 * tunnel stays protected from enemy damage until its whole connection is built,
 * and a shot is scaled by the height between shooter and each victim.
 */
const SPLASH = {
  ...DEFINITIONS.aircraft.splash!,
  maxTargets: DEFINITIONS.aircraft.splash!.maxTargets!,
};
const CRASH = DEFINITIONS.aircraft.crash!;
const other = (p: PlayerId): PlayerId => (p === 0 ? 1 : 0);

const entrances = (g: ReturnType<typeof tunnelGame>) =>
  g.t.entrances.map((id) => g.s.entities.find((e) => e.id === id)!);

function soldier(s: GameState, owner: PlayerId, x: number, y: number): Entity {
  const e = spawnEntity(s, "soldier", owner, { x, y });
  e.order = { type: "idle" };
  e.nextAttack = Number.MAX_SAFE_INTEGER;
  return e;
}

/**
 * The entrance, a primary target one tile from it, and three more ordinary
 * victims one tile from the target. The entrance ties with them for distance
 * and has the lowest id, so an unprotected one would take a splash slot.
 */
function splashScene(
  g: ReturnType<typeof tunnelGame>,
  tunnelOwner: PlayerId,
  setup: (entrance: Entity, far: Entity) => void,
) {
  const [near, far] = entrances(g);
  setup(near!, far!);
  const target = soldier(g.s, tunnelOwner, near!.x, near!.y + TILE);
  const neighbours = [
    soldier(g.s, tunnelOwner, target.x + TILE, target.y),
    soldier(g.s, tunnelOwner, target.x - TILE, target.y),
    soldier(g.s, tunnelOwner, target.x, target.y + TILE),
  ];
  const heli = spawnEntity(g.s, "aircraft", other(tunnelOwner), {
    x: target.x,
    y: target.y + 4 * TILE,
  });
  heli.order = { type: "idle" };
  return { near: near!, far: far!, target, neighbours, heli };
}

const damaged = (e: Entity) => e.health < e.maxHealth;

describe("rocket splash and protected tunnel entrances", () => {
  it("is configured as the tests assume", () => {
    expect(SPLASH.maxTargets).toBe(3);
    expect(SPLASH.radius).toBe(TILE);
  });

  it.each([0, 1] as const)(
    "owner %i's unfinished entrance takes no splash and no victim slot",
    (owner) => {
      const g = tunnelGame(owner, false);
      const { near, target, neighbours, heli } = splashScene(
        g,
        owner,
        () => {},
      );
      expect(protectedTunnel(g.s, near)).toBe(true);
      fireShot(g.s, heli, target);
      expect(near.health).toBe(near.maxHealth);
      expect(damaged(target)).toBe(true);
      // All three cap slots go to legal victims.
      expect(neighbours.every(damaged)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "owner %i's finished entrance stays protected while the far end is still building",
    (owner) => {
      const g = tunnelGame(owner, false);
      const { near, far, target, neighbours, heli } = splashScene(
        g,
        owner,
        (near) => {
          near.construction = 0;
        },
      );
      expect(far.construction).toBeGreaterThan(0);
      expect(protectedTunnel(g.s, near)).toBe(true);
      fireShot(g.s, heli, target);
      expect(near.health).toBe(near.maxHealth);
      expect(damaged(target)).toBe(true);
      expect(neighbours.every(damaged)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "owner %i's completed entrance and ordinary victims are still hit",
    (owner) => {
      const g = tunnelGame(owner, true);
      const { near, target, neighbours, heli } = splashScene(
        g,
        owner,
        () => {},
      );
      expect(protectedTunnel(g.s, near)).toBe(false);
      fireShot(g.s, heli, target);
      expect(damaged(near)).toBe(true);
      expect(damaged(target)).toBe(true);
      // The entrance took one of the three slots, the nearest-first order is
      // unchanged, and the cap still holds.
      expect(neighbours.filter(damaged)).toHaveLength(SPLASH.maxTargets - 1);
    },
  );
});

describe("a falling wreck and protected tunnel entrances", () => {
  const land = (s: GameState, owner: PlayerId, at: Entity) => {
    s.wrecks.push({
      id: 900_000,
      owner,
      kind: "aircraft",
      x: at.x,
      y: at.y,
      facing: 0,
      startTick: s.tick,
      landTick: s.tick,
    });
    resolveWrecks(s);
  };

  it.each([0, 1] as const)(
    "an enemy wreck spares owner %i's unfinished entrance but hits ordinary victims",
    (owner) => {
      const g = tunnelGame(owner, false);
      const [near] = entrances(g);
      const bystander = soldier(g.s, owner, near!.x, near!.y + TILE / 2);
      expect(protectedTunnel(g.s, near!)).toBe(true);
      land(g.s, other(owner), near!);
      expect(near!.health).toBe(near!.maxHealth);
      expect(bystander.maxHealth - bystander.health).toBe(CRASH.damage);
    },
  );

  it.each([0, 1] as const)(
    "an enemy wreck spares owner %i's finished entrance while the far end builds",
    (owner) => {
      const g = tunnelGame(owner, false);
      const [near, far] = entrances(g);
      near!.construction = 0;
      expect(far!.construction).toBeGreaterThan(0);
      land(g.s, other(owner), near!);
      expect(near!.health).toBe(near!.maxHealth);
    },
  );

  it.each([0, 1] as const)(
    "an enemy wreck still damages owner %i's completed entrance",
    (owner) => {
      const g = tunnelGame(owner, true);
      const [near] = entrances(g);
      expect(protectedTunnel(g.s, near!)).toBe(false);
      land(g.s, other(owner), near!);
      expect(near!.maxHealth - near!.health).toBe(CRASH.damage);
    },
  );

  it.each([0, 1] as const)(
    "a wreck keeps its friendly fire on its own side's unfinished entrance (owner %i)",
    (owner) => {
      const g = tunnelGame(owner, false);
      const [near] = entrances(g);
      expect(protectedTunnel(g.s, near!)).toBe(true);
      land(g.s, owner, near!);
      expect(near!.maxHealth - near!.health).toBe(CRASH.damage);
    },
  );
});

describe("rocket splash and the height between shooter and victim", () => {
  /** The landed rule (`effectiveAttackDamage`), written out for the controls. */
  const scaled = (direct: number, delta: number) =>
    delta > 0
      ? Math.round((direct * (100 + 15 * Math.min(delta, 2))) / 100)
      : delta < 0
        ? Math.max(1, Math.round((direct * 80) / 100))
        : direct;
  const splashOf = (direct: number, delta: number) =>
    Math.max(
      1,
      Math.floor((scaled(direct, delta) * SPLASH.percent + 50) / 100),
    );

  const setElevation = (s: GameState, e: Entity, level: number) => {
    s.map.elevation![
      Math.floor(e.y / TILE) * s.map.width + Math.floor(e.x / TILE)
    ] = level;
  };

  /**
   * One shot from a helicopter on height 1 at a target on height 1, with a
   * single neighbour on `level`. Returns the neighbour's damage and what the
   * rule gives for it.
   */
  function neighbourHit(owner: PlayerId, level: number) {
    const s = exploreAll(createGame());
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    const x = 20 * TILE + TILE / 2,
      y = 12 * TILE + TILE / 2;
    const target = soldier(s, other(owner), x, y);
    const neighbour = soldier(s, other(owner), x + TILE, y);
    const heli = spawnEntity(s, "aircraft", owner, { x, y: y + 4 * TILE });
    heli.order = { type: "idle" };
    setElevation(s, heli, 1);
    setElevation(s, target, 1);
    setElevation(s, neighbour, level);
    const direct = shotDamage(s, heli, neighbour);
    fireShot(s, heli, target);
    return {
      taken: neighbour.maxHealth - neighbour.health,
      expected: splashOf(direct, 0),
      direct,
    };
  }

  for (const owner of [0, 1] as const)
    for (const [label, level] of [
      ["level with the shooter", 1],
      ["uphill (80%)", 2],
      ["one tier downhill (+15%)", 0],
      ["two tiers downhill (+30%)", -1],
    ] as const)
      it(`owner ${owner}: a neighbour ${label} takes the same flat share (a flyer's shot has no height difference)`, () => {
        const hit = neighbourHit(owner, level);
        expect(hit.taken).toBe(hit.expected);
      });

  it("does not scale by height, because a flyer is above the terrain (#328 phase 2)", () => {
    const taken = [1, 2, 0, -1].map((l) => neighbourHit(0, l).taken);
    expect(new Set(taken).size).toBe(1);
  });
});

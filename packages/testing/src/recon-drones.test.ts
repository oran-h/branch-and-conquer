import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  RECON_COST,
  RECON_ENDURANCE_TICKS,
  RECON_HEALTH,
  RECON_SIGHT,
  RECON_SPEED,
  tileCenter,
  tunnelPoint,
} from "@bac/content";
import type {
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  RouteTile,
  UnitKind,
} from "@bac/shared";
import {
  canObserve,
  createGame,
  siegeStatus,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  FIRST_RECON_TICK,
  RECON_INTERVAL,
  RECON_RESERVE,
  reconCommands,
} from "../../computer-ai/src/recon-route";
import { availableCredits } from "../../simulation/src/commands/available-credits";
import { advance } from "./index";
import { tunnelGame } from "./tunnel-fixtures";

// Recon drones (#370): a headquarters ability that flies one pass along two
// to four waypoints for a limited time. While it flies, enemies within its
// sight are observed through the fog, but nothing is explored, and weapons
// that can aim at the air shoot it down.

/** The battlefield with only the two headquarters, nothing explored yet. */
function battlefield(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[0].fill(0);
  state.explored[1].fill(0);
  return state;
}

function launch(
  state: GameState,
  route: RouteTile[],
  owner: PlayerId = 0,
): Extract<GameCommand, { type: "launch-recon" }> {
  return {
    type: "launch-recon" as const,
    tick: state.tick,
    playerId: owner,
    headquartersId: headquarters(state, owner)!.id,
    route,
  };
}

function place(
  state: GameState,
  kind: UnitKind | "turret" | "iron-dome",
  owner: PlayerId,
  tileX: number,
  tileY: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
  entity.order = { type: "idle" };
  return entity;
}

/** Steps until no recon drone is in flight (or `limit` ticks pass). */
function untilLanded(state: GameState, limit = 600): number {
  let ticks = 0;
  do {
    step(state);
    ticks++;
  } while (state.recons.length && ticks < limit);
  return ticks;
}

/** An open route east of the blue headquarters (8, 37) on the current map. */
const EAST: RouteTile[] = [
  { tileX: 20, tileY: 37 },
  { tileX: 30, tileY: 37 },
];

describe("launching a recon drone", () => {
  it("validates the route, the headquarters, extra fields, credits and one in flight", () => {
    const state = battlefield();
    const { width, height } = state.map;
    const order = launch(state, EAST);
    for (const changes of [
      { route: [{ tileX: 20, tileY: 37 }] },
      {
        route: [1, 2, 3, 4, 5].map((i) => ({ tileX: 10 + i, tileY: 37 })),
      },
      { route: [{ tileX: width, tileY: 37 }, EAST[1]] },
      { route: [{ tileX: 20, tileY: height }, EAST[1]] },
      { route: [{ tileX: 2.5, tileY: 37 }, EAST[1]] },
      { route: [{ tileX: 20, tileY: 37, extra: 1 }, EAST[1]] },
      { route: [null, EAST[1]] },
      { route: "east" },
      { headquartersId: headquarters(state, 1)!.id },
      { damage: 5 },
    ])
      expect(submitCommand(state, { ...order, ...changes } as never).ok).toBe(
        false,
      );
    const credits = state.players[0].credits;
    expect(submitCommand(state, order)).toEqual({ ok: true });
    // A second launch while one is queued or flying is refused.
    expect(submitCommand(state, launch(state, EAST))).toEqual({
      ok: false,
      reason: "A recon drone is already flying.",
    });
    step(state);
    expect(state.recons).toHaveLength(1);
    expect(state.players[0].credits).toBe(credits - RECON_COST);
    expect(submitCommand(state, launch(state, EAST)).ok).toBe(false);
    expect(state.events.some((e) => e.type === "recon-launch")).toBe(true);

    const poor = battlefield();
    poor.players[0].credits = RECON_COST - 1;
    expect(submitCommand(poor, launch(poor, EAST))).toEqual({
      ok: false,
      reason: "Not enough credits.",
    });
  });

  it("flies the route once, in order, at a fixed speed, then is gone", () => {
    const state = battlefield();
    const hq = headquarters(state, 0)!;
    const route: RouteTile[] = [
      { tileX: 16, tileY: 37 },
      { tileX: 16, tileY: 30 },
      { tileX: 22, tileY: 30 },
    ];
    submitCommand(state, launch(state, route));
    const visits: number[] = [];
    let previous = { x: hq.x, y: hq.y };
    for (let i = 0; i < 400; i++) {
      step(state);
      const recon = state.recons[0];
      if (!recon) break;
      // Never more than one step a tick, including around a corner.
      expect(
        Math.hypot(recon.x - previous.x, recon.y - previous.y),
      ).toBeLessThanOrEqual(RECON_SPEED + 1);
      previous = { x: recon.x, y: recon.y };
      if (visits[visits.length - 1] !== recon.leg) visits.push(recon.leg);
    }
    expect(visits).toEqual([0, 1, 2]);
    expect(state.recons).toEqual([]);
  });

  it("ends when its endurance runs out before the last waypoint", () => {
    const state = battlefield();
    // A long route out and back across the map, more than 54 tiles.
    submitCommand(
      state,
      launch(state, [
        { tileX: 60, tileY: 37 },
        { tileX: 10, tileY: 37 },
      ]),
    );
    const ticks = untilLanded(state);
    expect(ticks).toBe(RECON_ENDURANCE_TICKS + 1);
  });
});

describe("temporary sight", () => {
  it("shows enemies in its sight through the fog without exploring anything", () => {
    const state = battlefield();
    const enemy = place(state, "tank", 1, 30, 37);
    expect(canObserve(state, 0, enemy)).toBe(false);
    submitCommand(state, launch(state, EAST));
    let spotted = false;
    for (let i = 0; i < 300 && (i === 0 || state.recons.length); i++) {
      // Exploration is cleared each tick so only the drone could reveal it.
      state.explored[0].fill(0);
      step(state);
      state.explored[0].fill(0);
      const recon = state.recons[0];
      if (!recon) break;
      const inSight =
        Math.hypot(enemy.x - recon.x, enemy.y - recon.y) <= RECON_SIGHT;
      expect(canObserve(state, 0, enemy)).toBe(inSight);
      expect(observe(state, 0).entities.some((e) => e.id === enemy.id)).toBe(
        inSight,
      );
      spotted ||= inSight;
    }
    expect(spotted).toBe(true);
    // Gone: the Tank is back in the shroud.
    expect(state.recons).toEqual([]);
    expect(canObserve(state, 0, enemy)).toBe(false);
  });

  it("writes nothing to the explored tiles of either side", () => {
    const state = battlefield();
    // Without the drone, the two headquarters explore the same tiles.
    const plain = battlefield();
    submitCommand(state, launch(state, EAST));
    for (let i = 0; i < 80; i++) {
      step(state);
      step(plain);
    }
    expect(state.explored).toEqual(plain.explored);
  });

  it("adds to other sight: an enemy seen by both stays seen when one goes", () => {
    const state = battlefield();
    const enemy = place(state, "tank", 1, 20, 37);
    // Blue explored that tile earlier.
    state.explored[0][37 * state.map.width + 20] = 1;
    expect(canObserve(state, 0, enemy)).toBe(true);
    submitCommand(state, launch(state, EAST));
    untilLanded(state);
    expect(canObserve(state, 0, enemy)).toBe(true);
  });

  it("lets an attack order target an enemy only while the drone sees it", () => {
    const state = battlefield();
    const enemy = place(state, "tank", 1, 30, 37);
    const tank = place(state, "tank", 0, 12, 37);
    const attack = () => ({
      type: "attack" as const,
      tick: state.tick,
      playerId: 0 as const,
      entityIds: [tank.id],
      targetId: enemy.id,
    });
    expect(submitCommand(state, attack()).ok).toBe(false);
    submitCommand(state, launch(state, EAST));
    let accepted = false;
    for (
      let i = 0;
      i < 300 && (i === 0 || state.recons.length) && !accepted;
      i++
    ) {
      step(state);
      state.explored[0].fill(0);
      if (canObserve(state, 0, enemy))
        accepted = submitCommand(state, attack()).ok;
    }
    expect(accepted).toBe(true);
  });

  it("the other side sees an enemy recon drone only over ground it has explored", () => {
    const state = battlefield();
    submitCommand(state, launch(state, EAST));
    step(state);
    state.explored[1].fill(0);
    expect(observe(state, 1).recons).toEqual([]);
    const recon = state.recons[0]!;
    const width = state.map.width;
    state.explored[1][
      Math.floor(recon.y / 1000) * width + Math.floor(recon.x / 1000)
    ] = 1;
    expect(observe(state, 1).recons).toHaveLength(1);
    expect(observe(state, 0).recons).toHaveLength(1);
  });
});

describe("recon sight, camouflage and territory", () => {
  /** A red Sentinel on the drone's path, reloading so it cannot fire at it. */
  function sentinelOnRoute(state: GameState, camouflaged: boolean) {
    const sentinel = place(state, "soldier", 1, 30, 37);
    sentinel.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    if (camouflaged) sentinel.camouflagedUntil = Number.MAX_SAFE_INTEGER;
    return sentinel;
  }

  /** Flies the EAST pass; true once the drone has had `target` in sight. */
  function pass(state: GameState, target: Entity, seen: () => void): boolean {
    submitCommand(state, launch(state, EAST));
    let inSightOnce = false;
    for (let i = 0; i < 300 && (i === 0 || state.recons.length); i++) {
      step(state);
      state.explored[0].fill(0);
      const recon = state.recons[0];
      if (!recon) break;
      if (Math.hypot(target.x - recon.x, target.y - recon.y) <= RECON_SIGHT) {
        inSightOnce = true;
        seen();
      }
    }
    return inSightOnce;
  }

  it("does not reveal a camouflaged enemy inside its sight (#321)", () => {
    const state = battlefield();
    const hidden = sentinelOnRoute(state, true);
    const inSight = pass(state, hidden, () => {
      expect(canObserve(state, 0, hidden)).toBe(false);
      expect(observe(state, 0).entities.some((e) => e.id === hidden.id)).toBe(
        false,
      );
    });
    expect(inSight).toBe(true);
  });

  it("shows the same Sentinel when it is not camouflaged (control)", () => {
    const state = battlefield();
    const open = sentinelOnRoute(state, false);
    let observed = false;
    const inSight = pass(state, open, () => {
      observed ||= canObserve(state, 0, open);
    });
    expect(inSight).toBe(true);
    expect(observed).toBe(true);
  });

  it("reveals no territory: blue's view of the border matches a match without it", () => {
    const state = battlefield();
    const plain = battlefield();
    expect(state.territory).toBeDefined();
    submitCommand(state, launch(state, EAST));
    for (let i = 0; i < 300 && (i === 0 || state.recons.length); i++) {
      step(state);
      step(plain);
      expect(observe(state, 0).territory).toEqual(observe(plain, 0).territory);
    }
    // Red owns ground the drone flew toward, and blue still cannot see it.
    const red = (t: number[] | undefined) => t?.filter((o) => o === 1).length;
    expect(red(state.territory!.owner)).toBeGreaterThan(
      red(observe(state, 0).territory?.owner) ?? 0,
    );
  });
});

describe("recon sight and tunnels", () => {
  it("never shows a unit inside a tunnel, while it shows one standing beside it", () => {
    const game = tunnelGame(1);
    const state = game.s;
    // Red has a soldier halfway along its tunnel and one on the surface
    // right above that point; blue has explored nothing.
    const inside = spawnEntity(state, "soldier", 1, tileCenter(27, 11));
    inside.order = { type: "idle" };
    inside.tunnel = { id: game.t.id, entry: 0, progress: 0.5 };
    Object.assign(inside, tunnelPoint(game.t.route, 0.5));
    inside.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    const above = place(state, "soldier", 1, 27, 12);
    above.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    state.explored[0].fill(0);
    state.players[0].credits = 1000;
    submitCommand(
      state,
      launch(state, [
        { tileX: 27, tileY: 11 },
        { tileX: 23, tileY: 11 },
      ]),
    );
    let sawAbove = false;
    /** Keeps the soldier halfway along the tunnel: this is about sight. */
    const hold = () => {
      inside.tunnel = { id: game.t.id, entry: 0, progress: 0.5 };
      Object.assign(inside, tunnelPoint(game.t.route, 0.5));
    };
    for (let i = 0; i < 400 && (i === 0 || state.recons.length); i++) {
      hold();
      step(state);
      hold();
      state.explored[0].fill(0);
      // The drone may pass right over the tunnel: what is under it stays
      // hidden, to the screen and to attack orders alike.
      expect(canObserve(state, 0, inside)).toBe(false);
      expect(observe(state, 0).entities.some((e) => e.id === inside.id)).toBe(
        false,
      );
      sawAbove ||= canObserve(state, 0, above);
    }
    expect(sawAbove).toBe(true);
  });
});

describe("spotting for Artillery", () => {
  it("a recon drone spots a hidden target for its side's Artillery, for both sides", () => {
    for (const owner of [0, 1] as const) {
      const state = battlefield();
      const enemy = owner === 0 ? 1 : 0;
      const row = owner === 0 ? 37 : 10;
      const step1 = owner === 0 ? 1 : -1;
      const hqX = owner === 0 ? 8 : 63;
      // Artillery four tiles out from its base, a Tank twelve tiles further,
      // on ground nobody has explored.
      const gun = place(state, "artillery", owner, hqX + 4 * step1, row);
      const tank = place(state, "tank", enemy, hqX + 16 * step1, row);
      const route: RouteTile[] = [
        { tileX: hqX + 14 * step1, tileY: row },
        { tileX: hqX + 18 * step1, tileY: row },
      ];
      submitCommand(state, launch(state, route, owner));
      let ordered = false;
      for (let i = 0; i < 300 && (i === 0 || state.recons.length); i++) {
        step(state);
        state.explored[owner].fill(0);
        if (!ordered && canObserve(state, owner, tank)) {
          // Only the drone sees it: the attack order is legal now.
          ordered = submitCommand(state, {
            type: "attack",
            tick: state.tick,
            playerId: owner,
            entityIds: [gun.id],
            targetId: tank.id,
          }).ok;
        }
      }
      expect(ordered).toBe(true);
      // The gun fired at the recon-only contact during the pass.
      expect(tank.health).toBeLessThan(tank.maxHealth);
    }
  });
});

describe("spotting ends with the recon drone's sight", () => {
  /**
   * An Artillery of `owner` four tiles from its base and an enemy Tank
   * twelve tiles further, on unexplored ground, with a recon drone on
   * `route` (offsets in tiles from the base along the row). The gun is
   * ordered at the Tank as soon as the drone shows it.
   */
  function siege(owner: PlayerId, route: number[]) {
    const state = battlefield();
    const enemy = owner === 0 ? 1 : 0;
    const row = owner === 0 ? 37 : 10;
    const dir = owner === 0 ? 1 : -1;
    const hqX = owner === 0 ? 8 : 63;
    const gun = place(state, "artillery", owner, hqX + 4 * dir, row);
    const tank = place(state, "tank", enemy, hqX + 16 * dir, row);
    // Sturdy enough to outlast every shot of the scenario.
    tank.health = tank.maxHealth = 20000;
    submitCommand(
      state,
      launch(
        state,
        route.map((offset) => ({ tileX: hqX + offset * dir, tileY: row })),
        owner,
      ),
    );
    let ordered = false;
    /** One tick: order the gun once the Tank is seen, then its status. */
    const tick = () => {
      step(state);
      if (!ordered && canObserve(state, owner, tank))
        ordered = submitCommand(state, {
          type: "attack",
          tick: state.tick,
          playerId: owner,
          entityIds: [gun.id],
          targetId: tank.id,
        }).ok;
      return siegeStatus(state, gun);
    };
    return { state, gun, tank, tick, place: (x: number) => hqX + x * dir, row };
  }

  it("stops when the drone flies out of sight, though still in the air", () => {
    for (const owner of [0, 1] as const) {
      // Past the Tank and on for fourteen more tiles.
      const { state, tank, tick } = siege(owner, [14, 30]);
      let fired = false,
        outOfSight = false;
      for (let i = 0; i < 300 && (i === 0 || state.recons.length); i++) {
        const status = tick();
        const recon = state.recons[0];
        if (status === "firing") fired = true;
        if (
          fired &&
          recon &&
          Math.hypot(recon.x - tank.x, recon.y - tank.y) > RECON_SIGHT + 1000
        ) {
          // Still flying but no longer seeing it: the gun stops.
          expect(status).not.toBe("firing");
          const health = tank.health;
          for (let k = 0; k < 40 && state.recons.length; k++) tick();
          expect(tank.health).toBe(health);
          outOfSight = true;
          break;
        }
      }
      expect(fired).toBe(true);
      expect(outOfSight).toBe(true);
    }
  });

  it("stops when the pass ends at the Tank, and when the drone is shot down", () => {
    for (const owner of [0, 1] as const) {
      // The route ends right over the Tank: the drone is removed there.
      const ended = siege(owner, [14, 16]);
      let fired = false;
      for (let i = 0; i < 300 && (i === 0 || ended.state.recons.length); i++)
        if (ended.tick() === "firing") fired = true;
      expect(fired).toBe(true);
      expect(ended.state.recons).toEqual([]);
      const health = ended.tank.health;
      for (let k = 0; k < 60; k++) expect(ended.tick()).not.toBe("firing");
      expect(ended.tank.health).toBe(health);

      // Enemy Turrets beside the Tank, able to see the drone, shoot it down.
      const downed = siege(owner, [14, 18]);
      const enemy = owner === 0 ? 1 : 0;
      for (const dy of [-1, 1])
        place(downed.state, "turret", enemy, downed.place(15), downed.row + dy);
      downed.state.explored[enemy].fill(1);
      for (let i = 0; i < 300 && (i === 0 || downed.state.recons.length); i++)
        downed.tick();
      expect(downed.state.events.some((e) => e.type === "recon-down")).toBe(
        true,
      );
      const left = downed.tank.health;
      for (let k = 0; k < 60; k++) expect(downed.tick()).not.toBe("firing");
      expect(downed.tank.health).toBe(left);
    }
  });

  it("works alongside another spotter, which keeps the gun firing after the drone", () => {
    for (const owner of [0, 1] as const) {
      const { state, tank, tick, place: at, row } = siege(owner, [14, 16]);
      // A Sentinel of the same side also sees the Tank, sturdy enough to
      // outlast the Tank's fire for the whole scenario.
      const sentinel = place(state, "soldier", owner, at(15), row + 1);
      sentinel.health = sentinel.maxHealth = 20000;
      for (let i = 0; i < 300 && (i === 0 || state.recons.length); i++) tick();
      expect(state.recons).toEqual([]);
      // The drone is gone; the Sentinel still spots, and the gun keeps hitting.
      const health = tank.health;
      expect(tick()).toBe("firing");
      for (let k = 0; k < 80 && tank.health === health; k++) tick();
      expect(tank.health).toBeLessThan(health);
    }
  });
});

describe("shooting a recon drone down", () => {
  /** Red guards on both sides of the route, already able to see it. */
  function guarded(
    kind: UnitKind | "turret" | "iron-dome",
    count: number,
  ): GameState {
    const state = battlefield();
    state.explored[1].fill(1);
    for (let i = 0; i < count; i++)
      place(state, kind, 1, 24 + (i % 2) * 2, i < 2 ? 36 : 38);
    return state;
  }

  it("rifles that can aim at the air end the pass early", () => {
    const state = guarded("turret", 2);
    submitCommand(state, launch(state, EAST));
    untilLanded(state);
    expect(state.events.some((e) => e.type === "intercept")).toBe(true);
    expect(state.events.some((e) => e.type === "recon-down")).toBe(true);
  });

  it("is fragile: a lone Sentinel beside the route cannot bring it down; a pair can", () => {
    const run = (guards: number) => {
      const state = battlefield();
      state.explored[1].fill(1);
      // Sentinels a tile north of the middle of the route, ready to fire.
      for (let i = 0; i < guards; i++) place(state, "soldier", 1, 23 + i, 36);
      submitCommand(state, launch(state, EAST));
      untilLanded(state);
      return {
        shots: state.events.filter((e) => e.type === "intercept").length,
        down: state.events.some((e) => e.type === "recon-down"),
      };
    };
    const one = run(1),
      two = run(2);
    expect(one.shots).toBeGreaterThan(0);
    expect(one.down).toBe(false);
    expect(two.down).toBe(true);
  });

  it("an Attack Helicopter's rockets, a cannon, cannot hit it", () => {
    const state = guarded("aircraft", 2);
    submitCommand(state, launch(state, EAST));
    untilLanded(state);
    expect(state.events.some((e) => e.type === "intercept")).toBe(false);
    expect(state.events.some((e) => e.type === "recon-down")).toBe(false);
  });

  it.each([0, 1] as const)(
    "a camouflaged Sentinel that fires at it is revealed, and the drone then sees it (scout owner %s)",
    (scout) => {
      const guard = (1 - scout) as PlayerId;
      const state = battlefield();
      // The defender already sees the flight path; the scout sees nothing.
      state.explored[guard].fill(1);
      const hq = headquarters(state, scout)!;
      const hx = Math.floor(hq.x / 1000),
        hy = Math.floor(hq.y / 1000),
        dir = hx < state.map.width / 2 ? 1 : -1;
      const route: RouteTile[] = [
        { tileX: hx + 12 * dir, tileY: hy },
        { tileX: hx + 22 * dir, tileY: hy },
      ];
      // A tile off the middle of the route, ready to fire, camouflaged; no
      // unit of the scout's side is within the one-tile reveal distance.
      const sentinel = place(state, "soldier", guard, hx + 15 * dir, hy - 1);
      sentinel.camouflagedUntil = Number.MAX_SAFE_INTEGER;
      expect(
        state.entities.some(
          (e) =>
            e.owner === scout &&
            Math.hypot(e.x - sentinel.x, e.y - sentinel.y) <= 1000,
        ),
      ).toBe(false);
      expect(submitCommand(state, launch(state, route, scout))).toEqual({
        ok: true,
      });
      const fired = () =>
        state.events.some(
          (e) => e.type === "intercept" && e.entityId === sentinel.id,
        );
      // The launch applies on the first step, so step before checking.
      for (let i = 0; i < 400 && !fired(); i++) {
        if (i > 0 && !state.recons.length) break;
        step(state);
      }
      expect(fired()).toBe(true);
      // The shot was really spent and hit; one Sentinel does not bring it down.
      expect(sentinel.weapon!.nextAttack).toBeGreaterThan(state.tick);
      const recon = state.recons.find((r) => r.owner === scout)!;
      expect(recon).toBeDefined();
      expect(recon.health).toBeLessThan(RECON_HEALTH);
      // Firing gave it away, and the live scout now shows the shooter.
      expect(sentinel.camouflagedUntil).toBeLessThanOrEqual(state.tick);
      expect(canObserve(state, scout, sentinel)).toBe(true);
      expect(
        observe(state, scout).entities.some((e) => e.id === sentinel.id),
      ).toBe(true);
      // Seen only through the drone: nothing was explored for good.
      untilLanded(state);
      const tile =
        Math.floor(sentinel.y / 1000) * state.map.width +
        Math.floor(sentinel.x / 1000);
      expect(state.explored[scout][tile]).toBe(0);
    },
  );

  // The Iron Dome intercepts drones through the shared interceptor (#474),
  // so it is eligible against a recon drone too, with the same one reload
  // window as its other targets, while ordinary cannons stay excluded.
  it("an Iron Dome beside the route shoots it down and spends its shared reload (#474)", () => {
    const state = guarded("iron-dome", 1);
    const dome = state.entities.find((e) => e.kind === "iron-dome")!;
    dome.construction = 0;
    submitCommand(state, launch(state, EAST));
    let shotTick = -1;
    for (let i = 0; i < 600 && (i === 0 || state.recons.length); i++) {
      step(state);
      const shot = state.events.find(
        (e) => e.type === "intercept" && e.entityId === dome.id,
      );
      if (shot && shotTick < 0) shotTick = shot.tick;
    }
    expect(shotTick).toBeGreaterThanOrEqual(0);
    expect(state.events.some((e) => e.type === "recon-down")).toBe(true);
    expect(dome.weapon!.nextAttack).toBe(
      shotTick + DEFINITIONS["iron-dome"].weapon!.cooldown,
    );
  });

  it("an Iron Dome that is still reloading, or still being built, does not fire", () => {
    for (const blocked of ["reload", "construction"] as const) {
      const state = guarded("iron-dome", 1);
      const dome = state.entities.find((e) => e.kind === "iron-dome")!;
      // Construction counts down a tick at a time; keep it unfinished for
      // longer than the whole flight (RECON_ENDURANCE_TICKS).
      dome.construction =
        blocked === "construction" ? RECON_ENDURANCE_TICKS * 10 : 0;
      if (blocked === "reload") dome.weapon!.nextAttack = state.tick + 10_000;
      submitCommand(state, launch(state, EAST));
      untilLanded(state);
      expect(
        state.events.some((e) => e.type === "intercept"),
        blocked,
      ).toBe(false);
    }
  });

  it.each(["tank", "artillery"] as const)(
    "an ordinary cannon (%s) beside the route never fires at it",
    (kind) => {
      const state = guarded(kind, 2);
      submitCommand(state, launch(state, EAST));
      untilLanded(state);
      expect(state.events.some((e) => e.type === "intercept")).toBe(false);
      expect(state.events.some((e) => e.type === "recon-down")).toBe(false);
    },
  );

  it("guards that cannot see it do not fire", () => {
    const state = guarded("turret", 2);
    submitCommand(state, launch(state, EAST));
    for (let i = 0; i < 600 && (i === 0 || state.recons.length); i++) {
      state.explored[1].fill(0);
      step(state);
    }
    expect(state.events.some((e) => e.type === "intercept")).toBe(false);
  });
});

describe("replay and snapshots", () => {
  it("is deterministic, and a snapshot taken mid-flight continues identically", () => {
    const run = () => {
      const state = battlefield();
      place(state, "turret", 1, 26, 36);
      state.explored[1].fill(1);
      submitCommand(state, launch(state, EAST));
      advance(state, 20);
      return state;
    };
    const a = run(),
      b = run();
    expect(a.recons).toHaveLength(1);
    const copy = restore(serialize(a));
    advance(a, 200);
    advance(b, 200);
    advance(copy, 200);
    expect(hashState(b)).toBe(hashState(a));
    expect(hashState(copy)).toBe(hashState(a));
  });

  it("restores older snapshots without recon drones and rejects malformed ones", () => {
    const state = battlefield();
    submitCommand(state, launch(state, EAST));
    advance(state, 5);
    const text = serialize(state);
    expect(hashState(restore(text))).toBe(hashState(state));
    const legacy = JSON.parse(text);
    delete legacy.recons;
    expect(restore(JSON.stringify(legacy)).recons).toEqual([]);
    const broken: [string, (flights: Record<string, unknown>[]) => void][] = [
      ["null member", (f) => (f[0] = null as never)],
      ["one waypoint", (f) => (f[0]!.route = [EAST[0]])],
      ["leg past the route", (f) => (f[0]!.leg = 2)],
      ["no health left", (f) => (f[0]!.health = 0)],
      ["too much health", (f) => (f[0]!.health = RECON_HEALTH + 1)],
      ["unknown owner", (f) => (f[0]!.owner = 2)],
      ["off the field", (f) => (f[0]!.x = -1)],
      [
        "endurance too long",
        (f) =>
          (f[0]!.endTick =
            (f[0]!.launchTick as number) + RECON_ENDURANCE_TICKS + 1),
      ],
      ["launched in the future", (f) => (f[0]!.launchTick = state.tick + 1)],
      ["id beyond the sequence", (f) => (f[0]!.id = state.nextId)],
    ];
    for (const [name, damage] of broken) {
      const snapshot = JSON.parse(text);
      damage(snapshot.recons);
      expect(() => restore(JSON.stringify(snapshot)), name).toThrow(
        /recon flight/,
      );
    }
  });
});

describe("the opponent's recon rule", () => {
  const midgame = () => {
    const state = battlefield();
    state.tick = FIRST_RECON_TICK;
    state.players[1].credits = RECON_COST + RECON_RESERVE;
    return state;
  };
  const decide = (state: GameState) => {
    const seen = observe(state, 1);
    const hq = headquarters(seen, 1)!;
    const enemy = headquarters(state, 0)!;
    return reconCommands(seen, 1, hq, enemy, {
      playerId: 1,
      tick: state.tick,
    });
  };

  it("sends one legal pass toward the enemy while it has not found their headquarters", () => {
    const state = midgame();
    const [command] = decide(state);
    expect(command).toMatchObject({ type: "launch-recon", playerId: 1 });
    expect(submitCommand(state, command!)).toEqual({ ok: true });
  });

  it("does not launch in the opening, off its minute, when poor, or once it has found the enemy headquarters", () => {
    const opening = midgame();
    opening.tick = FIRST_RECON_TICK - RECON_INTERVAL;
    expect(decide(opening)).toEqual([]);
    const offMinute = midgame();
    offMinute.tick += 20;
    expect(decide(offMinute)).toEqual([]);
    const poor = midgame();
    poor.players[1].credits = RECON_COST + RECON_RESERVE - 1;
    expect(decide(poor)).toEqual([]);
    const found = midgame();
    found.explored[1].fill(1);
    expect(decide(found)).toEqual([]);
  });
});

/**
 * The review's boundary (#406): a computer decision that already spends on
 * production or research must budget its recon pass from what those leave,
 * keeping the 300-credit reserve. Driven through the real
 * `SkirmishOpponent.commands`, submitting the whole returned list in order.
 */
describe("the opponent's recon budget after its other purchases", () => {
  /**
   * Tick 2400 on an unfound enemy: three Harvesters, five Sentinels and a
   * Medic, no Tanks, Sentinel Weapons unresearched, an empty queue.
   */
  function decision(
    owner: PlayerId,
    credits: number,
    difficulty: "normal" | "hard" = "hard",
  ) {
    const state = createGame(2026, undefined, "skirmish", difficulty);
    const hq = headquarters(state, owner)!;
    const count = (kind: UnitKind) =>
      state.entities.filter((e) => e.owner === owner && e.kind === kind).length;
    let slot = 0;
    const near = () => ({ x: hq.x + (slot++ - 4) * 700, y: hq.y + 2500 });
    while (count("harvester") < 3)
      spawnEntity(state, "harvester", owner, near());
    while (count("soldier") < 5) spawnEntity(state, "soldier", owner, near());
    while (count("medic") < 1) spawnEntity(state, "medic", owner, near());
    state.tick = FIRST_RECON_TICK;
    state.players[owner].credits = credits;
    const commands = new SkirmishOpponent().commands(state, owner);
    const refused = commands
      .map((command) => ({ command, result: submitCommand(state, command) }))
      .filter(({ result }) => !result.ok);
    return {
      types: commands.map((c) => c.type),
      refused,
      left: availableCredits(state, owner),
    };
  }

  it.each([0, 1] as const)(
    "spends nothing on recon when production and research use the bank (owner %s)",
    (owner) => {
      // 450 credits: a Tank (300) and Sentinel Weapons (150) take it all.
      const { types, refused, left } = decision(owner, 450);
      expect(types).toContain("produce");
      expect(types).toContain("research");
      expect(types).not.toContain("launch-recon");
      expect(refused).toEqual([]);
      expect(left).toBe(0);
    },
  );

  it.each([0, 1] as const)(
    "does not spend the reserve the purchases leave (owner %s)",
    (owner) => {
      // 1100 credits: a Tank, Sentinel Weapons and a tower leave 380, under
      // the pass plus its reserve (450); a pass would have left only 230.
      const { types, refused, left } = decision(owner, 1100);
      expect(types).toEqual(
        expect.arrayContaining(["produce", "research", "build"]),
      );
      expect(types).not.toContain("launch-recon");
      expect(refused).toEqual([]);
      expect(left).toBe(380);
    },
  );

  it.each([0, 1] as const)(
    "launches legally with the reserve intact when there is headroom (owner %s)",
    (owner) => {
      // 1200 credits: the same purchases leave 480, so the pass is bought
      // and 330 remain for production.
      const { types, refused, left } = decision(owner, 1200);
      expect(types).toContain("launch-recon");
      expect(types.at(-1)).toBe("launch-recon");
      expect(refused).toEqual([]);
      expect(left).toBe(330);
      expect(left).toBeGreaterThanOrEqual(RECON_RESERVE);
    },
  );

  it.each(["normal", "hard"] as const)(
    "never has a returned command refused or a launch dip into the reserve (%s)",
    (difficulty) => {
      let launches = 0;
      for (const owner of [0, 1] as const)
        for (let credits = 150; credits <= 1500; credits += 50) {
          const { types, refused, left } = decision(owner, credits, difficulty);
          expect(refused, `${difficulty} owner ${owner} at ${credits}`).toEqual(
            [],
          );
          if (types.includes("launch-recon")) {
            launches++;
            expect(
              left,
              `${difficulty} owner ${owner} at ${credits}`,
            ).toBeGreaterThanOrEqual(RECON_RESERVE);
          }
        }
      expect(launches).toBeGreaterThan(0);
    },
  );
});

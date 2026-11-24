import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  AIRSTRIKE_COST,
  airstrikeDuration,
  DEFINITIONS,
  MINE_DAMAGE,
  tileCenter,
} from "@bac/content";
import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type Order,
} from "@bac/shared";
import {
  canTarget,
  createGame,
  distance,
  hashState,
  headquarters,
  placementCheck,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";
import { advance } from "./index";
import { exploreAll } from "./explore";

/**
 * A battlefield with only the two headquarters, for isolated scenarios, on a
 * map both sides have scouted: under the fog of war, units placed directly
 * would otherwise not acquire or attack enemies on unexplored ground.
 */
function emptyGame(): GameState {
  const s = exploreAll(createGame());
  s.entities = s.entities.filter((e) => e.kind === "headquarters");
  return s;
}

const idle = (e: Entity): Entity => {
  e.order = { type: "idle" };
  return e;
};

const move = (s: GameState, entity: Entity, x: number, y: number) =>
  submitCommand(s, {
    type: "move",
    playerId: entity.owner,
    tick: s.tick,
    entityIds: [entity.id],
    destination: tileCenter(x, y),
  });

const attack = (s: GameState, entity: Entity, target: Entity) =>
  submitCommand(s, {
    type: "attack",
    playerId: entity.owner,
    tick: s.tick,
    entityIds: [entity.id],
    targetId: target.id,
  });

const AIRCRAFT = DEFINITIONS.aircraft;

describe("aircraft definition", () => {
  it("is a fast, tough, expensive gunship that flies and also fights flyers with a weaker gun", () => {
    expect(AIRCRAFT.name).toBe("Attack Helicopter");
    expect(AIRCRAFT.layer).toBe("air");
    expect(AIRCRAFT.targets).toEqual(["ground", "air"]);
    expect(AIRCRAFT.airDamagePercent).toBeLessThan(100);
    expect(AIRCRAFT.speed).toBeGreaterThan(DEFINITIONS.soldier.speed);
    expect(AIRCRAFT.health).toBeGreaterThan(DEFINITIONS.soldier.health);
    expect(AIRCRAFT.cost).toBeGreaterThan(DEFINITIONS.tank.cost);
    expect(AIRCRAFT.weapon).toBe("cannon");
    expect(AIRCRAFT.splash).toBeDefined();
    expect(AIRCRAFT.crash).toBeDefined();
  });
});

const patrol = (
  s: GameState,
  entities: Entity[],
  x: number,
  y: number,
  owner = entities[0]!.owner,
) =>
  submitCommand(s, {
    type: "patrol",
    playerId: owner,
    tick: s.tick,
    entityIds: entities.map((e) => e.id),
    destination: tileCenter(x, y),
  });

/** How many times a unit's patrol turned around over `ticks` ticks. */
function patrolTurns(s: GameState, unit: Entity, ticks: number): number {
  let turns = 0;
  for (let i = 0; i < ticks; i++) {
    const before = unit.order;
    step(s);
    if (
      before.type === "patrol" &&
      unit.order.type === "patrol" &&
      before.returning !== unit.order.returning
    )
      turns++;
  }
  return turns;
}

describe("aircraft patrol", () => {
  it("keeps patrolling back and forth over open ground, as a Sentinel does", () => {
    for (const kind of ["aircraft", "soldier"] as const) {
      const s = emptyGame();
      const unit = idle(spawnEntity(s, kind, 0, tileCenter(12, 36)));
      expect(patrol(s, [unit], 24, 36).ok, kind).toBe(true);
      // Several full legs: it must never settle into idle after one step.
      expect(patrolTurns(s, unit, 600), kind).toBeGreaterThanOrEqual(3);
      expect(unit.order.type, kind).toBe("patrol");
    }
  });

  it("patrols to and from a rock tile, which a Sentinel cannot be sent to", () => {
    const s = emptyGame();
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(24, 12)));
    const sentinel = idle(spawnEntity(s, "soldier", 0, tileCenter(24, 14)));
    expect(walkable(s, 29, 12)).toBe(false);
    // Accepted for the flyer, refused for the Sentinel (the control).
    expect(patrol(s, [sentinel], 29, 12).ok).toBe(false);
    expect(patrol(s, [plane], 29, 12).ok).toBe(true);
    expect(patrolTurns(s, plane, 400)).toBeGreaterThanOrEqual(3);
    expect(plane.order.type).toBe("patrol");
    // Its far leg really ends over the rock, and it returns to where it began.
    const legs = new Set<string>();
    for (let i = 0; i < 400; i++) {
      step(s);
      if (plane.order.type === "patrol")
        legs.add(plane.order.returning ? "back" : "out");
    }
    expect([...legs].sort()).toEqual(["back", "out"]);
  });

  it("does not end a patrol that starts over a rock tile", () => {
    const s = emptyGame();
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(29, 12)));
    expect(patrol(s, [plane], 24, 12).ok).toBe(true);
    expect(patrolTurns(s, plane, 400)).toBeGreaterThanOrEqual(3);
    expect(plane.order.type).toBe("patrol");
  });

  it("patrols together with a Sentinel, each unit keeping its own rules", () => {
    const s = emptyGame();
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(12, 36)));
    const sentinel = idle(spawnEntity(s, "soldier", 0, tileCenter(12, 38)));
    expect(patrol(s, [plane, sentinel], 24, 36).ok).toBe(true);
    let planeTurns = 0;
    let sentinelTurns = 0;
    for (let i = 0; i < 700; i++) {
      const [pb, sb] = [plane.order, sentinel.order];
      step(s);
      if (
        pb.type === "patrol" &&
        plane.order.type === "patrol" &&
        pb.returning !== plane.order.returning
      )
        planeTurns++;
      if (
        sb.type === "patrol" &&
        sentinel.order.type === "patrol" &&
        sb.returning !== sentinel.order.returning
      )
        sentinelTurns++;
    }
    expect(planeTurns).toBeGreaterThanOrEqual(3);
    expect(sentinelTurns).toBeGreaterThanOrEqual(1);
    expect(plane.order.type).toBe("patrol");
    expect(sentinel.order.type).toBe("patrol");
  });

  it("still refuses an unreachable patrol endpoint for a ground unit alone", () => {
    const s = emptyGame();
    const sentinel = idle(spawnEntity(s, "soldier", 0, tileCenter(24, 14)));
    expect(patrol(s, [sentinel], 29, 12)).toEqual({
      ok: false,
      reason: "Choose a reachable patrol destination.",
    });
  });
});

describe("aircraft movement", () => {
  it("flies straight onto a rock tile, while a Sentinel stops on open ground", () => {
    const s = emptyGame();
    // (29, 12) is inside the large rock field in the middle of the map.
    const plane = spawnEntity(s, "aircraft", 0, tileCenter(24, 12));
    const sentinel = spawnEntity(s, "soldier", 0, tileCenter(24, 14));
    idle(plane);
    idle(sentinel);
    expect(walkable(s, 29, 12)).toBe(false);
    expect(move(s, plane, 29, 12).ok).toBe(true);
    expect(move(s, sentinel, 29, 12).ok).toBe(true);
    step(s);
    // The aircraft keeps the rock tile as its goal; the Sentinel's is moved.
    expect(plane.order).toEqual({
      type: "move",
      destination: tileCenter(29, 12),
    });
    expect(sentinel.order.type).toBe("move");
    if (sentinel.order.type === "move")
      expect(
        walkable(
          s,
          Math.floor(sentinel.order.destination.x / TILE),
          Math.floor(sentinel.order.destination.y / TILE),
        ),
      ).toBe(true);
    advance(s, 40);
    expect(plane.order.type).toBe("idle");
    expect(distance(plane, tileCenter(29, 12))).toBeLessThan(160);
  });

  it("holds a straight line over a building and keeps no path", () => {
    const s = emptyGame();
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(12, 11)));
    spawnEntity(s, "turret", 0, tileCenter(14, 11));
    expect(move(s, plane, 17, 11).ok).toBe(true);
    for (let i = 0; i < 30; i++) {
      step(s);
      expect(plane.y).toBe(tileCenter(12, 11).y);
      expect(plane.path).toEqual([]);
    }
  });

  it("neither blocks nor is blocked by ground units", () => {
    const s = emptyGame();
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(12, 12)));
    const sentinel = idle(spawnEntity(s, "soldier", 0, tileCenter(10, 12)));
    // The plane hovers exactly where the Sentinel is sent.
    expect(move(s, sentinel, 12, 12).ok).toBe(true);
    advance(s, 60);
    expect(distance(sentinel, tileCenter(12, 12))).toBeLessThan(160);
    // And an order through ground units is not delayed by them.
    const other = idle(spawnEntity(s, "soldier", 0, tileCenter(14, 12)));
    other.x = plane.x;
    other.y = plane.y;
    expect(move(s, plane, 16, 12).ok).toBe(true);
    advance(s, 30);
    expect(distance(plane, tileCenter(16, 12))).toBeLessThan(160);
  });

  it("never leaves the battlefield", () => {
    const s = emptyGame();
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(2, 2)));
    expect(
      submitCommand(s, {
        type: "move",
        playerId: 0,
        tick: s.tick,
        entityIds: [plane.id],
        destination: {
          x: s.map.width * TILE - 1,
          y: s.map.height * TILE - 1,
        },
      }).ok,
    ).toBe(true);
    for (let i = 0; i < 400; i++) {
      step(s);
      expect(plane.x).toBeGreaterThanOrEqual(0);
      expect(plane.y).toBeGreaterThanOrEqual(0);
      expect(plane.x).toBeLessThan(s.map.width * TILE);
      expect(plane.y).toBeLessThan(s.map.height * TILE);
    }
  });

  it("lifts off from the exit tile even when a unit stands on it", () => {
    const s = emptyGame();
    s.players[0].credits = 1000;
    const hq = headquarters(s, 0)!;
    const exit = tileCenter(
      Math.floor(hq.x / TILE) + 2,
      Math.floor(hq.y / TILE),
    );
    const blocker = idle(spawnEntity(s, "soldier", 0, exit));
    expect(
      submitCommand(s, {
        type: "produce",
        playerId: 0,
        tick: s.tick,
        headquartersId: hq.id,
        kind: "aircraft",
      }).ok,
    ).toBe(true);
    advance(s, AIRCRAFT.buildTicks + 2);
    const plane = s.entities.find((e) => e.kind === "aircraft")!;
    expect(plane).toBeDefined();
    expect(blocker.health).toBeGreaterThan(0);
    // It spawned at the exit tile and has since moved at most a few ticks.
    expect(distance(plane, exit)).toBeLessThan(AIRCRAFT.speed * 4);
  });

  it.each([0, 1] as const)(
    "does not count a hovering Aircraft as blocking the only ground exit, but a Sentinel does (owner %i)",
    (owner) => {
      // Every ground exit but one is filled; the last one holds either a
      // hovering Aircraft or a Sentinel at the identical position.
      const run = (occupant: "aircraft" | "soldier") => {
        const s = emptyGame();
        s.players[owner].credits = 1000;
        const hq = headquarters(s, owner)!;
        const tileX = Math.floor(hq.x / TILE);
        const tileY = Math.floor(hq.y / TILE);
        // Queue first: the blockers would otherwise fill the population cap.
        expect(
          submitCommand(s, {
            type: "produce",
            playerId: owner,
            tick: s.tick,
            headquartersId: hq.id,
            kind: "soldier",
          }).ok,
        ).toBe(true);
        step(s);
        const open = { dx: owner === 0 ? 2 : -2, dy: 0 };
        for (let dy = -4; dy <= 4; dy++)
          for (let dx = -4; dx <= 4; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 2) continue;
            const here = tileCenter(tileX + dx, tileY + dy);
            if (dx === open.dx && dy === open.dy) {
              idle(spawnEntity(s, occupant, owner, here));
            } else {
              idle(spawnEntity(s, "harvester", owner, here));
            }
          }
        advance(s, DEFINITIONS.soldier.buildTicks + 2);
        return { produced: s.players[owner].produced, queued: hq.queue.length };
      };
      // A flyer leaves the exit free, so the recruit spawns at once.
      expect(run("aircraft")).toEqual({ produced: 1, queued: 0 });
      // A ground unit holds it, so the recruit stays queued, paid for.
      expect(run("soldier")).toEqual({ produced: 0, queued: 1 });
    },
  );
});

describe("targeting rules", () => {
  it("declares which weapons can hit which layer", () => {
    const air = { kind: "aircraft" } as const;
    const ground = { kind: "soldier" } as const;
    // Infantry rifles cannot reach the Attack Helicopter (#328).
    for (const kind of ["soldier", "shielded-sentinel", "medic"] as const)
      expect(canTarget({ kind }, air), kind).toBe(false);
    expect(canTarget({ kind: "tank" }, air)).toBe(true);
    expect(canTarget({ kind: "turret" }, air)).toBe(true);
    expect(canTarget({ kind: "sniper-tower" }, air)).toBe(false);
    expect(canTarget({ kind: "sniper-tower" }, ground)).toBe(true);
    // Helicopters fight each other with the chin gun (#328 phase 2).
    expect(canTarget(air, air)).toBe(true);
    expect(canTarget(air, ground)).toBe(true);
    expect(canTarget(air, { kind: "turret" })).toBe(true);
    expect(canTarget(air, { kind: "headquarters" })).toBe(true);
    // The released Anti-Tank Drone is also a flyer: the ground-only weapons
    // (documented in architecture.md) cannot hit it, the others still can.
    const drone = { kind: "anti-tank-drone" } as const;
    for (const kind of [
      "artillery",
      "sniper-tower",
      "soldier",
      "shielded-sentinel",
      "medic",
    ] as const)
      expect(canTarget({ kind }, drone), kind).toBe(false);
    for (const kind of ["tank", "turret"] as const)
      expect(canTarget({ kind }, drone), kind).toBe(true);
  });

  it("lets a Tank and a Turret shoot an aircraft, but not a Sentinel or a Sniper Tower", () => {
    for (const [kind, shot] of [
      ["soldier", false],
      ["tank", true],
      ["turret", true],
      ["sniper-tower", false],
    ] as const) {
      const s = emptyGame();
      const plane = idle(spawnEntity(s, "aircraft", 1, tileCenter(12, 12)));
      // The aircraft has no ground target here, so only the defender fires.
      spawnEntity(s, kind, 0, tileCenter(10, 12));
      advance(s, 100);
      expect(plane.health < plane.maxHealth, kind).toBe(shot);
    }
  });

  it("lets an aircraft damage ground units, buildings and another aircraft", () => {
    const s = emptyGame();
    const sentinel = idle(spawnEntity(s, "soldier", 1, tileCenter(10, 12)));
    spawnEntity(s, "aircraft", 0, tileCenter(12, 12));
    advance(s, 40);
    expect(sentinel.health).toBeLessThan(sentinel.maxHealth);

    const t = emptyGame();
    const turret = spawnEntity(t, "turret", 1, tileCenter(10, 12));
    // The Turret shoots back, so keep the plane alive to see it work.
    const raider = spawnEntity(t, "aircraft", 0, tileCenter(12, 12));
    raider.maxHealth = raider.health = 100000;
    advance(t, 40);
    expect(turret.health).toBeLessThan(turret.maxHealth);

    const u = emptyGame();
    const a = spawnEntity(u, "aircraft", 0, tileCenter(12, 12));
    const b = spawnEntity(u, "aircraft", 1, tileCenter(13, 12));
    advance(u, 100);
    expect(a.health).toBeLessThan(a.maxHealth);
    expect(b.health).toBeLessThan(b.maxHealth);
  });

  it("refuses an attack order a unit's weapon cannot carry out", () => {
    const s = emptyGame();
    const a = idle(spawnEntity(s, "aircraft", 0, tileCenter(12, 12)));
    const b = idle(spawnEntity(s, "aircraft", 1, tileCenter(20, 12)));
    const artillery = idle(spawnEntity(s, "artillery", 0, tileCenter(10, 16)));
    const before = hashState(s);
    // The Artillery is ground-only: refused, and nothing changes.
    expect(attack(s, artillery, b).ok).toBe(false);
    expect(hashState(s)).toBe(before);
    const sentinel = idle(spawnEntity(s, "soldier", 0, tileCenter(10, 12)));
    expect(attack(s, sentinel, b).ok).toBe(false);
    const tank = idle(spawnEntity(s, "tank", 0, tileCenter(10, 14)));
    expect(attack(s, tank, b).ok).toBe(true);
    // A helicopter can attack another helicopter, but not its own side.
    expect(attack(s, a, b).ok).toBe(true);
    expect(attack(s, a, sentinel).ok).toBe(false);
  });
});

describe("ground-only effects", () => {
  it("does not trigger mines on an aircraft", () => {
    const s = emptyGame();
    s.mines.push({ owner: 0, tileX: 12, tileY: 12 });
    const plane = idle(spawnEntity(s, "aircraft", 1, tileCenter(12, 12)));
    advance(s, 5);
    expect(s.mines).toHaveLength(1);
    expect(plane.health).toBe(plane.maxHealth);
    // Control: a ground unit on the same tile does trigger it.
    const sentinel = idle(spawnEntity(s, "soldier", 1, tileCenter(12, 12)));
    step(s);
    expect(s.mines).toHaveLength(0);
    expect(sentinel.health).toBe(sentinel.maxHealth - MINE_DAMAGE);
  });

  it("is not hit by airstrikes that hit a ground unit on the same tile", () => {
    const s = emptyGame();
    s.players[0].credits = AIRSTRIKE_COST;
    const plane = idle(spawnEntity(s, "aircraft", 1, tileCenter(12, 12)));
    const harvester = idle(spawnEntity(s, "harvester", 1, tileCenter(12, 12)));
    expect(
      submitCommand(s, {
        type: "airstrike",
        playerId: 0,
        tick: s.tick,
        headquartersId: headquarters(s, 0)!.id,
        tileX: 12,
        tileY: 12,
      }).ok,
    ).toBe(true);
    advance(s, airstrikeDuration(s.map.width) + 5);
    expect(harvester.health).toBeLessThan(harvester.maxHealth);
    expect(plane.health).toBe(plane.maxHealth);
  });

  it("keeps the released rule: an airstrike still hits an Anti-Tank Drone", () => {
    // The exemption is the Aircraft's own flag, not the air layer, so the
    // other flyer behaves as it did before the Aircraft existed.
    expect(DEFINITIONS.aircraft.evadesAirstrikes).toBe(true);
    expect(DEFINITIONS["anti-tank-drone"].evadesAirstrikes).toBeUndefined();
    const s = emptyGame();
    s.players[0].credits = AIRSTRIKE_COST;
    const drone = idle(
      spawnEntity(s, "anti-tank-drone", 1, tileCenter(12, 12)),
    );
    const before = drone.health;
    expect(
      submitCommand(s, {
        type: "airstrike",
        playerId: 0,
        tick: s.tick,
        headquartersId: headquarters(s, 0)!.id,
        tileX: 12,
        tileY: 12,
      }).ok,
    ).toBe(true);
    advance(s, airstrikeDuration(s.map.width) + 5);
    expect(drone.health).toBeLessThan(before);
  });

  it("does not block a building site that a ground unit would block", () => {
    const s = emptyGame();
    s.players[0].credits = 1000;
    const hq = headquarters(s, 0)!;
    const tileX = Math.floor(hq.x / TILE) + 4;
    const tileY = Math.floor(hq.y / TILE) + 3;
    const check = () => placementCheck(s, 0, "turret", tileX, tileY);
    expect(check().ok).toBe(true);
    // A plane overhead does not make the site unavailable...
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(tileX, tileY)));
    expect(check().ok).toBe(true);
    // ...but a ground unit on the same tile does.
    s.entities = s.entities.filter((e) => e.id !== plane.id);
    idle(spawnEntity(s, "soldier", 0, tileCenter(tileX, tileY)));
    expect(check().ok).toBe(false);
  });
});

describe("raid and escort", () => {
  it("kills an undefended Harvester", () => {
    const s = emptyGame();
    const harvester = idle(spawnEntity(s, "harvester", 1, tileCenter(20, 12)));
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(14, 12)));
    expect(attack(s, plane, harvester).ok).toBe(true);
    advance(s, 500);
    expect(s.entities.some((e) => e.id === harvester.id)).toBe(false);
    expect(s.entities.some((e) => e.id === plane.id)).toBe(true);
  });

  it("is shot down by an escorted Harvester's guards before the Harvester dies", () => {
    const s = emptyGame();
    const harvester = idle(spawnEntity(s, "harvester", 1, tileCenter(20, 12)));
    // Two Tanks guard it: one alone would trade for the Harvester (see
    // attack-helicopter.test.ts).
    idle(spawnEntity(s, "tank", 1, tileCenter(20, 11)));
    idle(spawnEntity(s, "tank", 1, tileCenter(20, 13)));
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(14, 12)));
    expect(attack(s, plane, harvester).ok).toBe(true);
    advance(s, 500);
    expect(s.entities.some((e) => e.id === plane.id)).toBe(false);
    expect(s.entities.some((e) => e.id === harvester.id)).toBe(true);
  });
});

describe("ground units and a flyer", () => {
  const attackMove = (s: GameState, entity: Entity, x: number, y: number) =>
    submitCommand(s, {
      type: "attack-move",
      playerId: entity.owner,
      tick: s.tick,
      entityIds: [entity.id],
      destination: tileCenter(x, y),
    });

  it("does not leave its route to chase an aircraft out of weapon range", () => {
    const s = emptyGame();
    const tank = idle(spawnEntity(s, "tank", 0, tileCenter(10, 12)));
    // 5 tiles away: inside an attack-move's acquire range, outside the cannon's.
    const plane = idle(spawnEntity(s, "aircraft", 1, tileCenter(10, 7)));
    expect(attackMove(s, tank, 14, 12).ok).toBe(true);
    advance(s, 100);
    expect(tank.order.type).toBe("idle");
    expect(distance(tank, tileCenter(14, 12))).toBeLessThan(160);
    expect(plane.health).toBe(plane.maxHealth);
  });

  it("still chases an aircraft it was explicitly ordered to attack", () => {
    const s = emptyGame();
    const tank = idle(spawnEntity(s, "tank", 0, tileCenter(10, 12)));
    const plane = idle(spawnEntity(s, "aircraft", 1, tileCenter(10, 7)));
    const before = distance(tank, plane);
    expect(attack(s, tank, plane).ok).toBe(true);
    advance(s, 20);
    expect(distance(tank, plane)).toBeLessThan(before - 1000);
  });

  it("shoots an aircraft that comes into range while holding its position", () => {
    const s = emptyGame();
    const tank = idle(spawnEntity(s, "tank", 0, tileCenter(10, 12)));
    const start = { x: tank.x, y: tank.y };
    const plane = idle(spawnEntity(s, "aircraft", 1, tileCenter(12, 12)));
    advance(s, 20);
    expect(plane.health).toBeLessThan(plane.maxHealth);
    expect(distance(tank, start)).toBe(0);
  });
});

describe("a flyer next to a ground target", () => {
  /** Health the red headquarters loses in the first tick of an attack-move. */
  const firstTickDamage = (withAircraft: boolean) => {
    const s = emptyGame();
    const hq = headquarters(s, 1)!;
    // The headquarters is in rifle range because of its large radius.
    const sentinel = idle(
      spawnEntity(s, "soldier", 0, { x: hq.x - 4000, y: hq.y }),
    );
    // Closer by centre, but outside the rifle's range, and a flyer.
    if (withAircraft)
      idle(spawnEntity(s, "aircraft", 1, { x: hq.x - 650, y: hq.y }));
    expect(
      submitCommand(s, {
        type: "attack-move",
        playerId: 0,
        tick: s.tick,
        entityIds: [sentinel.id],
        destination: { x: sentinel.x - 6000, y: hq.y },
      }).ok,
    ).toBe(true);
    step(s);
    return hq.maxHealth - hq.health;
  };

  it("takes the same first shot at the reachable headquarters with or without an out-of-range aircraft nearer by centre", () => {
    const control = firstTickDamage(false);
    expect(control).toBe(DEFINITIONS.soldier.damage);
    expect(firstTickDamage(true)).toBe(control);
  });
});

describe("the opponent's response to an aircraft", () => {
  /** Every command the opponent issues for `s` at this tick, submitted. */
  const issued = (s: GameState) =>
    new SkirmishOpponent().commands(s, 1).map((c) => ({
      c,
      ok: submitCommand(s, c).ok,
    }));

  it("issues no command the rules reject while an enemy aircraft is near its headquarters", () => {
    const s = emptyGame();
    const hq = headquarters(s, 1)!;
    // Red owns an idle Aircraft (which cannot hit another aircraft) and two
    // idle Sentinels; a blue Aircraft is 5 tiles from the red headquarters.
    idle(spawnEntity(s, "aircraft", 1, { x: hq.x - 1000, y: hq.y }));
    for (const dy of [-1000, 1000])
      idle(spawnEntity(s, "soldier", 1, { x: hq.x - 2000, y: hq.y + dy }));
    idle(spawnEntity(s, "aircraft", 0, { x: hq.x - 5000, y: hq.y }));
    const commands = issued(s);
    expect(commands.length).toBeGreaterThan(0);
    for (const { c, ok } of commands) expect(ok, c.type).toBe(true);
  });

  it("still answers a ground raider that arrives with an enemy flyer, without a rejected command", () => {
    const s = emptyGame();
    const hq = headquarters(s, 1)!;
    // Two idle Aircraft and a busy Sentinel at home; blue has an Aircraft and
    // a Sentinel raider near the red headquarters.
    for (const dy of [-1000, 1000])
      idle(spawnEntity(s, "aircraft", 1, { x: hq.x - 1000, y: hq.y + dy }));
    const busy = spawnEntity(s, "soldier", 1, { x: hq.x - 3000, y: hq.y });
    busy.order = {
      type: "move",
      destination: { x: hq.x - 3000, y: hq.y + 4000 },
    };
    idle(spawnEntity(s, "aircraft", 0, { x: hq.x - 5000, y: hq.y }));
    idle(spawnEntity(s, "soldier", 0, { x: hq.x - 5000, y: hq.y + 1000 }));
    const commands = issued(s);
    expect(commands.length).toBeGreaterThan(0);
    for (const { c, ok } of commands) expect(ok, c.type).toBe(true);
  });
});

describe("queued aircraft", () => {
  it("settle on distinct rally slots instead of stacking on one point", () => {
    const s = createGame();
    s.players[0].credits = 3 * AIRCRAFT.cost;
    for (let i = 0; i < 3; i++)
      expect(
        submitCommand(s, {
          type: "produce",
          playerId: 0,
          tick: s.tick,
          headquartersId: headquarters(s, 0)!.id,
          kind: "aircraft",
        }).ok,
      ).toBe(true);
    advance(s, 3 * AIRCRAFT.buildTicks + 300);
    const planes = s.entities.filter(
      (e) => e.kind === "aircraft" && e.owner === 0,
    );
    expect(planes).toHaveLength(3);
    for (const a of planes)
      for (const b of planes)
        if (a.id < b.id) expect(distance(a, b)).toBeGreaterThan(500);
  });
});

describe("a group of aircraft given one destination", () => {
  const groupMove = (s: GameState, planes: Entity[], x: number, y: number) =>
    submitCommand(s, {
      type: "move",
      playerId: 0,
      tick: s.tick,
      entityIds: planes.map((p) => p.id),
      destination: { x, y },
    });
  const spawnThree = (s: GameState) =>
    [0, 1, 2].map((i) =>
      idle(spawnEntity(s, "aircraft", 0, tileCenter(8, 10 + i))),
    );
  const allApart = (planes: Entity[]) => {
    for (const a of planes)
      for (const b of planes)
        if (a.id < b.id) expect(distance(a, b)).toBeGreaterThan(500);
  };

  it("spreads out on open ground and over a rock", () => {
    for (const [x, y] of [
      [tileCenter(13, 12).x, tileCenter(13, 12).y],
      [tileCenter(29, 12).x, tileCenter(29, 12).y],
    ] as const) {
      const s = emptyGame();
      // The second target is a rock tile.
      if (x === tileCenter(29, 12).x) expect(walkable(s, 29, 12)).toBe(false);
      const planes = spawnThree(s);
      expect(groupMove(s, planes, x, y).ok).toBe(true);
      // The rock is 21 tiles away; give the flight time to settle.
      advance(s, 200);
      for (const plane of planes) expect(plane.order.type).toBe("idle");
      allApart(planes);
    }
  });

  it("keeps its spread when the click lands on a building, where ground units take separate edge tiles", () => {
    const s = emptyGame();
    const turret = spawnEntity(s, "turret", 0, tileCenter(13, 12));
    const planes = spawnThree(s);
    expect(groupMove(s, planes, turret.x, turret.y).ok).toBe(true);
    advance(s, 120);
    allApart(planes);
    // They hover around the building rather than being sent to its edge.
    for (const plane of planes)
      expect(distance(plane, turret)).toBeLessThan(2000);
  });

  it("is not redirected when a structure is built on its destination, unlike a Sentinel", () => {
    const s = emptyGame();
    s.players[0].credits = 1000;
    const hq = headquarters(s, 0)!;
    const tileX = Math.floor(hq.x / TILE) + 4,
      tileY = Math.floor(hq.y / TILE) + 3;
    const site = tileCenter(tileX, tileY);
    const plane = idle(
      spawnEntity(s, "aircraft", 0, tileCenter(tileX + 4, tileY)),
    );
    const sentinel = idle(
      spawnEntity(s, "soldier", 0, tileCenter(tileX + 4, tileY + 1)),
    );
    for (const unit of [plane, sentinel])
      expect(
        submitCommand(s, {
          type: "move",
          playerId: 0,
          tick: s.tick,
          entityIds: [unit.id],
          destination: site,
        }).ok,
      ).toBe(true);
    step(s);
    const before = (unit: Entity) =>
      unit.order.type === "move" ? { ...unit.order.destination } : null;
    const planeGoal = before(plane),
      sentinelGoal = before(sentinel);
    expect(planeGoal).toEqual(site);
    expect(
      submitCommand(s, {
        type: "build",
        playerId: 0,
        tick: s.tick,
        buildingKind: "turret",
        tileX,
        tileY,
      }).ok,
    ).toBe(true);
    step(s);
    // The Sentinel's goal moved off the new footprint; the aircraft's did not.
    expect(before(plane)).toEqual(planeGoal);
    expect(before(sentinel)).not.toEqual(sentinelGoal);
  });

  it("queues a Shift-click waypoint behind its current order instead of replacing it", () => {
    const s = emptyGame();
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(12, 12)));
    const order = (x: number, y: number, queued: boolean) =>
      submitCommand(s, {
        type: "move",
        playerId: 0,
        tick: s.tick,
        entityIds: [plane.id],
        destination: tileCenter(x, y),
        queued,
      });
    expect(order(16, 12, false).ok).toBe(true);
    step(s);
    expect(order(16, 16, true).ok).toBe(true);
    step(s);
    // The first leg is still its order and the second waits behind it.
    expect(plane.order).toEqual({
      type: "move",
      destination: tileCenter(16, 12),
    });
    expect(plane.waypoints).toEqual([
      { type: "move", destination: tileCenter(16, 16) },
    ]);
    advance(s, 120);
    expect(distance(plane, tileCenter(16, 16))).toBeLessThan(160);
    expect(plane.order.type).toBe("idle");
    expect(plane.waypoints).toEqual([]);
  });
});

describe("the Artillery", () => {
  it("shoots a ground unit across the map but never an aircraft", () => {
    const s = emptyGame();
    // A red Aircraft and a red Harvester, about equally far from a blue
    // Artillery whose map-wide range covers both; the Aircraft is a little
    // nearer. The Artillery fires only at what a blue unit sees, so a blue
    // Sentinel stands 4 to 4.5 tiles away: inside its sight (5 tiles), outside
    // its own gun range (3 tiles), so it spots both without shooting either.
    const artillery = idle(spawnEntity(s, "artillery", 0, tileCenter(4, 12)));
    idle(spawnEntity(s, "soldier", 0, tileCenter(26, 14)));
    const plane = idle(spawnEntity(s, "aircraft", 1, tileCenter(30, 12)));
    plane.health = plane.maxHealth = 10000;
    const harvester = idle(spawnEntity(s, "harvester", 1, tileCenter(30, 14)));
    advance(s, 400);
    expect(harvester.health).toBeLessThan(harvester.maxHealth);
    expect(plane.health).toBe(plane.maxHealth);
    expect(canTarget(artillery, plane)).toBe(false);
    expect(canTarget(artillery, harvester)).toBe(true);
  });
});

describe("snapshots and replay", () => {
  it("continues identically from a snapshot taken mid-flight", () => {
    const s = createGame();
    s.players[0].credits = 1000;
    submitCommand(s, {
      type: "produce",
      playerId: 0,
      tick: 0,
      headquartersId: headquarters(s, 0)!.id,
      kind: "aircraft",
    });
    advance(s, AIRCRAFT.buildTicks + 20, [1]);
    const plane = s.entities.find((e) => e.kind === "aircraft")!;
    move(s, plane, 29, 12);
    advance(s, 10, [1]);
    const copy = restore(serialize(s));
    advance(s, 200, [1]);
    advance(copy, 200, [1]);
    expect(hashState(copy)).toBe(hashState(s));
  });
});

/**
 * Every command and every order type, classified for a flyer. These records
 * are typed over the shared unions, so a new command or order type from main
 * fails the typecheck here until someone decides what it means for an
 * Aircraft. That is how a rule written for ground units (a patrol that ended
 * for lack of a path) gets caught at the merge instead of in play.
 */
const COMMAND_FOR_FLYERS: Record<GameCommand["type"], string> = {
  "enter-tunnel": "n/a: surface Sentinels and Medics only",
  "build-tunnel": "n/a: shared structures",
  move: "every-order test",
  "attack-move": "every-order test",
  patrol: "every-order test",
  attack: "every-order test",
  escort: "every-order test",
  stop: "every-order test",
  produce: "production tests",
  cancel: "n/a: production queue",
  "set-rally": "rally tests",
  "clear-obstacle": "n/a: Bulldozer only",
  "place-mine": "n/a: Sentinel only",
  "disarm-mine": "n/a: Robot Dog only",
  "dig-trench": "n/a: Sentinel only",
  airstrike: "n/a: headquarters ability",
  "base-blast":
    "n/a: headquarters ability; it hits every unit in its zone, a flyer too",
  "launch-drone": "n/a: headquarters ability",
  harvest: "n/a: Harvester only",
  "return-cargo": "n/a: Harvester only",
  "board-cable-car": "n/a: Infantry only",
  sell: "n/a: structures and idle units, no layer rule",
  build: "n/a: structures",
  "cancel-build": "n/a: structures",
  repair: "n/a: structures",
  research: "n/a: headquarters",
};
const ORDER_FOR_FLYERS: Record<Order["type"], string> = {
  "enter-tunnel": "n/a: surface Sentinels and Medics only",
  clear: "n/a: Bulldozer only",
  idle: "every-order test",
  move: "every-order test",
  "attack-move": "every-order test",
  patrol: "every-order test",
  attack: "every-order test",
  escort: "every-order test",
  "disarm-mine": "n/a: Robot Dog only",
  harvest: "n/a: Harvester only",
  "return-cargo": "n/a: Harvester only",
  "board-cable-car": "n/a: Infantry only",
};

describe("every order, given to an Aircraft", () => {
  it("classifies every command and order type", () => {
    expect(Object.keys(COMMAND_FOR_FLYERS).length).toBeGreaterThan(0);
    expect(Object.keys(ORDER_FOR_FLYERS).length).toBeGreaterThan(0);
  });

  /** A goal over open ground, over a rock, and over a building. */
  const GOALS = [
    { name: "open ground", tile: [18, 12] as const, building: false },
    { name: "a rock", tile: [29, 12] as const, building: false },
    { name: "a building", tile: [18, 12] as const, building: true },
  ];
  const START = tileCenter(12, 12);

  function setup(kind: "aircraft" | "soldier", goal: (typeof GOALS)[number]) {
    const s = emptyGame();
    if (goal.building) spawnEntity(s, "turret", 0, tileCenter(18, 12));
    const unit = idle(spawnEntity(s, kind, 0, START));
    const [x, y] = goal.tile;
    return { s, unit, x, y };
  }

  const ORDERS = ["move", "attack-move", "patrol"] as const;

  for (const goal of GOALS)
    for (const type of ORDERS)
      it(`accepts ${type} to ${goal.name} and keeps carrying it out`, () => {
        const { s, unit, x, y } = setup("aircraft", goal);
        const result =
          type === "patrol"
            ? patrol(s, [unit], x, y)
            : submitCommand(s, {
                type,
                playerId: 0,
                tick: s.tick,
                entityIds: [unit.id],
                destination: tileCenter(x, y),
              });
        expect(result.ok).toBe(true);
        if (type === "patrol") {
          // Never settles into idle: several full legs.
          expect(patrolTurns(s, unit, 900)).toBeGreaterThanOrEqual(3);
          expect(unit.order.type).toBe("patrol");
        } else {
          // Reaches the goal (no path needed) and only then goes idle.
          advance(s, 300);
          expect(unit.order.type).toBe("idle");
          expect(distance(unit, tileCenter(x, y))).toBeLessThan(160);
        }
      });

  it("runs the same orders for a Sentinel over open ground (control)", () => {
    for (const type of ORDERS) {
      const { s, unit, x, y } = setup("soldier", GOALS[0]!);
      if (type === "patrol") {
        expect(patrol(s, [unit], x, y).ok).toBe(true);
        expect(patrolTurns(s, unit, 900)).toBeGreaterThanOrEqual(3);
        expect(unit.order.type).toBe("patrol");
      } else {
        expect(
          submitCommand(s, {
            type,
            playerId: 0,
            tick: s.tick,
            entityIds: [unit.id],
            destination: tileCenter(x, y),
          }).ok,
        ).toBe(true);
        advance(s, 300);
        expect(unit.order.type).toBe("idle");
        expect(distance(unit, tileCenter(x, y))).toBeLessThan(160);
      }
    }
  });

  it("escorts a friendly Harvester across the map and stays with it", () => {
    const s = emptyGame();
    const harvester = idle(spawnEntity(s, "harvester", 0, tileCenter(18, 12)));
    const plane = idle(spawnEntity(s, "aircraft", 0, START));
    expect(
      submitCommand(s, {
        type: "escort",
        playerId: 0,
        tick: s.tick,
        entityIds: [plane.id],
        targetId: harvester.id,
      }).ok,
    ).toBe(true);
    expect(move(s, harvester, 18, 20).ok).toBe(true);
    advance(s, 400);
    expect(plane.order).toEqual({ type: "escort", targetId: harvester.id });
    expect(distance(plane, harvester)).toBeLessThanOrEqual(3 * TILE);
  });

  it("chases a target into weapon range in a straight line over a building, keeping no path", () => {
    const s = emptyGame();
    spawnEntity(s, "turret", 0, tileCenter(14, 11));
    const target = idle(spawnEntity(s, "harvester", 1, tileCenter(28, 11)));
    const plane = idle(spawnEntity(s, "aircraft", 0, tileCenter(12, 11)));
    const lane = plane.y;
    expect(attack(s, plane, target).ok).toBe(true);
    for (let i = 0; i < 40; i++) {
      step(s);
      expect(plane.y).toBe(lane);
      expect(plane.path).toEqual([]);
    }
    // It stopped to fire from weapon range, not on top of the target.
    expect(plane.x).toBeGreaterThan(tileCenter(14, 11).x);
    advance(s, 400);
    expect(s.entities.some((e) => e.id === target.id)).toBe(false);
  });

  it("attacks an enemy it can hit, and stops when told to", () => {
    const s = emptyGame();
    const target = idle(spawnEntity(s, "harvester", 1, tileCenter(24, 12)));
    const plane = idle(spawnEntity(s, "aircraft", 0, START));
    expect(attack(s, plane, target).ok).toBe(true);
    advance(s, 5);
    expect(plane.order).toEqual({ type: "attack", targetId: target.id });
    expect(
      submitCommand(s, {
        type: "stop",
        playerId: 0,
        tick: s.tick,
        entityIds: [plane.id],
      }).ok,
    ).toBe(true);
    step(s);
    expect(plane.order.type).toBe("idle");
    advance(s, 100);
    expect(plane.order.type).toBe("idle");
  });
});

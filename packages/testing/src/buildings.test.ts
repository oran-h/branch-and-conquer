import { describe, expect, it } from "vitest";
import {
  AIRSTRIKE_DAMAGE,
  BUILD_COOLDOWN_TICKS,
  REPAIR_COOLDOWN_TICKS,
  REPAIR_TICKS,
  repairCost,
  DEFINITIONS,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  findPath,
  hashState,
  nearestWalkable,
  occupiesTile,
  repairStep,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

const TURRET = DEFINITIONS.turret;
// Blue headquarters stands on tile (8, 37); (13, 37) is open ground in range.
const SITE = { x: 13, y: 37 };

const build = (
  s: GameState,
  tileX = SITE.x,
  tileY = SITE.y,
  playerId: PlayerId = 0,
) =>
  submitCommand(s, {
    type: "build",
    playerId,
    tick: s.tick,
    buildingKind: "turret",
    tileX,
    tileY,
  });

const turrets = (s: GameState, owner?: PlayerId) =>
  s.entities.filter(
    (e) => e.kind === "turret" && (owner === undefined || e.owner === owner),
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

describe("building placement", () => {
  it("charges once, starts the cooldown and blocks the tile", () => {
    const s = createGame(),
      credits = s.players[0].credits;
    expect(walkable(s, SITE.x, SITE.y)).toBe(true);
    expect(build(s)).toEqual({ ok: true });
    // A second order in the same tick cannot double-spend.
    expect(build(s, 14, 37)).toEqual({
      ok: false,
      reason: "Construction is already ordered.",
    });
    step(s);
    const [turret] = turrets(s, 0);
    expect(turret).toMatchObject({ x: 13500, y: 37500 });
    // Construction counts down from the placement tick: active 240 ticks later.
    expect(turret!.construction).toBe(TURRET.buildTicks - 1);
    expect(s.players[0].credits).toBe(credits - TURRET.cost);
    expect(s.players[0].nextBuildTick).toBe(BUILD_COOLDOWN_TICKS);
    expect(walkable(s, SITE.x, SITE.y)).toBe(false);
  });

  it("rejects illegal sites with a reason and spends nothing", () => {
    const s = createGame();
    s.map.terrain[37 * s.map.width + 14] = 1;
    s.map.deposits.push({
      id: 99,
      ...tileCenter(13, 35),
      amount: 5000,
      capacity: 5000,
    });
    spawnEntity(s, "soldier", 0, tileCenter(13, 39));
    const cases: [number, number, string][] = [
      [17, 37, "Too far from your headquarters."],
      [14, 37, "Terrain blocks construction there."],
      [10, 37, "Keep the headquarters exits clear."],
      [13, 35, "Crystals are in the way."],
      [13, 39, "Units are in the way."],
      [-1, 37, "Choose a tile inside the battlefield."],
    ];
    for (const [x, y, reason] of cases)
      expect(build(s, x, y), `${x},${y}`).toEqual({ ok: false, reason });
    expect(
      submitCommand(s, {
        type: "build",
        playerId: 0,
        tick: 0,
        buildingKind: "headquarters" as "turret",
        tileX: 12,
        tileY: 37,
      }),
    ).toEqual({ ok: false, reason: "Unknown building type." });
    expect(build(s, 13.5, 37).ok).toBe(false);
    s.players[0].credits = TURRET.cost - 1;
    expect(build(s)).toEqual({ ok: false, reason: "Not enough credits." });
    // Red cannot build in range of the blue headquarters.
    expect(build(s, 13, 37, 1)).toEqual({
      ok: false,
      reason: "Too far from your headquarters.",
    });
    expect(s.commands).toEqual([]);
  });

  it("enforces the cooldown per player and reports the time left", () => {
    const s = createGame();
    s.players[0].credits = 10_000;
    build(s);
    step(s);
    expect(build(s, 13, 39)).toEqual({
      ok: false,
      reason: `Next building in ${BUILD_COOLDOWN_TICKS / 20} s.`,
    });
    expect(build(s, 58, 10, 1).ok).toBe(true);
    advance(s, BUILD_COOLDOWN_TICKS - 2);
    expect(build(s, 13, 39).ok).toBe(false);
    step(s);
    expect(build(s, 13, 39).ok).toBe(true);
  });

  it("rejects a placement that became illegal before it ran", () => {
    const s = createGame();
    expect(build(s)).toEqual({ ok: true });
    spawnEntity(s, "soldier", 0, tileCenter(SITE.x, SITE.y));
    step(s);
    expect(turrets(s)).toEqual([]);
    expect(s.players[0].credits).toBe(360);
    expect(s.players[0].nextBuildTick).toBe(0);
  });
});

describe("placement integrity", () => {
  it("never allows sealing every route between the bases", () => {
    const s = createGame();
    s.players[0].credits = 10_000;
    // A rock wall down column 14 with a single gap at (14, 37).
    for (let y = 0; y < s.map.height; y++)
      if (y !== 37) s.map.terrain[y * s.map.width + 14] = 1;
    const sealed = {
      ok: false,
      reason: "That would wall off part of the map.",
    };
    expect(build(s, 14, 37)).toEqual(sealed);
    expect(build(s, 13, 37)).toEqual(sealed);
    // Narrowing the approach without closing it is allowed.
    expect(build(s, 12, 37)).toEqual({ ok: true });
  });

  it("never traps a pocket of open ground, even with two placements", () => {
    for (const [owner, rocks, first, second, pocket, probe] of [
      [
        0,
        [
          [14, 38],
          [14, 39],
          [13, 40],
        ],
        [12, 39],
        [13, 38],
        [13, 39],
        [12, 37],
      ],
      [
        1,
        [
          [57, 9],
          [57, 8],
          [58, 7],
        ],
        [59, 8],
        [58, 9],
        [58, 8],
        [59, 10],
      ],
    ] as const) {
      const s = createGame();
      for (const [rx, ry] of rocks) s.map.terrain[ry * s.map.width + rx] = 1;
      s.players[owner].credits = 10_000;
      expect(walkable(s, pocket[0], pocket[1])).toBe(true);
      expect(build(s, first[0], first[1], owner)).toEqual({ ok: true });
      step(s);
      s.players[owner].nextBuildTick = 0;
      expect(build(s, second[0], second[1], owner)).toEqual({
        ok: false,
        reason: "That would wall off part of the map.",
      });
      // The pocket stays reachable from the open map.
      expect(
        findPath(
          s,
          tileCenter(probe[0], probe[1]),
          tileCenter(pocket[0], pocket[1]),
        ).at(-1),
      ).toEqual(tileCenter(pocket[0], pocket[1]));
    }
  });

  it("cannot overspend through same-tick orders of every kind", () => {
    const s = createGame();
    s.players[0].credits = TURRET.cost + 50;
    expect(build(s)).toEqual({ ok: true });
    const order = (command: Record<string, unknown>) =>
      submitCommand(s, { playerId: 0, tick: s.tick, ...command });
    expect(
      order({ type: "produce", headquartersId: 1, kind: "soldier" }),
    ).toEqual({ ok: false, reason: "Not enough credits." });
    expect(
      order({ type: "airstrike", headquartersId: 1, tileX: 20, tileY: 13 }),
    ).toEqual({ ok: false, reason: "Not enough credits." });
    expect(order({ type: "place-mine", sentinelId: 3 })).toEqual({
      ok: true,
    });
    expect(
      order({ type: "produce", headquartersId: 1, kind: "soldier" }),
    ).toEqual({ ok: false, reason: "Not enough credits." });
    step(s);
    expect(s.players[0].credits).toBe(0);
    expect(turrets(s, 0)).toHaveLength(1);
    expect(s.mines).toHaveLength(1);
  });

  it("lets the red player use the same build command near its own base", () => {
    const s = createGame();
    s.players[1].credits = TURRET.cost;
    // Red headquarters stands on (63, 10).
    expect(build(s, 63, 10, 1)).toEqual({
      ok: false,
      reason: "Keep the headquarters exits clear.",
    });
    expect(build(s, 58, 10, 1)).toEqual({ ok: true });
    step(s);
    const [red] = turrets(s, 1);
    expect(red).toMatchObject({ owner: 1, x: 58500, y: 10500 });
    expect(s.players[1].credits).toBe(0);
    expect(s.players[1].nextBuildTick).toBe(BUILD_COOLDOWN_TICKS);
    expect(s.players[0].nextBuildTick).toBe(0);
  });
});

describe("construction", () => {
  it("does not fire until built, then fires without moving", () => {
    const s = emptyGame();
    build(s);
    step(s);
    const turret = turrets(s, 0)[0]!;
    const enemy = spawnEntity(s, "soldier", 1, tileCenter(16, 37));
    enemy.health = 10_000;
    const position = { x: turret.x, y: turret.y };
    advance(s, TURRET.buildTicks - 2);
    expect(turret.construction).toBe(1);
    expect(enemy.health).toBe(10_000);
    advance(s, 2);
    expect(turret.construction).toBe(0);
    expect(enemy.health).toBe(10_000 - TURRET.damage);
    advance(s, TURRET.cooldown);
    expect(enemy.health).toBe(10_000 - 2 * TURRET.damage);
    expect({ x: turret.x, y: turret.y }).toEqual(position);
    expect(
      s.events.some((e) => e.type === "shot" && e.entityId === turret.id),
    ).toBe(true);
  });

  it("ignores enemies outside its range", () => {
    const s = emptyGame();
    build(s);
    step(s);
    const enemy = spawnEntity(s, "soldier", 1, tileCenter(19, 37));
    advance(s, TURRET.buildTicks + 40);
    expect(enemy.health).toBe(DEFINITIONS.soldier.health);
  });

  it("refunds the unbuilt part on cancel and keeps the cooldown", () => {
    const s = createGame();
    build(s);
    step(s);
    const turret = turrets(s, 0)[0]!;
    advance(s, TURRET.buildTicks / 4 - 1);
    const remaining = turret.construction;
    const before = s.players[0].credits;
    expect(
      submitCommand(s, {
        type: "cancel-build",
        playerId: 1,
        tick: s.tick,
        buildingId: turret.id,
      }).ok,
    ).toBe(false);
    expect(
      submitCommand(s, {
        type: "cancel-build",
        playerId: 0,
        tick: s.tick,
        buildingId: turret.id,
      }),
    ).toEqual({ ok: true });
    step(s);
    expect(turrets(s)).toEqual([]);
    expect(s.players[0].credits).toBe(
      before + Math.floor((TURRET.cost * remaining) / TURRET.buildTicks),
    );
    expect(walkable(s, SITE.x, SITE.y)).toBe(true);
    expect(s.players[0].nextBuildTick).toBeGreaterThan(s.tick);
  });

  it("cannot cancel a finished building or the headquarters", () => {
    const s = createGame();
    build(s);
    step(s);
    const turret = turrets(s, 0)[0]!;
    turret.construction = 0;
    for (const buildingId of [turret.id, 1])
      expect(
        submitCommand(s, {
          type: "cancel-build",
          playerId: 0,
          tick: s.tick,
          buildingId,
        }).ok,
      ).toBe(false);
  });
});

describe("buildings in the world", () => {
  it("makes units route around new buildings and frees the tile when destroyed", () => {
    const s = emptyGame();
    const from = tileCenter(12, 37),
      to = tileCenter(14, 37);
    expect(findPath(s, from, to)).toHaveLength(2);
    build(s);
    step(s);
    const detour = findPath(s, from, to);
    expect(detour.length).toBeGreaterThan(2);
    expect(
      detour.some(
        (p) =>
          Math.floor(p.x / TILE) === SITE.x &&
          Math.floor(p.y / TILE) === SITE.y,
      ),
    ).toBe(false);
    const turret = turrets(s, 0)[0]!;
    turret.health = 0;
    step(s);
    expect(walkable(s, SITE.x, SITE.y)).toBe(true);
    expect(findPath(s, from, to)).toHaveLength(2);
  });

  it("clears planned routes that cross a new building", () => {
    const s = emptyGame();
    const unit = spawnEntity(s, "soldier", 0, tileCenter(14, 33));
    submitCommand(s, {
      type: "move",
      playerId: 0,
      tick: 0,
      entityIds: [unit.id],
      destination: tileCenter(14, 39),
    });
    step(s);
    expect(unit.path.some((p) => Math.floor(p.y / TILE) === 37)).toBe(true);
    build(s, 14, 37);
    step(s);
    advance(s, 400);
    expect(Math.floor(unit.y / TILE)).toBe(39);
    expect(turrets(s, 0)).toHaveLength(1);
  });

  it("is not a unit: no orders, no population, does not trigger mines", () => {
    const s = createGame();
    s.players[0].credits = 10_000;
    s.players[1].credits = 10_000;
    build(s);
    step(s);
    const turret = turrets(s, 0)[0]!;
    expect(
      submitCommand(s, {
        type: "move",
        playerId: 0,
        tick: s.tick,
        entityIds: [turret.id],
        destination: tileCenter(12, 13),
      }),
    ).toEqual({ ok: false, reason: "Orders require your own units." });
    s.mines.push({ owner: 1, tileX: SITE.x, tileY: SITE.y });
    advance(s, 400);
    expect(turret.health).toBe(TURRET.health);
    // The enemy mine stays armed: buildings do not trigger it.
    expect(s.mines).toHaveLength(1);
    // Population counts mobile units only: 59 units plus a turret may still produce.
    const units = s.entities.filter(
      (e) => e.owner === 0 && e.kind !== "headquarters" && e.kind !== "turret",
    ).length;
    for (let i = 0; i < 60 - units - 1; i++)
      spawnEntity(
        s,
        "harvester",
        0,
        tileCenter(1 + (i % 6), 6 + Math.floor(i / 6)),
      );
    expect(
      submitCommand(s, {
        type: "produce",
        playerId: 0,
        tick: s.tick,
        headquartersId: 1,
        kind: "soldier",
      }).ok,
    ).toBe(true);
  });

  it("takes airstrike damage, even under construction; the headquarters does not", () => {
    const s = emptyGame();
    build(s);
    step(s);
    const turret = turrets(s, 0)[0]!;
    const hq = s.entities.find((e) => e.id === 1)!;
    expect(turret.construction).toBeGreaterThan(0);
    // Red flies over row 37: tiles covering (13, 37) and (8, 37).
    for (const tileX of [SITE.x, 8])
      s.airstrikes.push({
        owner: 1,
        headquartersId: 8,
        tileX,
        tileY: SITE.y,
        startTick: s.tick,
      });
    advance(s, 400);
    expect(turret.health).toBe(TURRET.health - AIRSTRIKE_DAMAGE);
    expect(hq.health).toBe(DEFINITIONS.headquarters.health);
  });

  it("hits multi-tile buildings on every tile of their footprint", () => {
    const s = createGame();
    const hq = s.entities.find((e) => e.id === 1)!;
    // The headquarters stands on (8, 37) with a 3×3 footprint.
    expect(occupiesTile(hq, 7, 36)).toBe(true);
    expect(occupiesTile(hq, 9, 38)).toBe(true);
    expect(occupiesTile(hq, 10, 37)).toBe(false);
    const sentinel = s.entities.find((e) => e.id === 3)!;
    expect(occupiesTile(sentinel, 11, 36)).toBe(true);
    expect(occupiesTile(sentinel, 11, 37)).toBe(false);
  });

  it("can be overwhelmed by 3–5 Sentinels but holds against 2", () => {
    const results = [2, 3, 4, 5].map((count) => {
      const s = emptyGame();
      for (const [rx, ry] of [
        [17, 35],
        [18, 35],
        [17, 36],
        [18, 36],
      ] as const)
        s.map.terrain[ry * s.map.width + rx] = 1;
      const turret = spawnEntity(s, "turret", 0, tileCenter(12, 37));
      const ids = Array.from(
        { length: count },
        (_, i) => spawnEntity(s, "soldier", 1, tileCenter(19, 35 + i)).id,
      );
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: 0,
        entityIds: ids,
        targetId: turret.id,
      });
      advance(s, 1500);
      return {
        destroyed: !s.entities.includes(turret),
        lost: count - s.entities.filter((e) => ids.includes(e.id)).length,
      };
    });
    expect(results.map((r) => r.destroyed)).toEqual([false, true, true, true]);
    // A small group pays for it; a larger one overwhelms it more cheaply.
    // With diagonal approaches (#221), 3 Sentinels lose 1 and 5 lose none.
    expect(results[1]!.lost).toBeGreaterThanOrEqual(1);
    expect(results[3]!.lost).toBeLessThan(results[1]!.lost);
  });

  it("is a target: enemies can destroy it", () => {
    const s = emptyGame();
    build(s);
    step(s);
    const turret = turrets(s, 0)[0]!;
    const attackers = [12, 13, 14].map((y) =>
      spawnEntity(s, "soldier", 1, tileCenter(13, y)),
    );
    for (const a of attackers) a.health = 100_000;
    submitCommand(s, {
      type: "attack",
      playerId: 1,
      tick: s.tick,
      entityIds: attackers.map((a) => a.id),
      targetId: turret.id,
    });
    advance(s, 1200);
    expect(s.entities.includes(turret)).toBe(false);
    expect(s.players[0].lost).toBe(1);
  });
});

describe("repair", () => {
  /** A finished blue turret at SITE with the given health. */
  function damagedTurret(health: number) {
    const s = emptyGame();
    build(s);
    step(s);
    const turret = turrets(s, 0)[0]!;
    turret.construction = 0;
    turret.health = health;
    s.players[0].credits = 1_000;
    return { s, turret };
  }
  const repair = (s: GameState, buildingId: number, playerId: PlayerId = 0) =>
    submitCommand(s, { type: "repair", playerId, tick: s.tick, buildingId });

  it("costs in proportion to the damage taken", () => {
    expect(repairCost("turret", TURRET.health)).toBe(TURRET.cost / 2);
    expect(repairCost("turret", TURRET.health / 2)).toBe(
      Math.ceil(TURRET.cost / 4),
    );
    expect(repairCost("turret", 0)).toBe(0);
    for (const missing of [TURRET.health / 2, TURRET.health / 4]) {
      const { s, turret } = damagedTurret(TURRET.health - missing);
      expect(repair(s, turret.id)).toEqual({ ok: true });
      step(s);
      expect(s.players[0].credits).toBe(1_000 - repairCost("turret", missing));
    }
  });

  it("restores exactly the missing health over exactly 10 seconds", () => {
    // Small, round and non-divisible amounts, including the review's cases.
    for (const missing of [1, 7, 100, 201, 300, 399]) {
      const { s, turret } = damagedTurret(TURRET.health - missing);
      expect(repair(s, turret.id)).toEqual({ ok: true });
      const healthAt: number[] = [];
      for (let i = 0; i < REPAIR_TICKS; i++) {
        step(s);
        healthAt.push(turret.health);
      }
      // Never complete early, never overshoot, finish on the last tick.
      expect(healthAt[REPAIR_TICKS - 2], `missing ${missing}`).toBeLessThan(
        TURRET.health,
      );
      expect(healthAt[REPAIR_TICKS - 1], `missing ${missing}`).toBe(
        TURRET.health,
      );
      expect(Math.max(...healthAt)).toBe(TURRET.health);
      expect(turret.repair).toBeNull();
      // Health rises steadily: about half restored at the halfway point.
      expect(healthAt[REPAIR_TICKS / 2 - 1]! - (TURRET.health - missing)).toBe(
        Math.floor(missing / 2),
      );
    }
  });

  it("splits the paid amount into whole steps that sum to it exactly", () => {
    for (const amount of [1, 3, 199, 200, 201, 399, 400]) {
      let total = 0;
      for (let tick = 1; tick <= REPAIR_TICKS; tick++) {
        const stepHeal = repairStep(amount, tick);
        expect(stepHeal).toBeGreaterThanOrEqual(0);
        total += stepHeal;
      }
      expect(total, `amount ${amount}`).toBe(amount);
    }
  });

  it("under fire restores only what was paid for", () => {
    // Fixture: one point of damage every tick, isolating the repair budget.
    const { s, turret } = damagedTurret(TURRET.health - 1);
    expect(repair(s, turret.id)).toEqual({ ok: true });
    const paid = repairCost("turret", 1);
    let damage = 0;
    for (let i = 0; i < REPAIR_TICKS; i++) {
      step(s);
      turret.health -= 1;
      damage++;
    }
    expect(paid).toBe(1);
    // Started 1 below full, took 200 damage, was restored by exactly 1.
    expect(turret.health).toBe(TURRET.health - 1 - damage + 1);
  });

  it("never heals above full health when damage stops mid-repair", () => {
    const { s, turret } = damagedTurret(TURRET.health - 100);
    repair(s, turret.id);
    for (let i = 0; i < REPAIR_TICKS; i++) {
      step(s);
      expect(turret.health).toBeLessThanOrEqual(TURRET.health);
    }
    expect(turret.health).toBe(TURRET.health);
  });

  it("continues identically from a snapshot taken during a repair", () => {
    const { s, turret } = damagedTurret(TURRET.health - 201);
    repair(s, turret.id);
    advance(s, 73);
    expect(turret.repair).not.toBeNull();
    const copy = restore(serialize(s));
    advance(s, REPAIR_TICKS);
    advance(copy, REPAIR_TICKS);
    expect(hashState(copy)).toBe(hashState(s));
    expect(copy.entities.find((e) => e.id === turret.id)!.health).toBe(
      TURRET.health,
    );
  });

  it("enforces a per-building cooldown after a repair starts", () => {
    const { s, turret } = damagedTurret(300);
    repair(s, turret.id);
    step(s);
    expect(repair(s, turret.id)).toEqual({
      ok: false,
      reason: "Already being repaired.",
    });
    advance(s, REPAIR_TICKS + 5);
    turret.health = 300;
    expect(repair(s, turret.id).ok).toBe(false);
    expect(repair(s, turret.id)).toMatchObject({
      reason: expect.stringMatching(/^Repair available in \d+ s\.$/),
    });
    advance(s, REPAIR_COOLDOWN_TICKS);
    expect(repair(s, turret.id)).toEqual({ ok: true });
  });

  it("rejects invalid repairs with a reason and spends nothing", () => {
    const { s, turret } = damagedTurret(TURRET.health);
    expect(repair(s, turret.id)).toEqual({
      ok: false,
      reason: "Already at full health.",
    });
    turret.health = 100;
    expect(repair(s, turret.id, 1)).toEqual({
      ok: false,
      reason: "Select one of your buildings.",
    });
    s.entities.find((e) => e.id === 1)!.health = 1000;
    expect(repair(s, 1)).toEqual({
      ok: false,
      reason: "Select one of your buildings.",
    });
    turret.construction = 5;
    expect(repair(s, turret.id)).toEqual({
      ok: false,
      reason: "Finish construction first.",
    });
    turret.construction = 0;
    s.players[0].credits = repairCost("turret", TURRET.health - 100) - 1;
    expect(repair(s, turret.id)).toEqual({
      ok: false,
      reason: "Not enough credits.",
    });
    expect(s.commands).toEqual([]);
  });

  it("reserves repair credits against other queued spending", () => {
    const { s, turret } = damagedTurret(0 + 1);
    const price = repairCost("turret", TURRET.health - 1);
    s.players[0].credits = price + DEFINITIONS.soldier.cost - 1;
    expect(repair(s, turret.id)).toEqual({ ok: true });
    expect(repair(s, turret.id).ok).toBe(false);
    expect(
      submitCommand(s, {
        type: "produce",
        playerId: 0,
        tick: s.tick,
        headquartersId: 1,
        kind: "soldier",
      }),
    ).toEqual({ ok: false, reason: "Not enough credits." });
  });

  it("keeps fighting and taking damage while it repairs", () => {
    const { s, turret } = damagedTurret(300);
    const enemy = spawnEntity(s, "soldier", 1, tileCenter(16, 37));
    enemy.health = 100_000;
    repair(s, turret.id);
    advance(s, 40);
    expect(enemy.health).toBeLessThan(100_000);
    expect(turret.repair).not.toBeNull();
  });
});

describe("building state", () => {
  it("continues identically from a snapshot mid-construction", () => {
    const s = createGame();
    build(s);
    advance(s, 120, [1]);
    const copy = restore(serialize(s));
    advance(s, 500, [1]);
    advance(copy, 500, [1]);
    expect(hashState(copy)).toBe(hashState(s));
    expect(turrets(copy, 0)).toHaveLength(1);
  });

  it("restores snapshots made before buildings existed", () => {
    const s = createGame();
    const old = JSON.parse(serialize(s));
    for (const e of old.entities) {
      delete e.construction;
      delete e.repair;
      delete e.nextRepairTick;
    }
    for (const p of old.players) delete p.nextBuildTick;
    const restored = restore(JSON.stringify(old));
    expect(restored.entities.every((e) => e.construction === 0)).toBe(true);
    expect(restored.entities.every((e) => e.repair === null)).toBe(true);
    expect(restored.players.map((p) => p.nextBuildTick)).toEqual([0, 0]);
    expect(build(restored).ok).toBe(true);
  });
});

describe("expanded 72x48 terrain rules (water, bridges, forests)", () => {
  it("keeps water and forest impassable/unbuildable, allows crossing bridges, and connects both bases and Mid Island", () => {
    const s = createGame();
    expect(s.map.width).toBe(72);
    expect(s.map.height).toBe(48);
    const waterIdx = s.map.terrain.indexOf(2);
    const bridgeIdx = s.map.terrain.indexOf(3);
    const forestIdx = s.map.terrain.indexOf(4);
    expect(waterIdx).toBeGreaterThan(-1);
    expect(bridgeIdx).toBeGreaterThan(-1);
    expect(forestIdx).toBeGreaterThan(-1);

    const water = {
      x: waterIdx % s.map.width,
      y: Math.floor(waterIdx / s.map.width),
    };
    const bridge = {
      x: bridgeIdx % s.map.width,
      y: Math.floor(bridgeIdx / s.map.width),
    };
    const forest = {
      x: forestIdx % s.map.width,
      y: Math.floor(forestIdx / s.map.width),
    };

    expect(walkable(s, water.x, water.y)).toBe(false);
    expect(walkable(s, forest.x, forest.y)).toBe(false);
    expect(walkable(s, bridge.x, bridge.y)).toBe(true);

    // Out-of-range tiles fail on range before terrain; verify a natural in-range
    // forest tile (2, 32) plus every non-open terrain code (1..4) at SITE fail
    // specifically on the terrain check.
    expect(build(s, 2, 32)).toEqual({
      ok: false,
      reason: "Terrain blocks construction there.",
    });
    for (const terrainKind of [1, 2, 3, 4] as const) {
      const probe = createGame();
      probe.players[0].credits = 2000;
      probe.map.terrain[SITE.y * probe.map.width + SITE.x] = terrainKind;
      expect(build(probe, SITE.x, SITE.y)).toEqual({
        ok: false,
        reason: "Terrain blocks construction there.",
      });
    }

    const midIsland = findPath(s, tileCenter(12, 36), tileCenter(35, 24));
    expect(midIsland.length).toBeGreaterThan(15);
    expect(midIsland.at(-1)).toEqual(tileCenter(35, 24));

    const route = findPath(s, tileCenter(12, 36), tileCenter(59, 11));
    expect(route.length).toBeGreaterThan(25);
    expect(route.at(-1)).toEqual(tileCenter(59, 11));

    // All 8 crystal deposits are reachable from Blue's rally point
    for (const dep of s.map.deposits) {
      const path = findPath(s, tileCenter(12, 36), dep);
      expect(path.length).toBeGreaterThan(0);
    }
  });

  it("maintains 180-degree rotational fairness across terrain, deposits, and starting forces", () => {
    const s = createGame();
    const { width, height, terrain, deposits } = s.map;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        expect(terrain[y * width + x]).toBe(
          terrain[(height - 1 - y) * width + (width - 1 - x)],
        );
      }
    }
    for (const dep of deposits) {
      const mirrorX = width * TILE - dep.x;
      const mirrorY = height * TILE - dep.y;
      const match = deposits.find(
        (d) => d.x === mirrorX && d.y === mirrorY && d.amount === dep.amount,
      );
      expect(match).toBeDefined();
    }
    const blue = s.entities.filter((e) => e.owner === 0);
    const red = s.entities.filter((e) => e.owner === 1);
    expect(blue).toHaveLength(red.length);
    for (const b of blue) {
      const mirror = red.find(
        (r) =>
          r.kind === b.kind &&
          r.x === width * TILE - b.x &&
          r.y === height * TILE - b.y,
      );
      expect(mirror).toBeDefined();
    }
  });

  it("picks the closest open tile by Euclidean distance within each search ring in nearestWalkable", () => {
    const s = createGame();
    // Blue HQ covers (7..9, 36..38). Targeting (7, 36) directly must pick an
    // orthogonally adjacent tile (distance 1) over diagonal (6, 35) even
    // though scan order visits (6, 35) first on radius 1.
    const resolved = nearestWalkable(s, tileCenter(7, 36));
    expect(resolved).not.toBeNull();
    const rx = Math.floor(resolved!.x / TILE);
    const ry = Math.floor(resolved!.y / TILE);
    expect(Math.hypot(rx - 7, ry - 36)).toBe(1);
  });
});

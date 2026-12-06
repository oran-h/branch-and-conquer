import { describe, expect, it } from "vitest";
import {
  BASE_BLAST_CHARGE_TICKS,
  BASE_BLAST_DAMAGE,
  BASE_BLAST_RADIUS,
  DEFINITIONS,
} from "@bac/content";
import {
  canTraverseElevation,
  createGame,
  distance,
  headquarters,
  revealVision,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";
import {
  baseBlastRetreat,
  REACTION_TICKS,
  SkirmishOpponent,
} from "@bac/computer-ai";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import { advance } from "./index";

/**
 * Red besieges the blue headquarters: Sentinels and Tanks attacking it, a
 * Tank against its wall (the hardest escape), and one Sentinel ordered to
 * advance into the zone. Blue has no units, so only the blast hurts Red.
 */
function redSiege() {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  state.entities = state.entities.filter(
    (e) => e.kind === "headquarters" || e.owner === 1,
  );
  const red = (kind: Entity["kind"], dx: number, dy: number) => {
    const unit = spawnEntity(state, kind, 1, { x: hq.x + dx, y: hq.y + dy });
    unit.order = { type: "attack", targetId: hq.id };
    return unit;
  };
  const sentinels = [
    red("soldier", 2 * TILE, 0),
    red("soldier", 2 * TILE, TILE),
    // Near the edge, north, where the way out is open ground. Due south the
    // rear high-ground knoll starts right at the zone's edge, so a Sentinel
    // there cannot get out in time (see "climbs a cliff" below).
    red("soldier", 0, -(BASE_BLAST_RADIUS - 300)),
  ];
  const wallTank = red("tank", 0, 2 * TILE);
  const reinforcement = red("soldier", BASE_BLAST_RADIUS + 3 * TILE, 0);
  reinforcement.order = {
    type: "attack-move",
    destination: { x: hq.x, y: hq.y },
  };
  // The units were placed by hand: let them see the headquarters they attack.
  revealVision(state);
  return { state, hq, sentinels: [...sentinels, reinforcement], wallTank };
}

function startBlast(
  state: GameState,
  playerId: PlayerId,
  headquartersId: number,
) {
  expect(
    submitCommand(state, {
      type: "base-blast",
      playerId,
      tick: state.tick,
      headquartersId,
    }).ok,
  ).toBe(true);
}

describe("the opponent and the player's Base Blast", () => {
  it("notices the charge only after its reaction time", () => {
    const { state, hq, sentinels } = redSiege();
    startBlast(state, 0, hq.id);
    advance(state, REACTION_TICKS, [1]);
    // Not noticed yet: still attacking.
    expect(sentinels[0]!.order.type).toBe("attack");
    advance(state, 1, [1]);
    expect(sentinels[0]!.order.type).toBe("move");
  });

  it("gets units near the edge out in time, but those near the center and a slow Tank are hit", () => {
    const { state, hq, sentinels, wallTank } = redSiege();
    const [near, nearToo, edge, reinforcement] = sentinels;
    startBlast(state, 0, hq.id);
    advance(state, BASE_BLAST_CHARGE_TICKS, [1]);
    expect(state.events.some((e) => e.type === "base-blast")).toBe(true);
    // Two tiles from the center there is not enough time left to get out.
    for (const unit of [near!, nearToo!])
      expect(state.entities.includes(unit), `${unit.id}`).toBe(false);
    for (const unit of [edge!, reinforcement!]) {
      expect(state.entities.includes(unit), `${unit.id}`).toBe(true);
      expect(unit.health).toBe(DEFINITIONS.soldier.health);
    }
    expect(wallTank.health).toBe(DEFINITIONS.tank.health - BASE_BLAST_DAMAGE);
  });

  it("without the retreat, every Sentinel of the same siege dies (control)", () => {
    const { state, hq, sentinels } = redSiege();
    startBlast(state, 0, hq.id);
    advance(state, BASE_BLAST_CHARGE_TICKS);
    const inside = sentinels.filter(
      (unit) => distance(unit, hq) <= BASE_BLAST_RADIUS,
    );
    expect(inside.length).toBeGreaterThan(0);
    for (const unit of inside)
      expect(state.entities.includes(unit)).toBe(false);
  });

  it("orders nothing but retreats once it has noticed, until the blast has gone off", () => {
    const { state, hq } = redSiege();
    state.players[1].credits = 1000;
    const ai = new SkirmishOpponent();
    startBlast(state, 0, hq.id);
    const seen = new Set<string>();
    for (let tick = 0; tick < BASE_BLAST_CHARGE_TICKS + 60; tick++) {
      const commands = ai.commands(state, 1);
      const noticed = tick > REACTION_TICKS && tick < BASE_BLAST_CHARGE_TICKS;
      for (const command of commands) {
        if (noticed) expect(command.type, `tick ${tick}`).toBe("move");
        else seen.add(command.type);
        submitCommand(state, command);
      }
      step(state);
    }
    // Before noticing and after the blast it gives its usual orders again.
    expect(seen.has("produce")).toBe(true);
  });

  it("then sends its surviving fighters home until the next attack wave", () => {
    const { state, hq, sentinels } = redSiege();
    const home = headquarters(state, 1)!;
    startBlast(state, 0, hq.id);
    advance(state, BASE_BLAST_CHARGE_TICKS, [1]);
    // Before the first wave (1:30) every survivor comes back in front of its
    // base. Once there, the opponent may send one out again to take a vantage
    // point near its base, so each is checked when it arrives, not at the end.
    const survivors = sentinels.filter((unit) => state.entities.includes(unit));
    expect(survivors.length).toBeGreaterThan(0);
    const cameHome = new Set<number>();
    while (state.tick < 1800 - 1) {
      advance(state, 1, [1]);
      for (const sentinel of survivors)
        if (distance(sentinel, home) < 6 * TILE) cameHome.add(sentinel.id);
    }
    expect([...cameHome].sort((a, b) => a - b)).toEqual(
      survivors.map((sentinel) => sentinel.id).sort((a, b) => a - b),
    );
    // At the wave the opponent sends the same survivors back at the base:
    // pressure returns. (The decision is checked, since group orders can
    // leave some units of a large group without a formation slot.)
    advance(state, 1800 - state.tick, [1]);
    const wave = new SkirmishOpponent()
      .commands(state, 1)
      .find((command) => command.type === "attack-move");
    expect(wave?.type).toBe("attack-move");
    if (wave?.type !== "attack-move") return;
    expect(wave.entityIds).toEqual(
      expect.arrayContaining(survivors.map((sentinel) => sentinel.id)),
    );
    expect(distance(wave.destination, hq)).toBeLessThan(TILE);
  });
});

/**
 * Eight Red Sentinels crowd together four tiles east of the blue
 * headquarters, attacking it, with blue Turrets on the given tiles (offsets
 * from the headquarters). Blue fires its blast and the whole charge runs
 * through the normal tick path with the opponent deciding every tick; no
 * unit is moved by the test. Returns the crowd and how many survive.
 */
function crowdedExit(turrets: readonly (readonly [number, number])[]) {
  const state = createGame();
  const hq = headquarters(state, 0)!;
  state.entities = state.entities.filter(
    (e) => e.kind === "headquarters" || e.owner === 1,
  );
  const crowd = Array.from({ length: 8 }, (_, i) => {
    const unit = spawnEntity(state, "soldier", 1, {
      x: hq.x + 4 * TILE + (i % 2) * 200,
      y: hq.y + Math.floor(i / 2) * 200,
    });
    unit.order = { type: "attack", targetId: hq.id };
    return unit;
  });
  for (const [dx, dy] of turrets) {
    const turret = spawnEntity(state, "turret", 0, {
      x: hq.x + dx * TILE + TILE / 2,
      y: hq.y + dy * TILE + TILE / 2,
    });
    turret.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
  }
  revealVision(state);
  const start = crowd.map((unit) => ({ x: unit.x, y: unit.y }));
  startBlast(state, 0, hq.id);
  advance(state, BASE_BLAST_CHARGE_TICKS, [1]);
  expect(state.events.some((e) => e.type === "base-blast")).toBe(true);
  return {
    crowd,
    start,
    survivors: crowd.filter((unit) => state.entities.includes(unit)).length,
  };
}

describe("a large siege the player cannot hold", () => {
  it("breaks it: a good part of the attackers is destroyed, the Tanks are hurt, some get away", () => {
    // 15 Sentinels and 3 Tanks spread 3 to 5 tiles around the headquarters,
    // as staged in the game when the issue's playtest found that, with a
    // 1.25 s reaction, all 18 escaped untouched.
    const state = createGame();
    const hq = headquarters(state, 0)!;
    state.entities = state.entities.filter(
      (e) => e.kind === "headquarters" || e.owner === 1,
    );
    const siege = Array.from({ length: 18 }, (_, i) => {
      const angle = -1.2 + (i / 17) * 2.4,
        reach = [3.2, 4, 4.8][i % 3]! * TILE;
      const unit = spawnEntity(state, i % 6 === 0 ? "tank" : "soldier", 1, {
        x: Math.round(hq.x + Math.cos(angle) * reach),
        y: Math.round(hq.y + Math.sin(angle) * reach),
      });
      unit.order = { type: "attack", targetId: hq.id };
      return unit;
    });
    revealVision(state);
    // The headquarters' health is not what this measures.
    hq.health = hq.maxHealth = 1e9;
    startBlast(state, 0, hq.id);
    advance(state, BASE_BLAST_CHARGE_TICKS, [1]);
    const destroyed = siege.filter((unit) => !state.entities.includes(unit)),
      tanks = siege.filter((unit) => unit.kind === "tank");
    // Measured at 6.5 tiles: 8 Sentinels destroyed and 7 away. With 6 tiles
    // only 3 are destroyed (too few, found by playing it); with 7 tiles or
    // more all 15 are, which is an army wipe and not a broken siege.
    expect(destroyed.length).toBeGreaterThanOrEqual(4);
    expect(destroyed.length).toBeLessThan(15);
    for (const tank of tanks)
      expect(tank.health, `${tank.id}`).toBe(
        DEFINITIONS.tank.health - BASE_BLAST_DAMAGE,
      );
  });
});

describe("a crowded or blocked way out of the zone", () => {
  it("costs a crowd behind a wall of buildings more units than an open exit, but everyone tries", () => {
    const open = crowdedExit([]);
    const walled = crowdedExit(
      [-2, -1, 0, 1, 2, 3].map((dy) => [5, dy] as const),
    );
    // Measured: 4 of 8 get out in the open, none around the wall.
    expect(open.survivors).toBeGreaterThan(0);
    expect(open.survivors).toBeLessThan(8);
    expect(walled.survivors).toBeLessThan(open.survivors);
    // No one stood still: each walked at least a tile from where it stood.
    walled.crowd.forEach((unit, i) =>
      expect(distance(unit, walled.start[i]!), `${unit.id}`).toBeGreaterThan(
        TILE,
      ),
    );
  });

  it("turns the escape aside when the straight way out and the nearest open ground are blocked", () => {
    const state = createGame();
    const hq = headquarters(state, 0)!;
    state.entities = state.entities.filter(
      (e) => e.kind === "headquarters" || e.owner === 1,
    );
    const unit = spawnEntity(state, "soldier", 1, {
      x: hq.x + 3 * TILE,
      y: hq.y,
    });
    const tile = (p: { x: number; y: number }) =>
      [Math.floor(p.x / TILE), Math.floor(p.y / TILE)] as const;
    // The straight escape point, due east: the safe distance (radius plus a
    // two-tile margin) plus one tile.
    const safe = BASE_BLAST_RADIUS + 2 * TILE;
    const [sx, sy] = tile({ x: hq.x + safe + TILE, y: hq.y });
    // Water around it, open only on the side toward the headquarters: the
    // nearest walkable tile is then two tiles back inside the safe distance,
    // so without turning the order would stop where the blast still reaches
    // the unit's margin. A 15° turn still ends on water; 30° clears it.
    for (let y = sy - 4; y <= sy + 4; y++)
      for (let x = sx - 1; x <= sx + 3; x++)
        state.map.terrain[y * state.map.width + x] = 1;
    expect(walkable(state, sx, sy)).toBe(false);
    expect(walkable(state, sx - 2, sy)).toBe(true);
    expect(
      distance({ x: (sx - 2) * TILE + TILE / 2, y: hq.y }, hq),
    ).toBeLessThan(safe);
    startBlast(state, 0, hq.id);
    advance(state, REACTION_TICKS);
    const [order] = baseBlastRetreat(state, 1)!;
    expect(order?.type).toBe("move");
    if (order?.type !== "move") return;
    expect(order.entityIds).toEqual([unit.id]);
    expect(walkable(state, ...tile(order.destination))).toBe(true);
    expect(distance(order.destination, hq)).toBeGreaterThanOrEqual(safe);
  });

  it("turns the escape aside when the straight way out climbs a cliff", () => {
    const state = createGame();
    const hq = headquarters(state, 0)!;
    state.entities = state.entities.filter(
      (e) => e.kind === "headquarters" || e.owner === 1,
    );
    // Due south of the blue headquarters, inside the zone.
    const unit = spawnEntity(state, "soldier", 1, {
      x: hq.x,
      y: hq.y + BASE_BLAST_RADIUS - 300,
    });
    const tile = (p: { x: number; y: number }) =>
      [Math.floor(p.x / TILE), Math.floor(p.y / TILE)] as const;
    const safe = BASE_BLAST_RADIUS + 2 * TILE;
    // The straight escape point is open ground, but the rear high-ground
    // knoll stands between it and the unit, with its ramp off to the side:
    // the walk there goes around the knoll and is too long to get out.
    const straight = { x: hq.x, y: hq.y + safe + TILE };
    expect(walkable(state, ...tile(straight))).toBe(true);
    expect(climbsACliff(state, unit, straight)).toBe(true);
    startBlast(state, 0, hq.id);
    advance(state, REACTION_TICKS);
    const [order] = baseBlastRetreat(state, 1)!;
    expect(order?.type).toBe("move");
    if (order?.type !== "move") return;
    expect(order.entityIds).toEqual([unit.id]);
    expect(walkable(state, ...tile(order.destination))).toBe(true);
    expect(distance(order.destination, hq)).toBeGreaterThanOrEqual(safe);
    expect(climbsACliff(state, unit, order.destination)).toBe(false);
  });
});

/**
 * Whether the straight line from `from` to `to` crosses a step of elevation
 * that ground units cannot walk (no ramp), sampled every quarter tile.
 */
function climbsACliff(
  state: GameState,
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean {
  const samples = Math.ceil((distance(from, to) / TILE) * 4);
  let last = [Math.floor(from.x / TILE), Math.floor(from.y / TILE)] as const;
  for (let i = 1; i <= samples; i++) {
    const x = Math.floor((from.x + ((to.x - from.x) * i) / samples) / TILE),
      y = Math.floor((from.y + ((to.y - from.y) * i) / samples) / TILE);
    if (!canTraverseElevation(state, last[0], last[1], x, y)) return true;
    last = [x, y];
  }
  return false;
}

/**
 * Blue besieges the red headquarters with `count` Sentinels inside its
 * zone; Red's headquarters has been hit to `share` of its health.
 */
function blueSiege(count: number, share: number) {
  const state = createGame();
  const hq = headquarters(state, 1)!;
  state.entities = state.entities.filter(
    (e) => e.kind === "headquarters" || e.owner === 1,
  );
  hq.health = Math.floor(hq.maxHealth * share);
  const blue = Array.from({ length: count }, (_, i) => {
    const unit = spawnEntity(state, "soldier", 0, {
      x: hq.x - 2 * TILE - i * 300,
      y: hq.y + i * 400,
    });
    unit.order = { type: "attack", targetId: hq.id };
    return unit;
  });
  return { state, hq, blue };
}

describe("a Hard opponent and the Base Blast", () => {
  it("gets units near the edge out of the player's blast, as at Normal", () => {
    const { state, hq, sentinels } = redSiege();
    state.difficulty = "hard";
    const [near, nearToo, edge, reinforcement] = sentinels;
    startBlast(state, 0, hq.id);
    advance(state, BASE_BLAST_CHARGE_TICKS, [1]);
    for (const unit of [near!, nearToo!])
      expect(state.entities.includes(unit), `${unit.id}`).toBe(false);
    for (const unit of [edge!, reinforcement!]) {
      expect(state.entities.includes(unit), `${unit.id}`).toBe(true);
      expect(unit.health).toBe(DEFINITIONS.soldier.health);
    }
  });

  it("fires its own blast when its base is hit and besieged", () => {
    const { state, hq, blue } = blueSiege(3, 0.8);
    state.difficulty = "hard";
    advance(state, 1, [1]);
    expect(state.baseBlasts).toEqual([
      { owner: 1, headquartersId: hq.id, startTick: 0 },
    ]);
    advance(state, BASE_BLAST_CHARGE_TICKS, [1]);
    for (const unit of blue) expect(state.entities.includes(unit)).toBe(false);
  });
});

describe("the opponent's own Base Blast", () => {
  it("fires when its base is hit and besieged, and hurts the besiegers", () => {
    const { state, hq, blue } = blueSiege(3, 0.8);
    advance(state, 1, [1]);
    expect(state.baseBlasts).toEqual([
      { owner: 1, headquartersId: hq.id, startTick: 0 },
    ]);
    advance(state, BASE_BLAST_CHARGE_TICKS, [1]);
    // Blue did not retreat: every Sentinel inside is destroyed.
    for (const unit of blue) expect(state.entities.includes(unit)).toBe(false);
  });

  it("moves its own units out of its own zone while it charges", () => {
    const { state, hq } = blueSiege(3, 0.8);
    const guard = spawnEntity(state, "tank", 1, {
      x: hq.x,
      y: hq.y + 3 * TILE,
    });
    advance(state, BASE_BLAST_CHARGE_TICKS + 1, [1]);
    expect(guard.health).toBe(DEFINITIONS.tank.health);
    expect(distance(guard, hq)).toBeGreaterThan(BASE_BLAST_RADIUS);
  });

  it("waits while its base is healthy or only a few units are inside", () => {
    for (const [count, share] of [
      [3, 1],
      [2, 0.5],
    ] as const) {
      const { state } = blueSiege(count, share);
      advance(state, 200, [1]);
      expect(state.baseBlasts).toEqual([]);
    }
  });
});

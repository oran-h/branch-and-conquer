import { describe, expect, it } from "vitest";
import {
  createTutorialGame,
  SCOUT_TILES,
  Tutorial,
  ORDINARY_CREDITS,
  TUTORIAL_CREDITS,
  TUTORIAL_FAST_FORWARD,
  TUTORIAL_KINDS,
  TUTORIAL_STEPS,
} from "@bac/computer-ai";
import {
  canObserve,
  createGame,
  hashState,
  headquarters,
  siteCheck,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { DEFINITIONS, QUEUE_LIMIT } from "@bac/content";
import type { GameState, PlayerCommand } from "@bac/shared";

/**
 * Runs the match the way the browser's match loop does: nothing advances
 * while the tutorial holds, the opponent's commands come from the tutorial,
 * and the tutorial checks its step after every tick. Returns the ticks run.
 */
function run(state: GameState, tutorial: Tutorial, limit = 4000): number {
  let ticks = 0;
  while (ticks < limit && !tutorial.holding(state)) {
    for (const command of tutorial.commands(state))
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    tutorial.update(state);
    ticks++;
    if (tutorial.step === null) break;
  }
  return ticks;
}

function order(state: GameState, command: PlayerCommand) {
  expect(
    submitCommand(state, { ...command, playerId: 0, tick: state.tick }),
  ).toEqual({ ok: true });
}

const own = (state: GameState, kind: string) =>
  state.entities.filter((e) => e.owner === 0 && e.kind === kind);

/**
 * Open ground 8 tiles from the player's headquarters toward the enemy's, so
 * the scouts meet the enemy that walks out, on any map.
 */
function scoutTarget(state: GameState) {
  const home = headquarters(state, 0)!,
    enemy = headquarters(state, 1)!;
  const length = Math.hypot(enemy.x - home.x, enemy.y - home.y);
  const reach = 8 * 1000;
  return {
    x: Math.round(home.x + ((enemy.x - home.x) * reach) / length),
    y: Math.round(home.y + ((enemy.y - home.y) * reach) / length),
  };
}

/** A legal Turret site near the player's headquarters. */
function turretSite(state: GameState) {
  const hq = tileOf(headquarters(state, 0)!);
  for (let dx = 2; dx < 8; dx++)
    for (const dy of [0, 2, -2, 3, -3]) {
      const x = hq.tileX + dx,
        y = hq.tileY + dy;
      if (siteCheck(state, 0, "turret", x, y).ok) return { tileX: x, tileY: y };
    }
  throw new Error("no site");
}

/** Gives each step's order in turn, recording what happened. */
function playThrough(state: GameState, tutorial: Tutorial) {
  const held: number[] = [];
  const hold = () => {
    const tick = state.tick;
    expect(tutorial.holding(state)).toBe(true);
    // Holding: running the loop again advances nothing.
    expect(run(state, tutorial)).toBe(0);
    expect(state.tick).toBe(tick);
    held.push(tick);
  };
  const hq = headquarters(state, 0)!;

  run(state, tutorial);
  expect(tutorial.step).toBe("gather");
  hold();
  order(state, {
    type: "harvest",
    entityIds: own(state, "harvester").map((e) => e.id),
    depositId: state.map.deposits[0]!.id,
  });
  run(state, tutorial);

  expect(tutorial.step).toBe("train");
  hold();
  order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
  run(state, tutorial);

  expect(tutorial.step).toBe("build");
  hold();
  order(state, { type: "build", buildingKind: "turret", ...turretSite(state) });
  run(state, tutorial);

  expect(tutorial.step).toBe("scout");
  hold();
  order(state, {
    type: "move",
    entityIds: own(state, "soldier").map((e) => e.id),
    destination: scoutTarget(state),
  });
  run(state, tutorial);

  expect(tutorial.step).toBe("attack");
  // The enemy Sentinel walks out first, then the field holds once it is seen
  // near the player's units, but outside their weapon reach.
  run(state, tutorial);
  hold();
  const walker = state.entities.find((e) => e.id === tutorial.walker)!;
  expect(canObserve(state, 0, walker)).toBe(true);
  const nearest = Math.min(
    ...own(state, "soldier").map((e) =>
      Math.hypot(e.x - walker.x, e.y - walker.y),
    ),
  );
  const range = DEFINITIONS[TUTORIAL_KINDS.unit].range;
  expect(nearest).toBeLessThanOrEqual(
    range + 1000 + DEFINITIONS[walker.kind].speed,
  );
  expect(nearest).toBeGreaterThan(range);
  order(state, {
    type: "attack",
    entityIds: own(state, "soldier").map((e) => e.id),
    targetId: tutorial.walker!,
  });
  run(state, tutorial);

  expect(tutorial.step).toBe("airstrike");
  hold();
  order(state, {
    type: "airstrike",
    headquartersId: hq.id,
    tileX: 20,
    tileY: 20,
  });
  run(state, tutorial);
  expect(tutorial.step).toBeNull();
  return held;
}

describe("tutorial: a guided first match in strict order (#182)", () => {
  it("teaches six steps, holding for each order and running to its result", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    expect(TUTORIAL_STEPS).toHaveLength(6);
    const held = playThrough(state, tutorial);
    expect(tutorial.completed).toBe(6);
    // It held once per step, each time later than the one before.
    expect(held).toHaveLength(6);
    expect([...held].sort((a, b) => a - b)).toEqual(held);
    expect(state.outcome).toBe("playing");
    // Then the tutorial is over: nothing holds, and it gives Red no orders,
    // so the match loop hands Red back to its ordinary strategy.
    expect(tutorial.holding(state)).toBe(false);
    expect(tutorial.commands(state)).toEqual([]);
  });

  it("does not move on for an order that belongs to another step", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    // Waiting to gather: a production order is accepted but runs nothing.
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    expect(tutorial.holding(state)).toBe(true);
    expect(run(state, tutorial)).toBe(0);
    expect(tutorial.step).toBe("gather");
  });

  it("finishes each step only from the game state", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    // Running, but no load is delivered until the Harvester reaches home.
    for (let i = 0; i < 20; i++) {
      expect(tutorial.holding(state)).toBe(false);
      step(state);
      tutorial.update(state);
    }
    expect(tutorial.step).toBe("gather");
    run(state, tutorial);
    expect(tutorial.step).toBe("train");
    expect(
      state.events.some((e) => e.type === "delivered" && e.owner === 0),
    ).toBe(true);
  });

  it("needs real discovery to finish scouting", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    const explored = () => state.explored[0].reduce((a, b) => a + b, 0);
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    run(state, tutorial);
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    run(state, tutorial);
    order(state, {
      type: "build",
      buildingKind: "turret",
      ...turretSite(state),
    });
    run(state, tutorial);
    expect(tutorial.step).toBe("scout");
    const before = explored();
    order(state, {
      type: "move",
      entityIds: own(state, "soldier").map((e) => e.id),
      destination: scoutTarget(state),
    });
    run(state, tutorial);
    expect(tutorial.step).toBe("attack");
    expect(explored()).toBeGreaterThanOrEqual(before + SCOUT_TILES);
  });

  it("keeps the opponent passive until its one Sentinel walks out", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const red = () =>
      state.entities
        .filter((e) => e.owner === 1 && e.kind === "soldier")
        .map((e) => `${e.id}:${e.x},${e.y}`);
    const start = red();
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    run(state, tutorial);
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    run(state, tutorial);
    // Two steps in, Red's Sentinels have not moved and Red queued nothing.
    expect(red()).toEqual(start);
    expect(headquarters(state, 1)!.queue).toEqual([]);
    expect(state.commands.some((c) => c.playerId === 1)).toBe(false);
  });

  it("counts the walker as defeated however it falls", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    run(state, tutorial);
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    run(state, tutorial);
    order(state, {
      type: "build",
      buildingKind: "turret",
      ...turretSite(state),
    });
    run(state, tutorial);
    order(state, {
      type: "move",
      entityIds: own(state, "soldier").map((e) => e.id),
      destination: scoutTarget(state),
    });
    run(state, tutorial);
    expect(tutorial.step).toBe("attack");
    state.entities.find((e) => e.id === tutorial.walker)!.health = 0;
    step(state);
    tutorial.update(state);
    expect(tutorial.step).toBe("airstrike");
  });

  it("starts from an ordinary skirmish with only the credits changed", () => {
    const tutorial = createTutorialGame(),
      skirmish = createGame();
    expect(tutorial.players[0].credits).toBe(TUTORIAL_CREDITS);
    expect(skirmish.players[0].credits).toBe(ORDINARY_CREDITS);
    tutorial.players[0].credits = skirmish.players[0].credits;
    expect(hashState(tutorial)).toBe(hashState(skirmish));
  });

  it("plays identically for the same orders", () => {
    const a = createTutorialGame(),
      b = createTutorialGame();
    playThrough(a, new Tutorial(a));
    playThrough(b, new Tutorial(b));
    expect(hashState(a)).toBe(hashState(b));
  });

  it("reads what it teaches from content, so new units and prices follow", () => {
    const armed = (k: keyof typeof DEFINITIONS) =>
      DEFINITIONS[k].behavior === "combat" && DEFINITIONS[k].weapon !== null;
    expect(DEFINITIONS[TUTORIAL_KINDS.harvester].behavior).toBe("harvest");
    expect(armed(TUTORIAL_KINDS.unit)).toBe(true);
  });

  it("sends whatever armed unit the opponent has, not a named kind", () => {
    const state = createTutorialGame();
    // Red's starting fighters are Tanks instead of Sentinels.
    for (const e of state.entities)
      if (e.owner === 1 && e.kind === "soldier")
        Object.assign(e, {
          kind: "tank",
          health: DEFINITIONS.tank.health,
          maxHealth: DEFINITIONS.tank.health,
        });
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    run(state, tutorial);
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    run(state, tutorial);
    order(state, {
      type: "build",
      buildingKind: "turret",
      ...turretSite(state),
    });
    run(state, tutorial);
    order(state, {
      type: "move",
      entityIds: own(state, "soldier").map((e) => e.id),
      destination: scoutTarget(state),
    });
    run(state, tutorial);
    expect(tutorial.step).toBe("attack");
    run(state, tutorial);
    expect(tutorial.holding(state)).toBe(true);
    const walker = state.entities.find((e) => e.id === tutorial.walker)!;
    expect(walker.kind).toBe("tank");
    expect(canObserve(state, 0, walker)).toBe(true);
  });

  it("lets time run while a step's order is impossible, instead of freezing", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    run(state, tutorial);
    expect(tutorial.step).toBe("train");
    // Every credit spent elsewhere: training is impossible until income.
    state.players[0].credits = 0;
    expect(tutorial.holding(state)).toBe(false);
    expect(tutorial.blocked(state)).toBe("Not enough credits.");
    run(state, tutorial);
    // Time ran until a delivery paid for it, then the card held again.
    expect(tutorial.step).toBe("train");
    expect(tutorial.holding(state)).toBe(true);
    expect(state.players[0].credits).toBeGreaterThanOrEqual(
      DEFINITIONS[TUTORIAL_KINDS.unit].cost,
    );
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    run(state, tutorial);
    expect(tutorial.step).toBe("build");

    // A building placed earlier starts the build cooldown: wait it out.
    state.players[0].nextBuildTick = state.tick + 100;
    expect(tutorial.holding(state)).toBe(false);
    const from = state.tick;
    run(state, tutorial);
    expect(tutorial.holding(state)).toBe(true);
    expect(state.tick).toBeGreaterThanOrEqual(from + 100);
  });

  it("lets time run when no unit can do the step, so a new one can arrive", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    run(state, tutorial);
    // No Harvester to send: time runs (a new one can be trained) instead.
    for (const e of own(state, "harvester")) e.health = 0;
    step(state);
    expect(tutorial.holding(state)).toBe(false);
    expect(tutorial.blocked(state)).toMatch(/Harvester/);
  });

  it("completes a step at once when its goal was reached earlier", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    // While the Harvester runs for step 1: train a fighter, build, and call
    // an airstrike, all ahead of their steps.
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    order(state, {
      type: "build",
      buildingKind: "turret",
      ...turretSite(state),
    });
    order(state, {
      type: "airstrike",
      headquartersId: hq.id,
      tileX: 20,
      tileY: 20,
    });
    // Run until the delivery, and long enough for everything to finish.
    for (let i = 0; i < 400; i++) {
      tutorial.holding(state);
      step(state);
      tutorial.update(state);
    }
    // Train and build were skipped as done; scouting is next and holds.
    expect(tutorial.step).toBe("scout");
    expect(tutorial.completed).toBe(3);
    expect(tutorial.holding(state)).toBe(true);
    order(state, {
      type: "move",
      entityIds: own(state, "soldier").map((e) => e.id),
      destination: scoutTarget(state),
    });
    run(state, tutorial);
    run(state, tutorial);
    order(state, {
      type: "attack",
      entityIds: own(state, "soldier").map((e) => e.id),
      targetId: tutorial.walker!,
    });
    run(state, tutorial);
    // The airstrike already landed, so the tutorial ends with the attack.
    expect(tutorial.step).toBeNull();
  });

  it("does not count ground seen without sending fighters out as scouting", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    run(state, tutorial);
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    run(state, tutorial);
    order(state, {
      type: "build",
      buildingKind: "turret",
      ...turretSite(state),
    });
    run(state, tutorial);
    // Much new ground comes into view (as a building's sight would) without
    // any fighter being sent out.
    let revealed = 0;
    state.explored[0].forEach((tile, i) => {
      if (!tile && revealed < 3 * SCOUT_TILES) {
        state.explored[0][i] = 1;
        revealed++;
      }
    });
    step(state);
    tutorial.update(state);
    expect(tutorial.step).toBe("scout");
    expect(tutorial.holding(state)).toBe(true);
  });

  it("fast-forwards only training and construction, and only once ordered", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    const speeds: Record<string, number> = {};
    const note = () => {
      if (tutorial.step)
        speeds[`${tutorial.step}:${tutorial.running}`] = tutorial.speed;
    };
    run(state, tutorial);
    note();
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    tutorial.holding(state);
    note();
    run(state, tutorial);
    note();
    order(state, { type: "produce", headquartersId: hq.id, kind: "soldier" });
    tutorial.holding(state);
    note();
    run(state, tutorial);
    note();
    order(state, {
      type: "build",
      buildingKind: "turret",
      ...turretSite(state),
    });
    tutorial.holding(state);
    note();
    run(state, tutorial);
    note();
    expect(speeds).toEqual({
      "gather:false": 1,
      "gather:true": 1,
      "train:false": 1,
      "train:true": TUTORIAL_FAST_FORWARD,
      "build:false": 1,
      "build:true": TUTORIAL_FAST_FORWARD,
      "scout:false": 1,
    });
    // The enemy's walk into view is fast-forwarded too, until it stops.
    order(state, {
      type: "move",
      entityIds: own(state, "soldier").map((e) => e.id),
      destination: scoutTarget(state),
    });
    for (let i = 0; i < 4000 && tutorial.step !== "attack"; i++) {
      tutorial.holding(state);
      step(state);
      tutorial.update(state);
    }
    expect(tutorial.speed).toBe(TUTORIAL_FAST_FORWARD);
    run(state, tutorial);
    expect(tutorial.holding(state)).toBe(true);
    expect(tutorial.speed).toBe(1);
  });

  it("has unlimited money while it runs, and ordinary money after", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    run(state, tutorial);
    // However much is spent, the next tick tops it back up.
    state.players[0].credits = 5;
    tutorial.holding(state);
    step(state);
    tutorial.update(state);
    expect(state.players[0].credits).toBe(TUTORIAL_CREDITS);
    playThrough(state, tutorial);
    // The grant ends with the tutorial.
    expect(state.players[0].credits).toBeLessThan(TUTORIAL_CREDITS);
    expect(state.players[0].credits).toBeGreaterThanOrEqual(ORDINARY_CREDITS);
  });

  it("is not stranded by a full production queue", () => {
    const state = createTutorialGame();
    const tutorial = new Tutorial(state);
    const hq = headquarters(state, 0)!;
    run(state, tutorial);
    order(state, {
      type: "harvest",
      entityIds: own(state, "harvester").map((e) => e.id),
      depositId: state.map.deposits[0]!.id,
    });
    run(state, tutorial);
    expect(tutorial.step).toBe("train");
    // The queue filled up earlier: no new order can be accepted.
    hq.queue = Array.from({ length: QUEUE_LIMIT }, (_, i) => ({
      kind: "harvester" as const,
      remaining: 1,
      total: 1,
      id: 100 + i,
      price: 220,
    }));
    // A full queue is training already under way: time runs, never holds.
    expect(tutorial.holding(state)).toBe(false);
    expect(tutorial.running).toBe(true);
    // The queued units come out, which completes the step.
    run(state, tutorial);
    expect(tutorial.step).toBe("build");
    expect(tutorial.holding(state)).toBe(true);
  });
});

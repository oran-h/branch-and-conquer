import { describe, expect, it } from "vitest";
import { DEFINITIONS } from "@bac/content";
import {
  createGame,
  findPath,
  hashState,
  headquarters,
  nearestWalkable,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import {
  DIFFICULTY_PROFILES,
  MAX_AI_BULLDOZERS,
  SkirmishOpponent,
  clearTarget,
  planBulldozer,
} from "@bac/computer-ai";
import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { exploreAll } from "./explore";

// Bulldozer for the Hard opponent (#601): Hard builds one Bulldozer and clears a
// rock blocking its approach to the enemy, but only when clearing really
// shortens the route. Hard-only, deterministic, never an illegal command.

const HARD = DIFFICULTY_PROFILES.hard;
const NORMAL = DIFFICULTY_PROFILES.normal;
const RED: PlayerId = 1;

/** verdant-divide as-is: its rocks flank the sides, so nothing on the corridor shortens the route. */
function openField(): GameState {
  const state = createGame(2026, "verdant-divide", "skirmish", "hard");
  exploreAll(state);
  state.players[0].credits = 5000;
  state.players[1].credits = 5000;
  return state;
}

/**
 * The open field with a one-tile rock wall across the middle column and a gap at
 * the top, so the straight route is blocked and must detour — and clearing the
 * on-line rock opens a much shorter lane. Returns the wall column.
 */
function walledField(): { state: GameState; column: number } {
  const state = openField();
  const { width, height } = state.map;
  const column = Math.floor(width / 2);
  for (let y = 2; y < height; y++) state.map.terrain[y * width + column] = 1;
  return { state, column };
}

/** Spawns `n` idle soldiers near red's HQ (away from the wall), out of combat. */
function homeSquad(state: GameState, n: number): Entity[] {
  const hq = headquarters(state, RED)!;
  const tileX = Math.round(hq.x / 1000);
  const tileY = Math.round(hq.y / 1000);
  const squad: Entity[] = [];
  for (let dx = -2; dx <= 2 && squad.length < n; dx++)
    for (let dy = -2; dy <= 2 && squad.length < n; dy++) {
      const tx = tileX + dx;
      const ty = tileY + dy;
      if (
        (dx === 0 && dy === 0) ||
        tx < 0 ||
        ty < 0 ||
        tx >= state.map.width ||
        ty >= state.map.height
      )
        continue;
      const here = { x: tx * 1000 + 500, y: ty * 1000 + 500 };
      if (state.entities.some((e) => e.x === here.x && e.y === here.y))
        continue;
      squad.push(spawnEntity(state, "soldier", RED, here));
    }
  return squad;
}

const enemyPoint = (state: GameState) => {
  const e = headquarters(state, 0)!;
  return { x: e.x, y: e.y };
};
const bulldozers = (s: GameState) =>
  s.entities.filter((e) => e.owner === RED && e.kind === "bulldozer");

describe("Hard Bulldozer planner (clearTarget)", () => {
  it("finds a corridor rock whose removal shortens the route, and none on an open corridor", () => {
    const open = openField();
    const hqOpen = headquarters(open, RED)!;
    expect(clearTarget(open, RED, hqOpen, enemyPoint(open))).toBeUndefined();

    const { state } = walledField();
    const hq = headquarters(state, RED)!;
    const target = clearTarget(state, RED, hq, enemyPoint(state));
    expect(target).toBeDefined();

    // Clearing the chosen rock really shortens the ground route (not a free skirt).
    const start = nearestWalkable(state, { x: hq.x, y: hq.y })!;
    const len = (p: { x: number; y: number }[]) => {
      let s = 0;
      for (let i = 1; i < p.length; i++)
        s += Math.hypot(p[i]!.x - p[i - 1]!.x, p[i]!.y - p[i - 1]!.y);
      return s;
    };
    const before = len(findPath(state, start, enemyPoint(state)));
    state.map.terrain[target!.tileY * state.map.width + target!.tileX] = 0;
    const after = len(findPath(state, start, enemyPoint(state)));
    expect(before - after).toBeGreaterThan(3 * 1000);
  });
});

describe("Hard Bulldozer planner (planBulldozer)", () => {
  it("builds one Bulldozer when a rock blocks the approach", () => {
    const { state } = walledField();
    const hq = headquarters(state, RED)!;
    const fighters = homeSquad(state, 6);
    const plan = planBulldozer(
      state,
      RED,
      hq,
      enemyPoint(state),
      fighters,
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(1);
    expect(plan.commands[0]).toMatchObject({
      type: "produce",
      headquartersId: hq.id,
      kind: "bulldozer",
    });
    expect(plan.creditsLeft).toBe(
      state.players[RED].credits - DEFINITIONS.bulldozer.cost,
    );
    expect(validateCommand(state, plan.commands[0]!).ok).toBe(true);
  });

  it("builds nothing when no corridor rock would shorten the route", () => {
    const state = openField(); // rocks flank the sides only
    const hq = headquarters(state, RED)!;
    const fighters = homeSquad(state, 6);
    expect(
      planBulldozer(
        state,
        RED,
        hq,
        enemyPoint(state),
        fighters,
        HARD,
        state.players[RED].credits,
        false,
      ).commands,
    ).toHaveLength(0);
  });

  it("sends an idle Bulldozer to clear the blocking rock, and it is removed", () => {
    const { state } = walledField();
    const hq = headquarters(state, RED)!;
    const fighters = homeSquad(state, 6);
    const target = clearTarget(state, RED, hq, enemyPoint(state))!;
    // A Bulldozer already on the field, parked next to the target rock.
    const bz = spawnEntity(state, "bulldozer", RED, {
      x: (target.tileX - 1) * 1000 + 500,
      y: target.tileY * 1000 + 500,
    });
    const plan = planBulldozer(
      state,
      RED,
      hq,
      enemyPoint(state),
      fighters,
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(plan.commands).toHaveLength(1);
    expect(plan.commands[0]).toMatchObject({
      type: "clear-obstacle",
      entityIds: [bz.id],
      tileX: target.tileX,
      tileY: target.tileY,
    });
    expect(validateCommand(state, plan.commands[0]!).ok).toBe(true);

    // Carried out, the rock is actually cleared to open ground.
    expect(submitCommand(state, plan.commands[0]!)).toEqual({ ok: true });
    const idx = target.tileY * state.map.width + target.tileX;
    for (let t = 0; t < 120 && state.map.terrain[idx] === 1; t++) step(state);
    expect(state.map.terrain[idx]).toBe(0);
  });

  it("never exceeds maxBulldozers (one already on the field blocks a second build)", () => {
    const { state } = walledField();
    const hq = headquarters(state, RED)!;
    const fighters = homeSquad(state, 6);
    // One Bulldozer already working elsewhere so it is not the idle clear case.
    const working = spawnEntity(state, "bulldozer", RED, {
      x: hq.x,
      y: hq.y + 2000,
    });
    working.order = { type: "clear", tileX: 1, tileY: 1 };
    expect(MAX_AI_BULLDOZERS).toBe(1);
    expect(
      planBulldozer(
        state,
        RED,
        hq,
        enemyPoint(state),
        fighters,
        HARD,
        state.players[RED].credits,
        false,
      ).commands,
    ).toHaveLength(0);
  });

  it("counts a Bulldozer already in the HQ production queue toward maxBulldozers", () => {
    const { state } = walledField();
    const hq = headquarters(state, RED)!;
    const fighters = homeSquad(state, 6);
    const first = planBulldozer(
      state,
      RED,
      hq,
      enemyPoint(state),
      fighters,
      HARD,
      state.players[RED].credits,
      false,
    );
    expect(first.commands).toHaveLength(1);
    expect(submitCommand(state, first.commands[0]!)).toEqual({ ok: true });
    step(state);
    expect(hq.queue.some((item) => item.kind === "bulldozer")).toBe(true);
    expect(
      planBulldozer(
        state,
        RED,
        hq,
        enemyPoint(state),
        fighters,
        HARD,
        state.players[RED].credits,
        false,
      ).commands,
    ).toHaveLength(0);
  });

  it("builds nothing under threat, below the fighter floor, or on Normal", () => {
    const base = () => {
      const { state } = walledField();
      return { state, hq: headquarters(state, RED)! };
    };
    // Under threat.
    {
      const { state, hq } = base();
      const f = homeSquad(state, 6);
      expect(
        planBulldozer(state, RED, hq, enemyPoint(state), f, HARD, 5000, true)
          .commands,
      ).toHaveLength(0);
    }
    // Too few fighters.
    {
      const { state, hq } = base();
      const f = homeSquad(state, 3);
      expect(
        planBulldozer(state, RED, hq, enemyPoint(state), f, HARD, 5000, false)
          .commands,
      ).toHaveLength(0);
    }
    // Normal is disabled.
    {
      const { state, hq } = base();
      const f = homeSquad(state, 6);
      expect(NORMAL.maxBulldozers).toBe(0);
      expect(
        planBulldozer(state, RED, hq, enemyPoint(state), f, NORMAL, 5000, false)
          .commands,
      ).toHaveLength(0);
    }
  });

  it("plans identically across serialize/restore (replay-safe)", () => {
    const { state } = walledField();
    homeSquad(state, 6);
    const args = (s: GameState) =>
      [
        s,
        RED,
        headquarters(s, RED)!,
        enemyPoint(s),
        s.entities.filter((e) => e.owner === RED && e.kind === "soldier"),
        HARD,
        s.players[RED].credits,
        false,
      ] as const;
    const plan = planBulldozer(...args(state));
    const twin = restore(serialize(state));
    expect(hashState(twin)).toBe(hashState(state));
    expect(planBulldozer(...args(twin)).commands).toEqual(plan.commands);
  });
});

describe("Hard opponent builds and uses a Bulldozer through the full command path", () => {
  function play(state: GameState, ticks: number): GameCommand[] {
    const opponent = new SkirmishOpponent();
    const accepted: GameCommand[] = [];
    for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
      for (const command of opponent.commands(state, 1)) {
        expect(submitCommand(state, command)).toEqual({ ok: true });
        accepted.push(command);
      }
      step(state);
    }
    return accepted;
  }

  it("eventually builds a Bulldozer and clears the blocking rock, issuing only legal commands", () => {
    const { state, column } = walledField();
    homeSquad(state, 8); // a ready army so it reaches the build gate early
    const rocks = () =>
      (state.map.terrain as number[]).filter((t) => t === 1).length;
    const before = rocks();
    const commands = play(state, 3000);
    expect(bulldozers(state).length).toBeGreaterThan(0);
    expect(rocks()).toBeLessThan(before); // a rock on the wall was cleared
    expect(
      commands.some((c) => c.type === "produce" && c.kind === "bulldozer"),
    ).toBe(true);
    expect(column).toBeGreaterThan(0);
  }, 30_000);
});

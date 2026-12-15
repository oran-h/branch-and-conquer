import { describe, expect, it } from "vitest";
import { BATTLEFIELDS, DEFINITIONS, tileCenter } from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  createGame,
  isOwnable,
  observe,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import { frontierPlan } from "../../computer-ai/src/frontier";
import { ownCorridor } from "./territory-helpers";

/**
 * The computer opponent and territory (#365): it uses the player's rules,
 * through the same checks, on what it has observed.
 */

/** Only both headquarters remain; red has explored the whole map. */
function battlefield(owner: PlayerId = 1): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.explored[owner].fill(1);
  return state;
}

const tileOf = (p: { x: number; y: number }) =>
  Math.floor(p.y / 1000) * 72 + Math.floor(p.x / 1000);

describe("the opponent and territory", () => {
  it("sends idle Harvesters only to deposits it may harvest, and never repeats a refused order", () => {
    const state = battlefield();
    const [rx, ry] = BATTLEFIELDS["verdant-divide"].rally[1];
    const harvester = spawnEntity(state, "harvester", 1, tileCenter(rx, ry));
    harvester.order = { type: "idle" };
    // Red's two nearest deposits are blue ground now.
    const nearest = [...state.map.deposits].sort(
      (a, b) =>
        Math.hypot(a.x - harvester.x, a.y - harvester.y) -
        Math.hypot(b.x - harvester.x, b.y - harvester.y),
    );
    for (const d of nearest.slice(0, 2)) state.territory!.owner[tileOf(d)] = 0;
    state.tick = 40;
    const commands = new SkirmishOpponent().commands(state, 1);
    const harvest = commands.find((c) => c.type === "harvest");
    expect(harvest, "a harvest order").toBeTruthy();
    if (harvest?.type === "harvest")
      expect(nearest.slice(0, 2).map((d) => d.id)).not.toContain(
        harvest.depositId,
      );
    for (const command of commands)
      expect(validateCommand(state, command), command.type).toEqual({
        ok: true,
      });
  });
});

describe("the opponent's forward Turrets", () => {
  /** Red stands ready: army, Harvesters, surplus credits, a corridor to deposit 8. */
  function ready(owner: PlayerId = 1): GameState {
    const state = battlefield(owner);
    state.tick = 3000;
    state.players[owner].credits = 2000;
    const [rx, ry] = BATTLEFIELDS["verdant-divide"].rally[owner];
    for (let i = 0; i < 5; i++)
      spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(rx - 1 - (i % 3), ry + 1 + Math.floor(i / 3)),
      );
    for (let i = 0; i < 2; i++)
      spawnEntity(state, "harvester", owner, tileCenter(rx + 1, ry + i));
    const deposit = state.map.deposits.find(
      (d) => d.id === (owner === 1 ? 8 : 7),
    )!;
    const dx = Math.floor(deposit.x / 1000),
      dy = Math.floor(deposit.y / 1000);
    ownCorridor(state, owner, dx, dy);
    // As presence would leave it: red ground within 3 tiles of the deposit.
    for (let y = dy - 3; y <= dy + 3; y++)
      for (let x = dx - 3; x <= dx + 3; x++)
        if ((x - dx) ** 2 + (y - dy) ** 2 <= 9 && isOwnable(state, x, y))
          state.territory!.owner[y * state.map.width + x] = owner;
    return state;
  }

  function plan(state: GameState, saving = false) {
    const seen = observe(state, 1);
    const units = seen.entities.filter((e) => e.owner === 1 && e.health > 0);
    const fighters = units.filter((e) => e.kind === "soldier").length;
    const hq = units.find((e) => e.kind === "headquarters")!;
    return frontierPlan(seen, 1, hq, units, fighters, saving);
  }

  const deposit8 = (state: GameState) =>
    state.map.deposits.find((d) => d.id === 8)!;

  it("builds a Turret beside a forward deposit on its connected territory, with a legal command", () => {
    const state = ready();
    const commands = plan(state);
    expect(commands).toHaveLength(1);
    const build = commands[0]!;
    expect(build.type).toBe("build");
    if (build.type !== "build") return;
    expect(build.buildingKind).toBe("turret");
    const d = deposit8(state);
    expect(
      Math.hypot(
        build.tileX - Math.floor(d.x / 1000),
        build.tileY - Math.floor(d.y / 1000),
      ),
    ).toBeLessThanOrEqual(3);
    expect(validateCommand(state, build)).toEqual({ ok: true });
  });

  it("does not build forward without surplus credits, before its army stands, or while saving for a Port", () => {
    const poor = ready();
    poor.players[1].credits =
      DEFINITIONS.turret.cost + DEFINITIONS.tank.cost - 1;
    expect(plan(poor)).toEqual([]);
    const small = ready();
    const firstSoldier = small.entities.find((e) => e.kind === "soldier");
    small.entities = small.entities.filter((e) => e !== firstSoldier);
    expect(plan(small)).toEqual([]);
    expect(plan(ready(), true)).toEqual([]);
  });

  it("keeps at most two forward Turrets, counting only living ones", () => {
    const state = ready();
    // Two finished Turrets on the forward corridor, away from deposit 8.
    const d = deposit8(state);
    const path = ownCorridor(
      state,
      1,
      Math.floor(d.x / 1000),
      Math.floor(d.y / 1000),
    );
    const turrets = [path[12]!, path[14]!].map((t) => {
      const turret = spawnEntity(state, "turret", 1, tileCenter(t.x, t.y));
      turret.construction = 0;
      return turret;
    });
    expect(plan(state)).toEqual([]);
    state.entities = state.entities.filter((e) => e !== turrets[0]);
    expect(plan(state)).toHaveLength(1);
  });

  it("skips a ring tile refused for another reason and tries the next", () => {
    const state = ready();
    const first = plan(state)[0]!;
    if (first.type !== "build") throw new Error("expected a build");
    spawnEntity(state, "soldier", 1, tileCenter(first.tileX, first.tileY));
    const next = plan(state)[0]!;
    if (next.type !== "build") throw new Error("expected a build");
    expect([next.tileX, next.tileY]).not.toEqual([first.tileX, first.tileY]);
    expect(validateCommand(state, next)).toEqual({ ok: true });
  });

  it("never builds on a cut-off deposit", () => {
    const state = ready();
    const d = deposit8(state);
    const path = ownCorridor(
      state,
      1,
      Math.floor(d.x / 1000),
      Math.floor(d.y / 1000),
    );
    const cut = path[Math.floor(path.length / 2)]!;
    state.territory!.owner[cut.y * state.map.width + cut.x] = -1;
    expect(plan(state)).toEqual([]);
  });

  it.each([0, 1] as const)(
    "player %i reserves its helicopter before a forward Turret",
    (owner) => {
      for (const [credits, expectTurret] of [
        [570, false],
        [1119, false],
        [1120, true],
      ] as const) {
        const state = ready(owner);
        state.players[owner].credits = credits;
        const [rx, ry] = BATTLEFIELDS["verdant-divide"].rally[owner];
        // Satisfy the #429 Flak Truck quota so Normal AI chooses an Attack Helicopter next.
        for (let i = 0; i < 2; i++)
          spawnEntity(state, "flak-truck", owner, tileCenter(rx + i, ry));
        spawnEntity(state, "aircraft", owner === 0 ? 1 : 0, tileCenter(rx, ry));
        state.difficulty = "normal";
        const commands = new SkirmishOpponent().commands(state, owner);
        expect(
          commands.some((c) => c.type === "produce" && c.kind === "aircraft"),
        ).toBe(true);
        expect(
          commands.some(
            (c) => c.type === "build" && c.buildingKind === "turret",
          ),
        ).toBe(expectTurret);
        for (const command of commands)
          expect(submitCommand(state, command), command.type).toEqual({
            ok: true,
          });
      }
    },
  );
});

describe("the opponent's forward Turret and its Port", () => {
  it("never orders a Turret in the tick it orders a Port, so every command is accepted", () => {
    // The same head-to-head as difficulty.test.ts, where both used to be
    // ordered at tick 2400 and the second was refused.
    const state = createGame(2026);
    const opponent = new SkirmishOpponent();
    const refused: string[] = [];
    for (let i = 0; i < 3000 && state.outcome === "playing"; i++) {
      for (const [player, difficulty] of [
        [0, "normal"],
        [1, "hard"],
      ] as const) {
        state.difficulty = difficulty;
        for (const command of opponent.commands(state, player)) {
          const result = submitCommand(state, command);
          if (!result.ok) refused.push(`${state.tick} ${result.reason}`);
        }
      }
      step(state);
    }
    expect(refused).toEqual([]);
  }, 30_000);
});

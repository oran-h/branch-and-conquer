import { describe, expect, it } from "vitest";
import { SurvivalOpponent } from "@bac/computer-ai";
import {
  DEFINITIONS,
  SURVIVAL_UNITS,
  SURVIVAL_WAVES,
  survivalWaveCost,
  tileCenter,
} from "@bac/content";
import type { GameState } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { productionExitTiles } from "../../simulation/src/systems/spawn-perimeter";

const [FIRST, SECOND, THIRD] = SURVIVAL_WAVES as [
  (typeof SURVIVAL_WAVES)[number],
  (typeof SURVIVAL_WAVES)[number],
  (typeof SURVIVAL_WAVES)[number],
];

/** Runs `ticks` ticks with the survival opponent issuing commands. */
function play(
  state: GameState,
  ticks: number,
  opponent = new SurvivalOpponent(),
  each?: (state: GameState) => void,
): void {
  for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
    for (const command of opponent.commands(state, 1))
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    each?.(state);
  }
}

/** Advances to the start of `tick` (the step for that tick has not run). */
function playUntil(
  state: GameState,
  tick: number,
  each?: (state: GameState) => void,
): void {
  play(state, tick - state.tick, new SurvivalOpponent(), each);
}

const redUnits = (state: GameState) =>
  state.entities.filter((e) => e.owner === 1 && e.kind !== "headquarters");

/** Destroys every red wave unit as soon as it appears. */
const killWaves = (state: GameState) => {
  for (const unit of redUnits(state)) unit.health = 0;
};

describe("Survival setup", () => {
  it("starts red with only its headquarters, no credits and no harvester", () => {
    const state = createGame(2026, undefined, "survival");
    expect(state.mode).toBe("survival");
    expect(state.survival).toEqual({ credited: [], units: [] });
    expect(state.players[1].credits).toBe(0);
    expect(redUnits(state)).toEqual([]);
    expect(headquarters(state, 1)).toBeDefined();
    // The player starts exactly as in a skirmish.
    const skirmish = createGame(2026);
    expect(state.players[0]).toEqual(skirmish.players[0]);
    expect(state.entities.filter((e) => e.owner === 0)).toEqual(
      skirmish.entities.filter((e) => e.owner === 0),
    );
  });

  it("leaves a skirmish state and its snapshots without any mode data", () => {
    const skirmish = createGame(2026);
    expect("mode" in skirmish).toBe(false);
    expect("survival" in skirmish).toBe(false);
    expect(serialize(skirmish)).not.toMatch(/"mode"|"survival"/);
    // A legacy snapshot (no mode) restores as a skirmish.
    expect(restore(serialize(skirmish)).mode).toBeUndefined();
  });
});

describe("Survival wave schedule", () => {
  it("credits exactly each wave's price on its tick and never otherwise", () => {
    const state = createGame(2026, undefined, "survival");
    const credits: number[] = [];
    // Without the opponent nothing is spent, so credits show every grant.
    for (let i = 0; i <= THIRD.tick + 5; i++) {
      step(state);
      credits.push(state.players[1].credits);
    }
    const first = survivalWaveCost(FIRST),
      second = survivalWaveCost(SECOND),
      third = survivalWaveCost(THIRD);
    expect(first).toBe(5 * DEFINITIONS.soldier.cost);
    expect(credits[FIRST.tick - 1]).toBe(0);
    expect(credits[FIRST.tick]).toBe(first);
    expect(credits[SECOND.tick - 1]).toBe(first);
    expect(credits[SECOND.tick]).toBe(first + second);
    expect(credits[THIRD.tick]).toBe(first + second + third);
    expect(new Set(credits).size).toBe(4);
    expect(state.survival!.credited).toEqual([
      { tick: FIRST.tick, budget: first },
      { tick: SECOND.tick, budget: second },
      { tick: THIRD.tick, budget: third },
    ]);
    expect(state.players[1].gathered).toBe(0);
  });

  it("produces exactly the wave units, in order, through legal commands, and sends them at the player", () => {
    const state = createGame(2026, undefined, "survival");
    const produced: string[] = [];
    let attackMoves = 0;
    const opponent = new SurvivalOpponent();
    while (
      produced.length < SURVIVAL_UNITS.length &&
      state.tick < 30_000 &&
      state.outcome === "playing"
    ) {
      for (const command of opponent.commands(state, 1)) {
        expect(submitCommand(state, command)).toEqual({ ok: true });
        if (command.type === "attack-move") attackMoves++;
      }
      step(state);
      for (const e of state.events)
        if (e.type === "produced" && e.owner === 1 && e.tick === state.tick - 1)
          produced.push(
            state.entities.find((u) => u.id === e.entityId)?.kind ?? "?",
          );
      // Keep the player alive so every wave is produced.
      headquarters(state, 0)!.health = headquarters(state, 0)!.maxHealth;
      // Units already sent at the player are destroyed, so red's population
      // limit keeps freeing up and every wave is produced.
      const blue = headquarters(state, 0)!;
      for (const unit of redUnits(state))
        if (
          (unit.order.type === "attack-move" &&
            unit.order.destination.x === blue.x &&
            unit.order.destination.y === blue.y) ||
          Math.hypot(unit.x - blue.x, unit.y - blue.y) < 6000
        )
          unit.health = 0;
    }
    expect(produced).toEqual([...SURVIVAL_UNITS]);
    expect(attackMoves).toBeGreaterThan(0);
    // Red spends exactly its budget and never harvests.
    expect(state.players[1].credits).toBe(0);
    expect(state.players[1].gathered).toBe(0);
  }, 60_000);

  it("starts the next wave on schedule while the previous one is still fighting", () => {
    const state = createGame(2026, undefined, "survival");
    playUntil(state, SECOND.tick + 1);
    expect(state.survival!.credited).toHaveLength(2);
    expect(redUnits(state).length).toBeGreaterThan(0);
  });
});

describe("Survival battlefields", () => {
  it.each(["verdant-divide", "copper-spring"] as const)(
    "sends waves at the player's starting headquarters on %s",
    (battlefield) => {
      const state = createGame(2026, battlefield, "survival");
      const blue = headquarters(state, 0)!;
      const orders: { x: number; y: number }[] = [];
      const opponent = new SurvivalOpponent();
      while (state.tick < FIRST.tick + 600 && state.outcome === "playing") {
        for (const command of opponent.commands(state, 1)) {
          expect(submitCommand(state, command)).toEqual({ ok: true });
          if (command.type === "attack-move") orders.push(command.destination);
        }
        step(state);
      }
      expect(orders.length).toBeGreaterThan(0);
      for (const destination of orders)
        expect(destination).toEqual({ x: blue.x, y: blue.y });
    },
  );
});

describe("Survival outcome", () => {
  it("is won only after every wave has been delivered and destroyed", () => {
    const state = createGame(2026, undefined, "survival");
    playUntil(state, THIRD.tick, killWaves);
    // Every unit produced so far is dead, but the third wave has not even
    // been credited, so the run is not won.
    expect(state.outcome).toBe("playing");
    expect(state.survival!.credited).toHaveLength(2);
    expect(state.players[1].produced).toBeLessThan(SURVIVAL_UNITS.length);
    // The large waves are built one unit at a time, so this takes minutes.
    play(state, 30_000, new SurvivalOpponent(), killWaves);
    expect(state.outcome).toBe("blue");
    expect(state.players[1].produced).toBe(SURVIVAL_UNITS.length);
  }, 60_000);

  it("does not win while a wave unit waits at a blocked exit, through the next scheduled wave", () => {
    const state = createGame(2026, undefined, "survival");
    const hq = headquarters(state, 1)!;
    // Block every exit tile with a finished red Turret (a building, so it
    // takes no unit capacity and the opponent never orders it).
    const blockers = [...productionExitTiles(hq)].map(({ tileX, tileY }) => {
      const blocker = spawnEntity(state, "turret", 1, tileCenter(tileX, tileY));
      blocker.construction = 0;
      return blocker;
    });
    playUntil(state, SECOND.tick + 200);
    // The first ready Sentinel waits, paid for, and nothing spawns on top.
    expect(state.survival!.credited).toHaveLength(2);
    expect(state.players[1].produced).toBe(0);
    expect(hq.queue.length).toBeGreaterThan(0);
    expect(hq.queue[0]!.remaining).toBe(0);
    expect(redUnits(state).filter((e) => e.kind !== "turret")).toEqual([]);
    expect(state.outcome).toBe("playing");
    // Unblock: the waiting units leave through the normal exit.
    for (const blocker of blockers) blocker.health = 0;
    play(state, 400);
    expect(state.players[1].produced).toBeGreaterThan(0);
  });

  it("is lost when the player's headquarters is destroyed", () => {
    const state = createGame(2026, undefined, "survival");
    play(state, 10);
    headquarters(state, 0)!.health = 0;
    play(state, 1);
    expect(state.outcome).toBe("red");
  });

  it("cannot be won by destroying the red headquarters: it survives any damage", () => {
    const state = createGame(2026, undefined, "survival");
    play(state, 10);
    const hq = headquarters(state, 1)!;
    hq.health = 0;
    play(state, 1);
    expect(state.outcome).toBe("playing");
    expect(headquarters(state, 1)).toBe(hq);
    expect(hq.health).toBe(hq.maxHealth);
  });

  it("records every wave unit in production order", () => {
    const state = createGame(2026, undefined, "survival");
    playUntil(state, SECOND.tick + 600);
    const units = state.survival!.units;
    expect(units).toHaveLength(state.players[1].produced);
    expect([...units].sort((a, b) => a - b)).toEqual(units);
  });
});

describe("Survival observation", () => {
  it("does not expose hidden red wave units to the player", () => {
    const state = createGame(2026, undefined, "survival");
    const opponent = new SurvivalOpponent();
    while (state.survival!.units.length === 0 && state.tick < 3000) {
      for (const command of opponent.commands(state, 1))
        expect(submitCommand(state, command)).toEqual({ ok: true });
      step(state);
    }
    const hidden = state.survival!.units;
    expect(hidden.length).toBeGreaterThan(0);
    // The red exit is still unexplored by the player.
    const red = headquarters(state, 1)!;
    const tile =
      Math.floor(red.y / 1000) * state.map.width + Math.floor(red.x / 1000);
    expect(state.explored[0][tile]).toBe(0);

    const blue = observe(state, 0);
    expect(blue.survival).toEqual({
      credited: state.survival!.credited,
      units: [],
    });
    expect(JSON.stringify(blue)).not.toMatch(
      new RegExp(`"units":\\[[^\\]]*\\b${hidden[0]}\\b`),
    );
    expect(blue.entities.some((e) => hidden.includes(e.id))).toBe(false);
    // Red's own controller still sees its units and issues legal commands.
    expect(observe(state, 1).survival!.units).toEqual(hidden);
    for (const command of opponent.commands(state, 1))
      expect(submitCommand(state, command)).toEqual({ ok: true });
  });
});

describe("Survival snapshots", () => {
  const continueFrom = (state: GameState, ticks: number) => {
    const copy = restore(serialize(state));
    play(state, ticks);
    play(copy, ticks);
    return [hashState(state), hashState(copy)];
  };

  it("continues identically from a snapshot taken during a countdown", () => {
    const state = createGame(2026, undefined, "survival");
    playUntil(state, FIRST.tick - 300);
    const [a, b] = continueFrom(state, 900);
    expect(b).toBe(a);
  });

  it("continues identically from a snapshot taken during an active wave", () => {
    const state = createGame(2026, undefined, "survival");
    playUntil(state, FIRST.tick + 150);
    // Mid-wave: units queued or produced and the budget partly spent.
    expect(
      headquarters(state, 1)!.queue.length + redUnits(state).length,
    ).toBeGreaterThan(0);
    const [a, b] = continueFrom(state, 1500);
    expect(b).toBe(a);
  });

  it("rejects invalid survival data on restore", () => {
    const valid = createGame(2026, undefined, "survival");
    playUntil(valid, FIRST.tick + 400);
    const snapshot = JSON.parse(serialize(valid));
    const broken = (change: (s: Record<string, unknown>) => void) => {
      const copy = structuredClone(snapshot);
      change(copy);
      return () => restore(JSON.stringify(copy));
    };
    expect(() => restore(serialize(valid))).not.toThrow();
    expect(broken((s) => (s.mode = "endless"))).toThrow();
    expect(broken((s) => delete s.survival)).toThrow();
    expect(
      broken((s) => ((s.survival as { credited: unknown[] }).credited = [])),
    ).toThrow();
    expect(
      broken((s) => {
        (
          s.survival as { credited: { budget: number }[] }
        ).credited[0]!.budget += 1;
      }),
    ).toThrow();
    expect(broken((s) => (s.survival = { credited: "1" }))).toThrow();
    expect(
      broken((s) => (s.survival as { units: number[] }).units.pop()),
    ).toThrow();
    expect(broken((s) => delete s.mode)).toThrow();
  });
});

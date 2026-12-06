import { describe, expect, it } from "vitest";
import {
  createGame,
  headquarters,
  observe,
  step as stepGame,
  submitCommand,
} from "../../packages/simulation/src";
import { SCAN_COST, SCAN_TICKS } from "../../packages/content/src";
import type { Entity, GameState, Production } from "../../packages/shared/src";
import {
  ARMY_READY,
  CUE_DELAY_TICKS,
  NextStepCue,
  type NextStep,
  UNSPENT_CREDITS,
  nextSteps,
  type NextStepId,
} from "../../apps/web/src/game/next-steps";
import {
  EnemyHqMemory,
  enemyHqStatus,
} from "../../apps/web/src/ui/enemy-hq-status";

/** The checklist for one frame, with no remembered HQ (a single snapshot). */
function stepsOf(state: GameState): NextStep[] {
  const seen = observe(state, 0);
  return nextSteps(seen, enemyHqStatus(seen));
}

function step(state: GameState, id: NextStepId) {
  return stepsOf(state).find((s) => s.id === id)!;
}

const own = (state: GameState, kind: string): Entity[] =>
  state.entities.filter((e) => e.owner === 0 && e.kind === kind);

const hq = (state: GameState) => own(state, "headquarters")[0]!;

function exploreEverything(state: GameState): void {
  state.explored[0] = state.map.terrain.map(() => 1);
}

/** Adds copies of the player's first Sentinel until there are `count`. */
function armyOf(state: GameState, count: number): Entity[] {
  const template = own(state, "soldier")[0]!;
  let next = Math.max(...state.entities.map((e) => e.id)) + 1;
  while (own(state, "soldier").length < count)
    state.entities.push({ ...template, id: next++ });
  return own(state, "soldier");
}

describe("skirmish next steps (#607)", () => {
  it("lists the four steps in match order", () => {
    const steps = stepsOf(createGame());
    expect(steps.map((s) => s.id)).toEqual([
      "harvesters",
      "credits",
      "scout",
      "attack",
    ]);
  });

  it("opens the Harvester step only while one is idle", () => {
    const state = createGame();
    const harvester = own(state, "harvester")[0]!;
    harvester.order = { type: "harvest", depositId: null };
    expect(step(state, "harvesters").done).toBe(true);
    harvester.order = { type: "idle" };
    const open = step(state, "harvesters");
    expect(open.done).toBe(false);
    expect(open.detail).toMatch(/^1 idle/);
  });

  it("ignores dead and enemy Harvesters", () => {
    const state = createGame();
    for (const h of own(state, "harvester"))
      h.order = { type: "harvest", depositId: null };
    const enemy = state.entities.find(
      (e) => e.owner === 1 && e.kind === "harvester",
    );
    if (enemy) enemy.order = { type: "idle" };
    const dead = own(state, "harvester")[0]!;
    state.entities.push({
      ...dead,
      id: 9999,
      health: 0,
      order: { type: "idle" },
    });
    expect(step(state, "harvesters").done).toBe(true);
  });

  it("asks to spend credits only when they pile up with nothing queued", () => {
    const state = createGame();
    state.players[0].credits = UNSPENT_CREDITS - 1;
    expect(step(state, "credits").done).toBe(true);

    state.players[0].credits = UNSPENT_CREDITS;
    const open = step(state, "credits");
    expect(open.done).toBe(false);
    expect(open.detail).toContain(UNSPENT_CREDITS.toLocaleString());

    hq(state).queue.push({
      id: 1,
      kind: "soldier",
      remaining: 10,
      total: 10,
    } as Production);
    expect(step(state, "credits")).toMatchObject({
      done: true,
      detail: "Production is running.",
    });
  });

  it("does not count the enemy's credits", () => {
    const state = createGame();
    state.players[0].credits = 0;
    state.players[1].credits = 99_999;
    expect(step(state, "credits").done).toBe(true);
  });

  it("asks to scout until the enemy HQ is seen, without leaking it", () => {
    const state = createGame();
    expect(step(state, "scout").done).toBe(false);
    exploreEverything(state);
    expect(step(state, "scout").done).toBe(true);
  });

  it("holds the attack until the HQ is found and the army is ready", () => {
    const state = createGame();
    expect(step(state, "attack")).toMatchObject({
      done: false,
      detail: "Find the enemy HQ first.",
    });

    exploreEverything(state);
    expect(step(state, "attack").detail).toMatch(/^Build up your army/);

    armyOf(state, ARMY_READY);
    expect(step(state, "attack").detail).toMatch(/^Army ready/);
  });

  it("checks off the attack once a combat unit attack-moves", () => {
    const state = createGame();
    exploreEverything(state);
    const [first] = armyOf(state, ARMY_READY);
    first!.order = { type: "attack-move", destination: { x: 10, y: 10 } };
    expect(step(state, "attack").done).toBe(true);
  });

  it("only reads the state", () => {
    const state = createGame();
    const before = JSON.stringify(state);
    stepsOf(state);
    expect(JSON.stringify(state)).toBe(before);
  });
});

/** Steps where only the listed ids are still open. */
function openSteps(...open: NextStepId[]): NextStep[] {
  return (["harvesters", "credits", "scout", "attack"] as const).map((id) => ({
    id,
    label: id,
    detail: id,
    done: !open.includes(id),
  }));
}

describe("one next-step cue at a time (#607 review)", () => {
  it("shows the first open step once it has stayed open for the delay", () => {
    const cue = new NextStepCue();
    expect(cue.update(100, openSteps("scout", "attack"))).toBeNull();
    expect(
      cue.update(100 + CUE_DELAY_TICKS - 1, openSteps("scout", "attack")),
    ).toBeNull();
    expect(
      cue.update(100 + CUE_DELAY_TICKS, openSteps("scout", "attack"))?.id,
    ).toBe("scout");
  });

  it("does not flash a step that is open for less than the delay", () => {
    const cue = new NextStepCue();
    const seen: (string | null)[] = [];
    // A Harvester idles for half the delay between two harvest orders.
    for (let tick = 0; tick <= 3 * CUE_DELAY_TICKS; tick++) {
      const blip = tick >= 10 && tick < 10 + CUE_DELAY_TICKS / 2;
      seen.push(
        cue.update(tick, blip ? openSteps("harvesters") : openSteps())?.id ??
          null,
      );
    }
    expect(seen.every((id) => id === null)).toBe(true);
  });

  it("clears on the first update after the player acts", () => {
    const cue = new NextStepCue();
    cue.update(0, openSteps("harvesters", "scout"));
    expect(
      cue.update(CUE_DELAY_TICKS, openSteps("harvesters", "scout"))?.id,
    ).toBe("harvesters");
    // The Harvester was sent back: its cue goes at once, and the scout step,
    // open behind it all along, takes over in the same update (#775).
    expect(cue.update(CUE_DELAY_TICKS + 1, openSteps("scout"))?.id).toBe(
      "scout",
    );
  });

  it("keeps the box up while a new earlier step waits its delay (#775)", () => {
    // The case from the issue: "Find the enemy HQ" is showing when credits
    // pass the threshold. "Spend your credits" comes first in match order.
    const cue = new NextStepCue();
    const shown: (string | null)[] = [];
    for (let tick = 0; tick <= 3 * CUE_DELAY_TICKS; tick++) {
      const steps =
        tick < CUE_DELAY_TICKS + 5
          ? openSteps("scout", "attack")
          : openSteps("credits", "scout", "attack");
      shown.push(cue.update(tick, steps)?.id ?? null);
    }
    const from = CUE_DELAY_TICKS;
    const switchAt = CUE_DELAY_TICKS + 5 + CUE_DELAY_TICKS;
    // Never empty once the first cue appeared.
    expect(shown.slice(from).every((id) => id !== null)).toBe(true);
    expect(shown.slice(from, switchAt).every((id) => id === "scout")).toBe(
      true,
    );
    expect(shown.slice(switchAt).every((id) => id === "credits")).toBe(true);
  });

  it("does not let a short blip of an earlier step replace the shown cue", () => {
    const cue = new NextStepCue();
    cue.update(0, openSteps("scout"));
    const shown: (string | null)[] = [];
    for (let tick = CUE_DELAY_TICKS; tick <= 3 * CUE_DELAY_TICKS; tick++) {
      // A Harvester idles for half the delay between two harvest orders.
      const blip =
        tick >= 2 * CUE_DELAY_TICKS && tick < 2 * CUE_DELAY_TICKS + 10;
      shown.push(
        cue.update(
          tick,
          blip ? openSteps("harvesters", "scout") : openSteps("scout"),
        )?.id ?? null,
      );
    }
    expect(shown.every((id) => id === "scout")).toBe(true);
  });

  it("waits the full delay again after the cue was hidden in Settings", () => {
    const cue = new NextStepCue();
    cue.update(0, openSteps("scout"));
    expect(cue.update(CUE_DELAY_TICKS, openSteps("scout"))?.id).toBe("scout");
    cue.clearCandidate();
    expect(cue.update(CUE_DELAY_TICKS + 1, openSteps("scout"))).toBeNull();
    expect(cue.update(2 * CUE_DELAY_TICKS + 1, openSteps("scout"))?.id).toBe(
      "scout",
    );
  });

  it("starts over when a new match restarts the clock", () => {
    const cue = new NextStepCue();
    cue.update(500, openSteps("scout"));
    expect(cue.update(600, openSteps("scout"))?.id).toBe("scout");
    expect(cue.update(0, openSteps("scout"))).toBeNull();
    expect(cue.update(CUE_DELAY_TICKS, openSteps("scout"))?.id).toBe("scout");
  });

  it("gives the same cues for the same input sequence", () => {
    const run = () => {
      const cue = new NextStepCue();
      const out: (string | null)[] = [];
      for (let tick = 0; tick < 200; tick++) {
        const steps =
          tick < 50
            ? openSteps("scout")
            : tick < 120
              ? openSteps("credits", "scout")
              : openSteps("attack");
        out.push(cue.update(tick, steps)?.id ?? null);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });
});

describe("the Attack step stays done once launched (#758 review)", () => {
  const attackOpen = () => openSteps("attack");
  const allDone = () => openSteps();

  it("keeps Attack done after the attack-move ends and units go idle", () => {
    const cue = new NextStepCue();
    expect(
      cue.remember(10, attackOpen()).find((s) => s.id === "attack")!.done,
    ).toBe(false);
    // Units are on an attack-move: the step is done.
    cue.remember(20, allDone());
    // They arrive and go idle: the raw step opens again, the cue keeps it done.
    const after = cue.remember(30, attackOpen());
    expect(after.find((s) => s.id === "attack")).toMatchObject({
      done: true,
      detail: "You've launched an attack.",
    });
    expect(cue.update(30 + CUE_DELAY_TICKS, after)).toBeNull();
  });

  it("keeps Attack done through the panel's real remember → update order", () => {
    // The panel calls remember() then update() every frame. With every step
    // done, update() must not wipe the attack the player just launched.
    const cue = new NextStepCue();
    const frame = (tick: number, raw: NextStep[]) => {
      const steps = cue.remember(tick, raw);
      return { steps, current: cue.update(tick, steps) };
    };
    frame(10, attackOpen());
    expect(frame(20, allDone()).current).toBeNull();
    // The attack-move arrives and the units go idle.
    for (let tick = 21; tick <= 21 + 3 * CUE_DELAY_TICKS; tick++) {
      const { steps, current } = frame(tick, attackOpen());
      expect(steps.find((s) => s.id === "attack")!.done).toBe(true);
      expect(current).toBeNull();
    }
  });

  it("keeps the attack when only the waiting cue is cleared", () => {
    const cue = new NextStepCue();
    cue.remember(20, allDone());
    cue.clearCandidate();
    expect(
      cue.remember(30, attackOpen()).find((s) => s.id === "attack")!.done,
    ).toBe(true);
  });

  it("does not keep the ongoing chores done", () => {
    const cue = new NextStepCue();
    cue.remember(10, allDone());
    const later = cue.remember(20, openSteps("harvesters", "credits"));
    expect(later.filter((s) => !s.done).map((s) => s.id)).toEqual([
      "harvesters",
      "credits",
    ]);
  });

  it("forgets the attack in a new match", () => {
    const cue = new NextStepCue();
    cue.remember(500, allDone());
    expect(
      cue.remember(0, attackOpen()).find((s) => s.id === "attack")!.done,
    ).toBe(false);
    cue.remember(600, allDone());
    cue.reset();
    expect(
      cue.remember(10, attackOpen()).find((s) => s.id === "attack")!.done,
    ).toBe(false);
  });
});

describe("the enemy HQ stays found after a map scan ends (#940)", () => {
  /** Blue buys a map scan through the ordinary command path. */
  function scannedGame(): GameState {
    const state = createGame();
    state.players[0].credits = SCAN_COST;
    const result = submitCommand(state, {
      type: "scan",
      playerId: 0,
      tick: state.tick,
      headquartersId: headquarters(state, 0)!.id,
    });
    expect(result.ok).toBe(true);
    return state;
  }

  /**
   * Steps the engine and returns the last frame's checklist, built the way
   * the match panel builds it: one HQ memory shared with the sidebar header.
   */
  function play(state: GameState, ticks: number, memory: EnemyHqMemory) {
    let steps: NextStep[] = [];
    for (let i = 0; i < ticks; i++) {
      stepGame(state);
      const seen = observe(state, 0);
      steps = nextSteps(seen, memory.next(seen));
    }
    return steps;
  }

  const byId = (steps: NextStep[], id: NextStepId) =>
    steps.find((s) => s.id === id)!;

  it("keeps Find the enemy HQ done once the scan ends", () => {
    const state = scannedGame();
    const memory = new EnemyHqMemory();
    expect(byId(play(state, 1, memory), "scout").done).toBe(true);

    const after = play(state, SCAN_TICKS, memory);
    // The fog really is back: the HQ is no longer in the observation...
    expect(enemyHqStatus(observe(state, 0)).kind).toBe("unknown");
    // ...the header remembers it, and the checklist agrees.
    expect(memory.next(observe(state, 0)).kind).toBe("last-seen");
    expect(byId(after, "scout")).toMatchObject({
      done: true,
      detail: "Enemy HQ located.",
    });
    expect(byId(after, "attack").detail).not.toBe("Find the enemy HQ first.");
  });

  it("still reopens the ongoing chores after the scan", () => {
    const state = scannedGame();
    const memory = new EnemyHqMemory();
    play(state, SCAN_TICKS + 1, memory);
    // Credits pile up with nothing queued, and a Harvester stands idle.
    state.players[0].credits = UNSPENT_CREDITS;
    for (const entity of state.entities)
      if (entity.owner === 0) entity.queue.length = 0;
    own(state, "harvester")[0]!.order = { type: "idle" };
    const seen = observe(state, 0);
    const steps = nextSteps(seen, memory.next(seen));
    expect(steps.filter((s) => !s.done).map((s) => s.id)).toEqual([
      "harvesters",
      "credits",
      "attack",
    ]);
  });
});

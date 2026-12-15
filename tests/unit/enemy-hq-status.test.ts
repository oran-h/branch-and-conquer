import { describe, expect, it } from "vitest";
import {
  createGame,
  headquarters,
  observe,
  step,
  submitCommand,
} from "../../packages/simulation/src";
import { DEFINITIONS, SCAN_COST, SCAN_TICKS } from "../../packages/content/src";
import type { GameState } from "../../packages/shared/src";
import {
  EnemyHqMemory,
  enemyHqPercent,
  enemyHqStatus,
  enemyHqText,
  type EnemyHqStatus,
} from "../../apps/web/src/ui/enemy-hq-status";

const redHq = (state: GameState) =>
  state.entities.find((e) => e.owner === 1 && e.kind === "headquarters")!;

/** Marks every tile as explored by the blue player. */
function exploreEverything(state: GameState): void {
  state.explored[0] = state.map.terrain.map(() => 1);
}

describe("enemy HQ status in the objective panel", () => {
  it("is unknown at the start, with no number and no bar", () => {
    const state = createGame();
    const status = enemyHqStatus(observe(state, 0));
    expect(status).toEqual({ kind: "unknown" });
    expect(enemyHqText(status)).toBe("Not yet located");
    expect(enemyHqPercent(status)).toBeUndefined();
  });

  it("does not leak damage dealt to an HQ hidden in the fog", () => {
    const state = createGame();
    redHq(state).health = 1;
    const status = enemyHqStatus(observe(state, 0));
    expect(status.kind).toBe("unknown");
    expect(enemyHqText(status)).not.toMatch(/\d/);
  });

  it("shows full health once the HQ is located, taken from the entity", () => {
    const state = createGame();
    exploreEverything(state);
    const hq = redHq(state);
    const status = enemyHqStatus(observe(state, 0));
    expect(status).toEqual({
      kind: "located",
      health: hq.maxHealth,
      maxHealth: hq.maxHealth,
    });
    expect(enemyHqPercent(status)).toBe(100);
  });

  it("follows live damage with the same value as the battlefield label", () => {
    const state = createGame();
    exploreEverything(state);
    const hq = redHq(state);
    hq.health = 1820;
    const status = enemyHqStatus(observe(state, 0));
    expect(status).toMatchObject({ kind: "located", health: 1820 });
    expect(enemyHqText(status)).toBe(
      `${(1820).toLocaleString()} / ${hq.maxHealth.toLocaleString()}`,
    );
    expect(enemyHqPercent(status)).toBeCloseTo((1820 / hq.maxHealth) * 100, 1);
  });

  it("keeps showing the HQ after the explored area is left", () => {
    const state = createGame();
    exploreEverything(state);
    // Exploration is permanent: no units nearby does not hide it again.
    state.entities = state.entities.filter(
      (e) => e.owner === 1 || e.kind === "headquarters",
    );
    expect(enemyHqStatus(observe(state, 0)).kind).toBe("located");
  });

  it("reports a destroyed HQ as zero on the result screen", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e !== redHq(state));
    state.outcome = "blue";
    const status = enemyHqStatus(observe(state, 0));
    expect(status).toEqual({
      kind: "destroyed",
      health: 0,
      maxHealth: DEFINITIONS.headquarters.health,
    });
    expect(enemyHqPercent(status)).toBe(0);
  });

  it("reveals the final value of a never-located HQ after a defeat", () => {
    const state = createGame();
    redHq(state).health = 900;
    state.outcome = "red";
    expect(enemyHqStatus(observe(state, 0))).toMatchObject({
      kind: "located",
      health: 900,
    });
  });

  describe("after a map scan ends (#765)", () => {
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

    /** Steps the engine, feeding each frame's status into the next. */
    function play(
      state: GameState,
      ticks: number,
      status: EnemyHqStatus,
    ): EnemyHqStatus {
      for (let i = 0; i < ticks; i++) {
        step(state);
        status = enemyHqStatus(observe(state, 0), status);
      }
      return status;
    }

    it("keeps the HQ located, marked as last seen, once the fog returns", () => {
      const state = scannedGame();
      let status = play(state, 1, { kind: "unknown" });
      expect(status).toEqual({
        kind: "located",
        health: redHq(state).maxHealth,
        maxHealth: redHq(state).maxHealth,
      });
      status = play(state, SCAN_TICKS, status);
      // The fog really is back: the HQ is not in the observation...
      expect(enemyHqStatus(observe(state, 0)).kind).toBe("unknown");
      // ...but the panel remembers what the scan showed.
      expect(status).toEqual({
        kind: "last-seen",
        health: redHq(state).maxHealth,
        maxHealth: redHq(state).maxHealth,
      });
      expect(enemyHqText(status)).toBe(
        `Last seen ${redHq(state).maxHealth.toLocaleString()}`,
      );
      expect(enemyHqPercent(status)).toBe(100);
    });

    it("remembers damage seen during the scan, not damage dealt after it", () => {
      const state = scannedGame();
      redHq(state).health = 1820;
      let status = play(state, 1, { kind: "unknown" });
      status = play(state, SCAN_TICKS, status);
      expect(status).toMatchObject({ kind: "last-seen", health: 1820 });
      // Damage under fog after the scan must not reach the panel.
      redHq(state).health = 1;
      status = play(state, 1, status);
      expect(status).toMatchObject({ kind: "last-seen", health: 1820 });
      expect(enemyHqText(status)).toBe(`Last seen ${(1820).toLocaleString()}`);
    });

    it("returns to the live value when the HQ is seen again", () => {
      const state = scannedGame();
      let status = play(state, SCAN_TICKS + 1, { kind: "unknown" });
      expect(status.kind).toBe("last-seen");
      redHq(state).health = 900;
      exploreEverything(state);
      status = enemyHqStatus(observe(state, 0), status);
      expect(status).toMatchObject({ kind: "located", health: 900 });
    });

    it("still reports a destroyed HQ on the result screen", () => {
      const state = scannedGame();
      const status = play(state, SCAN_TICKS + 1, { kind: "unknown" });
      state.entities = state.entities.filter((e) => e !== redHq(state));
      state.outcome = "blue";
      expect(enemyHqStatus(observe(state, 0), status)).toMatchObject({
        kind: "destroyed",
        health: 0,
      });
    });

    it("forgets the HQ when the match restarts or a replay seeks back", () => {
      const memory = new EnemyHqMemory();
      const state = scannedGame();
      step(state);
      expect(memory.next(observe(state, 0)).kind).toBe("located");
      for (let i = 0; i < SCAN_TICKS; i++) step(state);
      expect(memory.next(observe(state, 0)).kind).toBe("last-seen");
      // A state from an earlier tick (a restart, or a replay seeking back
      // before the scan) has not seen the HQ yet.
      expect(memory.next(observe(createGame(), 0)).kind).toBe("unknown");
      memory.next(observe(state, 0));
      memory.reset();
      expect(memory.next(observe(state, 0)).kind).toBe("unknown");
    });
  });

  it("clamps the bar between empty and full", () => {
    expect(
      enemyHqPercent({ kind: "located", health: 5000, maxHealth: 2400 }),
    ).toBe(100);
    expect(
      enemyHqPercent({ kind: "located", health: -10, maxHealth: 2400 }),
    ).toBe(0);
  });
});

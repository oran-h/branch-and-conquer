import { describe, expect, it } from "vitest";
import {
  createGame,
  headquarters,
  productionRefund,
  step,
  submitCommand,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import { advance } from "./index";
describe("economy scenarios", () => {
  it("delivers partial cargo after depletion and resumes when another deposit becomes available", () => {
    const state = createGame();
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters" || entity.id === 2,
    );
    for (const deposit of state.map.deposits) deposit.amount = 0;
    state.map.deposits[0]!.amount = 35;
    advance(state, 500);
    expect(state.players[0].gathered).toBe(35);
    expect(state.players[0].credits).toBe(395);
    expect(state.entities.find((entity) => entity.id === 2)!.cargo).toBe(0);
    state.map.deposits[0]!.amount = 20;
    advance(state, 500);
    // The 20 crystals left in a 9000-crystal field regrow while it is mined,
    // so the Harvester gathers at least those 20 before stripping it bare.
    expect(state.players[0].gathered).toBeGreaterThanOrEqual(55);
    expect(state.map.deposits[0]!.amount).toBe(0);
  });
  it("harvests a deposit and delivers credits without browser code", () => {
    const state = createGame();
    const initial = state.players[0].credits;
    advance(state, 1800);
    expect(state.players[0].gathered).toBeGreaterThanOrEqual(100);
    expect(state.players[0].credits).toBeGreaterThan(initial);
    expect(state.map.deposits[0]!.amount).toBeLessThan(9000);
    expect(
      state.entities.find((e) => e.owner === 0 && e.kind === "harvester")!.order
        .type,
    ).toBe("harvest");
  });

  it("reserves queued costs, produces a unit, and refunds canceled unbuilt work", () => {
    const state = createGame(),
      hq = headquarters(state, 0)!;
    state.players[0].credits = 100;
    const command = {
      type: "produce",
      kind: "soldier",
      headquartersId: hq.id,
      playerId: 0,
      tick: 0,
    };
    expect(submitCommand(state, command).ok).toBe(true);
    expect(submitCommand(state, command).ok).toBe(false);
    step(state);
    expect(state.players[0].credits).toBe(10);
    advance(state, 110);
    expect(state.players[0].produced).toBe(1);
    expect(
      state.entities.filter((e) => e.owner === 0 && e.kind === "soldier"),
    ).toHaveLength(4);
    state.players[0].credits = 100;
    submitCommand(state, { ...command, tick: state.tick });
    step(state);
    submitCommand(state, {
      type: "cancel",
      headquartersId: hq.id,
      playerId: 0,
      tick: state.tick,
    });
    step(state);
    expect(hq.queue).toHaveLength(0);
    expect(state.players[0].credits).toBe(99);
  });

  it.each([
    [100, 90], // Waiting behind another item.
    [49, 44], // Partial progress rounds down.
    [0, 0], // Finished, waiting for a free exit.
  ])(
    "quotes and pays the same refund at %i ticks remaining",
    (remaining, refund) => {
      const state = createGame();
      const hq = headquarters(state, 0)!;
      const item = {
        id: state.nextProductionId++,
        kind: "soldier" as const,
        total: 100,
        remaining,
      };
      hq.queue.push(item);
      const before = state.players[0].credits;
      expect(productionRefund(item)).toBe(refund);
      expect(
        submitCommand(state, {
          type: "cancel",
          headquartersId: hq.id,
          playerId: 0,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      step(state);
      expect(hq.queue).toHaveLength(0);
      expect(state.players[0].credits - before).toBe(refund);
    },
  );

  it("computer opponent harvests, produces, and launches an attack", () => {
    const state = createGame(),
      ai = new SkirmishOpponent();
    let attack = false;
    for (let i = 0; i < 2400; i++) {
      for (const command of ai.commands(state, 1)) {
        if (command.type === "attack-move") attack = true;
        submitCommand(state, command);
      }
      step(state);
    }
    expect(state.players[1].gathered).toBeGreaterThan(0);
    expect(state.players[1].produced).toBeGreaterThan(3);
    expect(attack).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  createGame,
  distance,
  dronesReady,
  headquarters,
  observe,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE } from "@bac/shared";
import {
  baseBlastRetreat,
  droneTarget,
  SkirmishOpponent,
} from "@bac/computer-ai";
describe("opponent scenarios", () => {
  it("a player can win by expanding the economy, defending, and assembling an assault", () => {
    const state = createGame(),
      opponent = new SkirmishOpponent();
    let offensive = false;
    for (let i = 0; i < 18000 && state.outcome === "playing"; i++) {
      for (const command of opponent.commands(state, 1))
        submitCommand(state, command);
      // Like a human, the player pulls back from a Base Blast once it has
      // noticed the charge (the opponent fires one when its base is under
      // siege, #219), then resumes the orders below after it has gone off.
      const retreat = baseBlastRetreat(state, 0);
      if (retreat) {
        for (const command of retreat) submitCommand(state, command);
        step(state);
        continue;
      }
      if (state.tick % 20 === 0) {
        const hq = headquarters(state, 0)!;
        // Armor classes (#146) make Sentinel rifles weak against Tanks, so the
        // scripted player fields the counter too: Tanks alongside Sentinels.
        const army = state.entities.filter(
          (e) => e.owner === 0 && (e.kind === "soldier" || e.kind === "tank"),
        );
        const count = (kind: string) =>
          state.entities.filter((e) => e.owner === 0 && e.kind === kind)
            .length + hq.queue.filter((p) => p.kind === kind).length;
        if (hq.queue.length < 2)
          submitCommand(state, {
            type: "produce",
            playerId: 0,
            tick: state.tick,
            headquartersId: hq.id,
            kind:
              count("harvester") < 3
                ? "harvester"
                : count("tank") * 3 < count("soldier")
                  ? "tank"
                  : "soldier",
          });
        // Assemble the defenders and focus the nearest approaching Sentinel.
        // Both teams can now leave their rally flag with a full mobile army.
        if (!offensive && army.length) {
          const threat = state.entities
            .filter(
              (e) =>
                e.owner === 1 &&
                e.kind === "soldier" &&
                distance(e, hq.rally) < 8 * TILE,
            )
            .sort(
              (a, b) =>
                distance(a, hq.rally) - distance(b, hq.rally) || a.id - b.id,
            )[0];
          const squad = {
            tick: state.tick,
            playerId: 0,
            entityIds: army
              .filter(
                (e) =>
                  !threat ||
                  e.order.type !== "attack" ||
                  e.order.targetId !== threat.id,
              )
              .map((e) => e.id),
          };
          if (threat && squad.entityIds.length)
            submitCommand(state, {
              ...squad,
              type: "attack",
              targetId: threat.id,
            });
          else if (!threat && army.length >= 9 && state.tick % 400 === 0)
            submitCommand(state, {
              ...squad,
              type: "attack-move",
              destination: hq.rally,
            });
        }
        // Strike drones (#159): the player has the same renewable stock and
        // uses it the way the opponent does, from what it observes.
        const seen = observe(state, 0);
        const strike = dronesReady(seen, 0) > 0 ? droneTarget(seen, 0) : null;
        if (strike)
          submitCommand(state, {
            type: "launch-drone",
            playerId: 0,
            tick: state.tick,
            headquartersId: hq.id,
            ...strike,
          });
        if (army.length >= 25) offensive = true;
        if (offensive && state.tick % 100 === 0) {
          const target = headquarters(state, 1)!;
          submitCommand(state, {
            type: "attack-move",
            playerId: 0,
            tick: state.tick,
            entityIds: army.map((e) => e.id),
            destination: { x: target.x - 3500, y: target.y },
          });
        }
      }
      step(state);
    }
    expect(state.outcome).toBe("blue");
    expect(state.players[0].gathered).toBeGreaterThan(3000);
    // The assault did meet the opponent's Base Blast, and still won.
    expect(state.baseBlasts.map((blast) => blast.owner)).toContain(1);
  }, 30000);

  it("can finish a complete headless skirmish through normal orders", () => {
    const state = createGame();
    // A deterministic player builds an assault, then targets the opposing base.
    const ai = new SkirmishOpponent();
    for (let i = 0; i < 18000 && state.outcome === "playing"; i++) {
      for (const owner of [0, 1] as const)
        for (const command of ai.commands(state, owner))
          submitCommand(state, command);
      if (state.tick % 600 === 0 && state.tick > 2400) {
        const soldiers = state.entities
          .filter((e) => e.owner === 0 && e.kind === "soldier")
          .map((e) => e.id);
        const enemy = headquarters(state, 1);
        if (enemy && soldiers.length)
          submitCommand(state, {
            type: "attack",
            tick: state.tick,
            playerId: 0,
            entityIds: soldiers,
            targetId: enemy.id,
          });
      }
      step(state);
    }
    expect(state.outcome).not.toBe("playing");
    expect(state.tick).toBeGreaterThan(1800);
  }, 60000);
});

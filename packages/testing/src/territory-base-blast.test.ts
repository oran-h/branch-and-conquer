import { describe, expect, it } from "vitest";
import { BASE_BLAST_CHARGE_TICKS, TERRITORY, tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  spawnEntity,
  step,
  tileOf,
} from "@bac/simulation";

describe("Base Blast and territory update order", () => {
  it.each([0, 1] as const)(
    "player %i cannot capture with a unit killed on the update tick",
    (blastOwner) => {
      for (const detonates of [true, false]) {
        const state = createGame();
        state.entities = state.entities.filter(
          (e) => e.kind === "headquarters",
        );
        const hq = headquarters(state, blastOwner)!;
        const home = tileOf(hq);
        const x = home.tileX + (blastOwner === 0 ? 5 : -5),
          y = home.tileY;
        const index = y * state.map.width + x;
        const attacker = spawnEntity(
          state,
          "soldier",
          blastOwner === 0 ? 1 : 0,
          tileCenter(x, y),
        );
        attacker.order = { type: "idle" };
        attacker.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
        state.territory!.owner[index] = -1;
        state.territory!.progress[index] =
          (blastOwner === 0 ? -1 : 1) * (TERRITORY.neutralThreshold - 1);
        state.tick = BASE_BLAST_CHARGE_TICKS;
        state.baseBlasts = [
          {
            owner: blastOwner,
            headquartersId: hq.id,
            startTick: detonates ? 1 : 2,
          },
        ];
        step(state);
        expect(attacker.health > 0).toBe(!detonates);
        expect(state.territory!.owner[index]).toBe(
          detonates ? -1 : attacker.owner,
        );
      }
    },
  );
});

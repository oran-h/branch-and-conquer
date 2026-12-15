import { expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  createGame,
  observe,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
} from "@bac/simulation";
import { withGarrisonPlan } from "../../computer-ai/src/garrisons";

it.each([0, 1] as const)(
  "owner %i uses observed legal entry and evacuation without overriding its approach",
  (owner) => {
    const state = createGame(632);
    state.tick = 1200;
    state.entities = state.entities.filter(
      (unit) => unit.kind === "headquarters",
    );
    state.map.terrain.fill(0);
    state.map.elevation!.fill(0);
    const troops = Array.from({ length: 6 }, (_, i) =>
      spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(29 + (i % 3), i < 3 ? 5 : 3),
      ),
    );
    // A hidden strongpoint does not enter the plan.
    state.explored[owner].fill(0);
    expect(withGarrisonPlan(observe(state, owner), owner, [])).toEqual([]);
    state.explored[owner].fill(1);
    const plan = withGarrisonPlan(observe(state, owner), owner, []);
    const entry = plan.find((command) => command.type === "enter-garrison")!;
    expect(entry).toBeDefined();
    expect(validateCommand(state, entry).ok).toBe(true);
    submitCommand(state, entry);
    step(state);
    expect(state.garrisons![0]!.occupants).toHaveLength(3);
    state.garrisons![0]!.health = 150;
    const exit = withGarrisonPlan(observe(state, owner), owner, []).find(
      (command) => command.type === "exit-garrison",
    )!;
    expect(exit).toBeDefined();
    expect(validateCommand(state, exit).ok).toBe(true);
    submitCommand(state, exit);
    step(state);
    expect(state.garrisons![0]!.occupants).toHaveLength(0);
    expect(state.entities.filter((unit) => troops.includes(unit))).toHaveLength(
      6,
    );
  },
);

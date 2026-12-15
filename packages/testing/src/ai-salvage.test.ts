import { describe, expect, it } from "vitest";
import { SkirmishOpponent, WATCHTOWER_FROM_TICK } from "@bac/computer-ai";
import { tileCenter } from "@bac/content";
import {
  createGame,
  headquarters,
  spawnEntity,
  submitCommand,
} from "@bac/simulation";
import type { Difficulty } from "@bac/shared";

const RED = 1;

describe("AI Harvester parity and crystal salvage collection (#912)", () => {
  it("recognizes an idle Heavy Harvester on Normal and assigns it to an open deposit", () => {
    const state = createGame(1, "verdant-divide");
    state.difficulty = "normal";
    const hq = headquarters(state, RED)!;
    // Remove starting light harvesters so only a Heavy Harvester remains.
    state.entities = state.entities.filter(
      (e) => !(e.owner === RED && e.kind === "harvester"),
    );
    const heavy = spawnEntity(state, "heavy-harvester", RED, {
      x: hq.x - 2000,
      y: hq.y,
    });
    heavy.order = { type: "idle" };
    const opponent = new SkirmishOpponent();
    const commands = opponent.commands(state, RED);
    const harvest = commands.find(
      (c) => c.type === "harvest" && c.entityIds.includes(heavy.id),
    );
    expect(harvest).toBeDefined();
    expect(submitCommand(state, harvest!)).toEqual({ ok: true });
  });

  for (const difficulty of ["normal", "hard"] as Difficulty[]) {
    it(`assigns an idle Harvester to an observed salvage pile on ${difficulty} and ignores unseen salvage`, () => {
      const state = createGame(1, "verdant-divide");
      state.difficulty = difficulty;
      const harvester = state.entities.find(
        (e) => e.owner === RED && e.kind === "harvester",
      )!;
      harvester.order = { type: "idle" };
      // Place an observed salvage pile right beside the Harvester (closer than any field).
      const visibleSalvage = {
        id: 9001,
        x: harvester.x + 500,
        y: harvester.y,
        amount: 100,
        salvage: true as const,
      };
      // Also place an unseen salvage pile far inside unexplored enemy territory.
      const hiddenSalvage = {
        id: 9002,
        x: tileCenter(4, 4).x,
        y: tileCenter(4, 4).y,
        amount: 100,
        salvage: true as const,
      };
      state.map.deposits.push(visibleSalvage, hiddenSalvage);

      const opponent = new SkirmishOpponent();
      const commands = opponent.commands(state, RED);
      const harvest = commands.find(
        (c) => c.type === "harvest" && c.entityIds.includes(harvester.id),
      );
      expect(harvest).toBeDefined();
      if (harvest?.type === "harvest") {
        expect(harvest.depositId).toBe(visibleSalvage.id);
        expect(harvest.depositId).not.toBe(hiddenSalvage.id);
      }
      expect(submitCommand(state, harvest!)).toEqual({ ok: true });
    });
  }
});

describe("Hard AI parity with Normal tactical planners", () => {
  it("builds an Observation Tower from surplus once the economy is running", () => {
    const state = createGame(1, "verdant-divide");
    state.difficulty = "hard";
    state.tick = WATCHTOWER_FROM_TICK;
    const hq = headquarters(state, RED)!;
    for (let i = 0; i < 3; i++)
      spawnEntity(state, "harvester", RED, {
        x: hq.x - 1000,
        y: hq.y + i * 500,
      });
    for (let i = 0; i < 6; i++)
      spawnEntity(state, "soldier", RED, {
        x: hq.x - 2000,
        y: hq.y + i * 400,
      });
    // Already have max turrets so turret planner does not consume the build slot.
    for (let i = 0; i < 2; i++) {
      const turret = spawnEntity(state, "turret", RED, {
        x: hq.x - 3000,
        y: hq.y - 2000 + i * 2000,
      });
      turret.construction = 0;
    }
    state.players[RED].credits = 2000;

    const opponent = new SkirmishOpponent();
    const commands = opponent.commands(state, RED);
    const tower = commands.find(
      (c) => c.type === "build" && c.buildingKind === "observation-tower",
    );
    expect(tower).toBeDefined();
    expect(submitCommand(state, tower!)).toEqual({ ok: true });
  });

  it("scrambles AA defenders against an enemy Attack Helicopter threatening home on Hard", () => {
    const state = createGame(1, "verdant-divide");
    state.difficulty = "hard";
    const hq = headquarters(state, RED)!;
    const flak = spawnEntity(state, "flak-truck", RED, {
      x: hq.x,
      y: hq.y + 3000,
    });
    const enemyHeli = spawnEntity(state, "aircraft", 0, {
      x: hq.x - 5000,
      y: hq.y,
    });
    const opponent = new SkirmishOpponent();
    const commands = opponent.commands(state, RED);
    const aaOrder = commands.find(
      (c) =>
        (c.type === "attack" &&
          c.targetId === enemyHeli.id &&
          c.entityIds.includes(flak.id)) ||
        (c.type === "attack-move" && c.entityIds.includes(flak.id)),
    );
    expect(aaOrder).toBeDefined();
    expect(submitCommand(state, aaOrder!)).toEqual({ ok: true });
  });
});

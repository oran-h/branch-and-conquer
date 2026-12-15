import { expect, it } from "vitest";
import { NavalOpponent } from "@bac/computer-ai";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { tileCenter } from "@bac/content";
import type { GameCommand } from "@bac/shared";

it.each([0, 1] as const)(
  "player %i keeps the landing Gunboat out of the mixed fleet's orders",
  (owner) => {
    const state = createGame(653, undefined, "naval");
    state.players[owner].credits = 5000;
    const tile = (x: number, y: number) =>
      tileCenter(owner === 0 ? x : 71 - x, owner === 0 ? y : 47 - y);
    spawnEntity(state, "port", owner, tile(18, 20));
    const carrier = spawnEntity(state, "gunboat", owner, tile(19, 24));
    const raider = spawnEntity(state, "jet-ski", owner, tile(30, 24));
    const heavy = spawnEntity(state, "warship", owner, tile(31, 24));
    const commands = new NavalOpponent().commands(state, owner);
    expect(commands.find((command) => command.type === "board")).toMatchObject({
      transportId: carrier.id,
    });
    const fleetOrders = commands.filter(
      (
        command,
      ): command is Extract<GameCommand, { type: "patrol" | "attack-move" }> =>
        command.type === "patrol" || command.type === "attack-move",
    );
    expect(
      fleetOrders.some((command) => command.entityIds.includes(raider.id)),
    ).toBe(true);
    expect(
      fleetOrders.some((command) => command.entityIds.includes(heavy.id)),
    ).toBe(true);
    expect(
      fleetOrders.every((command) => !command.entityIds.includes(carrier.id)),
    ).toBe(true);
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
  },
);

it.each([0, 1] as const)(
  "player %i's naval opponent lands, establishes island income, and attacks the enemy coast legally",
  (owner) => {
    const state = createGame(653, undefined, "naval");
    state.difficulty = owner === 0 ? "normal" : "hard";
    state.players[owner].credits = 5000;
    const port = owner === 0 ? tileCenter(18, 20) : tileCenter(53, 27);
    spawnEntity(state, "port", owner, port);
    spawnEntity(
      state,
      "gunboat",
      owner,
      owner === 0 ? tileCenter(19, 24) : tileCenter(52, 23),
    );
    const ai = new NavalOpponent();
    let carried = false,
      islandIncome = false,
      landedEnemy = false;
    for (let i = 0; i < 4500 && state.outcome === "playing"; i++) {
      const commands = ai.commands(state, owner);
      for (const command of commands)
        expect(submitCommand(state, command)).toEqual({ ok: true });
      step(state);
      carried ||= state.entities.some(
        (e) => e.owner === owner && !!e.passengers?.length,
      );
      islandIncome ||= state.events.some(
        (e) =>
          e.type === "delivered" &&
          e.owner === owner &&
          e.receiverKind === "port",
      );
      landedEnemy ||= state.entities.some(
        (e) =>
          e.owner === owner &&
          e.kind === "soldier" &&
          (owner === 0 ? e.x > 53_000 : e.x < 19_000),
      );
      if (carried && islandIncome && landedEnemy) break;
    }
    expect(carried).toBe(true);
    expect(islandIncome).toBe(true);
    expect(landedEnemy).toBe(true);
    const resumed = restore(serialize(state));
    expect(ai.commands(resumed, owner)).toEqual(ai.commands(state, owner));
  },
  30_000,
);

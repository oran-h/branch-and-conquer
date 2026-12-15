import { expect, it } from "vitest";
import { NavalOpponent } from "@bac/computer-ai";
import { DEFINITIONS, NAVAL_ISLAND_PORT_SITES, tileCenter } from "@bac/content";
import type { PlayerId } from "@bac/shared";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function beachhead(owner: PlayerId) {
  const state = createGame(653, undefined, "naval");
  state.players[owner].credits = 5000;
  const tile = (x: number, y: number) =>
    tileCenter(owner === 0 ? x : 71 - x, owner === 0 ? y : 47 - y);
  const home = spawnEntity(state, "port", owner, tile(18, 20));
  spawnEntity(state, "harvester", owner, tile(10, 22));
  const soldier = state.entities.find(
    (entity) => entity.owner === owner && entity.kind === "soldier",
  )!;
  Object.assign(soldier, tile(34, 24));
  const boat = spawnEntity(state, "gunboat", owner, tile(31, 24));
  for (let i = 0; i < 100; i++) step(state);
  const site = NAVAL_ISLAND_PORT_SITES[owner];
  return { state, home, boat, soldier, site, tile };
}

it.each([
  { owner: 0, portBuilt: false },
  { owner: 1, portBuilt: false },
  { owner: 0, portBuilt: true },
  { owner: 1, portBuilt: true },
] as const)(
  "player $owner develops island income after losing its last carrier (Port built: $portBuilt)",
  ({ owner, portBuilt }) => {
    const { state, boat, site } = beachhead(owner);
    if (portBuilt)
      spawnEntity(state, "port", owner, tileCenter(site.tileX, site.tileY));
    boat.health = 0;
    step(state);
    while (state.tick % 20 !== 0) step(state);
    expect(state.entities.some((entity) => entity.kind === "gunboat")).toBe(
      false,
    );
    const ai = new NavalOpponent();
    const commands = ai.commands(state, owner);
    expect(ai.commands(restore(serialize(state)), owner)).toEqual(commands);
    expect(commands).toContainEqual(
      portBuilt
        ? expect.objectContaining({ type: "produce", kind: "harvester" })
        : expect.objectContaining({
            type: "build",
            buildingKind: "port",
            ...site,
          }),
    );
    let paid = false;
    for (let i = 0; i < DEFINITIONS.port.buildTicks + 800; i++) {
      for (const command of ai.commands(state, owner))
        expect(submitCommand(state, command)).toEqual({ ok: true });
      step(state);
      paid ||= state.events.some(
        (event) =>
          event.type === "delivered" &&
          event.owner === owner &&
          event.receiverKind === "port",
      );
      if (paid) break;
    }
    expect(paid).toBe(true);
  },
);

it.each([0, 1] as const)(
  "player %i replaces ships instead of reserving forever for a blocked island site",
  (owner) => {
    const { state, home, boat, site } = beachhead(owner);
    spawnEntity(
      state,
      "port",
      owner === 0 ? 1 : 0,
      tileCenter(site.tileX, site.tileY),
    );
    boat.health = 0;
    step(state);
    while (state.tick % 100 !== 0) step(state);
    const commands = new NavalOpponent().commands(state, owner);
    expect(commands).toContainEqual(
      expect.objectContaining({
        type: "produce",
        headquartersId: home.id,
        kind: "jet-ski",
      }),
    );
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    expect(home.queue[0]?.kind).toBe("jet-ski");
  },
);

it.each([0, 1] as const)(
  "player %i saves for an affordable island plan and keeps buying ships while the island queue is busy",
  (owner) => {
    const { state, home, boat, site } = beachhead(owner);
    boat.health = 0;
    step(state);
    while (state.tick % 100 !== 0) step(state);
    const ai = new NavalOpponent();
    state.players[owner].credits = DEFINITIONS.port.cost - 1;
    const saving = ai.commands(state, owner);
    expect(
      saving.some(
        (command) => command.type === "produce" || command.type === "build",
      ),
    ).toBe(false);
    expect(ai.commands(restore(serialize(state)), owner)).toEqual(saving);
    state.players[owner].credits = 5000;
    const build = ai
      .commands(state, owner)
      .find((command) => command.type === "build")!;
    expect(build).toMatchObject({ buildingKind: "port", ...site });
    expect(submitCommand(state, build)).toEqual({ ok: true });
    for (let i = 0; i <= DEFINITIONS.port.buildTicks; i++) step(state);
    while (state.tick % 100 !== 0) step(state);
    const island = state.entities.find(
      (entity) => entity.kind === "port" && entity.id !== home.id,
    )!;
    expect(
      submitCommand(state, {
        playerId: owner,
        tick: state.tick,
        type: "produce",
        headquartersId: island.id,
        kind: "gunboat",
      }),
    ).toEqual({ ok: true });
    step(state);
    while (state.tick % 20 !== 0) step(state);
    const commands = ai.commands(state, owner);
    expect(commands).toContainEqual(
      expect.objectContaining({
        type: "produce",
        headquartersId: home.id,
        kind: "jet-ski",
      }),
    );
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
  },
);

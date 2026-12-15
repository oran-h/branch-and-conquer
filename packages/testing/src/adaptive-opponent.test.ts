import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import { tileCenter } from "@bac/content";
import { TILE, type PlayerId } from "@bac/shared";
import {
  createGame,
  distance,
  headquarters,
  other,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

const layouts = ["Verdant Divide", "split lanes"] as const;
type Layout = (typeof layouts)[number];
const cases = layouts.flatMap((layout) =>
  ([0, 1] as const).map((owner) => ({ layout, owner })),
);

function scenario(layout: Layout, owner: PlayerId) {
  const state = createGame();
  const home = headquarters(state, owner)!;
  const enemy = headquarters(state, other(owner))!;
  const front = owner === 0 ? 1 : -1;
  const side = layout === "Verdant Divide" ? -1 : 1;
  state.entities = state.entities.filter(
    (entity) => entity.owner === owner || entity.id === enemy.id,
  );
  if (layout === "split lanes") {
    // Point-symmetric barriers and off-axis resources exercise a different approach.
    for (let y = 4; y < state.map.height - 4; y++)
      if (y < 11 || y > 16)
        for (const x of [18, 21])
          state.map.terrain[y * state.map.width + x] = 1;
    for (const deposit of state.map.deposits) {
      deposit.y = state.map.height * TILE - deposit.y;
    }
  }
  state.explored[owner].fill(1);
  state.players[owner].credits = 1000;
  const ai = new SkirmishOpponent();
  return { state, home, enemy, front, side, ai };
}

describe.each(cases)("$layout, player $owner", ({ layout, owner }) => {
  it("presses before the usual assault only on a reachable flank the scout can see", () => {
    const { state, home, enemy, side, ai } = scenario(layout, owner);
    const scout = state.entities.find(
      (e) => e.owner === owner && e.kind === "soldier",
    )!;
    scout.x = enemy.x;
    scout.y = enemy.y + side * 6 * TILE;
    const approach = { x: enemy.x, y: enemy.y + side * 3 * TILE };
    for (let i = 0; i < 2; i++)
      spawnEntity(state, "soldier", owner, {
        x: home.x + (owner === 0 ? 4 : -4) * TILE,
        y: home.y + i * TILE,
      });
    // The default seed gives owner 1 an earlier first pressure (1000 - 80 =
    // 920) and owner 0 a later one (1000 + 80 = 1080). The early-flank branch
    // only runs on ticks divisible by 200, so its first active tick is 1000
    // for owner 1 and 1200 for owner 0, before the regular 1800-tick wave
    // (issue #344).
    state.tick = owner === 1 ? 1000 : 1200;
    const assault = () =>
      ai
        .commands(state, owner)
        .find((c) => c.type === "attack-move" && c.entityIds.length >= 5);
    expect(assault()).toMatchObject({ destination: approach });
    const unscouted = restore(serialize(state));
    unscouted.explored[owner].fill(0);
    expect(ai.commands(unscouted, owner)).not.toContainEqual(assault());
    const separated = restore(serialize(state));
    for (let row = 0; row < separated.map.height; row++)
      separated.map.terrain[row * separated.map.width + 20] = 1;
    expect(
      ai
        .commands(separated, owner)
        .some((c) => c.type === "attack-move" && c.entityIds.length >= 5),
    ).toBe(false);
    const x = Math.floor(approach.x / TILE);
    const y = Math.floor(approach.y / TILE);
    state.map.terrain[y * state.map.width + x] = 1;
    expect(assault()).toBeUndefined();
  });

  it("escorts a threatened worker and keeps the reserve near the economy when the raider leaves", () => {
    const { state, home, enemy, front, ai } = scenario(layout, owner);
    const worker = state.entities.find(
      (e) => e.owner === owner && e.kind === "harvester",
    )!;
    Object.assign(worker, {
      x: home.x + front * 8 * TILE,
      y: home.y,
      order: { type: "idle" },
    });
    const raider = spawnEntity(state, "soldier", other(owner), {
      x: worker.x + front * 3 * TILE,
      y: worker.y,
    });
    raider.weapon!.nextAttack = 10_000;
    const escort = ai.commands(state, owner).find((c) => c.type === "escort");
    expect(escort).toMatchObject({ targetId: worker.id });
    expect(escort!.entityIds).toHaveLength(2);
    expect(submitCommand(state, escort).ok).toBe(true);
    step(state);
    Object.assign(
      raider,
      tileCenter(Math.floor(enemy.x / TILE), Math.floor(enemy.y / TILE) + 3),
    );
    for (let i = 0; i < 180; i++) step(state);
    for (const id of escort!.entityIds) {
      const guard = state.entities.find((e) => e.id === id)!;
      expect(guard.order).toEqual({ type: "escort", targetId: worker.id });
      expect(distance(guard, worker)).toBeLessThanOrEqual(2 * TILE);
    }
  });

  it("changes the production choice only after enemy armor is observed", () => {
    const { state, enemy, ai } = scenario(layout, owner);
    const harvester = state.entities.find(
      (entity) => entity.owner === owner && entity.kind === "harvester",
    )!;
    spawnEntity(state, "harvester", owner, {
      x: harvester.x,
      y: harvester.y + TILE,
    });
    const tank = spawnEntity(state, "tank", other(owner), {
      x: enemy.x,
      y: enemy.y + 4 * TILE,
    });
    const tile =
      Math.floor(tank.y / TILE) * state.map.width + Math.floor(tank.x / TILE);
    state.explored[owner][tile] = 0;
    const build = () =>
      ai.commands(state, owner).find((command) => command.type === "produce");
    expect(build()).toMatchObject({ kind: "soldier" });
    state.explored[owner][tile] = 1;
    const command = build();
    expect(command).toMatchObject({ kind: "tank" });
    expect(ai.commands(restore(serialize(state)), owner)).toEqual(
      ai.commands(state, owner),
    );
    expect(submitCommand(state, command).ok).toBe(true);
    step(state);
    expect(headquarters(state, owner)!.queue[0]?.kind).toBe("tank");
  });
});

it.each([0, 1] as const)(
  "keeps home defenders near the base when a raider retreats (player %i)",
  (owner) => {
    const { state, home, enemy, front, ai } = scenario("Verdant Divide", owner);
    const defenders = state.entities.filter(
      (e) => e.owner === owner && e.kind === "soldier",
    );
    for (const guard of defenders) guard.y += 4 * TILE;
    const raider = spawnEntity(state, "soldier", other(owner), {
      x: home.x + front * 5 * TILE,
      y: home.y,
    });
    raider.weapon!.nextAttack = 10_000;
    const orders = ai
      .commands(state, owner)
      .filter((command) => command.type !== "produce");
    expect(orders.length).toBeGreaterThan(0);
    expect(
      orders.every(
        (command) =>
          command.type === "move" &&
          distance(command.destination, home.rally) === 0,
      ),
    ).toBe(true);
    for (const order of orders)
      expect(submitCommand(state, order).ok).toBe(true);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: other(owner),
        tick: 0,
        entityIds: [raider.id],
        destination: { x: enemy.x - front * 4 * TILE, y: enemy.y },
      }).ok,
    ).toBe(true);
    for (let i = 0; i < 380; i++) {
      step(state);
      for (const guard of defenders)
        expect(distance(guard, home)).toBeLessThan(9 * TILE);
    }
    expect(distance(raider, home)).toBeGreaterThan(15 * TILE);
  },
);

it("keeps the guards separate when the rest of the army launches its assault", () => {
  const { state, home, enemy, front, ai } = scenario("Verdant Divide", 1);
  for (const unit of state.entities.filter(
    (entity) => entity.owner === 1 && entity.kind === "soldier",
  ))
    unit.y += 4 * TILE;
  for (let i = 0; i < 4; i++)
    spawnEntity(state, "soldier", 1, {
      x: home.x + front * 10 * TILE,
      y: home.y + i * TILE,
    });
  spawnEntity(state, "soldier", 0, { x: home.x + front * 5 * TILE, y: home.y });
  state.tick = 1800;
  const orders = ai
    .commands(state, 1)
    .flatMap((command) =>
      command.type === "move" || command.type === "attack-move"
        ? [{ destination: command.destination, entityIds: command.entityIds }]
        : [],
    );
  const assault = orders.find(
    (command) => distance(command.destination, enemy) === 0,
  );
  expect(assault?.entityIds.length).toBeGreaterThanOrEqual(4);
  const defensive = orders.filter(
    (command) => distance(command.destination, home.rally) === 0,
  );
  expect(defensive[0]?.entityIds).toHaveLength(2);
  for (const guardId of defensive.flatMap((command) => command.entityIds))
    expect(assault?.entityIds).not.toContain(guardId);
});

it("Normal's seeded early gate holds owner 0 at tick 1000 and fires at 1200", () => {
  const { state, home, enemy, side, ai } = scenario("Verdant Divide", 0);
  const scout = state.entities.find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!;
  scout.x = enemy.x;
  scout.y = enemy.y + side * 6 * TILE;
  const approach = { x: enemy.x, y: enemy.y + side * 3 * TILE };
  for (let i = 0; i < 2; i++)
    spawnEntity(state, "soldier", 0, {
      x: home.x + 4 * TILE,
      y: home.y + i * TILE,
    });
  const earlyAssault = () =>
    ai
      .commands(state, 0)
      .find(
        (c) =>
          c.type === "attack-move" &&
          c.entityIds.length >= 5 &&
          c.destination.x === approach.x &&
          c.destination.y === approach.y,
      );

  // Default seed 2026 gives owner 0 offset +80: the real gate opens at 1080,
  // so the first active tick is 1200. The old fixed gate at 1000 would have
  // issued this same assault one tick window too early.
  state.tick = 1000;
  expect(earlyAssault()).toBeUndefined();
  state.tick = 1200;
  expect(earlyAssault()).toMatchObject({ destination: approach });
});

import { expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import type { PlayerId } from "@bac/shared";
import {
  canAttackGarrison,
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { productionGroupOf } from "../../../apps/web/src/ui/production-groups";
import { exploreAll } from "./explore";

it.each([0, 1] as const)(
  "fires a stationary infantry-only cone for owner %i",
  (owner) => {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    state.map.terrain.fill(0);
    // The open field has no bridge tiles, so no bridge spans (#594).
    state.bridges = [];
    state.map.elevation!.fill(0);
    const origin = tileCenter(25, 22);
    const trooper = spawnEntity(state, "flame-trooper", owner, origin);
    const enemy = owner === 0 ? 1 : 0;
    const position = (dx: number, dy: number) => ({
      x: origin.x + dx,
      y: origin.y + dy,
    });
    const target = spawnEntity(state, "soldier", enemy, position(1000, 0));
    const inside = spawnEntity(state, "soldier", enemy, position(1550, 800));
    const outside = spawnEntity(state, "soldier", enemy, position(1400, 900));
    const far = spawnEntity(state, "soldier", enemy, position(1986, 0));
    const tank = spawnEntity(state, "tank", enemy, position(1450, 0));
    const dog = spawnEntity(state, "attack-dog", enemy, position(1250, -500));
    const ally = spawnEntity(state, "soldier", owner, position(1500, -400));
    for (const unit of [target, inside, outside, far, tank, dog, ally])
      unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;

    const command = { playerId: owner, entityIds: [trooper.id] };
    expect(productionGroupOf("flame-trooper")).toBe("infantry");
    expect(canAttackGarrison(trooper)).toBe(false);
    expect(
      submitCommand(state, {
        ...command,
        type: "attack",
        tick: state.tick,
        targetId: dog.id,
      }).ok,
    ).toBe(false);
    expect(
      submitCommand(state, {
        ...command,
        type: "move",
        tick: state.tick,
        destination: position(-1000, 0),
      }).ok,
    ).toBe(true);
    step(state);
    step(state);
    expect(target.health).toBe(target.maxHealth);
    expect(
      submitCommand(state, {
        ...command,
        type: "attack",
        tick: state.tick,
        targetId: target.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(target.health).toBe(target.maxHealth - 18);
    expect(inside.health).toBe(inside.maxHealth - 18);
    expect(target.burn).toBeDefined();
    expect(inside.burn).toEqual(target.burn);
    for (const unit of [outside, far, tank, dog, ally])
      expect(unit.health).toBe(unit.maxHealth);

    const restored = restore(serialize(state));
    for (let tick = 0; tick < 31; tick++) {
      step(state);
      step(restored);
      expect(hashState(restored)).toBe(hashState(state));
    }
    expect(target.health).toBe(target.maxHealth - 45);
    expect(target.burn!.until - state.tick).toBe(38);
    state.entities = state.entities.filter((unit) => unit.id !== trooper.id);
    for (let tick = 0; tick < 40; tick++) step(state);
    expect(target.health).toBe(target.maxHealth - 57);
    expect(target.burn).toBeUndefined();
    step(state);
    expect(target.health).toBe(target.maxHealth - 57);
  },
);

it("trains the Flame Trooper from the headquarters infantry queue", () => {
  const state = createGame();
  state.players[0].credits = 160;
  const headquarters = state.entities.find(
    (entity) => entity.kind === "headquarters" && entity.owner === 0,
  )!;
  expect(
    submitCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick,
      headquartersId: headquarters.id,
      kind: "flame-trooper",
    }).ok,
  ).toBe(true);
  for (let tick = 0; tick <= 140; tick++) step(state);
  expect(
    state.entities.filter(
      (entity) => entity.kind === "flame-trooper" && entity.owner === 0,
    ),
  ).toHaveLength(1);
});

/** One Flame Trooper burst against three enemy Sentinels, burn included. */
function burstAgainstSquad(owner: PlayerId, offsets: readonly number[]) {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  // The open field has no bridge tiles, so no bridge spans (#594).
  state.bridges = [];
  state.map.elevation!.fill(0);
  const origin = tileCenter(25, 22);
  const trooper = spawnEntity(state, "flame-trooper", owner, origin);
  const enemy: PlayerId = owner === 0 ? 1 : 0;
  const squad = offsets.map((dy) =>
    spawnEntity(state, "soldier", enemy, {
      x: origin.x + 1000,
      y: origin.y + dy,
    }),
  );
  for (const unit of squad) unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
  expect(
    submitCommand(state, {
      type: "attack",
      playerId: owner,
      tick: state.tick,
      entityIds: [trooper.id],
      targetId: squad[0]!.id,
    }).ok,
  ).toBe(true);
  for (let i = 0; i < 5 && squad[0]!.health === squad[0]!.maxHealth; i++)
    step(state);
  state.entities = state.entities.filter((unit) => unit.id !== trooper.id);
  return { state, squad, enemy };
}

const damageTaken = (squad: readonly { health: number; maxHealth: number }[]) =>
  squad.reduce((total, unit) => total + unit.maxHealth - unit.health, 0);

it.each([0, 1] as const)(
  "rewards a spread squad over a clustered one for owner %i",
  (owner) => {
    const clustered = burstAgainstSquad(owner, [0, -300, 300]);
    const spread = burstAgainstSquad(owner, [0, -2500, 2500]);
    for (const { state } of [clustered, spread])
      for (let tick = 0; tick < 45; tick++) step(state);
    // 18 per burst plus 12 from the two-second burn, per Sentinel hit.
    expect(damageTaken(clustered.squad)).toBe(90);
    expect(damageTaken(spread.squad)).toBe(30);
    for (const { squad } of [clustered, spread])
      for (const unit of squad) expect(unit.burn).toBeUndefined();
  },
);

it.each([0, 1] as const)(
  "puts out a burning Sentinel that boards a transport for owner %i",
  (owner) => {
    const { state, squad, enemy } = burstAgainstSquad(owner, [0]);
    const sentinel = squad[0]!;
    expect(sentinel.burn).toBeDefined();
    const transport = spawnEntity(state, "troop-transport", enemy, {
      x: sentinel.x,
      y: sentinel.y + 500,
    });
    transport.order = { type: "idle" };
    expect(
      submitCommand(state, {
        type: "board",
        playerId: enemy,
        tick: state.tick,
        entityIds: [sentinel.id],
        transportId: transport.id,
      }).ok,
    ).toBe(true);
    for (let i = 0; i < 40 && !transport.passengers?.length; i++) step(state);
    expect(transport.passengers).toEqual([sentinel]);
    expect(sentinel.burn).toBeUndefined();
    const health = sentinel.health;
    const restored = restore(serialize(state));
    for (let tick = 0; tick < 45; tick++) {
      step(state);
      step(restored);
    }
    expect(sentinel.health).toBe(health);
    expect(hashState(restored)).toBe(hashState(state));
  },
);

import { expect, it } from "vitest";
import {
  FREEZE_COOLDOWN_TICKS,
  FREEZE_FLIGHT_TICKS,
  FREEZE_IMMUNITY_TICKS,
  FREEZE_TICKS,
  tileCenter,
} from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { exploreAll } from "./explore";

it.each([0, 1] as const)(
  "pauses and resumes a ground unit's order, owner %i",
  (owner) => {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter(
      (unit) => unit.kind === "headquarters",
    );
    state.map.terrain.fill(0);
    const enemy = owner === 0 ? 1 : 0;
    const source = spawnEntity(
      state,
      "cryo-trooper",
      owner,
      tileCenter(25, 22),
    );
    const second = spawnEntity(
      state,
      "cryo-trooper",
      owner,
      tileCenter(25, 23),
    );
    const target = spawnEntity(state, "harvester", enemy, tileCenter(26, 22));
    const shot = {
      type: "freeze-shot" as const,
      playerId: owner,
      trooperId: source.id,
      targetId: target.id,
    };
    const fire = () => submitCommand(state, { ...shot, tick: state.tick });
    step(state);
    const before = hashState(state);
    expect(
      submitCommand(state, { ...shot, tick: state.tick, targetId: source.id })
        .ok,
    ).toBe(false);
    expect(
      submitCommand(state, { ...shot, tick: state.tick, playerId: enemy }).ok,
    ).toBe(false);
    expect(hashState(state)).toBe(before);
    const launch = state.tick;
    expect(fire().ok).toBe(true);
    expect(
      submitCommand(state, { ...shot, tick: state.tick, trooperId: second.id })
        .ok,
    ).toBe(true);
    step(state);
    expect(source.weapon!.nextAttack).toBe(launch + FREEZE_COOLDOWN_TICKS);
    expect(target.frozenUntil).toBeUndefined();
    expect(state.freezeShots).toHaveLength(2);
    state.entities = state.entities.filter((unit) => unit.id !== source.id);
    const inFlight = restore(serialize(state));
    while (state.tick <= launch + FREEZE_FLIGHT_TICKS) {
      step(state);
      step(inFlight);
      expect(hashState(inFlight)).toBe(hashState(state));
    }
    const thaw = launch + FREEZE_FLIGHT_TICKS + FREEZE_TICKS;
    expect(target.frozenUntil).toBe(thaw);
    expect(target.freezeImmuneUntil).toBe(thaw + FREEZE_IMMUNITY_TICKS);
    expect(state.freezeShots).toBeUndefined();
    expect(
      submitCommand(state, {
        type: "move",
        playerId: enemy,
        tick: state.tick,
        entityIds: [target.id],
        destination: tileCenter(29, 22),
      }).ok,
    ).toBe(true);
    const frozen = restore(serialize(state));
    const x = target.x;
    while (state.tick < thaw) {
      step(state);
      step(frozen);
      expect(target.x).toBe(x);
      expect(hashState(frozen)).toBe(hashState(state));
    }
    step(state);
    expect(target.x).toBeGreaterThan(x);
  },
);

it("suppresses combat and shares the immunity boundary with Attack Dog pinning", () => {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  const trooper = spawnEntity(state, "cryo-trooper", 0, tileCenter(25, 22));
  const target = spawnEntity(state, "soldier", 1, tileCenter(26, 22));
  target.weapon!.nextAttack = FREEZE_FLIGHT_TICKS + 1;
  const fire = () =>
    submitCommand(state, {
      type: "freeze-shot",
      playerId: 0,
      tick: state.tick,
      trooperId: trooper.id,
      targetId: target.id,
    });
  step(state);
  expect(fire().ok).toBe(true);
  const freezeTick = state.tick + FREEZE_FLIGHT_TICKS;
  while (state.tick <= freezeTick) step(state);
  const later = spawnEntity(state, "cryo-trooper", 0, tileCenter(25, 23));
  step(state);
  expect(
    submitCommand(state, {
      type: "freeze-shot",
      playerId: 0,
      tick: state.tick,
      trooperId: later.id,
      targetId: target.id,
    }).ok,
  ).toBe(false);
  const dog = spawnEntity(state, "attack-dog", 0, { x: target.x, y: target.y });
  step(state);
  expect(target.pinnedUntil).toBeUndefined();
  expect(target.weapon!.nextAttack).toBe(freezeTick);
  state.entities = state.entities.filter((unit) => unit.id !== dog.id);
  while (state.tick < freezeTick + FREEZE_TICKS) step(state);
  expect(trooper.health).toBe(trooper.maxHealth);
  step(state);
  expect(target.weapon!.nextAttack).toBeGreaterThan(freezeTick + FREEZE_TICKS);
});

it("spends cooldown at launch and drops an in-flight shot if the target disappears", () => {
  const state = exploreAll(createGame());
  const trooper = spawnEntity(state, "cryo-trooper", 0, tileCenter(25, 22));
  const target = spawnEntity(state, "harvester", 1, tileCenter(26, 22));
  step(state);
  const launch = state.tick;
  const credits = state.players[0].credits;
  expect(
    submitCommand(state, {
      type: "freeze-shot",
      playerId: 0,
      tick: launch,
      trooperId: trooper.id,
      targetId: target.id,
    }).ok,
  ).toBe(true);
  step(state);
  state.entities = state.entities.filter((unit) => unit.id !== target.id);
  while (state.tick <= launch + FREEZE_FLIGHT_TICKS) step(state);
  expect(state.freezeShots).toBeUndefined();
  expect(target.frozenUntil).toBeUndefined();
  expect(trooper.weapon!.nextAttack).toBe(launch + FREEZE_COOLDOWN_TICKS);
  expect(state.players[0].credits).toBe(credits);
});

it("keeps moving after an out-of-range click and stops to launch at a valid target", () => {
  const state = exploreAll(createGame());
  const trooper = spawnEntity(state, "cryo-trooper", 0, tileCenter(25, 22));
  const near = spawnEntity(state, "harvester", 1, tileCenter(26, 22));
  const far = spawnEntity(state, "harvester", 1, tileCenter(34, 22));
  expect(
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [trooper.id],
      destination: tileCenter(27, 22),
    }).ok,
  ).toBe(true);
  step(state);
  const fire = (targetId: number) =>
    submitCommand(state, {
      type: "freeze-shot",
      playerId: 0,
      tick: state.tick,
      trooperId: trooper.id,
      targetId,
    });
  expect(fire(far.id)).toMatchObject({
    ok: false,
    reason: expect.stringContaining("out of range"),
  });
  expect(trooper.order.type).toBe("move");
  expect(trooper.weapon!.nextAttack).toBe(0);
  const x = trooper.x;
  expect(fire(near.id)).toEqual({ ok: true });
  step(state);
  expect(trooper.order.type).toBe("idle");
  expect(trooper.x).toBe(x);
  expect(state.freezeShots?.[0]?.targetId).toBe(near.id);
});

it.each([0, 1] as const)(
  "rejects unload at freeze impact and until thaw, transport owner %i",
  (owner) => {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter(
      (unit) => unit.kind === "headquarters",
    );
    state.map.terrain.fill(0);
    const transport = spawnEntity(
      state,
      "troop-transport",
      owner,
      tileCenter(26, 22),
    );
    const passenger = spawnEntity(state, "soldier", owner, tileCenter(26, 22));
    const enemy = owner === 0 ? 1 : 0;
    const source = spawnEntity(
      state,
      "cryo-trooper",
      enemy,
      tileCenter(25, 22),
    );
    expect(
      submitCommand(state, {
        type: "board",
        playerId: owner,
        tick: state.tick,
        entityIds: [passenger.id],
        transportId: transport.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(transport.passengers?.map((unit) => unit.id)).toEqual([
      passenger.id,
    ]);
    const impact = state.tick + FREEZE_FLIGHT_TICKS;
    expect(
      submitCommand(state, {
        type: "freeze-shot",
        playerId: enemy,
        tick: state.tick,
        trooperId: source.id,
        targetId: transport.id,
      }).ok,
    ).toBe(true);
    const unload = () =>
      submitCommand(state, {
        type: "unload",
        playerId: owner,
        tick: state.tick,
        entityIds: [transport.id],
      });
    while (state.tick < impact) step(state);
    // At submission the projectile has not hit. Execution revalidates after impact.
    expect(unload().ok).toBe(true);
    const order = structuredClone(transport.order);
    step(state);
    expect(transport.frozenUntil).toBe(impact + FREEZE_TICKS);
    expect(transport.order).toEqual(order);
    expect(transport.passengers?.map((unit) => unit.id)).toEqual([
      passenger.id,
    ]);
    expect(state.entities).not.toContain(passenger);
    const before = hashState(state);
    expect(unload()).toEqual({
      ok: false,
      reason: "The Troop Transport is frozen.",
    });
    expect(hashState(state)).toBe(before);
    while (state.tick < impact + FREEZE_TICKS) step(state);
    expect(unload().ok).toBe(true);
    step(state);
    expect(transport.passengers).toBeUndefined();
    expect(state.entities).toContain(passenger);
  },
);

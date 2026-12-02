import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  headquarters,
  revealVision,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { advance } from "./index";

const profile = DEFINITIONS["anti-tank-drone"];

function setup(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const drone = spawnEntity(
    state,
    "anti-tank-drone",
    owner,
    tileCenter(15, 11),
  );
  const tank = spawnEntity(
    state,
    "tank",
    owner === 0 ? 1 : 0,
    tileCenter(20, 11),
  );
  tank.weapon!.nextAttack = 1000;
  revealVision(state);
  return { state, drone, tank };
}

function attack(state: GameState, drone: Entity, target: Entity) {
  return submitCommand(state, {
    type: "attack",
    playerId: drone.owner,
    tick: state.tick,
    entityIds: [drone.id],
    targetId: target.id,
  });
}

describe("Anti-Tank Drone", () => {
  it.each([0, 1] as const)(
    "rejects unseen IDs and stops pursuing into the shroud for player %i",
    (owner) => {
      const { state, drone, tank } = setup(owner);
      const visible = { x: tank.x, y: tank.y };
      Object.assign(tank, tileCenter(24, 10));
      expect(attack(state, drone, tank)).toEqual(
        attack(state, drone, { ...tank, id: 99_999 }),
      );
      expect(attack(state, drone, tank).ok).toBe(false);
      Object.assign(tank, visible);
      expect(attack(state, drone, tank).ok).toBe(true);
      step(state);
      expect(drone.order.type).toBe("attack");
      const position = { x: drone.x, y: drone.y };
      Object.assign(tank, tileCenter(24, 10));
      step(state);
      expect(drone).toMatchObject({ ...position, order: { type: "idle" } });
      expect(tank.health).toBe(tank.maxHealth);
    },
  );

  it("costs 500 and completes exactly halfway through a Tank's training time", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const request = {
      type: "produce",
      kind: "anti-tank-drone",
      headquartersId: headquarters(state, 0)!.id,
      playerId: 0,
      tick: state.tick,
    };
    state.players[0].credits = 499;
    expect(submitCommand(state, request).ok).toBe(false);
    state.players[0].credits++;
    expect(submitCommand(state, request).ok).toBe(true);
    const count = () =>
      state.entities.filter((e) => e.kind === "anti-tank-drone").length;
    expect(profile.buildTicks * 2).toBe(DEFINITIONS.tank.buildTicks);
    advance(state, profile.buildTicks - 1);
    expect(state.players[0].credits).toBe(0);
    expect(count()).toBe(0);
    step(state);
    expect(count()).toBe(1);
  });

  it.each([0, 1] as const)(
    "tracks a moving Tank across rock and spends itself only on impact for player %i",
    (owner) => {
      const { state, drone, tank } = setup(owner);
      expect(attack(state, drone, tank).ok).toBe(true);
      advance(state, 10);
      expect(drone.x).toBeGreaterThan(17000);
      expect(tank.health).toBe(tank.maxHealth);
      expect(
        submitCommand(state, {
          type: "move",
          playerId: tank.owner,
          tick: state.tick,
          entityIds: [tank.id],
          destination: tileCenter(22, 10),
        }).ok,
      ).toBe(true);
      const saved = restore(serialize(state));
      advance(state, 45);
      advance(saved, 45);
      expect(serialize(saved)).toBe(serialize(state));
      expect(tank.health).toBe(tank.maxHealth / 2);
      expect(state.entities.some((e) => e.id === drone.id)).toBe(false);
      expect(state.players[owner].lost).toBe(1);
    },
  );

  it("rejects friendly Tanks, friendly infantry and enemy support vehicles", () => {
    const { state, drone, tank } = setup();
    const friendly = spawnEntity(state, "tank", 0, tileCenter(16, 10));
    const ally = spawnEntity(state, "soldier", 0, tileCenter(16, 11));
    const enemy = spawnEntity(
      state,
      "harvester",
      tank.owner,
      tileCenter(18, 10),
    );
    for (const target of [friendly, ally, enemy])
      expect(attack(state, drone, target).ok).toBe(false);
    advance(state, 20);
    expect(drone.order.type).toBe("idle");
  });

  it("cancels on Stop and survives a target disappearing", () => {
    const { state, drone, tank } = setup();
    expect(attack(state, drone, tank).ok).toBe(true);
    step(state);
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [drone.id],
      }).ok,
    ).toBe(true);
    const x = drone.x;
    advance(state, 30);
    expect(drone.x).toBe(x);
    expect(tank.health).toBe(tank.maxHealth);
    expect(attack(state, drone, tank).ok).toBe(true);
    tank.health = 0;
    step(state);
    expect(drone.order.type).toBe("idle");
    expect(drone.health).toBe(profile.health);
  });

  it("can be shot down without damaging its target when escorted by anti-air", () => {
    const { state, drone, tank } = setup();
    const guards = [
      spawnEntity(state, "flak-truck", 1, tileCenter(19, 10)),
      spawnEntity(state, "flak-truck", 1, tileCenter(19, 12)),
    ];
    state.entities = state.entities.filter((e) => e.id !== drone.id);
    state.entities.push(drone); // Defenders act before the drone this tick.
    tank.weapon!.nextAttack = 0;
    expect(attack(state, drone, tank).ok).toBe(true);
    advance(state, 40);
    expect(tank.health).toBe(tank.maxHealth);
    for (const guard of guards) expect(guard.health).toBe(guard.maxHealth);
    expect(state.entities.some((e) => e.id === drone.id)).toBe(false);
  });
});

function queueUnit(state: GameState, kind: "soldier" | "anti-tank-drone") {
  expect(
    submitCommand(state, {
      type: "produce",
      kind,
      playerId: 0,
      tick: state.tick,
      headquartersId: headquarters(state, 0)!.id,
    }).ok,
  ).toBe(true);
}

describe("flight and group order boundaries", () => {
  it("keeps queued air waypoints across arrival and snapshot restore", () => {
    const { state, drone } = setup();
    const first = tileCenter(17, 11);
    const second = tileCenter(18, 10);
    const command = {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [drone.id],
    };
    expect(submitCommand(state, { ...command, destination: first }).ok).toBe(
      true,
    );
    expect(
      submitCommand(state, { ...command, destination: second, queued: true })
        .ok,
    ).toBe(true);
    step(state);
    expect(drone.waypoints).toEqual([{ type: "move", destination: second }]);
    const saved = restore(serialize(state));
    for (
      let i = 0;
      i < 60 && drone.order.type === "move" && drone.waypoints?.length;
      i++
    )
      step(state);
    expect(drone).toMatchObject({
      ...first,
      order: { type: "move", destination: second },
    });
    advance(saved, state.tick - saved.tick);
    advance(saved, 40);
    advance(state, 40);
    expect(drone).toMatchObject({
      ...second,
      order: { type: "idle" },
      waypoints: [],
    });
    expect(serialize(saved)).toEqual(serialize(state));
  });

  it("flies onto rock, passes over a ground unit, and leaves an enemy mine armed", () => {
    const { state, drone } = setup();
    const parkedUnit = spawnEntity(state, "harvester", 1, tileCenter(16, 11));
    parkedUnit.order = { type: "idle" };
    state.mines.push({ owner: 1, tileX: 16, tileY: 11 });
    const destination = tileCenter(17, 11);
    state.map.terrain[11 * state.map.width + 17] = 1;
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [drone.id],
        destination,
      }).ok,
    ).toBe(true);
    advance(state, 20);
    expect(drone).toMatchObject({
      ...destination,
      health: profile.health,
      order: { type: "idle" },
    });
    expect(state.mines).toEqual([{ owner: 1, tileX: 16, tileY: 11 }]);
  });

  it("allows a turret below a hovering drone without redirecting the drone's move", () => {
    const { state, drone } = setup();
    const home = tileOf(headquarters(state, 0)!);
    const tileX = home.tileX + 4,
      tileY = home.tileY;
    const site = tileCenter(tileX, tileY);
    Object.assign(drone, site);
    const order = {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [drone.id],
      destination: site,
    };
    expect(submitCommand(state, order).ok).toBe(true);
    expect(
      submitCommand(state, {
        type: "build",
        playerId: 0,
        tick: state.tick,
        buildingKind: "turret",
        tileX,
        tileY,
      }).ok,
    ).toBe(true);
    step(state);
    expect(state.entities.some((e) => e.kind === "turret")).toBe(true);
    expect(drone).toMatchObject({
      ...site,
      order: { type: "idle" },
    });
  });

  it("uses the same first ground exit even with a drone above it", () => {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const baseline = restore(serialize(state));
    queueUnit(baseline, "soldier");
    advance(baseline, DEFINITIONS.soldier.buildTicks);
    const first = baseline.events.find((e) => e.type === "produced")!.from;
    spawnEntity(state, "anti-tank-drone", 0, first);
    queueUnit(state, "soldier");
    advance(state, DEFINITIONS.soldier.buildTicks);
    expect(state.events.find((e) => e.type === "produced")?.from).toEqual(
      first,
    );
  });

  it.each(["anti-tank-drone", "soldier"] as const)(
    "%s trains but waits to launch when all ground exits are occupied",
    (kind) => {
      const state = createGame();
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.players[0].credits = 1000;
      const hq = headquarters(state, 0)!;
      queueUnit(state, kind);
      step(state);
      const { tileX, tileY } = tileOf(hq);
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) >= 2) {
            const blocker = spawnEntity(
              state,
              "harvester",
              0,
              tileCenter(tileX + dx, tileY + dy),
            );
            blocker.order = { type: "idle" };
          }
      advance(state, DEFINITIONS[kind].buildTicks);
      expect(hq.queue[0]?.remaining).toBe(0);
      expect(state.players[0].produced).toBe(0);
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      step(state);
      expect(hq.queue).toHaveLength(0);
      expect(state.players[0].produced).toBe(1);
    },
  );

  it("leaves the drone and a tank untouched by mixed attack-move without an explicit intercept", () => {
    const { state, drone, tank } = setup();
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(12, 8));
    const start = { x: drone.x, y: drone.y };
    expect(
      submitCommand(state, {
        type: "attack-move",
        playerId: 0,
        tick: state.tick,
        entityIds: [drone.id, sentinel.id],
        destination: tileCenter(15, 8),
      }).ok,
    ).toBe(true);
    advance(state, 50);
    expect(drone).toMatchObject({ ...start, order: { type: "idle" } });
    expect(sentinel.x).toBeGreaterThan(14000);
    expect(tank.health).toBe(tank.maxHealth);
    tank.health = 0;
    expect(attack(state, drone, tank).ok).toBe(false);
  });
});

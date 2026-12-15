import { describe, expect, it } from "vitest";
import { isDroneTarget, isInfantry, tileCenter } from "@bac/content";
import {
  type Entity,
  type EntityKind,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  createGame,
  revealVision,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";

function encounter(owner: PlayerId = 0) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const center = tileCenter(15, 11);
  const enemy: PlayerId = owner === 0 ? 1 : 0;
  const drone = spawnEntity(state, "anti-tank-drone", owner, center);
  revealVision(state);
  function add(
    kind: EntityKind,
    point: Point = center,
    team: PlayerId = enemy,
  ) {
    const entity = spawnEntity(state, kind, team, { x: point.x, y: point.y });
    if (entity.weapon) entity.weapon.nextAttack = 1000;
    return entity;
  }
  function attack(target: Entity) {
    return submitCommand(state, {
      type: "attack",
      tick: state.tick,
      playerId: owner,
      entityIds: [drone.id],
      targetId: target.id,
    });
  }
  return { state, drone, enemy, add, attack };
}

describe("explicit drone attacks on infantry", () => {
  it("does not reveal an unexplored infantry target or splash onto an unexplored neighbor", () => {
    const { state, add, attack } = encounter();
    const target = add("soldier");
    const hidden = add("soldier", tileCenter(16, 11));
    state.explored[0][11 * state.map.width + 16] = 0;
    expect(attack(hidden)).toEqual(attack({ ...hidden, id: 99_999 }));
    expect(attack(hidden).ok).toBe(false);
    expect(attack(target).ok).toBe(true);
    step(state);
    expect(target.health).toBe(27);
    expect(hidden.health).toBe(hidden.maxHealth);
    expect(
      state.events.some((effect) => effect.type === "drone-splash-hit"),
    ).toBe(false);
  });

  it.each([0, 1] as const)(
    "applies a single 75% hit for player %i and survives a snapshot round trip",
    (owner) => {
      const { state, drone, add, attack } = encounter(owner);
      const soldier = add("soldier", tileCenter(18, 11));
      expect(attack(soldier).ok).toBe(true);
      step(state);
      const saved = restore(serialize(state));
      advance(state, 15);
      advance(saved, 15);
      expect(serialize(saved)).toBe(serialize(state));
      expect(soldier.health).toBe(27); // ceil(110 × 0.75) = 83
      expect(state.players[owner].lost).toBe(1);
      expect(state.entities.some((e) => e.id === drone.id)).toBe(false);
      expect(
        state.events.filter((e) => e.type === "drone-impact"),
      ).toHaveLength(1);
      expect(state.events.some((e) => e.type === "drone-splash-hit")).toBe(
        false,
      );
    },
  );

  it("uses each unit's own maximum health, with shields absorbing both direct and splash damage", () => {
    const { state, add, attack } = encounter();
    const target = add("shielded-sentinel");
    target.shield = 30;
    const medic = add("medic");
    medic.health = 80;
    const shieldedNeighbor = add("shielded-sentinel");
    expect(attack(target).ok).toBe(true);
    step(state);
    expect(target).toMatchObject({ shield: 0, health: 57 });
    expect(medic.health).toBe(15); // 80 - 50% of 130
    expect(shieldedNeighbor).toMatchObject({ shield: 45, health: 110 });
  });

  it("includes diagonal tiles, hits only the closest three and breaks ties by ID", () => {
    const { state, add, attack } = encounter();
    const target = add("medic", { x: 15990, y: 11990 });
    const sameTile = add("soldier", { x: 15991, y: 11992 });
    const diagonal = add("soldier", { x: 16005, y: 12005 });
    const tieFirst = add("soldier", { x: 16090, y: 11990 });
    const tieSecond = add("soldier", { x: 15990, y: 12090 });
    const moreDistant = add("soldier", tileCenter(14, 10));
    const outside = add("soldier", { x: 17000, y: 11990 });
    const ally = add("soldier", target, 0);
    const tank = add("tank", target);
    const turret = add("turret", target);
    // Encounter the later ID first in the traversal.
    state.entities = state.entities.filter((e) => e !== tieFirst);
    state.entities.push(tieFirst);
    expect(attack(target).ok).toBe(true);
    advance(state, 3);
    expect(target.health).toBe(32); // ceil(130 × .75) = 98
    for (const victim of [sameTile, diagonal, tieFirst])
      expect(victim.health).toBe(55);
    for (const untouched of [
      tieSecond,
      moreDistant,
      outside,
      ally,
      tank,
      turret,
    ])
      expect(untouched.health).toBe(untouched.maxHealth);
    const hits = state.events.filter((e) => e.type === "drone-splash-hit");
    expect(hits.map((e) => e.to)).toEqual(
      [sameTile, diagonal, tieFirst].map(({ x, y }) => ({ x, y })),
    );
  });

  it("uses tile adjacency even when a diagonal candidate is farther away than a unit two tiles over", () => {
    const { state, add, attack } = encounter();
    const target = add("soldier", { x: 15999, y: 11999 });
    const farDiagonal = add("soldier", { x: 14001, y: 10001 });
    const closerOutside = add("soldier", { x: 17000, y: 11999 });
    expect(attack(target).ok).toBe(true);
    advance(state, 4);
    expect(farDiagonal.health).toBe(55);
    expect(closerOutside.health).toBe(closerOutside.maxHealth);
    expect(
      state.events.filter((e) => e.type === "drone-splash-hit"),
    ).toHaveLength(1);
  });

  it("calculates the neighborhood at impact and never reacquires lost targets", () => {
    const { state, add, drone, attack } = encounter();
    const target = add("soldier", tileCenter(18, 11));
    const formerNeighbor = add("soldier", tileCenter(18, 11));
    const newNeighbor = add("soldier", tileCenter(16, 9));
    expect(attack(target).ok).toBe(true);
    step(state);
    Object.assign(target, tileCenter(15, 9));
    advance(state, 14);
    expect(newNeighbor.health).toBe(55);
    expect(formerNeighbor.health).toBe(formerNeighbor.maxHealth);
    const second = spawnEntity(state, "anti-tank-drone", 0, tileCenter(14, 11));
    expect(
      submitCommand(state, {
        type: "attack",
        tick: state.tick,
        playerId: 0,
        entityIds: [second.id],
        targetId: formerNeighbor.id,
      }).ok,
    ).toBe(true);
    step(state);
    formerNeighbor.health = 0;
    step(state);
    expect(second.order.type).toBe("idle");
    expect(second.health).toBe(second.maxHealth);
    expect(
      state.events
        .filter((e) => e.type === "drone-impact")
        .map((e) => e.entityId),
    ).toEqual([drone.id]);
  });

  it("registers each casualty once and reports damage to the defending player", () => {
    const { state, enemy, add, attack } = encounter();
    const target = add("soldier");
    const neighbor = add("soldier", tileCenter(16, 11));
    target.health = 12;
    neighbor.health = 20;
    expect(attack(target).ok).toBe(true);
    const hits: number[] = [];
    step(state, { owner: enemy, hit: (victim) => hits.push(victim.x) });
    step(state);
    expect(hits).toEqual([target.x, neighbor.x]);
    expect(state.players[enemy].lost).toBe(2);
    expect(state.players[0].lost).toBe(1);
    expect(state.events.filter((e) => e.type === "drone-impact")).toHaveLength(
      1,
    );
    expect(
      state.events.filter((e) => e.type === "drone-splash-hit"),
    ).toHaveLength(1);
  });

  it("a Tank intercept keeps its single-target 50% effect even with infantry on the same tile", () => {
    const { state, add, attack } = encounter();
    const tank = add("tank");
    const soldier = add("soldier");
    expect(attack(tank).ok).toBe(true);
    step(state);
    expect(tank.health).toBe(225);
    expect(soldier.health).toBe(110);
    expect(state.events.some((e) => e.type === "drone-splash-hit")).toBe(false);
  });

  it("idle and attack-move drones do not choose nearby enemy infantry themselves", () => {
    const { state, drone, add } = encounter();
    const soldier = add("soldier");
    advance(state, 3);
    const ally = add("soldier", tileCenter(10, 10), 0);
    expect(
      submitCommand(state, {
        type: "attack-move",
        tick: state.tick,
        playerId: 0,
        entityIds: [drone.id, ally.id],
        destination: tileCenter(10, 9),
      }).ok,
    ).toBe(true);
    advance(state, 3);
    expect(drone.order.type).toBe("idle");
    expect(drone.health).toBe(drone.maxHealth);
    expect(soldier.health).toBe(soldier.maxHealth);
    expect(state.events.some((e) => e.type === "drone-impact")).toBe(false);
  });
});

describe("the Grenadier is infantry for the Drone (#192)", () => {
  it("is classified as infantry, so it is a legal Drone target", () => {
    expect(isInfantry("grenadier")).toBe(true);
    expect(isDroneTarget("grenadier")).toBe(true);
  });

  it.each([0, 1] as const)(
    "intercepts an observed enemy Grenadier for three quarters of its maximum health, for player %i",
    (owner) => {
      const { state, drone, add, attack } = encounter(owner);
      const grenadier = add("grenadier", tileCenter(18, 11));
      expect(attack(grenadier)).toEqual({ ok: true });
      step(state);
      advance(state, 15);
      // ceil(140 × 0.75) = 105
      expect(grenadier.health).toBe(grenadier.maxHealth - 105);
      expect(state.entities.some((e) => e.id === drone.id)).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    "splashes a Grenadier next to an infantry target for half of its maximum health, for player %i",
    (owner) => {
      const { state, add, attack } = encounter(owner);
      const target = add("soldier", tileCenter(18, 11));
      const grenadier = add("grenadier", tileCenter(19, 11));
      expect(attack(target)).toEqual({ ok: true });
      step(state);
      advance(state, 15);
      expect(target.health).toBe(27); // ceil(110 × 0.75) = 83
      // ceil(140 × 0.5) = 70
      expect(grenadier.health).toBe(grenadier.maxHealth - 70);
      expect(
        state.events.some(
          (e) => e.type === "drone-splash-hit" && e.entityId !== undefined,
        ),
      ).toBe(true);
    },
  );
});

describe("the RPG soldier is infantry for the Drone (#237)", () => {
  it("is classified as infantry, so it is a legal Drone target", () => {
    expect(isInfantry("rpg-soldier")).toBe(true);
    expect(isDroneTarget("rpg-soldier")).toBe(true);
  });

  it.each([0, 1] as const)(
    "intercepts an observed enemy RPG soldier for three quarters of its maximum health, for player %i",
    (owner) => {
      const { state, drone, add, attack } = encounter(owner);
      const rpg = add("rpg-soldier", tileCenter(18, 11));
      expect(attack(rpg)).toEqual({ ok: true });
      step(state);
      advance(state, 15);
      // ceil(130 × 0.75) = 98
      expect(rpg.health).toBe(rpg.maxHealth - 98);
      expect(state.entities.some((e) => e.id === drone.id)).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    "splashes an RPG soldier next to an infantry target for half of its maximum health, for player %i",
    (owner) => {
      const { state, add, attack } = encounter(owner);
      const target = add("soldier", tileCenter(18, 11));
      const rpg = add("rpg-soldier", tileCenter(19, 11));
      expect(attack(target)).toEqual({ ok: true });
      step(state);
      advance(state, 15);
      expect(target.health).toBe(27); // ceil(110 × 0.75) = 83
      // ceil(130 × 0.5) = 65
      expect(rpg.health).toBe(rpg.maxHealth - 65);
    },
  );
});

describe("the Machine Gunner is infantry for the Drone (#253)", () => {
  it.each([0, 1] as const)(
    "intercepts an observed enemy Machine Gunner for three quarters of its maximum health, for player %i",
    (owner) => {
      const { state, drone, add, attack } = encounter(owner);
      const gunner = add("machine-gunner", tileCenter(18, 11));
      expect(attack(gunner)).toEqual({ ok: true });
      step(state);
      advance(state, 15);
      // ceil(120 × 0.75) = 90
      expect(gunner.health).toBe(gunner.maxHealth - 90);
      expect(state.entities.some((e) => e.id === drone.id)).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    "splashes a Machine Gunner next to an infantry target for half of its maximum health, for player %i",
    (owner) => {
      const { state, add, attack } = encounter(owner);
      const target = add("soldier", tileCenter(18, 11));
      const gunner = add("machine-gunner", tileCenter(19, 11));
      expect(attack(target)).toEqual({ ok: true });
      step(state);
      advance(state, 15);
      expect(target.health).toBe(27); // ceil(110 × 0.75) = 83
      // ceil(120 × 0.5) = 60
      expect(gunner.health).toBe(gunner.maxHealth - 60);
    },
  );
});

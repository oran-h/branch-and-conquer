import { describe, expect, it } from "vitest";
import { AMBUSH_RADIUS, tileCenter } from "@bac/content";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import {
  createGame,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { applyCommand } from "../../simulation/src/commands/apply-command";
import {
  applyAmbush,
  resolveAmbushes,
} from "../../simulation/src/systems/ambush";

function fixture(owner: PlayerId = 0) {
  const state = createGame(353);
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.map.terrain.fill(0);
  // The terrain no longer has bridge tiles, so it has no bridge spans
  // either (#594); otherwise a snapshot of it is refused on restore.
  state.bridges = [];
  state.map.elevation!.fill(0);
  state.map.vantagePoints = [];
  state.map.deposits = [];
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const units = [
    spawnEntity(state, "soldier", owner, tileCenter(20, 20)),
    spawnEntity(state, "soldier", owner, tileCenter(20, 21)),
  ];
  const enemy = spawnEntity(
    state,
    "tank",
    owner === 0 ? 1 : 0,
    tileCenter(21, 20),
  );
  enemy.weapon!.nextAttack = 1000000;
  const center = tileCenter(24, 20);
  return { state, units, enemy, center, owner };
}

function arm(
  setup: ReturnType<typeof fixture>,
  center = setup.center,
  ids = setup.units.map((unit) => unit.id),
) {
  expect(
    submitCommand(setup.state, {
      type: "set-ambush",
      playerId: setup.owner,
      tick: setup.state.tick,
      entityIds: ids,
      center,
    }),
  ).toEqual({ ok: true });
  step(setup.state);
}

function advance(state: GameState, ticks: number) {
  for (let i = 0; i < ticks; i++) step(state);
}

const shots = (state: GameState, owner: PlayerId) =>
  state.events.filter(
    (event) => event.type === "shot" && event.owner === owner,
  );

describe("one-shot squad ambush", () => {
  it.each([0, 1] as const)(
    "holds player %i's position/fire outside the zone, then releases the whole squad",
    (owner) => {
      const setup = fixture(owner);
      const { state, units, enemy } = setup;
      const starts = units.map((unit) => ({ x: unit.x, y: unit.y }));
      const health = enemy.health;
      arm(setup);
      advance(state, 70);
      expect(enemy.health).toBe(health);
      expect(shots(state, owner)).toEqual([]);
      expect(units.map((unit) => ({ x: unit.x, y: unit.y }))).toEqual(starts);
      expect(units.every((unit) => unit.ambush?.id === 1)).toBe(true);
      enemy.x += TILE;
      const tick = state.tick;
      step(state);
      expect(units.every((unit) => unit.ambush === undefined)).toBe(true);
      expect(shots(state, owner)).toHaveLength(2);
      expect(shots(state, owner).every((event) => event.tick === tick)).toBe(
        true,
      );
      expect(enemy.health).toBeLessThan(health);
      expect(
        state.events.filter((event) => event.type === "ambush-triggered"),
      ).toHaveLength(1);
      advance(state, 5);
      expect(
        state.events.filter((event) => event.type === "ambush-triggered"),
      ).toHaveLength(1);
    },
  );

  it("uses an inclusive integer circle boundary", () => {
    const setup = fixture();
    setup.enemy.x = setup.center.x - AMBUSH_RADIUS - 1;
    arm(setup);
    expect(setup.units.every((unit) => unit.ambush)).toBe(true);
    setup.enemy.x++;
    step(setup.state);
    expect(setup.units.every((unit) => !unit.ambush)).toBe(true);
  });

  it("releases a distant group member while only the in-range watcher fires", () => {
    const setup = fixture();
    setup.units[1]!.x -= 10 * TILE;
    setup.enemy.x += TILE;
    arm(setup);
    expect(setup.units.every((unit) => !unit.ambush)).toBe(true);
    expect(shots(setup.state, 0).map((event) => event.entityId)).toEqual([
      setup.units[0]!.id,
    ]);
  });

  it("deduplicates participant IDs into a single owner-local group", () => {
    const setup = fixture();
    arm(setup, setup.center, [setup.units[0]!.id, setup.units[0]!.id]);
    expect(setup.state.players[0].nextAmbushId).toBe(2);
    expect(setup.units[0]!.ambush?.id).toBe(1);
    expect(setup.units[1]!.ambush).toBeUndefined();
  });

  it("rejects unexplored centers and underground watchers without mutation", () => {
    const setup = fixture();
    setup.state.explored[0][20 * setup.state.map.width + 40] = 0;
    const command = {
      type: "set-ambush",
      playerId: 0,
      tick: 0,
      entityIds: [setup.units[0]!.id],
      center: tileCenter(40, 20),
    };
    const before = serialize(setup.state);
    expect(submitCommand(setup.state, command).ok).toBe(false);
    expect(serialize(setup.state)).toBe(before);
    setup.units[0]!.tunnel = { id: 1, entry: 0, progress: 0 };
    const underground = serialize(setup.state);
    expect(
      submitCommand(setup.state, { ...command, center: setup.center }).ok,
    ).toBe(false);
    expect(serialize(setup.state)).toBe(underground);
  });

  it("ignores dead and underground enemies in the marked zone", () => {
    const setup = fixture();
    arm(setup);
    setup.enemy.x += TILE;
    setup.enemy.health = 0;
    resolveAmbushes(setup.state);
    expect(setup.units.every((unit) => unit.ambush)).toBe(true);
    setup.enemy.health = setup.enemy.maxHealth;
    setup.enemy.tunnel = { id: 1, entry: 0, progress: 0 };
    resolveAmbushes(setup.state);
    expect(setup.units.every((unit) => unit.ambush)).toBe(true);
  });

  it("revalidates delayed orders atomically after participant death, including restored pending work", () => {
    const setup = fixture();
    expect(
      submitCommand(setup.state, {
        type: "set-ambush",
        playerId: 0,
        tick: 2,
        entityIds: setup.units.map((unit) => unit.id),
        center: setup.center,
      }).ok,
    ).toBe(true);
    setup.units[0]!.health = 0;
    step(setup.state);
    const copy = restore(serialize(setup.state));
    advance(setup.state, 3);
    advance(copy, 3);
    expect(setup.units[1]!.ambush).toBeUndefined();
    expect(setup.state.players[0].nextAmbushId).toBeUndefined();
    expect(hashState(copy)).toBe(hashState(setup.state));
  });

  it("replaces an armed group with Hold Position and preserves the laboratory command boundary", () => {
    const setup = fixture();
    arm(setup);
    expect(
      submitCommand(setup.state, {
        type: "hold-position",
        playerId: 0,
        tick: setup.state.tick,
        entityIds: setup.units.map((unit) => unit.id),
      }).ok,
    ).toBe(true);
    step(setup.state);
    expect(
      setup.units.every(
        (unit) => !unit.ambush && unit.order.type === "hold-position",
      ),
    ).toBe(true);
    setup.state.mode = "laboratory";
    expect(
      submitCommand(setup.state, {
        type: "set-ambush",
        playerId: 0,
        tick: setup.state.tick,
        entityIds: setup.units.map((unit) => unit.id),
        center: setup.center,
      }).ok,
    ).toBe(false);
  });

  it("retains existing shot readiness and normal per-shot damage", () => {
    const setup = fixture();
    const { state, units, enemy } = setup;
    for (const unit of units) unit.weapon!.nextAttack = 10;
    enemy.x += TILE;
    const health = enemy.health;
    arm(setup);
    advance(state, 9);
    expect(enemy.health).toBe(health);
    expect(units.map((unit) => unit.weapon!.nextAttack)).toEqual([10, 10]);
    step(state);
    const reference = fixture();
    reference.enemy.x += TILE;
    for (const unit of reference.units) unit.weapon!.nextAttack = 10;
    reference.state.tick = 10;
    step(reference.state);
    expect(enemy.health).toBe(reference.enemy.health);
    expect(shots(state, 0)).toHaveLength(2);
  });

  it("can release at a visible distant trigger while every weapon stays out of range", () => {
    const setup = fixture();
    setup.enemy.x = tileCenter(40, 20).x;
    const health = setup.enemy.health;
    arm(setup, tileCenter(40, 20));
    expect(setup.units.every((unit) => !unit.ambush)).toBe(true);
    expect(setup.enemy.health).toBe(health);
    expect(shots(setup.state, 0)).toEqual([]);
  });

  it("does not discover or react to hidden enemies inside an explored zone's outer ring", () => {
    const setup = fixture();
    const { state, enemy, units } = setup;
    state.explored[0].fill(0);
    const center = tileCenter(40, 20);
    state.explored[0][20 * state.map.width + 40] = 1;
    enemy.x = tileCenter(39, 20).x;
    arm(setup, center);
    advance(state, 5);
    expect(units.every((unit) => !!unit.ambush)).toBe(true);
    const before = observe(state, 0);
    enemy.x -= TILE;
    resolveAmbushes(state);
    expect(observe(state, 0)).toEqual(before);
    state.explored[0][20 * state.map.width + 38] = 1;
    resolveAmbushes(state);
    expect(units.every((unit) => !unit.ambush)).toBe(true);
  });

  it("hides enemy armed metadata, group counters and release events without mutating authoritative state", () => {
    const setup = fixture(1);
    const before = structuredClone(observe(setup.state, 0));
    applyAmbush(setup.state, {
      type: "set-ambush",
      playerId: 1,
      tick: 0,
      entityIds: setup.units.map((unit) => unit.id),
      center: setup.center,
    });
    expect(observe(setup.state, 0)).toEqual(before);
    expect(setup.units[0]!.ambush).toBeDefined();
    setup.enemy.x += TILE;
    resolveAmbushes(setup.state);
    expect(
      observe(setup.state, 0).events.some(
        (event) => event.type === "ambush-triggered",
      ),
    ).toBe(false);
    expect(
      observe(setup.state, 1).events.some(
        (event) => event.type === "ambush-triggered",
      ),
    ).toBe(true);
  });

  it("keeps overlapping selections as independent, stable owner-local groups", () => {
    const setup = fixture();
    arm(setup);
    arm(setup, tileCenter(40, 20), [setup.units[0]!.id]);
    expect(setup.units.map((unit) => unit.ambush?.id)).toEqual([2, 1]);
    setup.enemy.x += TILE;
    step(setup.state);
    expect(setup.units[0]!.ambush?.id).toBe(2);
    expect(setup.units[1]!.ambush).toBeUndefined();
    expect(setup.state.players[0].nextAmbushId).toBe(3);
  });

  it.each(["stop", "move", "attack-move", "attack", "patrol"] as const)(
    "a replacement %s order releases only its affected participant",
    (type) => {
      const setup = fixture();
      arm(setup);
      const base = {
        playerId: 0 as const,
        tick: setup.state.tick,
        entityIds: [setup.units[0]!.id],
      };
      const command =
        type === "stop"
          ? { ...base, type }
          : type === "attack"
            ? { ...base, type, targetId: setup.enemy.id }
            : { ...base, type, destination: tileCenter(20, 25) };
      expect(submitCommand(setup.state, command)).toEqual({ ok: true });
      step(setup.state);
      expect(setup.units[0]!.ambush).toBeUndefined();
      expect(setup.units[1]!.ambush).toBeDefined();
    },
  );

  it("queued movement starts immediately from a waiting ambush and Cancel leaves other orders intact", () => {
    const setup = fixture();
    arm(setup);
    expect(
      submitCommand(setup.state, {
        type: "move",
        playerId: 0,
        tick: setup.state.tick,
        entityIds: [setup.units[0]!.id],
        destination: tileCenter(20, 25),
        queued: true,
      }).ok,
    ).toBe(true);
    step(setup.state);
    const move = structuredClone(setup.units[0]!.order);
    expect(
      submitCommand(setup.state, {
        type: "cancel-ambush",
        playerId: 0,
        tick: setup.state.tick,
        entityIds: setup.units.map((unit) => unit.id),
      }).ok,
    ).toBe(true);
    step(setup.state);
    expect(setup.units.every((unit) => !unit.ambush)).toBe(true);
    expect(setup.units[0]!.order).toEqual(move);
  });

  it("removes killed watchers and keeps the surviving group's trigger", () => {
    const setup = fixture();
    arm(setup);
    setup.units[0]!.health = 0;
    step(setup.state);
    setup.enemy.x += TILE;
    step(setup.state);
    expect(setup.units[1]!.ambush).toBeUndefined();
    expect(shots(setup.state, 0)).toHaveLength(1);
  });

  it("boarding a cable car clears the participant's ambush before transit and saved continuation", () => {
    const setup = fixture();
    setup.state.map.cableCar = {
      stations: [tileCenter(20, 20), tileCenter(35, 20)],
    };
    arm(setup);
    expect(
      submitCommand(setup.state, {
        type: "board-cable-car",
        playerId: 0,
        tick: setup.state.tick,
        entityIds: [setup.units[0]!.id],
        station: 0,
      }).ok,
    ).toBe(true);
    step(setup.state);
    expect(setup.units[0]!.ambush).toBeUndefined();
    const copy = restore(serialize(setup.state));
    advance(setup.state, 100);
    advance(copy, 100);
    expect(hashState(copy)).toBe(hashState(setup.state));
  });

  it("respects layer restrictions and accepts an armed aircraft", () => {
    const setup = fixture();
    setup.state.entities = setup.state.entities.filter(
      (entity) => !setup.units.includes(entity),
    );
    const gun = spawnEntity(setup.state, "artillery", 0, tileCenter(20, 20));
    setup.enemy.kind = "aircraft";
    setup.enemy.x += TILE;
    arm(setup, setup.center, [gun.id]);
    expect(gun.ambush).toBeDefined();
    // Main's helicopter can now engage aircraft. Hold outside the zone,
    // then release only the helicopter when that legal air target enters.
    setup.enemy.x = setup.center.x + AMBUSH_RADIUS + TILE;
    const flyer = spawnEntity(setup.state, "aircraft", 0, tileCenter(20, 22));
    arm(setup, setup.center, [flyer.id]);
    expect(flyer.ambush).toBeDefined();
    expect(gun.ambush).toBeDefined();
    setup.enemy.x = setup.center.x;
    step(setup.state);
    expect(flyer.ambush).toBeUndefined();
    expect(gun.ambush).toBeDefined();
  });

  it.each([0, 1] as const)(
    "keeps player %i's squad armed while the zone enemy is camouflaged",
    (owner) => {
      const setup = fixture(owner);
      setup.enemy.kind = "soldier";
      setup.enemy.x = setup.center.x;
      setup.enemy.y = setup.center.y;
      setup.enemy.camouflagedUntil = 100;
      arm(setup);
      advance(setup.state, 5);
      expect(setup.units.every((unit) => unit.ambush)).toBe(true);
      expect(
        observe(setup.state, owner).entities.some(
          (entity) => entity.id === setup.enemy.id,
        ),
      ).toBe(false);
      setup.enemy.camouflagedUntil = setup.state.tick;
      step(setup.state);
      expect(setup.units.every((unit) => !unit.ambush)).toBe(true);
    },
  );

  it("requires a live spotter for an Artillery trigger", () => {
    const setup = fixture();
    setup.state.entities = setup.state.entities.filter(
      (entity) => !setup.units.includes(entity),
    );
    const gun = spawnEntity(setup.state, "artillery", 0, tileCenter(10, 20));
    setup.enemy.x = tileCenter(22, 20).x;
    arm(setup, setup.center, [gun.id]);
    expect(gun.ambush).toBeDefined();
    spawnEntity(setup.state, "soldier", 0, tileCenter(20, 20));
    step(setup.state);
    expect(gun.ambush).toBeUndefined();
  });

  it("holds ordinary rifle interception of strike drones while armed", () => {
    const setup = fixture();
    arm(setup);
    const hq = headquarters(setup.state, 1)!;
    expect(
      submitCommand(setup.state, {
        type: "launch-drone",
        playerId: 1,
        tick: setup.state.tick,
        headquartersId: hq.id,
        tileX: 20,
        tileY: 20,
      }).ok,
    ).toBe(true);
    step(setup.state);
    const drone = setup.state.drones[0]!;
    drone.x = setup.units[0]!.x + 2500;
    drone.y = setup.units[0]!.y;
    const health = drone.health;
    step(setup.state);
    expect(drone.health).toBe(health);
    expect(
      setup.state.events.some(
        (event) => event.type === "intercept" && event.owner === 0,
      ),
    ).toBe(false);
  });

  it("rejects malformed, foreign, dead and unsupported selections without mutation at either boundary", () => {
    const setup = fixture();
    const worker = spawnEntity(setup.state, "harvester", 0, tileCenter(17, 20));
    const good = {
      type: "set-ambush",
      playerId: 0,
      tick: 0,
      entityIds: [setup.units[0]!.id],
      center: setup.center,
    };
    const invalid = [
      { ...good, entityIds: Array(2) },
      { ...good, entityIds: [] },
      { ...good, entityIds: [0] },
      { ...good, entityIds: [1.5] },
      { ...good, entityIds: [setup.enemy.id] },
      { ...good, entityIds: [worker.id] },
      { ...good, entityIds: [headquarters(setup.state, 0)!.id] },
      { ...good, center: { x: -1, y: 0 } },
      { ...good, center: { x: Infinity, y: 0 } },
      { ...good, center: { ...setup.center, scan: true } },
      { ...good, scan: true },
      { ...good, entityIds: Array(201).fill(setup.units[0]!.id) },
    ];
    for (const command of invalid) {
      const before = serialize(setup.state);
      expect(submitCommand(setup.state, command).ok).toBe(false);
      expect(serialize(setup.state)).toBe(before);
    }
    setup.units[0]!.health = 0;
    const before = serialize(setup.state);
    applyCommand(setup.state, good as Parameters<typeof applyCommand>[1]);
    expect(serialize(setup.state)).toBe(before);
  });

  it("restores independent groups, queued commands and post-trigger continuation exactly", () => {
    const setup = fixture();
    arm(setup);
    arm(setup, tileCenter(40, 20), [setup.units[0]!.id]);
    expect(
      submitCommand(setup.state, {
        type: "cancel-ambush",
        playerId: 0,
        tick: setup.state.tick + 3,
        entityIds: [setup.units[0]!.id],
      }).ok,
    ).toBe(true);
    const copy = restore(serialize(setup.state));
    setup.enemy.x += TILE;
    copy.entities.find((entity) => entity.id === setup.enemy.id)!.x += TILE;
    advance(setup.state, 12);
    advance(copy, 12);
    expect(hashState(copy)).toBe(hashState(setup.state));
    const after = restore(serialize(copy));
    advance(copy, 12);
    advance(after, 12);
    expect(hashState(after)).toBe(hashState(copy));
  });

  it("defaults legacy saves to ordinary combat and rejects inconsistent identities/zones", () => {
    const legacy = createGame();
    expect(hashState(restore(serialize(legacy)))).toBe(hashState(legacy));
    const setup = fixture();
    arm(setup);
    for (const change of [
      (state: GameState) => {
        delete state.players[0].nextAmbushId;
      },
      (state: GameState) => {
        state.players[0].nextAmbushId = 1.5;
      },
      (state: GameState) => {
        state.entities.find(
          (unit) => unit.id === setup.units[0]!.id,
        )!.ambush!.id = 2;
      },
      (state: GameState) => {
        state.entities.find(
          (unit) => unit.id === setup.units[0]!.id,
        )!.ambush!.center.x += TILE;
      },
      (state: GameState) => {
        state.entities.find((unit) => unit.id === setup.units[0]!.id)!.order = {
          type: "move",
          destination: setup.center,
        };
      },
    ]) {
      const state = JSON.parse(serialize(setup.state)) as GameState;
      change(state);
      expect(() => restore(serialize(state))).toThrow("Invalid ambush");
    }
  });
});

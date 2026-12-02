import { expect, it } from "vitest";
import { DEFINITIONS, GARRISON, tileCenter } from "@bac/content";
import {
  autoTargetable,
  orderTargetCheck,
  createGame,
  headquarters,
  step,
  submitCommand,
  spawnEntity,
  restore,
  serialize,
  hashState,
} from "@bac/simulation";
import { TILE } from "@bac/shared";
import { productionGroupOf } from "../../../apps/web/src/ui/production-groups";
import { exploreAll } from "./explore";

it("produces a selectable ground vehicle and follows a normal move order", () => {
  const kind = "attack-jeep";
  expect(productionGroupOf(kind)).toBe("vehicles");
  const state = exploreAll(createGame());
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  state.players[0].credits = 1000;
  const hq = headquarters(state, 0)!;
  expect(
    submitCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick,
      headquartersId: hq.id,
      kind,
    }),
  ).toEqual({ ok: true });

  for (let tick = 0; tick <= DEFINITIONS[kind].buildTicks; tick++) step(state);
  const jeep = state.entities.find(
    (entity) => entity.kind === kind && entity.owner === 0,
  )!;
  expect(jeep).toBeDefined();
  expect(jeep.health).toBe(180);

  const start = { x: jeep.x, y: jeep.y };
  expect(
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [jeep.id],
      destination: tileCenter(
        Math.floor(hq.x / 1000) + 5,
        Math.floor(hq.y / 1000),
      ),
    }),
  ).toEqual({ ok: true });
  for (let tick = 0; tick < 30; tick++) step(state);
  expect({ x: jeep.x, y: jeep.y }).not.toEqual(start);
});

it("resumes the burst after saving and reloads after its third shot", () => {
  const state = exploreAll(createGame());
  const hq = headquarters(state, 0)!;
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  const x = Math.floor(hq.x / 1000) + 5;
  const y = Math.floor(hq.y / 1000);
  const jeep = spawnEntity(state, "attack-jeep", 0, tileCenter(x, y));
  const infantry = spawnEntity(state, "soldier", 1, tileCenter(x + 1, y));
  infantry.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
  step(state);
  expect(jeep.weapon?.burstShotsFired).toBe(1);
  const firstShotTick = jeep.weapon!.nextAttack - 3;
  const restored = restore(serialize(state));
  for (let index = 0; index < 7; index++) {
    step(state);
    step(restored);
    expect(hashState(restored)).toBe(hashState(state));
  }
  expect(jeep.weapon).toEqual({ nextAttack: firstShotTick + 6 + 30 });
});

it.each(["attack-jeep", "soldier"] as const)(
  "%s keeps the Move destination while only the Jeep fires",
  (kind) => {
    const state = exploreAll(createGame());
    const hq = headquarters(state, 0)!;
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    const x = Math.floor(hq.x / 1000) + 5;
    const y = Math.floor(hq.y / 1000);
    const mover = spawnEntity(state, kind, 0, tileCenter(x, y));
    const infantry = spawnEntity(state, "soldier", 1, tileCenter(x, y + 1));
    infantry.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    const destination = tileCenter(x + 4, y);
    const startX = mover.x;
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 0,
        tick: state.tick,
        entityIds: [mover.id],
        destination,
      }),
    ).toEqual({ ok: true });
    for (let tick = 0; tick < 8; tick++) step(state);
    expect(mover.x).toBeGreaterThan(startX);
    expect(mover.order).toMatchObject({ type: "move", destination });
    expect(infantry.health < infantry.maxHealth).toBe(kind === "attack-jeep");
  },
);

it.each([
  ["attack-dog", false],
  ["scout", true],
  ["medic", true],
  ["engineer", true],
] as const)(
  "uses the shared infantry rule for automatic and ordered attacks on %s",
  (kind, allowed) => {
    expect(autoTargetable("attack-jeep", kind)).toBe(allowed);
    expect(orderTargetCheck("attack-jeep", kind).ok).toBe(allowed);
  },
);

it.each([0, 1] as const)(
  "rejects automatic and ordered Jeep attacks on occupied strongpoints for owner %i",
  (owner) => {
    const state = exploreAll(createGame(632));
    state.entities = state.entities.filter(
      (entity) => entity.kind === "headquarters",
    );
    state.map.terrain.fill(0);
    state.map.elevation!.fill(0);
    const building = state.garrisons![0]!;
    const enemy = owner === 0 ? 1 : 0;
    const occupant = spawnEntity(state, "soldier", enemy, {
      x: building.x,
      y: building.y - (GARRISON.halfTiles + 1) * TILE,
    });
    occupant.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    expect(
      submitCommand(state, {
        type: "enter-garrison",
        playerId: enemy,
        tick: state.tick,
        entityIds: [occupant.id],
        garrisonId: building.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(building.owner).toBe(enemy);

    const position = {
      x: building.x - (GARRISON.halfTiles + 2) * TILE,
      y: building.y,
    };
    const jeep = spawnEntity(state, "attack-jeep", owner, position);
    const reload = { ...jeep.weapon };
    const fired = (id: number) =>
      state.events.some(
        (event) => event.type === "shot" && event.entityId === id,
      );
    const orderAttack = (id: number) =>
      submitCommand(state, {
        type: "attack-garrison",
        playerId: owner,
        tick: state.tick,
        entityIds: [id],
        garrisonId: building.id,
      });

    step(state);
    expect(building.health).toBe(GARRISON.health);
    expect(fired(jeep.id)).toBe(false);
    expect(jeep.weapon).toEqual(reload);
    expect(orderAttack(jeep.id).ok).toBe(false);

    const sentinel = spawnEntity(state, "soldier", owner, position);
    expect(orderAttack(sentinel.id).ok).toBe(true);
    step(state);
    expect(building.health).toBeLessThan(GARRISON.health);
    expect(fired(sentinel.id)).toBe(true);
    expect(fired(jeep.id)).toBe(false);
    expect(jeep.weapon).toEqual(reload);
  },
);

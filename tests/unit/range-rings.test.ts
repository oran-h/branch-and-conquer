import { describe, expect, test } from "vitest";
import {
  TILE,
  type Entity,
  type EntityKind,
} from "../../packages/shared/src/index";
import { DEFINITIONS } from "../../packages/content/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import {
  enemyHoverRangeRing,
  highGroundRangeRadius,
  rangeRings,
  rangeRingsHidden,
} from "../../apps/web/src/rendering/range-rings";

const state = createGame();
const template = state.entities.find(
  (e) => e.owner === 0 && e.kind === "soldier",
)!;
let nextId = 1000;
/** A copy of a starting Sentinel with another kind, owner or position. */
function entity(
  kind: EntityKind,
  x: number,
  y: number,
  overrides: Partial<Entity> = {},
): Entity {
  return { ...template, id: nextId++, kind, x, y, ...overrides };
}
const shown = { hidden: false };

describe("range rings", () => {
  test("the setting drives both ring decisions without changing geometry", () => {
    const own = entity("soldier", 1000, 1000);
    const enemy = entity("tank", 2000, 2000, { owner: 1 });
    const visible = { hidden: rangeRingsHidden(true, false) };
    expect(rangeRings([own], visible)).toEqual([
      { range: DEFINITIONS.soldier.weapon!.range, x: 1000, y: 1000 },
    ]);
    expect(enemyHoverRangeRing(enemy, visible)).toEqual({
      range: DEFINITIONS.tank.weapon!.range,
      x: 2000,
      y: 2000,
    });
    const hidden = { hidden: rangeRingsHidden(false, false) };
    expect(rangeRings([own], hidden)).toEqual([]);
    expect(enemyHoverRangeRing(enemy, hidden)).toBeNull();
    expect(rangeRingsHidden(true, true)).toBe(true);
  });

  test("trench aiming hides friendly rings but keeps main's enemy hover ring", () => {
    const own = entity("soldier", 1000, 1000);
    const enemy = entity("tank", 2000, 2000, { owner: 1 });
    const expectedEnemy = {
      range: DEFINITIONS.tank.weapon!.range,
      x: 2000,
      y: 2000,
    };
    // BattlefieldRenderer passes each ring kind its own mode predicate:
    // trench aiming is part of the friendly predicate only.
    const trenching = true;
    const sharedModes = false; // placing, airstrike, drone and recon planning
    expect(
      rangeRings([own], {
        hidden: rangeRingsHidden(true, sharedModes || trenching),
      }),
    ).toEqual([]);
    expect(
      enemyHoverRangeRing(enemy, {
        hidden: rangeRingsHidden(true, sharedModes),
      }),
    ).toEqual(expectedEnemy);
    // With the setting off, neither ring is drawn in trench mode either.
    expect(
      rangeRings([own], {
        hidden: rangeRingsHidden(false, sharedModes || trenching),
      }),
    ).toEqual([]);
    expect(
      enemyHoverRangeRing(enemy, {
        hidden: rangeRingsHidden(false, sharedModes),
      }),
    ).toBeNull();
  });

  test("a single Sentinel shows one ring of its definition range, centered on it", () => {
    expect(rangeRings([entity("soldier", 5000, 7000)], shown)).toEqual([
      { range: DEFINITIONS.soldier.weapon!.range, x: 5000, y: 7000 },
    ]);
  });

  test("separated units of the same kind get a ring each, centered on themselves", () => {
    const rings = rangeRings(
      [entity("soldier", 2000, 5000), entity("soldier", 12000, 5000)],
      shown,
    );
    expect(rings).toEqual([
      { range: 3000, x: 2000, y: 5000 },
      { range: 3000, x: 12000, y: 5000 },
    ]);
    // Nothing is drawn at the midpoint, which neither unit can reach.
    expect(rings.some((r) => r.x === 7000)).toBe(false);
  });

  test("rings exactly on top of each other are drawn once", () => {
    expect(
      rangeRings(
        [
          entity("soldier", 4000, 6000),
          entity("shielded-sentinel", 4000, 6000),
          entity("soldier", 4000, 6001),
        ],
        shown,
      ),
    ).toEqual([
      { range: 3000, x: 4000, y: 6000 },
      { range: 3000, x: 4000, y: 6001 },
    ]);
  });

  test("a mixed selection shows each entity's own range, smallest first", () => {
    const rings = rangeRings(
      [
        entity("tank", 9000, 9000),
        entity("soldier", 1000, 1000),
        entity("sniper-tower", 20000, 20000),
      ],
      shown,
    );
    expect(rings).toEqual([
      { range: DEFINITIONS.soldier.weapon!.range, x: 1000, y: 1000 },
      { range: DEFINITIONS.tank.weapon!.range, x: 9000, y: 9000 },
      { range: DEFINITIONS["sniper-tower"].weapon!.range, x: 20000, y: 20000 },
    ]);
  });

  test("entities without a range, enemies and destroyed units add no ring", () => {
    expect(
      rangeRings(
        [
          entity("harvester", 1000, 1000),
          entity("headquarters", 2000, 2000),
          entity("tank", 3000, 3000, { owner: 1 }),
          entity("tank", 4000, 4000, { health: 0 }),
        ],
        shown,
      ),
    ).toEqual([]);
    expect(rangeRings([], shown)).toEqual([]);
  });

  test("Artillery's ring appears only when every selected entity is Artillery", () => {
    const artillery = [
      entity("artillery", 1000, 1000),
      entity("artillery", 3000, 1000),
    ];
    expect(rangeRings(artillery, shown)).toEqual([
      { range: DEFINITIONS.artillery.weapon!.range, x: 1000, y: 1000 },
      { range: DEFINITIONS.artillery.weapon!.range, x: 3000, y: 1000 },
    ]);
    const mixed = rangeRings(
      [...artillery, entity("soldier", 5000, 5000)],
      shown,
    );
    expect(mixed.map((r) => r.range)).toEqual([
      DEFINITIONS.soldier.weapon!.range,
    ]);
    // A Harvester in the selection also means Artillery is not alone.
    expect(
      rangeRings([...artillery, entity("harvester", 0, 0)], shown),
    ).toEqual([]);
  });

  test("rings hide while aiming an airstrike or placing a building", () => {
    expect(
      rangeRings([entity("soldier", 1000, 1000)], { hidden: true }),
    ).toEqual([]);
  });

  test("selected underground Sentinels and Medics have no surface ring", () => {
    const tunnel = { id: 100, entry: 0 as const, progress: 1000 };
    expect(
      rangeRings(
        [
          entity("soldier", 5000, 6000, { tunnel }),
          entity("medic", 8000, 6000, { tunnel }),
        ],
        shown,
      ),
    ).toEqual([]);
  });

  test("mixed selections retain surface rings and a unit's ring returns after exiting", () => {
    const surface = entity("tank", 2000, 3000);
    const traveller = entity("soldier", 9000, 6000, {
      tunnel: { id: 100, entry: 0, progress: 1000 },
    });
    expect(rangeRings([surface, traveller], shown)).toEqual([
      { range: DEFINITIONS.tank.weapon!.range, x: surface.x, y: surface.y },
    ]);
    delete traveller.tunnel;
    expect(rangeRings([surface, traveller], shown)).toEqual([
      {
        range: DEFINITIONS.soldier.weapon!.range,
        x: traveller.x,
        y: traveller.y,
      },
      { range: DEFINITIONS.tank.weapon!.range, x: surface.x, y: surface.y },
    ]);
  });

  test("ring centers follow the drawn (interpolated) position when given", () => {
    const sentinel = entity("soldier", 1000, 1000);
    expect(
      rangeRings([sentinel], {
        hidden: false,
        position: () => ({ x: 1500.4, y: 999.6 }),
      }),
    ).toEqual([{ range: 3000, x: 1500, y: 1000 }]);
  });
});

describe("enemy hover range preview", () => {
  test("shows the enemy's exact weapon range at its own position", () => {
    const tank = entity("tank", 12000, 8000, { owner: 1 });
    expect(enemyHoverRangeRing(tank, shown)).toEqual({
      range: DEFINITIONS.tank.weapon!.range,
      x: 12000,
      y: 8000,
    });
    expect(
      enemyHoverRangeRing(tank, {
        hidden: false,
        position: () => ({ x: 12000.4, y: 7999.6 }),
      }),
    ).toEqual({ range: DEFINITIONS.tank.weapon!.range, x: 12000, y: 8000 });
  });

  test("never previews friendly, destroyed, noncombat or absent entities", () => {
    expect(enemyHoverRangeRing(undefined, shown)).toBeNull();
    expect(enemyHoverRangeRing(entity("tank", 1, 2), shown)).toBeNull();
    expect(
      enemyHoverRangeRing(entity("tank", 1, 2, { owner: 1, health: 0 }), shown),
    ).toBeNull();
    expect(
      enemyHoverRangeRing(entity("harvester", 1, 2, { owner: 1 }), shown),
    ).toBeNull();
    expect(
      enemyHoverRangeRing(entity("headquarters", 1, 2, { owner: 1 }), shown),
    ).toBeNull();
  });

  test("hides during building placement and airstrike targeting", () => {
    expect(
      enemyHoverRangeRing(entity("sniper-tower", 2, 3, { owner: 1 }), {
        hidden: true,
      }),
    ).toBeNull();
  });
});

describe("high-ground attack range circle", () => {
  test("the setting shows the boosted circle when on and hides it when off", () => {
    const state = createGame();
    const overlook = state.map.vantagePoints![0]!;
    const soldier = spawnEntity(state, "soldier", 0, overlook);
    const baseRange = DEFINITIONS.soldier.weapon!.range;
    expect(highGroundRangeRadius(state, soldier, true)).toBe(5 * TILE);
    expect(highGroundRangeRadius(state, soldier, true)!).toBeGreaterThan(
      baseRange,
    );
    expect(highGroundRangeRadius(state, soldier, false)).toBeNull();
  });
});

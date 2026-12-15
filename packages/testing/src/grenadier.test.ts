import { describe, expect, it } from "vitest";
import type { Entity, EntityKind, GameState, PlayerId } from "@bac/shared";
import { TILE } from "@bac/shared";
import {
  DEFINITIONS,
  FOOTPRINT,
  tileCenter,
  validateDefinitions,
} from "@bac/content";
import {
  createGame,
  effectiveAttackDamage,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
  tileElevation,
} from "@bac/simulation";
import { advance } from "./index";
import { exploreAll } from "./explore";

const grenadier = DEFINITIONS.grenadier;
const blast = grenadier.splash!.radius;
const sentinelReach = blast + DEFINITIONS.soldier.radius;

/**
 * A field with only the two headquarters, and a Grenadier for `owner`, on a
 * battlefield both sides have scouted (fog of war is not what is measured).
 */
function field(owner: PlayerId = 0) {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const thrower = spawnEntity(state, "grenadier", owner, tileCenter(10, 14));
  return { state, thrower };
}

/** Keeps everyone except the Grenadier from firing during a scenario. */
function holdFire(state: GameState, except: Entity): void {
  for (const e of state.entities)
    if (e !== except && e.weapon) e.weapon.nextAttack = 1_000_000;
}

function throwAt(state: GameState, thrower: Entity, target: Entity): void {
  thrower.order = { type: "attack", targetId: target.id };
  holdFire(state, thrower);
  step(state);
}

function spawnAt(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  return spawnEntity(state, kind, owner, { x, y });
}

describe("Grenadier", () => {
  it("costs its price at the headquarters and joins the army after its build time", () => {
    const state = createGame();
    const order = {
      type: "produce",
      kind: "grenadier",
      headquartersId: headquarters(state, 0)!.id,
      playerId: 0,
      tick: state.tick,
    } as const;
    state.players[0].credits = grenadier.cost - 1;
    expect(submitCommand(state, order).ok).toBe(false);
    state.players[0].credits = grenadier.cost;
    expect(submitCommand(state, order).ok).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(0);
    advance(state, grenadier.buildTicks);
    expect(state.entities.filter((e) => e.kind === "grenadier")).toHaveLength(
      1,
    );
  });

  it.each([0, 1] as const)(
    "damages every enemy the blast reaches and none just outside it, for owner %i",
    (owner) => {
      const { state, thrower } = field(owner);
      const enemy = owner === 0 ? 1 : 0;
      const center = { x: thrower.x + 2500, y: thrower.y };
      const target = spawnAt(state, "soldier", enemy, center.x, center.y);
      const edge = spawnAt(
        state,
        "soldier",
        enemy,
        center.x,
        center.y + sentinelReach,
      );
      const outside = spawnAt(
        state,
        "soldier",
        enemy,
        center.x,
        center.y - sentinelReach - 1,
      );
      throwAt(state, thrower, target);
      const hit = DEFINITIONS.soldier.health - grenadier.weapon!.damage;
      expect(target.health).toBe(hit);
      expect(edge.health).toBe(hit);
      expect(outside.health).toBe(DEFINITIONS.soldier.health);
    },
  );

  it.each([0, 1] as const)(
    "hits exactly the members of a real group whose measured bodies the blast reaches, for owner %i",
    (owner) => {
      const state = exploreAll(createGame());
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const enemy = owner === 0 ? 1 : 0;
      // Nine Sentinels given one ordinary group move, so their spacing comes
      // from the real order rather than a hand-placed formation.
      const group: Entity[] = [];
      for (let i = 0; i < 9; i++)
        group.push(
          spawnEntity(
            state,
            "soldier",
            enemy,
            tileCenter(6 + (i % 3), 9 + Math.floor(i / 3)),
          ),
        );
      const destination = tileCenter(20, 14);
      expect(
        submitCommand(state, {
          type: "move",
          entityIds: group.map((e) => e.id),
          destination,
          playerId: enemy,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      // The order applies on the next tick. Give the group time to arrive,
      // then stop it with the ordinary Stop command so every member stands
      // still at its measured position (a unit whose destination is occupied
      // can otherwise stay in its move order, see #183).
      step(state);
      expect(group.every((e) => e.order.type === "move")).toBe(true);
      for (let i = 0; i < 600; i++) step(state);
      expect(
        submitCommand(state, {
          type: "stop",
          entityIds: group.map((e) => e.id),
          playerId: enemy,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      step(state);
      expect(group.map((e) => e.order.type)).toEqual(Array(9).fill("idle"));
      // Aim at the member with the most measured neighbours in reach, as a
      // player aims at the densest part of a group.
      const neighbours = (unit: Entity) =>
        group.filter((e) => {
          const dx = e.x - unit.x,
            dy = e.y - unit.y;
          return dx * dx + dy * dy <= sentinelReach * sentinelReach;
        }).length;
      const target = group.reduce((best, e) =>
        neighbours(e) > neighbours(best) ? e : best,
      );
      const thrower = spawnAt(
        state,
        "grenadier",
        owner,
        target.x - 2500,
        target.y,
      );
      const expected = group.map((e) => {
        const dx = e.x - target.x,
          dy = e.y - target.y;
        return dx * dx + dy * dy <= sentinelReach * sentinelReach;
      });
      throwAt(state, thrower, target);
      expect(group.map((e) => e.health < DEFINITIONS.soldier.health)).toEqual(
        expected,
      );
      // A packed group loses more than the one targeted Sentinel.
      expect(expected.filter(Boolean).length).toBeGreaterThan(1);
    },
  );

  it.each([0, 1] as const)(
    "never damages the thrower's own units or buildings, for owner %i",
    (owner) => {
      const { state, thrower } = field(owner);
      const enemy = owner === 0 ? 1 : 0;
      const center = { x: thrower.x + 2500, y: thrower.y };
      const target = spawnAt(state, "soldier", enemy, center.x, center.y);
      const ally = spawnAt(state, "soldier", owner, center.x + 300, center.y);
      const allyTank = spawnAt(state, "tank", owner, center.x, center.y + 400);
      const allyTurret = spawnEntity(
        state,
        "turret",
        owner,
        tileCenter(
          Math.floor(center.x / TILE) + 1,
          Math.floor(center.y / TILE),
        ),
      );
      throwAt(state, thrower, target);
      expect(target.health).toBe(
        DEFINITIONS.soldier.health - grenadier.weapon!.damage,
      );
      expect(ally.health).toBe(ally.maxHealth);
      expect(allyTank.health).toBe(allyTank.maxHealth);
      expect(allyTurret.health).toBe(allyTurret.maxHealth);
    },
  );

  it.each([0, 1] as const)(
    "damages an enemy building when the blast touches any part of its footprint, for owner %i",
    (owner) => {
      const { state, thrower } = field(owner);
      const enemy = owner === 0 ? 1 : 0;
      // 400 units short of the next tile, so the next tile's edge is inside the
      // blast while its center is outside it.
      const center = { x: 14 * TILE - 400, y: thrower.y };
      const target = spawnAt(state, "soldier", enemy, center.x, center.y);
      const row = Math.floor(center.y / TILE);
      const turret = spawnEntity(state, "turret", enemy, tileCenter(14, row));
      expect(FOOTPRINT.turret).toBe(0);
      expect(turret.x - center.x).toBeGreaterThan(blast);
      // A turret entirely beyond the blast is untouched.
      const far = spawnEntity(state, "turret", enemy, tileCenter(15, row));
      expect(15 * TILE - center.x).toBeGreaterThan(blast);
      throwAt(state, thrower, target);
      expect(turret.health).toBe(turret.maxHealth - grenadier.weapon!.damage);
      expect(far.health).toBe(far.maxHealth);
    },
  );

  it.each([
    [0, true],
    [1, false],
  ] as const)(
    "reaches a footprint whose edge is %i units beyond the blast radius: %s",
    (beyond, reached) => {
      const { state, thrower } = field();
      const row = Math.floor(thrower.y / TILE);
      const center = {
        x: 14 * TILE - blast - beyond,
        y: tileCenter(14, row).y,
      };
      const target = spawnAt(state, "soldier", 1, center.x, center.y);
      const turret = spawnEntity(state, "turret", 1, tileCenter(14, row));
      thrower.x = center.x - 2500;
      throwAt(state, thrower, target);
      expect(turret.health).toBe(
        reached
          ? turret.maxHealth - grenadier.weapon!.damage
          : turret.maxHealth,
      );
    },
  );

  it.each([0, 1] as const)(
    "never hits a flying unit, as the target or in the blast (#131), for owner %i",
    (owner) => {
      const { state, thrower } = field(owner);
      const enemy = owner === 0 ? 1 : 0;
      const side = owner === 0 ? 1 : -1;
      const target = spawnAt(
        state,
        "soldier",
        enemy,
        thrower.x + side * 2500,
        thrower.y,
      );
      // Both flyers hover right over the blast, well inside its radius.
      const flyers = (["aircraft", "anti-tank-drone"] as const).map((kind) => {
        const flyer = spawnAt(state, kind, enemy, target.x, target.y + 100);
        flyer.order = { type: "idle" };
        return flyer;
      });
      throwAt(state, thrower, target);
      expect(target.health).toBe(
        DEFINITIONS.soldier.health - grenadier.weapon!.damage,
      );
      for (const flyer of flyers)
        expect(flyer.health, flyer.kind).toBe(flyer.maxHealth);

      // An attack order on a flyer is refused, and with only flyers in range
      // the Grenadier never throws.
      for (const flyer of flyers)
        expect(
          submitCommand(state, {
            type: "attack",
            entityIds: [thrower.id],
            targetId: flyer.id,
            playerId: owner,
            tick: state.tick,
          }).ok,
          flyer.kind,
        ).toBe(false);
      state.entities = state.entities.filter((e) => e !== target);
      thrower.order = { type: "idle" };
      thrower.weapon!.nextAttack = 0;
      holdFire(state, thrower);
      let threw = false;
      const from = state.tick;
      for (let i = 0; i < 40; i++) {
        step(state);
        threw ||= state.events.some(
          (e) =>
            e.type === "shot" && e.entityId === thrower.id && e.tick >= from,
        );
      }
      expect(threw).toBe(false);
      for (const flyer of flyers)
        expect(flyer.health, flyer.kind).toBe(flyer.maxHealth);
    },
  );

  it("damages the enemy headquarters it is ordered to attack", () => {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const enemyHeadquarters = headquarters(state, 1)!;
    const thrower = spawnAt(
      state,
      "grenadier",
      0,
      enemyHeadquarters.x - (FOOTPRINT.headquarters + 2) * TILE,
      enemyHeadquarters.y,
    );
    throwAt(state, thrower, enemyHeadquarters);
    expect(enemyHeadquarters.health).toBe(
      enemyHeadquarters.maxHealth - grenadier.weapon!.damage,
    );
  });

  it("lets a Shielded Sentinel's shield absorb the blast first", () => {
    const { state, thrower } = field();
    const center = { x: thrower.x + 2500, y: thrower.y };
    const target = spawnAt(state, "soldier", 1, center.x, center.y);
    const shielded = spawnAt(
      state,
      "shielded-sentinel",
      1,
      center.x + 500,
      center.y,
    );
    throwAt(state, thrower, target);
    expect(shielded.shield).toBe(shielded.maxShield - grenadier.weapon!.damage);
    expect(shielded.health).toBe(shielded.maxHealth);
  });

  it("throws once per reload, slower than a Sentinel fires", () => {
    expect(grenadier.weapon!.cooldown).toBeGreaterThan(
      DEFINITIONS.soldier.weapon!.cooldown,
    );
    const { state, thrower } = field();
    const target = spawnAt(state, "soldier", 1, thrower.x + 2500, thrower.y);
    throwAt(state, thrower, target);
    expect(target.health).toBe(target.maxHealth - grenadier.weapon!.damage);
    for (let i = 1; i < grenadier.weapon!.cooldown; i++) step(state);
    expect(target.health).toBe(target.maxHealth - grenadier.weapon!.damage);
    step(state);
    expect(target.health).toBe(target.maxHealth - 2 * grenadier.weapon!.damage);
  });

  it("scales each blast victim's damage by its own armor, with its explosive weapon (#146, #393)", () => {
    expect(grenadier.weapon?.class).toBe("explosive");
    const { state, thrower } = field();
    const tank = spawnAt(state, "tank", 1, thrower.x + 2500, thrower.y);
    const sentinel = spawnAt(
      state,
      "soldier",
      1,
      thrower.x + 2500,
      thrower.y + 500,
    );
    throwAt(state, thrower, tank);
    // Explosive against heavy armor deals half, rounded half up: 15 -> 8,
    // exactly what the Grenadier dealt as a rifle before #393.
    expect(tank.health).toBe(tank.maxHealth - 8);
    expect(sentinel.health).toBe(sentinel.maxHealth - grenadier.weapon!.damage);
  });

  it("rejects a blast without a positive whole radius, valid mode, or weapon", () => {
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        grenadier: {
          ...grenadier,
          splash: { ...grenadier.splash!, radius: 0 },
        },
      }),
    ).toThrow("Invalid grenadier.splash");
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        grenadier: {
          ...grenadier,
          splash: { ...grenadier.splash!, radius: 7.5 },
        },
      }),
    ).toThrow("Invalid grenadier.splash");
    expect(() =>
      validateDefinitions({
        ...DEFINITIONS,
        harvester: {
          ...DEFINITIONS.harvester,
          splash: {
            radius: 750,
            reach: "body",
            primary: "included",
            percent: 100,
          },
        },
      }),
    ).toThrow("Invalid harvester.splash");
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
  });

  it.each([0, 1] as const)(
    "applies the high-ground bonus to every enemy in the blast, for owner %i",
    (owner) => {
      const state = exploreAll(createGame());
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      // A hill tile and the plain below it (main's tactical topography), and
      // its point mirror for red on the symmetric battlefield.
      const at = (x: number, y: number) =>
        owner === 0 ? tileCenter(x, y) : tileCenter(71 - x, 47 - y);
      const hill = at(21, 21),
        plain = at(21, 24);
      expect(
        tileElevation(state, (hill.x / TILE) | 0, (hill.y / TILE) | 0),
      ).toBeGreaterThan(
        tileElevation(state, (plain.x / TILE) | 0, (plain.y / TILE) | 0),
      );
      const thrower = spawnAt(state, "grenadier", owner, hill.x, hill.y);
      const other: PlayerId = owner === 0 ? 1 : 0;
      const first = spawnAt(state, "soldier", other, plain.x, plain.y),
        second = spawnAt(state, "soldier", other, plain.x + 300, plain.y);
      const expected = effectiveAttackDamage(
        state,
        thrower,
        first,
        grenadier.weapon!.damage,
      );
      expect(expected).toBeGreaterThan(grenadier.weapon!.damage);
      throwAt(state, thrower, first);
      expect(first.maxHealth - first.health).toBe(expected);
      expect(second.maxHealth - second.health).toBe(expected);
    },
  );
});

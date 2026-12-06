import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  GARRISON,
  stimmedCooldown,
  tileCenter,
} from "@bac/content";
import { TILE, type PlayerId, type UnitKind } from "@bac/shared";
import {
  createGame,
  isSetUp,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function fixture(owner: PlayerId, kind: UnitKind = "machine-gunner") {
  const state = createGame(632);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  const building = state.garrisons![0]!;
  const enemy: PlayerId = owner === 0 ? 1 : 0;
  const occupant = spawnEntity(state, "soldier", enemy, tileCenter(30, 5));
  occupant.weapon!.nextAttack = 1_000_000;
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
  const unit = spawnEntity(state, kind, owner, {
    x: building.x - 4 * TILE,
    y: building.y,
  });
  const attack = () =>
    expect(
      submitCommand(state, {
        type: "attack-garrison",
        playerId: owner,
        tick: state.tick,
        entityIds: [unit.id],
        garrisonId: building.id,
      }).ok,
    ).toBe(true);
  return { state, building, unit, attack };
}

describe("strongpoint weapon setup (#632, #253)", () => {
  it("applies Combat Stim to a shot at a strongpoint", () => {
    const { state, building, unit, attack } = fixture(0, "soldier");
    expect(
      submitCommand(state, {
        type: "combat-stim",
        playerId: 0,
        tick: state.tick,
        entityIds: [unit.id],
      }).ok,
    ).toBe(true);
    attack();
    const firedAt = state.tick;
    step(state);
    expect(building.health).toBeLessThan(GARRISON.health);
    expect(unit.weapon!.nextAttack).toBe(
      firedAt + stimmedCooldown(DEFINITIONS.soldier.weapon!.cooldown),
    );
  });

  for (const owner of [0, 1] as const) {
    it.each(["explicit", "automatic"] as const)(
      `waits for setup before %s shell fire for owner ${owner}`,
      (mode) => {
        const { state, building, unit, attack } = fixture(owner);
        if (mode === "explicit") attack();
        expect(isSetUp(state, unit)).toBe(false);
        const ready = unit.movedAt! + DEFINITIONS[unit.kind].setupTicks!;
        while (state.tick < ready) {
          step(state);
          expect(building.health).toBe(GARRISON.health);
          expect(
            state.events.some(
              (e) => e.type === "shot" && e.entityId === unit.id,
            ),
          ).toBe(false);
        }
        if (mode === "explicit")
          expect(unit.order).toEqual({
            type: "attack-garrison",
            garrisonId: building.id,
          });
        expect(isSetUp(state, unit)).toBe(true);
        step(state);
        expect(building.health).toBeLessThan(GARRISON.health);
        expect(
          state.events.some((e) => e.type === "shot" && e.entityId === unit.id),
        ).toBe(true);
      },
    );

    it(`waits for setup again after moving for owner ${owner}`, () => {
      const { state, building, unit, attack } = fixture(owner);
      attack();
      for (let i = 0; i <= DEFINITIONS[unit.kind].setupTicks!; i++) step(state);
      expect(building.health).toBeLessThan(GARRISON.health);
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [unit.id],
          destination: { x: unit.x, y: unit.y + TILE },
        }).ok,
      ).toBe(true);
      step(state);
      for (let i = 0; i < 100 && unit.order.type !== "idle"; i++) step(state);
      expect(unit.order.type).toBe("idle");
      expect(isSetUp(state, unit)).toBe(false);
      const health = building.health;
      attack();
      const ready = unit.movedAt! + DEFINITIONS[unit.kind].setupTicks!;
      while (state.tick < ready) {
        step(state);
        expect(building.health).toBe(health);
      }
      expect(unit.order).toEqual({
        type: "attack-garrison",
        garrisonId: building.id,
      });
      step(state);
      expect(building.health).toBeLessThan(health);
    });

    it(`keeps ordinary rifle fire immediate for owner ${owner}`, () => {
      const { state, building, attack } = fixture(owner, "soldier");
      attack();
      step(state);
      expect(building.health).toBeLessThan(GARRISON.health);
    });
  }
});

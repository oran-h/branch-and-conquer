import { afterEach, describe, expect, it, vi } from "vitest";
import type { EntityKind, PlayerId } from "../../packages/shared/src";
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));
vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/build-info", () => ({
  BUILD_INFO: { version: "test", revision: "test" },
  BUILD_LABEL: "test",
  REPOSITORY_URL: "https://example.test",
}));
import { canMove, DEFINITIONS } from "../../packages/content/src";
import { createGame, spawnEntity } from "../../packages/simulation/src";
import { view } from "../../apps/web/src/game/session";
import {
  actionableCombatUnits,
  damagedCombatUnits,
} from "../../apps/web/src/input/combat-selection";
import {
  selectArmy,
  selectDamagedCombatUnits,
} from "../../apps/web/src/input/selection";

const originalState = view.state;
const originalSelection = [...view.selected];

afterEach(() => {
  view.state = originalState;
  view.selected = [...originalSelection];
});

function combatFixture() {
  const state = createGame(42);
  state.entities = state.entities.filter(
    (entity) => entity.kind === "headquarters",
  );
  let position = 0;
  const spawn = (kind: EntityKind, owner: PlayerId = 0) =>
    spawnEntity(state, kind, owner, {
      x: 15_000 + position++ * 700,
      y: 20_000,
    });

  const damagedMover = spawn("soldier");
  damagedMover.health -= 1;
  damagedMover.order = { type: "move", destination: { x: 30_000, y: 20_000 } };

  const damagedAttacker = spawn("tank");
  damagedAttacker.health -= 1;
  damagedAttacker.order = { type: "attack", targetId: 1 };

  const shieldOnly = spawn("shielded-sentinel");
  shieldOnly.shield = Math.max(0, shieldOnly.maxShield - 1);

  const dead = spawn("soldier");
  dead.health = 0;

  const enemy = spawn("soldier", 1);
  enemy.health -= 1;

  const harvester = spawn("harvester");
  harvester.health -= 1;

  const scout = spawn("scout");
  scout.health -= 1;

  const tunneled = spawn("soldier");
  tunneled.health -= 1;
  tunneled.tunnel = { id: 100, entry: 0, progress: 10 };

  const carrier = spawn("troop-transport");
  const passenger = spawn("soldier");
  passenger.health -= 1;
  carrier.passengers = [passenger];
  state.entities = state.entities.filter(
    (entity) => entity.id !== passenger.id,
  );

  const garrisonOccupant = spawn("soldier");
  garrisonOccupant.health -= 1;
  const garrison = state.garrisons?.[0];
  if (!garrison) throw new Error("Expected a garrison in the default game");
  garrison.occupants.push(garrisonOccupant);
  state.entities = state.entities.filter(
    (entity) => entity.id !== garrisonOccupant.id,
  );

  const returningUav = spawn("uav");
  returningUav.health -= 1;
  if (!returningUav.uav) throw new Error("Expected UAV state");
  returningUav.uav.returning = true;

  return {
    state,
    damagedMover,
    damagedAttacker,
    shieldOnly,
    dead,
    enemy,
    harvester,
    scout,
    tunneled,
    passenger,
    garrisonOccupant,
    returningUav,
  };
}

describe("combat selection", () => {
  it("reuses the existing broad all-combat eligibility without changing its results", () => {
    const fixture = combatFixture();
    view.state = fixture.state;

    const expected = fixture.state.entities
      .filter(
        (entity) =>
          entity.owner === 0 &&
          !entity.tunnel &&
          canMove(entity.kind) &&
          DEFINITIONS[entity.kind].behavior === "combat",
      )
      .map((entity) => entity.id);

    selectArmy();

    expect(view.selected).toEqual(expected);
    expect(view.selected).toContain(fixture.dead.id);
    expect(view.selected).toContain(fixture.returningUav.id);
    expect(view.selected).not.toContain(fixture.enemy.id);
    expect(view.selected).not.toContain(fixture.harvester.id);
    expect(view.selected).not.toContain(fixture.scout.id);
    expect(view.selected).not.toContain(fixture.tunneled.id);
    expect(view.selected).not.toContain(fixture.passenger.id);
    expect(view.selected).not.toContain(fixture.garrisonOccupant.id);
  });

  it("selects damaged active units by health, replaces selection, and leaves state unchanged", () => {
    const fixture = combatFixture();
    view.state = fixture.state;
    view.selected = [fixture.enemy.id, fixture.shieldOnly.id];
    const before = structuredClone(fixture.state);

    expect(selectDamagedCombatUnits()).toBe(true);

    expect(view.selected).toEqual([
      fixture.damagedMover.id,
      fixture.damagedAttacker.id,
      fixture.returningUav.id,
    ]);
    expect(fixture.shieldOnly.health).toBe(fixture.shieldOnly.maxHealth);
    expect(fixture.shieldOnly.maxShield).toBeGreaterThan(0);
    expect(fixture.shieldOnly.shield).toBeLessThan(
      fixture.shieldOnly.maxShield,
    );
    expect(fixture.state).toEqual(before);
  });

  it("preserves the current selection when no damaged candidates remain", () => {
    const fixture = combatFixture();
    view.state = fixture.state;
    for (const entity of actionableCombatUnits(fixture.state.entities))
      entity.health = entity.maxHealth;
    view.selected = [fixture.enemy.id, fixture.shieldOnly.id];

    expect(damagedCombatUnits(fixture.state.entities)).toEqual([]);
    expect(selectDamagedCombatUnits()).toBe(false);
    expect(view.selected).toEqual([fixture.enemy.id, fixture.shieldOnly.id]);
  });
});

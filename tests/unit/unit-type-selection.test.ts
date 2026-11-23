import { describe, expect, it } from "vitest";
import { createGame, isUnit } from "../../packages/simulation/src/index";
import { UnitTypeSelection } from "../../apps/web/src/input/unit-type-selection";

function squad() {
  const game = createGame();
  const owned = game.entities.filter(
    (entity) => entity.owner === 0 && isUnit(entity),
  );
  // Use real simulation entities, retaining every field needed by isUnit.
  const [first, second, third] = owned;
  if (!first || !second || !third) throw new Error("Expected starting units");
  const mixed = [
    { ...first, kind: "soldier" as const },
    { ...second, kind: "tank" as const },
    { ...third, kind: "soldier" as const },
  ];
  const ids = mixed.map(({ id }) => id);
  return { mixed, ids };
}

describe("mixed unit type selection", () => {
  it("counts kinds, filters between them, and restores the original group", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    expect(
      filter.groups(mixed, ids).map(({ kind, ids }) => [kind, ids.length]),
    ).toEqual([
      ["soldier", 2],
      ["tank", 1],
    ]);
    const soldiers = filter.filter("soldier", mixed, ids)!;
    expect(soldiers).toEqual([ids[0], ids[2]]);
    const tank = filter.filter("tank", mixed, soldiers)!;
    expect(tank).toEqual([ids[1]]);
    expect(filter.restore(mixed, tank)).toEqual(ids);
    expect(filter.filtering).toBe(false);
  });

  it("does not restore destroyed members", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    const onlySoldiers = filter.filter("soldier", mixed, ids)!;
    const survivors = mixed.filter(({ id }) => id !== ids[2]);
    filter.sync(
      survivors,
      onlySoldiers.filter((id) => id !== ids[2]),
    );
    expect(filter.restore(survivors, [ids[0]!])).toEqual([ids[0], ids[1]]);
  });

  it("abandons the stored selection after another selection command", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    filter.filter("soldier", mixed, ids);
    filter.sync(mixed, [ids[1]!]);
    expect(filter.filtering).toBe(false);
    expect(filter.restore(mixed, [ids[1]!])).toBeNull();
  });

  it("can restore the other kind when every filtered unit has died", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    const selected = filter.filter("tank", mixed, ids)!;
    expect(selected).toEqual([ids[1]]);
    const survivors = mixed.filter(({ id }) => id !== ids[1]);
    filter.sync(survivors, []);
    expect(filter.filtering).toBe(true);
    expect(filter.restore(survivors, [])).toEqual([ids[0], ids[2]]);
  });

  it("does not offer type filtering for one-kind selections", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    const soldiers = [ids[0]!, ids[2]!];
    expect(filter.filter("soldier", mixed, soldiers)).toBeNull();
    expect(filter.groups(mixed, soldiers)).toHaveLength(1);
  });
});

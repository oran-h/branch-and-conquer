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

  it("restores a building from the original mixed selection", () => {
    const { mixed, ids } = squad();
    const hq = createGame().entities.find(
      (entity) => entity.owner === 0 && entity.kind === "headquarters",
    );
    if (!hq) throw new Error("Expected friendly headquarters");

    const entities = [hq, ...mixed];
    const original = [hq.id, ...ids];
    const filter = new UnitTypeSelection();

    const soldiers = filter.filter("soldier", entities, original)!;

    expect(soldiers).toEqual([ids[0], ids[2]]);
    expect(filter.restore(entities, soldiers)).toEqual(original);
  });

  it("preserves a non-filtered unit during tunnel transit", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    const soldiers = filter.filter("soldier", mixed, ids)!;

    const underground = mixed.map((entity) =>
      entity.id === ids[1]
        ? { ...entity, tunnel: { id: 99, entry: 0 as const, progress: 1 } }
        : entity,
    );

    filter.sync(underground, soldiers);
    expect(filter.filtering).toBe(true);

    expect(filter.restore(mixed, soldiers)).toEqual(ids);
  });

  it("does not cancel the filter when a selected soldier enters and exits a tunnel", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    const soldiers = filter.filter("soldier", mixed, ids)!;

    const underground = mixed.map((entity) =>
      entity.id === ids[0]
        ? { ...entity, tunnel: { id: 99, entry: 0 as const, progress: 1 } }
        : entity,
    );

    filter.sync(underground, soldiers);
    filter.sync(mixed, soldiers);

    expect(filter.filtering).toBe(true);
    expect(filter.restore(mixed, soldiers)).toEqual(ids);
  });

  it("preserves an original member while it rides the cable car", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    const tank = filter.filter("tank", mixed, ids)!;

    const passenger = mixed[0]!;
    const traveling = mixed.filter((entity) => entity.id !== passenger.id);

    filter.sync(traveling, tank, [passenger]);
    expect(filter.filtering).toBe(true);

    expect(filter.restore(mixed, tank)).toEqual(ids);
  });

  it("keeps Restore available when a filtered cable-car passenger returns", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    const soldiers = filter.filter("soldier", mixed, ids)!;

    const passenger = mixed[0]!;
    const traveling = mixed.filter((entity) => entity.id !== passenger.id);
    const remainingSelection = soldiers.filter((id) => id !== passenger.id);

    filter.sync(traveling, remainingSelection, [passenger]);
    expect(filter.filtering).toBe(true);

    filter.sync(mixed, remainingSelection);
    expect(filter.filtering).toBe(true);

    expect(filter.restore(mixed, remainingSelection)).toEqual(ids);
  });

  it("retains Restore when only the selected building survives", () => {
    const { mixed, ids } = squad();
    const hq = createGame().entities.find(
      (entity) => entity.owner === 0 && entity.kind === "headquarters",
    );
    if (!hq) throw new Error("Expected friendly headquarters");

    const filter = new UnitTypeSelection();
    const selected = filter.filter("soldier", [hq, ...mixed], [hq.id, ...ids])!;

    expect(selected).toEqual([ids[0], ids[2]]);

    filter.sync([hq], []);
    expect(filter.filtering).toBe(true);
    expect(filter.restore([hq], [])).toEqual([hq.id]);
  });

  it("clears stored selection on reset even after total loss of the filtered kind", () => {
    const { mixed, ids } = squad();
    const filter = new UnitTypeSelection();
    filter.filter("tank", mixed, ids);

    const survivors = mixed.filter(({ id }) => id !== ids[1]);
    filter.sync(survivors, []);
    expect(filter.filtering).toBe(true);

    filter.reset();

    const fresh = createGame();
    filter.sync(fresh.entities, []);
    expect(filter.filtering).toBe(false);
    expect(filter.selectedKind).toBeNull();
    expect(filter.restore(fresh.entities, [])).toBeNull();
  });
});

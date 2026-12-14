import type { Entity } from "@bac/shared";
import { isUnit } from "@bac/simulation";

/** One selectable unit kind and its currently available members. */
export interface UnitTypeGroup {
  kind: Entity["kind"];
  ids: number[];
}

/**
 * Remembers a mixed selection only while its type filter is in use.
 * The original IDs are intentionally not a control group: a new battlefield
 * selection, hotkey selection, or recall of a control group discards them.
 */
export class UnitTypeSelection {
  private originalIds: number[] | null = null;
  private appliedIds: number[] = [];
  private activeKind: Entity["kind"] | null = null;

  /** Units currently selectable on the battlefield surface. */
  private alive(entities: readonly Entity[]): Map<number, Entity> {
    return new Map(
      entities
        .filter(
          (entity) =>
            entity.owner === 0 &&
            entity.health > 0 &&
            !entity.tunnel &&
            isUnit(entity),
        )
        .map((entity) => [entity.id, entity]),
    );
  }

  /**
   * All surviving owned entities, including buildings, underground units,
   * and cable-car passengers temporarily absent from state.entities.
   */
  private present(
    entities: readonly Entity[],
    passengers: readonly Entity[],
  ): Map<number, Entity> {
    return new Map(
      [...entities, ...passengers]
        .filter((entity) => entity.owner === 0 && entity.health > 0)
        .map((entity) => [entity.id, entity]),
    );
  }

  /** Clears any active filter and stored original squad selection. */
  reset(): void {
    this.originalIds = null;
    this.appliedIds = [];
    this.activeKind = null;
  }

  /**
   * Detect external selections while retaining the original squad during
   * tunnels and cable-car journeys. Permanent losses are removed.
   */
  sync(
    entities: readonly Entity[],
    selectedIds: readonly number[],
    passengers: readonly Entity[] = [],
  ): void {
    if (!this.originalIds) return;

    const present = this.present(entities, passengers);
    const selectable = this.alive(entities);
    const selected = new Set(selectedIds);

    // Keep underground members while they remain selected. If the renderer
    // removes a cable-car passenger from the current selection, stop
    // expecting that ID without forgetting it from the original group.
    const expected = this.appliedIds.filter(
      (id) => present.has(id) && (selectable.has(id) || selected.has(id)),
    );
    const actual = selectedIds.filter((id) => present.has(id));

    if (
      expected.length !== actual.length ||
      expected.some((id, index) => id !== actual[index])
    ) {
      this.reset();
      return;
    }

    this.originalIds = this.originalIds.filter((id) => present.has(id));
    this.appliedIds = expected;

    // A temporarily unavailable squad still has surviving members.
    if (this.originalIds.length === 0) this.reset();
  }

  /** Available unit kinds from the current or saved mixed selection. */
  groups(
    entities: readonly Entity[],
    selectedIds: readonly number[],
  ): UnitTypeGroup[] {
    const alive = this.alive(entities);
    const original = this.originalIds ?? selectedIds;
    const groups = new Map<Entity["kind"], number[]>();

    for (const id of original) {
      const entity = alive.get(id);
      if (!entity) continue;

      const ids = groups.get(entity.kind) ?? [];
      ids.push(id);
      groups.set(entity.kind, ids);
    }

    return [...groups].map(([kind, ids]) => ({ kind, ids }));
  }

  get filtering(): boolean {
    return this.originalIds !== null;
  }

  get selectedKind(): Entity["kind"] | null {
    return this.activeKind;
  }

  /** Select one kind while retaining the complete original selection. */
  filter(
    kind: Entity["kind"],
    entities: readonly Entity[],
    selectedIds: readonly number[],
    passengers: readonly Entity[] = [],
  ): number[] | null {
    this.sync(entities, selectedIds, passengers);

    const groups = this.groups(entities, selectedIds);
    if (groups.length < 2 && !this.originalIds) return null;

    const group = groups.find((entry) => entry.kind === kind);
    if (!group) return null;

    if (!this.originalIds) {
      const present = this.present(entities, passengers);

      // Preserve buildings as well as units in the original selection.
      this.originalIds = selectedIds.filter((id) => present.has(id));
    }

    this.activeKind = kind;
    this.appliedIds = [...group.ids];

    return [...group.ids];
  }

  /**
   * Restore surviving, currently selectable original members.
   * Temporarily unavailable members are retained until they return,
   * but cannot be selected while absent or underground.
   */
  restore(
    entities: readonly Entity[],
    selectedIds: readonly number[],
    passengers: readonly Entity[] = [],
  ): number[] | null {
    this.sync(entities, selectedIds, passengers);
    if (!this.originalIds) return null;

    const selectable = new Set(
      entities
        .filter(
          (entity) => entity.owner === 0 && entity.health > 0 && !entity.tunnel,
        )
        .map((entity) => entity.id),
    );

    const original = this.originalIds.filter((id) => selectable.has(id));
    this.reset();

    return original;
  }
}

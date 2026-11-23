import type { Entity } from "@bac/shared";
import { isUnit } from "@bac/simulation";

/** One selectable unit kind and its currently surviving members. */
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

  private alive(entities: readonly Entity[]): Map<number, Entity> {
    return new Map(
      entities
        .filter(
          (entity) => entity.owner === 0 && !entity.tunnel && isUnit(entity),
        )
        .map((entity) => [entity.id, entity]),
    );
  }

  private reset(): void {
    this.originalIds = null;
    this.appliedIds = [];
    this.activeKind = null;
  }

  /**
   * Detect external selection changes, while allowing selected casualties to
   * disappear without losing the ability to restore surviving squad members.
   */
  sync(entities: readonly Entity[], selectedIds: readonly number[]): void {
    if (!this.originalIds) return;
    const alive = this.alive(entities);
    const expected = this.appliedIds.filter((id) => alive.has(id));
    const actual = selectedIds.filter((id) => alive.has(id));
    if (
      expected.length !== actual.length ||
      expected.some((id, index) => id !== actual[index])
    ) {
      this.reset();
      return;
    }
    this.originalIds = this.originalIds.filter((id) => alive.has(id));
    this.appliedIds = expected;
    if (this.groups(entities, selectedIds).length === 0) this.reset();
  }

  /** Available kinds from either the current group or the saved mixed group. */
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

  /** A saved group is active only after a type button was used. */
  get filtering(): boolean {
    return this.originalIds !== null;
  }

  get selectedKind(): Entity["kind"] | null {
    return this.activeKind;
  }

  /** Select one kind, preserving the original IDs for another filter/restore. */
  filter(
    kind: Entity["kind"],
    entities: readonly Entity[],
    selectedIds: readonly number[],
  ): number[] | null {
    this.sync(entities, selectedIds);
    const groups = this.groups(entities, selectedIds);
    if (groups.length < 2) return null;
    const group = groups.find((entry) => entry.kind === kind);
    if (!group) return null;
    if (!this.originalIds) {
      const available = new Set(groups.flatMap((entry) => entry.ids));
      this.originalIds = selectedIds.filter((id) => available.has(id));
    }
    this.activeKind = kind;
    this.appliedIds = [...group.ids];
    return [...group.ids];
  }

  /** Restore surviving members without reselecting destroyed units. */
  restore(
    entities: readonly Entity[],
    selectedIds: readonly number[],
  ): number[] | null {
    this.sync(entities, selectedIds);
    if (!this.originalIds) return null;
    const original = [...this.originalIds];
    this.reset();
    return original;
  }
}

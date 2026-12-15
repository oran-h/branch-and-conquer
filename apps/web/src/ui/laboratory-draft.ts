import type { LaboratorySetup, UnitKind } from "@bac/shared";
import {
  DEFINITIONS,
  isLaboratoryKind,
  LABORATORY_SQUAD_LIMIT,
} from "@bac/content";

/** The squads shown when the combat laboratory opens: armor against infantry. */
const DEFAULT_SQUADS: LaboratorySetup["squads"] = [
  ["tank", "tank"],
  ["soldier", "soldier", "soldier", "soldier", "soldier", "soldier"],
];

/**
 * The squads being put together in the combat laboratory dialog (#629).
 * Pure state, so the picker's rules are tested without a browser: each side
 * keeps 1 to LABORATORY_SQUAD_LIMIT laboratory units.
 */
export class LaboratoryDraft {
  readonly squads: LaboratorySetup["squads"];

  constructor(squads: LaboratorySetup["squads"] = DEFAULT_SQUADS) {
    this.squads = [[...squads[0]], [...squads[1]]];
  }

  canAdd(owner: 0 | 1): boolean {
    return this.squads[owner].length < LABORATORY_SQUAD_LIMIT;
  }

  canRemove(owner: 0 | 1): boolean {
    return this.squads[owner].length > 1;
  }

  /** Adds a unit at the end of a squad; returns whether it was added. */
  add(owner: 0 | 1, kind: UnitKind): boolean {
    if (!isLaboratoryKind(kind) || !this.canAdd(owner)) return false;
    this.squads[owner].push(kind);
    return true;
  }

  /** Removes the squad's unit at `index`; a squad keeps at least one. */
  remove(owner: 0 | 1, index: number): boolean {
    if (!this.canRemove(owner) || !this.squads[owner][index]) return false;
    this.squads[owner].splice(index, 1);
    return true;
  }

  /** Total credit cost of one side. */
  cost(owner: 0 | 1): number {
    return this.squads[owner].reduce(
      (sum, kind) => sum + DEFINITIONS[kind].cost,
      0,
    );
  }

  /** A copy of the current squads, ready for `startLaboratory`. */
  setup(): LaboratorySetup {
    return { squads: [[...this.squads[0]], [...this.squads[1]]] };
  }
}

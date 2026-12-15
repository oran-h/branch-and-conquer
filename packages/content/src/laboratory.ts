import {
  TICKS_PER_SECOND,
  type LaboratorySetup,
  type UnitKind,
} from "@bac/shared";
import { DEFINITIONS, domainOf } from "./units";

/**
 * Combat laboratory (issue #629): two small squads fight on one open arena
 * under the ordinary combat rules, so players can compare compositions.
 */

/** Most units one side may field. */
export const LABORATORY_SQUAD_LIMIT = 8;

/** A fight still undecided after this many ticks ends in a draw. */
export const LABORATORY_TICK_LIMIT = 180 * TICKS_PER_SECOND;

/**
 * Kinds a squad may use: ground combat units that fight on the ground layer.
 * Derived from the definitions, so a new combat unit joins automatically;
 * workers, transports, interceptors, aircraft and ships stay out.
 */
export const LABORATORY_KINDS: readonly UnitKind[] = Object.freeze(
  (Object.keys(DEFINITIONS) as UnitKind[]).filter((kind) => {
    const def = DEFINITIONS[kind];
    return (
      def.category === "unit" &&
      def.behavior === "combat" &&
      domainOf(kind) === "ground" &&
      (def.layer ?? "ground") === "ground"
    );
  }),
);

export function isLaboratoryKind(value: unknown): value is UnitKind {
  return (
    typeof value === "string" &&
    (LABORATORY_KINDS as readonly string[]).includes(value)
  );
}

/**
 * Blue's starting tiles, offset from the map center: two columns of four,
 * facing the enemy. Red stands on the half-turn twin of each tile (see
 * `laboratorySlot`), the same symmetry the battlefields use.
 */
const BLUE_OFFSETS: readonly (readonly [number, number])[] = [
  [-7, -3],
  [-7, -1],
  [-7, 1],
  [-7, 3],
  [-9, -3],
  [-9, -1],
  [-9, 1],
  [-9, 3],
];

/** The starting tile of a squad's `index`-th unit on a `width` × `height` arena. */
export function laboratorySlot(
  owner: 0 | 1,
  index: number,
  width: number,
  height: number,
): { tileX: number; tileY: number } {
  const [dx, dy] = BLUE_OFFSETS[index]!;
  const tileX = Math.floor(width / 2) + dx;
  const tileY = Math.floor(height / 2) + dy;
  return owner === 0
    ? { tileX, tileY }
    : { tileX: width - 1 - tileX, tileY: height - 1 - tileY };
}

/** Total credit cost of one side's squad. */
export function laboratorySquadCost(
  setup: LaboratorySetup,
  owner: 0 | 1,
): number {
  return setup.squads[owner].reduce(
    (sum, kind) => sum + DEFINITIONS[kind].cost,
    0,
  );
}

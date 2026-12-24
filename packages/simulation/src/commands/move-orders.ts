import {
  TILE,
  type BuildingKind,
  type Entity,
  type GameCommand,
  type GameState,
  type Point,
} from "@bac/shared";
import { DEFINITIONS, domainOf } from "@bac/content";
import { isAirborne } from "../targeting";
import { FLYER_SPACING } from "../systems/flight";
import { redirectBlockedDestinations } from "../buildings/blocked-destinations";
import { structureAt, tileOf } from "../buildings/occupancy";
import { footprintTiles } from "../buildings/placement";
import { forgetLastAttacker, queueWaypoint, setOrder } from "../orders";
import { canStand, mirroredFor, nearestWalkable } from "../pathfinding";
import { planPassageMove } from "../systems/passage-move";
import { computeLineDeploymentSlots } from "./line-deployment";

/** Distance between neighboring formation slots of ground units. */
const FORMATION_GAP = 650;

type MoveCommand = Extract<GameCommand, { type: "move" | "attack-move" }>;

/**
 * The units in slot order: rows by y, then each row by x, with the id as the
 * tie-break. Unit `i` takes the slot in column `i % columns` and row
 * `i / columns`, so a block-shaped group keeps its own layout and the units'
 * paths do not cross on the way (#304). A long line of units can still cross,
 * because the square grid cuts it into rows. The selection order does not
 * matter.
 */
function inSlotOrder(
  units: Entity[],
  columns: number,
  mirrored: boolean,
): Entity[] {
  const flip = mirrored ? -1 : 1;
  const byRow = [...units].sort(
    (a, b) => flip * (a.y - b.y) || flip * (a.x - b.x) || a.id - b.id,
  );
  const ordered: Entity[] = [];
  for (let start = 0; start < byRow.length; start += columns)
    ordered.push(
      ...byRow
        .slice(start, start + columns)
        .sort(
          (a, b) => flip * (a.x - b.x) || flip * (a.y - b.y) || a.id - b.id,
        ),
    );
  return ordered;
}

export function applyMoveOrders(
  state: GameState,
  command: MoveCommand,
  units: Entity[],
): void {
  const moving =
    command.type === "attack-move"
      ? units.filter((unit) => DEFINITIONS[unit.kind].behavior !== "intercept")
      : units;
  const applyDestination = (unit: Entity, destination: Point) => {
    forgetLastAttacker(unit);
    const next = { type: command.type, destination };
    if (command.queued) queueWaypoint(unit, next);
    else setOrder(unit, next);
  };

  if (command.lineEnd) {
    const byId = new Map(moving.map((u) => [u.id, u]));
    const slots = computeLineDeploymentSlots(
      state,
      moving,
      command.destination,
      command.lineEnd,
    );
    for (const slot of slots) {
      if (slot.status === "blocked") continue;
      const unit = byId.get(slot.unitId);
      if (unit) applyDestination(unit, slot.destination);
    }
    return;
  }

  if (
    command.type === "move" &&
    !command.queued &&
    planPassageMove(state, command.playerId, moving, command.destination)
  ) {
    for (const unit of moving) forgetLastAttacker(unit);
    return;
  }
  const columns = Math.ceil(Math.sqrt(moving.length));
  const center = tileOf(command.destination);
  const targeted = structureAt(state, center.tileX, center.tileY);
  const blocked = new Map<Entity & { kind: BuildingKind }, Entity[]>();

  const mirrored = mirroredFor({ owner: command.playerId });
  const flip = mirrored ? -1 : 1;
  inSlotOrder(moving, columns, mirrored).forEach((unit, index) => {
    // The formation offset of this unit around the clicked point. Flyers
    // keep FLYER_SPACING apart (see separateFlyers), so their slots are that
    // far apart too: with closer slots the separation would keep pushing
    // them off the straight line their order flies.
    const gap = isAirborne(unit) ? FLYER_SPACING : FORMATION_GAP;
    const spread: Point = {
      x: Math.max(
        0,
        Math.min(
          state.map.width * TILE - 1,
          command.destination.x +
            flip * ((index % columns) - (columns - 1) / 2) * gap,
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          state.map.height * TILE - 1,
          command.destination.y +
            flip * (Math.floor(index / columns) - (columns - 1) / 2) * gap,
        ),
      ),
    };
    // An aircraft may hover over any tile, rocks and buildings included, so
    // its goal is never moved or redirected. It keeps its formation offset
    // even when the click is on a building, so a group does not stack.
    if (isAirborne(unit)) {
      applyDestination(unit, spread);
      return;
    }
    // A click on a building is a shared target. Allocate separate edge tiles
    // instead of snapping overlapping formation offsets to the same tile.
    const destination: Point = targeted ? command.destination : spread;
    const { tileX, tileY } = tileOf(destination);
    const domain = domainOf(unit.kind);
    if (isAirborne(unit) || canStand(state, domain, tileX, tileY, unit)) {
      applyDestination(unit, destination);
      return;
    }
    // Buildings stand on land: a ship's order to one resolves like any other
    // point it cannot enter, to the nearest water tile.
    const structure =
      domain === "ground"
        ? (targeted ?? structureAt(state, tileX, tileY))
        : undefined;
    const activeOrder =
      !command.queued ||
      (unit.order.type !== "move" && unit.order.type !== "attack-move");
    if (structure && activeOrder) {
      forgetLastAttacker(unit);
      setOrder(unit, { type: command.type, destination });
      const group = blocked.get(structure);
      if (group) group.push(unit);
      else blocked.set(structure, [unit]);
      return;
    }
    const goal = nearestWalkable(state, destination, unit, mirroredFor(unit));
    if (goal) applyDestination(unit, goal);
  });

  for (const [structure, group] of blocked) {
    const { tileX, tileY } = tileOf(structure);
    const footprint = footprintTiles(structure.kind, tileX, tileY);
    redirectBlockedDestinations(
      state,
      footprint.map(({ x, y }) => ({ tileX: x, tileY: y })),
      group,
    );
  }
}

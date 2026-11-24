import {
  TILE,
  type GameCommand,
  type GameState,
  type OpponentStrategy,
  type PlayerId,
} from "@bac/shared";
import {
  DEFINITIONS,
  POPULATION_LIMIT,
  QUEUE_LIMIT,
  survivalTargetTile,
  SURVIVAL_UNITS,
  survivalUnitsThrough,
  tileCenter,
} from "@bac/content";
import { distance, headquarters, isUnit, observe } from "@bac/simulation";

/** A unit this close to the target has arrived and fights from there. */
const ARRIVED = 4 * TILE;

/**
 * The survival wave controller (issue #230). It holds no state of its own:
 * how many wave units to order follows from the match (credited waves, units
 * produced, the headquarters queue and pending commands), so a restored
 * snapshot continues identically. It only issues ordinary commands, which
 * are validated like the player's.
 */
export class SurvivalOpponent implements OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId = 1): GameCommand[] {
    if (state.outcome !== "playing" || state.mode !== "survival") return [];
    if (state.tick % 10 !== 0) return [];
    const seen = observe(state, playerId);
    const hq = headquarters(seen, playerId);
    if (!hq) return [];
    const base = { playerId, tick: state.tick };
    // Survival waves attack the blue headquarters' starting tile.
    const { tileX, tileY } = survivalTargetTile(state.map.id);
    const TARGET = tileCenter(tileX, tileY);
    const result: GameCommand[] = [];

    // Order the next units of every credited wave, as the queue allows.
    const pending = seen.commands.filter(
      (c) => c.playerId === playerId && c.type === "produce",
    ).length;
    let ordered = seen.players[playerId].produced + hq.queue.length + pending;
    // Respect the queue and the population limit, as production does.
    const population = seen.entities.filter(
      (e) => e.owner === playerId && isUnit(e),
    ).length;
    let space = Math.min(
      QUEUE_LIMIT - hq.queue.length - pending,
      POPULATION_LIMIT - population - hq.queue.length - pending,
    );
    const allowed = survivalUnitsThrough(seen.survival?.credited.length ?? 0);
    while (ordered < allowed && space > 0) {
      result.push({
        ...base,
        type: "produce",
        headquartersId: hq.id,
        kind: SURVIVAL_UNITS[ordered]!,
      });
      ordered++;
      space--;
    }

    // Send every wave unit that is not already on its way.
    const idle = seen.entities.filter(
      (e) =>
        e.owner === playerId &&
        e.health > 0 &&
        DEFINITIONS[e.kind].behavior === "combat" &&
        distance(e, TARGET) > ARRIVED &&
        !(
          e.order.type === "attack-move" &&
          e.order.destination.x === TARGET.x &&
          e.order.destination.y === TARGET.y
        ) &&
        e.order.type !== "attack",
    );
    if (idle.length)
      result.push({
        ...base,
        type: "attack-move",
        entityIds: idle.map((e) => e.id),
        destination: { x: TARGET.x, y: TARGET.y },
      });
    return result;
  }
}

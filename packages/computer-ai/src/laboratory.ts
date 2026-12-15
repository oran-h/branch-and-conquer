import {
  type Entity,
  type GameCommand,
  type GameState,
  type OpponentStrategy,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { laboratorySlot, tileCenter } from "@bac/content";
import {
  distance,
  isUnit,
  observe,
  step,
  submitCommand,
} from "@bac/simulation";

/** How often the policy looks at the fight, in ticks. */
const INTERVAL = 10;

/**
 * The combat laboratory's attack policy (issue #629), the same for both
 * sides. It keeps no state of its own and only issues ordinary attack-move
 * orders, validated like a player's: every idle unit of the squad moves on
 * the enemy unit nearest to the squad's lead unit that it can see, or on
 * the enemy's starting position while it sees none. Units engage enemies in
 * range on the way under the normal combat rules.
 */
export class LaboratoryPolicy implements OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId): GameCommand[] {
    if (state.outcome !== "playing" || state.mode !== "laboratory") return [];
    if (state.tick % INTERVAL !== 0) return [];
    const seen = observe(state, playerId);
    const squad = seen.entities
      .filter((e) => e.owner === playerId && e.health > 0 && isUnit(e))
      .sort((a, b) => a.id - b.id);
    const idle = squad.filter((e) => e.order.type === "idle");
    if (!idle.length) return [];
    const lead = squad[0]!;
    const enemies = seen.entities.filter(
      (e) => e.owner !== playerId && e.health > 0 && isUnit(e),
    );
    const destination = enemies.length
      ? nearest(lead, enemies)
      : enemyStart(state, playerId);
    return [
      {
        type: "attack-move",
        playerId,
        tick: state.tick,
        entityIds: idle.map((e) => e.id),
        destination,
      },
    ];
  }
}

/**
 * Plays up to `ticks` ticks of a laboratory fight with the policy on both
 * sides, stopping early once the fight is decided. Blue's orders are
 * submitted before red's on every tick.
 */
export function playLaboratory(state: GameState, ticks = Infinity): void {
  const policy = new LaboratoryPolicy();
  for (let i = 0; i < ticks && state.outcome === "playing"; i++) {
    for (const playerId of [0, 1] as const)
      for (const command of policy.commands(state, playerId))
        submitCommand(state, command);
    step(state);
  }
}

/** The enemy closest to `from`; the lower id wins a tie. */
function nearest(from: Point, enemies: Entity[]): Point {
  let best = enemies[0]!;
  for (const enemy of enemies) {
    const d = distance(from, enemy) - distance(from, best);
    if (d < 0 || (d === 0 && enemy.id < best.id)) best = enemy;
  }
  return { x: best.x, y: best.y };
}

/** The center of the enemy squad's first starting tile. */
function enemyStart(state: Readonly<GameState>, playerId: PlayerId): Point {
  const { tileX, tileY } = laboratorySlot(
    playerId === 0 ? 1 : 0,
    0,
    state.map.width,
    state.map.height,
  );
  return tileCenter(tileX, tileY);
}

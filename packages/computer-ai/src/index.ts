import {
  TILE,
  type GameCommand,
  type GameState,
  type OpponentStrategy,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import {
  headquarters,
  distance,
  isExplored,
  observe,
  other,
  walkable,
} from "@bac/simulation";

/** The opponent keeps at most one tank per this many fighters. */
const FIGHTERS_PER_TANK = 4;

/**
 * The opposing start: the map is point-symmetric, so it mirrors this
 * player's headquarters. Like a human player, the opponent knows the map's
 * layout but not what stands on unexplored ground.
 */
function mirroredStart(state: Readonly<GameState>, hq: Point): Point {
  return {
    x: state.map.width * TILE - hq.x,
    y: state.map.height * TILE - hq.y,
  };
}

const STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

/**
 * The unexplored tile the scout can reach in the fewest steps, if any:
 * a breadth-first search over walkable ground in a fixed direction order.
 * Ground the scout cannot walk to (an enclosed pocket) is never chosen, so
 * scouting ends once everything reachable has been seen.
 */
function nearestUnexplored(
  state: Readonly<GameState>,
  playerId: PlayerId,
  from: Point,
): Point | undefined {
  const { width, height } = state.map;
  const start = Math.floor(from.y / TILE) * width + Math.floor(from.x / TILE);
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let read = 0,
    write = 1;
  queue[0] = start;
  seen[start] = 1;
  while (read < write) {
    const current = queue[read++]!;
    const x = current % width,
      y = Math.floor(current / width);
    if (!isExplored(state, playerId, x, y))
      return { x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 };
    for (const [dx, dy] of STEPS) {
      const nx = x + dx,
        ny = y + dy,
        next = ny * width + nx;
      if (!walkable(state, nx, ny) || seen[next]) continue;
      seen[next] = 1;
      queue[write++] = next;
    }
  }
  return undefined;
}

/**
 * Economy first, local defense, scouting, then increasingly frequent
 * attacks. No hidden income, and it decides only from what its own units
 * have explored (`observe`), the same information the player has.
 */
export class SkirmishOpponent implements OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId = 1): GameCommand[] {
    if (state.outcome !== "playing" || state.tick % 20 !== 0) return [];
    const seen = observe(state, playerId);
    const hq = headquarters(seen, playerId);
    if (!hq) return [];
    const enemy: Point =
      headquarters(seen, other(playerId)) ?? mirroredStart(seen, hq);
    const result: GameCommand[] = [];
    const base = { playerId, tick: state.tick };
    const units = seen.entities.filter((e) => e.owner === playerId);
    const harvesters = units.filter((e) => e.kind === "harvester");
    const fighters = units.filter(
      (e) => DEFINITIONS[e.kind].behavior === "combat",
    );
    const queued = (kind: string) =>
      hq.queue.filter((p) => p.kind === kind).length;
    const tanks =
      fighters.filter((e) => e.kind === "tank").length + queued("tank");
    // Once the economy runs, every fourth fighter is a tank; the opponent
    // saves credits for it instead of buying Sentinels in the meantime. Two
    // harvesters' income barely covers nonstop Sentinel production, so
    // buying Sentinels while saving would never reach a tank's cost; the
    // pause in reinforcements is the price of the tank (see tank.test.ts).
    const kind =
      harvesters.length + queued("harvester") < 2
        ? "harvester"
        : tanks < Math.floor(fighters.length / FIGHTERS_PER_TANK)
          ? "tank"
          : "soldier";
    if (
      hq.queue.length < 2 &&
      state.players[playerId].credits >= DEFINITIONS[kind].cost
    )
      result.push({ ...base, type: "produce", headquartersId: hq.id, kind });
    const threat = seen.entities.find(
      (e) => e.owner !== playerId && distance(e, hq) < 6500,
    );
    const attack =
      state.tick >= 1800 && state.tick % 600 === 0 && fighters.length >= 4;
    const idle = fighters.filter((e) => e.order.type === "idle");
    if (threat && idle.length)
      result.push({
        ...base,
        type: "attack",
        entityIds: idle.map((e) => e.id),
        targetId: threat.id,
      });
    else if (attack)
      result.push({
        ...base,
        type: "attack-move",
        entityIds: fighters.map((e) => e.id),
        destination: { x: enemy.x, y: enemy.y },
      });
    // The longest-serving Sentinel scouts while reachable unexplored ground
    // remains, taking a new destination whenever it is idle. It counts
    // toward the attack like any fighter and joins an assault, which keeps
    // it busy until the assault ends.
    const scout = fighters.find((e) => e.kind === "soldier");
    const target =
      !threat && !attack && fighters.length >= 2 && scout?.order.type === "idle"
        ? nearestUnexplored(seen, playerId, scout)
        : undefined;
    if (scout && target)
      result.push({
        ...base,
        type: "attack-move",
        entityIds: [scout.id],
        destination: target,
      });
    for (const harvester of harvesters.filter((e) => e.order.type === "idle")) {
      const deposit = seen.map.deposits
        .filter((d) => d.amount > 0)
        .sort((a, b) => distance(a, harvester) - distance(b, harvester))[0];
      if (deposit)
        result.push({
          ...base,
          type: "harvest",
          entityIds: [harvester.id],
          depositId: deposit.id,
        });
    }
    return result;
  }
}

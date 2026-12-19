import type {
  Entity,
  GameCommand,
  GameState,
  ObjectiveSpec,
  ObjectiveState,
  PlayerId,
} from "@bac/shared";
import { canCaptureObjective, canContestObjective } from "@bac/content";
import { distance, isOwnable, objectivesEnabled } from "@bac/simulation";

interface ScoredObjective {
  spec: ObjectiveSpec;
  state: ObjectiveState;
  score: number;
}

const ROLE_WEIGHT: Record<ObjectiveSpec["type"], number> = {
  vantage: 110,
  crossing: 120,
  resource: 115,
  outpost: 100,
  urban: 95,
  logistics: 90,
  naval: 110,
};

/**
 * Fog-safe Strategic Objective planner for the computer opponent.
 * Evaluates only observed objectives and observed enemy units, pairs combat
 * infantry with vehicle escorts (never sending lone vehicles to cap neutral
 * points), and defends threatened owned objectives.
 */
export function objectiveCommands(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Readonly<Entity>,
  idle: readonly Entity[],
  base: { playerId: PlayerId; tick: number },
): GameCommand[] {
  if (!objectivesEnabled(seen) || idle.length < 4) return [];
  if (seen.tick < 600 || seen.tick > 2400 || seen.tick % 300 !== 0) return [];

  const specs = seen.map.objectives!;
  const states = seen.objectives!;
  const enemies = seen.entities.filter(
    (e) => e.owner !== playerId && e.health > 0,
  );

  const capturers = idle.filter((u) => canCaptureObjective(u.kind));
  const escorts = idle.filter(
    (u) => !canCaptureObjective(u.kind) && canContestObjective(u.kind),
  );
  if (capturers.length === 0 && escorts.length === 0) return [];

  const scored: ScoredObjective[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    const obj = states[i];
    if (!obj || !isOwnable(seen, spec.tileX, spec.tileY)) continue;

    // Skip already securely held objectives.
    if (obj.owner === playerId && !obj.contested && obj.progress >= 2000)
      continue;

    const distFromHq = distance(spec, hq);
    const nearbyEnemies = enemies.filter((e) => distance(e, spec) <= 7000);
    const enemyPower = nearbyEnemies.length * 35;

    let score = ROLE_WEIGHT[spec.type] - distFromHq / 450 - enemyPower;
    if (spec.linkedDepositIds?.length) score += 25;

    if (obj.owner === playerId && (obj.contested || obj.progress < 2000)) {
      // High urgency to defend or stabilize a threatened owned objective.
      score += 95;
    } else if (obj.owner === null) {
      // Neutral objectives are prime early targets.
      score += 50;
      if (obj.progressPlayer === playerId && obj.progress > 0) score += 20;
    } else {
      // Enemy-owned: worth pushing if lightly defended.
      score += 20;
    }

    scored.push({ spec, state: obj, score });
  }

  if (scored.length === 0) return [];
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0]!;

  // Do not send vehicle-only squads to capture neutral objectives.
  const defendingOwn = top.state.owner === playerId;
  if (!defendingOwn && capturers.length === 0) return [];

  // Keep main assault reserve intact: dispatch up to 2 infantry (+1 escort if abundant).
  const squad: Entity[] = [];
  for (const inf of capturers.slice(0, 2)) squad.push(inf);
  if (escorts.length >= 2) squad.push(escorts[0]!);
  if (squad.length === 0) return [];

  return [
    {
      ...base,
      type: "attack-move",
      entityIds: squad.map((u) => u.id),
      destination: { x: top.spec.x, y: top.spec.y },
    },
  ];
}

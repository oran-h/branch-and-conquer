import {
  DEFINITIONS,
  MAX_ACTIVE_PONTOONS_PER_PLAYER,
  PONTOON_COST,
  TERRAIN_WATER,
  tileCenter,
} from "@bac/content";
import type {
  Entity,
  GameCommand,
  GameState,
  PlayerId,
  Point,
} from "@bac/shared";
import {
  distance,
  playerPontoonCount,
  resolvePontoonCrossing,
} from "@bac/simulation";

export interface PontoonSiteCandidate {
  tileX: number;
  tileY: number;
  score: number;
}

export function findPontoonSite(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy?: Point,
): PontoonSiteCandidate | undefined {
  if (seen.mode === "naval") return undefined;
  if (playerPontoonCount(seen, playerId) >= MAX_ACTIVE_PONTOONS_PER_PLAYER)
    return undefined;
  const target =
    enemy ??
    tileCenter(Math.floor(seen.map.width / 2), Math.floor(seen.map.height / 2));
  let best: PontoonSiteCandidate | undefined;
  const { width, height, terrain } = seen.map;
  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      if (terrain[y * width + x] !== TERRAIN_WATER) continue;
      const plan = resolvePontoonCrossing(seen, playerId, x, y, hq);
      if (!plan.ok) continue;
      const mid = plan.tiles[Math.floor(plan.tiles.length / 2)]!;
      const center = tileCenter(mid.tileX, mid.tileY);
      const score =
        distance(hq, center) * 0.4 +
        distance(center, target) +
        plan.tiles.length * 400;
      if (!best || score < best.score) {
        best = { tileX: mid.tileX, tileY: mid.tileY, score };
      }
    }
  }
  return best;
}

export function planPontoons(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point | undefined,
  creditsLeft: number,
  idleFighters: readonly Entity[],
): GameCommand[] {
  if (seen.mode === "naval" || seen.tick < 2400 || seen.tick % 20 !== 0)
    return [];
  if (playerPontoonCount(seen, playerId) >= MAX_ACTIVE_PONTOONS_PER_PLAYER)
    return [];
  const base = { playerId, tick: seen.tick };
  const builders = seen.entities.filter(
    (e) =>
      e.owner === playerId && e.health > 0 && e.kind === "pontoon-bridgelayer",
  );
  const queued = hq.queue.some((q) => q.kind === "pontoon-bridgelayer");
  const idleBuilder = builders.find((b) => b.order.type === "idle");
  const unitCost = DEFINITIONS["pontoon-bridgelayer"].cost;
  const canDeploy = Boolean(idleBuilder && creditsLeft >= PONTOON_COST);
  const canProduce =
    builders.length === 0 &&
    !queued &&
    hq.queue.length < 4 &&
    creditsLeft >= unitCost + PONTOON_COST + 200 &&
    seen.entities.filter(
      (e) =>
        e.owner === playerId &&
        e.health > 0 &&
        DEFINITIONS[e.kind].behavior === "combat",
    ).length >= 5;
  if (!canDeploy && !canProduce) return [];

  const site = findPontoonSite(seen, playerId, hq, enemy);
  if (!site) return [];

  if (canDeploy && idleBuilder) {
    const commands: GameCommand[] = [
      {
        ...base,
        type: "build-pontoon",
        entityIds: [idleBuilder.id],
        tileX: site.tileX,
        tileY: site.tileY,
      },
    ];
    const escort = idleFighters[0];
    if (escort) {
      commands.push({
        ...base,
        type: "attack-move",
        entityIds: [escort.id],
        destination: tileCenter(site.tileX, site.tileY),
      });
    }
    return commands;
  }

  return [
    {
      ...base,
      type: "produce",
      headquartersId: hq.id,
      kind: "pontoon-bridgelayer",
    },
  ];
}

import {
  TILE,
  type ConstructibleKind,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { BUILD_RADIUS_TILES, DEFINITIONS } from "@bac/content";
import {
  buildCooldownRemaining,
  buildReadiness,
  closestDeposit,
  repairCheck,
  repairPrice,
  siteCheck,
  tileOf,
} from "@bac/simulation";
import type { DifficultyProfile } from "./profiles";

export interface TurretPlan {
  command?: GameCommand;
  /** Credits remaining after ordering a tower (or unchanged if none built). */
  creditsLeft: number;
}

/** Picks a legal defensive-tower tile covering the headquarters front and nearby crystal lane. */
export function chooseTurretSite(
  state: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
  towers: readonly Entity[],
  buildingKind: ConstructibleKind = "turret",
): { tileX: number; tileY: number } | undefined {
  const home = tileOf(hq);
  const dirX = Math.sign(enemy.x - hq.x) || -1;
  const deposit = closestDeposit(state as GameState, hq);
  const dirY = deposit ? Math.sign(deposit.y - hq.y) || 1 : 1;
  const depositSideCovered = towers.some((t) => (t.y - hq.y) * dirY > 0);
  const anchor = {
    x: home.tileX + 3 * dirX,
    y: home.tileY + (depositSideCovered ? -2 : 2) * dirY,
  };
  const candidates: { x: number; y: number; spaced: boolean }[] = [];
  for (
    let y = home.tileY - BUILD_RADIUS_TILES;
    y <= home.tileY + BUILD_RADIUS_TILES;
    y++
  ) {
    for (
      let x = home.tileX - BUILD_RADIUS_TILES;
      x <= home.tileX + BUILD_RADIUS_TILES;
      x++
    ) {
      if (Math.hypot(x - home.tileX, y - home.tileY) > BUILD_RADIUS_TILES)
        continue;
      const spaced = towers.every(
        (t) =>
          Math.hypot(Math.floor(t.x / TILE) - x, Math.floor(t.y / TILE) - y) >=
          2,
      );
      candidates.push({ x, y, spaced });
    }
  }
  candidates.sort(
    (a, b) =>
      Number(b.spaced) - Number(a.spaced) ||
      Math.hypot(a.x - anchor.x, a.y - anchor.y) -
        Math.hypot(b.x - anchor.x, b.y - anchor.y) ||
      a.y - b.y ||
      a.x - b.x,
  );
  for (const candidate of candidates) {
    if (siteCheck(state, playerId, buildingKind, candidate.x, candidate.y).ok)
      return { tileX: candidate.x, tileY: candidate.y };
  }
  return undefined;
}

/**
 * Decides whether to place a defensive tower from surplus credits using legal build rules.
 * Places a Turret first (anti-infantry) and a Sniper Tower second (anti-Tank, 7-tile range).
 * Never reserves credits when no legal site exists, never builds while under active
 * home siege, and subtracts tower cost only once on the tick ordered.
 */
export function planTurretBuild(
  state: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
  harvesters: readonly Entity[],
  fighters: readonly Entity[],
  towers: readonly Entity[],
  profile: DifficultyProfile,
  creditsAvailable = state.players[playerId].credits,
  underSiege = false,
  observedAirCount = 0,
): TurretPlan {
  const hasTurret = towers.some((t) => t.kind === "turret");
  const baseMinFighters = profile.minFightersForTurret + towers.length * 4;
  // Against observed enemy air without a Turret yet, allow placing a baseline
  // anti-air Turret slightly earlier (still requiring opening economy).
  const minFighters =
    observedAirCount > 0 && !hasTurret
      ? Math.min(baseMinFighters, 3)
      : baseMinFighters;
  const wantTower =
    !underSiege &&
    profile.maxTurrets > 0 &&
    harvesters.length >= profile.openingHarvesters &&
    fighters.length >= minFighters &&
    towers.length < profile.maxTurrets &&
    buildCooldownRemaining(state, playerId) === 0;
  if (!wantTower) return { creditsLeft: creditsAvailable };

  // When enemy air is observed, prefer dual-target Turrets over ground-only Sniper Towers.
  const buildingKind: ConstructibleKind =
    observedAirCount > 0 || !hasTurret ? "turret" : "sniper-tower";
  const site = chooseTurretSite(
    state,
    playerId,
    hq,
    enemy,
    towers,
    buildingKind,
  );
  if (!site) return { creditsLeft: creditsAvailable };

  const cost = DEFINITIONS[buildingKind].cost;
  const buffer = hq.queue.length > 0 ? 0 : DEFINITIONS.soldier.cost;
  if (
    creditsAvailable >= cost + buffer &&
    buildReadiness(state, playerId, buildingKind).ok
  ) {
    return {
      command: {
        playerId,
        tick: state.tick,
        type: "build",
        buildingKind,
        tileX: site.tileX,
        tileY: site.tileY,
      },
      creditsLeft: creditsAvailable - cost,
    };
  }
  return { creditsLeft: creditsAvailable };
}

/**
 * Repairs finished defensive towers below 75% health using legal `repair`
 * commands and normal repair costs/cooldowns (headquarters cannot be repaired).
 */
export function planBuildingRepairs(
  state: Readonly<GameState>,
  playerId: PlayerId,
  towers: readonly Entity[],
  creditsAvailable: number,
): { commands: GameCommand[]; creditsLeft: number } {
  const commands: GameCommand[] = [];
  let remaining = creditsAvailable;
  const damaged = towers.filter(
    (b) =>
      b.health > 0 && b.construction === 0 && b.health < b.maxHealth * 0.75,
  );
  damaged.sort(
    (a, b) => a.health / a.maxHealth - b.health / b.maxHealth || a.id - b.id,
  );

  for (const building of damaged) {
    const cost = repairPrice(building);
    if (remaining < cost) continue;
    if (!repairCheck(state, playerId, building.id).ok) continue;
    commands.push({
      playerId,
      tick: state.tick,
      type: "repair",
      buildingId: building.id,
    });
    remaining -= cost;
  }

  return { commands, creditsLeft: remaining };
}

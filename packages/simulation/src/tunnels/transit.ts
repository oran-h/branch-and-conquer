import {
  TILE,
  type CommandResult,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
  type TunnelConnection,
} from "@bac/shared";
import { releasePin } from "../systems/pin";
import {
  DEFINITIONS,
  TUNNEL_SPEED_PERCENT,
  tileCenter,
  tunnelLength,
  tunnelPoint,
} from "@bac/content";
import { applyDamage, type DamageObserver } from "../entities";
import { relocateEntity } from "../spatial-index";
import { shotDamage } from "../damage";
import { event } from "../events";
import { distance } from "../geometry";
import { battleDistance, tunnelEligible } from "../layers";
import { setOrder } from "../orders";
import { findPath, mirroredFor, walkable } from "../pathfinding";
import { moveIntoArea } from "../systems/movement";
import { releaseHealPulse, treatWounded } from "../systems/healing";
import { tunnelForEntrance } from "./construction";
import { isGroundUnit } from "../buildings/occupancy";
import { canTraverseElevation, tileElevation } from "../topography";
import { canObserve } from "../observation";
import { weaponCooldown } from "../systems/combat-stim";
import { reveal } from "../systems/camouflage";
import {
  type CombatPhase,
  deferCombatEffect,
  deferCombatFollowup,
  frozenTargetPosition,
  heldInCombat,
  markCombatHeld,
} from "../systems/combat-queue";

export function tunnelOpen(
  state: Readonly<GameState>,
  t: TunnelConnection,
): boolean {
  return (
    !t.collapsed &&
    t.entrances.every((id) =>
      state.entities.some(
        (e) => e.id === id && e.health > 0 && e.construction === 0,
      ),
    )
  );
}

export function validateTunnelEntry(
  state: Readonly<GameState>,
  owner: PlayerId,
  ids: unknown,
  entranceId: unknown,
): CommandResult {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 200 ||
    ids.some((id) => !Number.isSafeInteger(id)) ||
    new Set(ids).size !== ids.length ||
    !Number.isSafeInteger(entranceId)
  )
    return {
      ok: false,
      reason: "Select your Sentinels or Medics and a tunnel entrance.",
    };
  const entrance = state.entities.find(
    (e) => e.id === entranceId && e.kind === "tunnel-entrance",
  );
  const t = entrance && tunnelForEntrance(state, entrance.id);
  if (
    !entrance ||
    !canObserve(state, owner, entrance) ||
    !t ||
    !tunnelOpen(state, t)
  )
    return {
      ok: false,
      reason: "Both tunnel entrances must be finished and intact.",
    };
  for (const id of ids) {
    const e = state.entities.find((e) => e.id === id);
    if (
      !e ||
      e.owner !== owner ||
      e.health <= 0 ||
      e.tunnel ||
      !tunnelEligible(e)
    )
      return {
        ok: false,
        reason: "Only your surface Sentinels and Medics can enter tunnels.",
      };
    if (
      distance(e, entrance) > 1400 &&
      !findPath(state as GameState, e, entrance).length
    )
      return { ok: false, reason: "No surface route to that entrance." };
  }
  return { ok: true };
}

/** Same tick/execution revalidation as construction: no stale entrance orders. */
export function orderTunnelEntry(
  state: GameState,
  owner: PlayerId,
  ids: number[],
  entranceId: number,
): void {
  if (!validateTunnelEntry(state, owner, ids, entranceId).ok) return;
  for (const e of state.entities)
    if (ids.includes(e.id)) setOrder(e, { type: "enter-tunnel", entranceId });
}

const SIDE_EXITS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;
const CORNER_EXITS = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
] as const;

/**
 * "exited" moves the unit to the surface. "occupied" means a standable exit
 * tile exists but a unit is on it, so the traveler waits. "sealed" means no
 * tile around this end can be stood on at all (trenches, structures, terrain),
 * so waiting would never end (#826).
 */
type ExitResult = "exited" | "occupied" | "sealed";

function endPoint(t: TunnelConnection, end: 0 | 1) {
  return end === 0 ? t.route[0]! : t.route.at(-1)!;
}

/** Whether `e` could stand on an exit tile of `end`, ignoring other units. */
function endSealed(
  state: GameState,
  e: Entity,
  t: TunnelConnection,
  end: 0 | 1,
): boolean {
  const origin = endPoint(t, end);
  const tx = Math.floor(origin.x / TILE),
    ty = Math.floor(origin.y / TILE);
  return ![...SIDE_EXITS, ...CORNER_EXITS].some(
    ([dx, dy]) =>
      walkable(state, tx + dx, ty + dy, e) &&
      canTraverseElevation(state, tx, ty, tx + dx, ty + dy),
  );
}

/** Whether `point` is clear of every living surface ground unit's body. */
function bodyClear(state: GameState, e: Entity, point: Point): boolean {
  return !state.entities.some(
    (other) =>
      other.id !== e.id &&
      other.health > 0 &&
      isGroundUnit(other) &&
      DEFINITIONS[other.kind].domain !== "water" &&
      distance(point, other) <
        DEFINITIONS[e.kind].radius + DEFINITIONS[other.kind].radius,
  );
}

function surfaceEntity(state: GameState, e: Entity, point: Point): void {
  delete e.tunnel;
  e.x = point.x;
  e.y = point.y;
  relocateEntity(state, e);
  setOrder(e, { type: "idle" });
}

/**
 * Brings `e` up near `end` when it can't use any exit tile at either end of
 * the tunnel, so it isn't stuck underground refusing orders for the rest of
 * the match (#826). Callers only use it once every exit tile is blocked for
 * good (trenches, structures, terrain or a cliff); one sealed end still turns
 * the traveler back. The unit then comes up on the nearest free tile on the
 * end's own level, even past walls or trenches between it and the end: a
 * standable tile, the same elevation as the end tile (never up or down a
 * cliff), and clear of other units' bodies, travelers surfaced this tick
 * included. Rings widen from 2 (ring 1 is the exit tiles), and equally near
 * tiles go in row-major order, reversed for player 1 (#343). Returns false
 * when no tile qualifies; the unit then stays underground and tries again.
 */
function surfaceNear(
  state: GameState,
  e: Entity,
  t: TunnelConnection,
  end: 0 | 1,
): boolean {
  const origin = endPoint(t, end);
  const tx = Math.floor(origin.x / TILE),
    ty = Math.floor(origin.y / TILE);
  const level = tileElevation(state, tx, ty);
  const flip = mirroredFor(e) ? -1 : 1;
  const { width, height } = state.map;
  for (let r = 2; r <= Math.max(width, height); r++) {
    let best: Point | null = null;
    let bestDistSq = Infinity;
    for (let sy = -r; sy <= r; sy++)
      for (let sx = -r; sx <= r; sx++) {
        if (Math.max(Math.abs(sx), Math.abs(sy)) !== r) continue;
        const x = tx + flip * sx,
          y = ty + flip * sy;
        const distSq = sx * sx + sy * sy;
        if (distSq >= bestDistSq) continue;
        if (!walkable(state, x, y, e)) continue;
        if (tileElevation(state, x, y) !== level) continue;
        const point = tileCenter(x, y);
        if (!bodyClear(state, e, point)) continue;
        bestDistSq = distSq;
        best = point;
      }
    if (best) {
      surfaceEntity(state, e, best);
      return true;
    }
  }
  return false;
}

function exitAt(
  state: GameState,
  e: Entity,
  t: TunnelConnection,
  end: 0 | 1,
): ExitResult {
  const origin = endPoint(t, end);
  const tx = Math.floor(origin.x / TILE),
    ty = Math.floor(origin.y / TILE);
  let standable = false;
  // Corner tiles are only a fallback, so the usual exit stays on a side tile.
  for (const offsets of [SIDE_EXITS, CORNER_EXITS]) {
    for (const [dx, dy] of offsets) {
      // Passing the traveler lets it step into its own team's trench.
      if (!walkable(state, tx + dx, ty + dy, e)) continue;
      if (!canTraverseElevation(state, tx, ty, tx + dx, ty + dy)) continue;
      standable = true;
      const point = tileCenter(tx + dx, ty + dy);
      if (!bodyClear(state, e, point)) continue;
      surfaceEntity(state, e, point);
      return "exited";
    }
    if (standable) return "occupied";
  }
  return "sealed";
}

/** Construction and collapse run before and after units, so lost entrances close immediately. */
export function maintainTunnels(state: GameState, construction = false): void {
  for (const t of state.tunnels) {
    const entrances = t.entrances.map((id) =>
      state.entities.find((e) => e.id === id),
    );
    if (entrances.some((e) => !e || e.health <= 0)) t.collapsed = true;
    if (t.collapsed) {
      for (const e of entrances) if (e) e.health = 0;
      for (const e of state.entities)
        if (
          e.health > 0 &&
          e.tunnel?.id === t.id &&
          exitAt(state, e, t, e.tunnel.entry) === "sealed"
        )
          // The tunnel is gone, so its origin end is the only way out.
          surfaceNear(state, e, t, e.tunnel.entry);
    } else if (construction)
      for (const e of entrances) if (e && e.construction > 0) e.construction--;
  }
  state.tunnels = state.tunnels.filter(
    (t) =>
      !t.collapsed ||
      state.entities.some((e) => e.health > 0 && e.tunnel?.id === t.id),
  );
}

export function updateTunnelUnit(
  state: GameState,
  e: Entity,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): void {
  if (!e.tunnel) {
    if (phase === "fire") return;
    if (e.order.type !== "enter-tunnel") return;
    const entrance = state.entities.find(
      (other) =>
        other.id ===
        (e.order.type === "enter-tunnel" ? e.order.entranceId : -1),
    );
    const t = entrance && tunnelForEntrance(state, entrance.id);
    if (!entrance || !t || !tunnelOpen(state, t) || !tunnelEligible(e)) {
      setOrder(e, { type: "idle" });
      return;
    }
    treatWounded(state, e);
    if (distance(e, entrance) > 1400) {
      moveIntoArea(
        state,
        e,
        `tunnel:${entrance.id}`,
        (point) => distance(point, entrance) <= 1400,
      );
      return;
    }
    const entry = t.entrances[0] === entrance.id ? 0 : 1;
    const progress = entry === 0 ? 0 : tunnelLength(t.route);
    if (
      state.entities.some(
        (other) =>
          other.health > 0 &&
          other.tunnel?.id === t.id &&
          Math.abs(other.tunnel.progress - progress) <
            DEFINITIONS[e.kind].radius + DEFINITIONS[other.kind].radius,
      )
    )
      return;
    e.tunnel = { id: t.id, entry, progress };
    // Going underground leaves the field and ends a dog's pin (#423) and an
    // Iron Curtain (#810).
    releasePin(state, e);
    delete e.ironCurtain;
    e.movement!.path = [];
    Object.assign(e, tunnelPoint(t.route, progress));
    return;
  }
  const transit = e.tunnel;
  const t = state.tunnels.find((t) => t.id === transit.id);
  if (!t || !tunnelOpen(state, t)) return; // Collapse recovery owns these units.
  const length = tunnelLength(t.route);
  const destination = transit.entry === 0 ? length : 0;
  if (phase !== "fire") {
    if (phase === "move" && heldInCombat(state, e.id)) return;
    if (transit.progress === destination) {
      const result = exitAt(state, e, t, transit.entry === 0 ? 1 : 0);
      if (result === "exited") return;
      if (result === "sealed") {
        // Both ends sealed: going back would only bounce forever, so come up
        // near the far end instead (#826). With no free level tile anywhere,
        // stay and try again next tick.
        if (endSealed(state, e, t, transit.entry)) {
          surfaceNear(state, e, t, transit.entry === 0 ? 1 : 0);
          return;
        }
        // The far end can never be left, so head back to the other end
        // instead of waiting underground forever (#826).
        transit.entry = transit.entry === 0 ? 1 : 0;
        return;
      }
    }
  }
  const def = DEFINITIONS[e.kind];
  const frozenDistance = (other: Entity) => {
    const pos = frozenTargetPosition(state, other);
    return pos.x === other.x && pos.y === other.y
      ? battleDistance(e, other)
      : battleDistance(e, { ...other, x: pos.x, y: pos.y });
  };
  const target = state.entities
    .filter(
      (other) =>
        other.owner !== e.owner &&
        other.health > 0 &&
        other.tunnel?.id === t.id &&
        frozenDistance(other) <=
          def.weapon!.range + DEFINITIONS[other.kind].radius,
    )
    .sort((a, b) => frozenDistance(a) - frozenDistance(b) || a.id - b.id)[0];
  if (target) {
    if (phase !== "move" && e.weapon!.nextAttack <= state.tick) {
      // Firing gives a camouflaged unit away, inside a tunnel too (#321).
      const damage = shotDamage(state, e, target, true);
      e.weapon!.nextAttack = state.tick + weaponCooldown(state, e);
      deferCombatEffect(state, () => {
        reveal(e);
        applyDamage(target, damage, observer);
        event(state, "shot", e, target);
      });
      deferCombatFollowup(state, () => {
        releaseHealPulse(state, e);
      });
      if (phase === "fire") markCombatHeld(state, e.id);
    }
    return;
  }
  if (phase === "fire") return;
  treatWounded(state, e);
  const direction = transit.entry === 0 ? 1 : -1;
  let step = Math.min(
    Math.floor((def.movement!.speed * TUNNEL_SPEED_PERCENT) / 100),
    Math.abs(destination - transit.progress),
  );
  for (const other of state.entities) {
    if (other.id === e.id || other.health <= 0 || other.tunnel?.id !== t.id)
      continue;
    const ahead = (other.tunnel.progress - transit.progress) * direction;
    if (ahead > 0)
      step = Math.min(
        step,
        Math.max(0, ahead - def.radius - DEFINITIONS[other.kind].radius),
      );
  }
  const before = { x: e.x, y: e.y };
  transit.progress += step * direction;
  Object.assign(e, tunnelPoint(t.route, transit.progress));
  if (step > 0) {
    e.facing = Math.atan2(e.y - before.y, e.x - before.x);
    // Underground too, the chassis follows its steps (#633).
    if (e.hullFacing !== undefined) e.hullFacing = e.facing;
  }
}

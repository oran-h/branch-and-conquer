import {
  TILE,
  type CommandResult,
  type Entity,
  type GameState,
  type PlayerId,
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
import { shotDamage } from "../damage";
import { event } from "../events";
import { distance } from "../geometry";
import { battleDistance, tunnelEligible } from "../layers";
import { setOrder } from "../orders";
import {
  findPath,
  mirroredFor,
  nearestWalkable,
  walkable,
} from "../pathfinding";
import { moveIntoArea } from "../systems/movement";
import { releaseHealPulse, treatWounded } from "../systems/healing";
import { tunnelForEntrance } from "./construction";
import { isGroundUnit } from "../buildings/occupancy";
import { canTraverseElevation } from "../topography";
import { canObserve } from "../observation";
import { reveal } from "../systems/camouflage";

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

/**
 * Brings `e` up on the nearest tile it can stand on around `end` (#826).
 * Only for a traveler that can't use any exit tile at either end, so it
 * isn't stuck underground and refusing orders for the rest of the match.
 */
function surfaceNear(
  state: GameState,
  e: Entity,
  t: TunnelConnection,
  end: 0 | 1,
): boolean {
  const spot = nearestWalkable(state, endPoint(t, end), e, mirroredFor(e));
  if (!spot) return false;
  delete e.tunnel;
  e.x = spot.x;
  e.y = spot.y;
  setOrder(e, { type: "idle" });
  return true;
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
      if (
        state.entities.some(
          (other) =>
            other.id !== e.id &&
            other.health > 0 &&
            isGroundUnit(other) &&
            DEFINITIONS[other.kind].domain !== "water" &&
            distance(point, other) <
              DEFINITIONS[e.kind].radius + DEFINITIONS[other.kind].radius,
        )
      )
        continue;
      delete e.tunnel;
      e.x = point.x;
      e.y = point.y;
      setOrder(e, { type: "idle" });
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
): void {
  if (!e.tunnel) {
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
  if (transit.progress === destination) {
    const result = exitAt(state, e, t, transit.entry === 0 ? 1 : 0);
    if (result === "exited") return;
    if (result === "sealed") {
      // Both ends sealed: going back would only bounce forever (#826).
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
  const def = DEFINITIONS[e.kind];
  const target = state.entities
    .filter(
      (other) =>
        other.owner !== e.owner &&
        other.health > 0 &&
        other.tunnel?.id === t.id &&
        battleDistance(e, other) <=
          def.weapon!.range + DEFINITIONS[other.kind].radius,
    )
    .sort(
      (a, b) => battleDistance(e, a) - battleDistance(e, b) || a.id - b.id,
    )[0];
  if (target) {
    if (e.weapon!.nextAttack <= state.tick) {
      // Firing gives a camouflaged unit away, inside a tunnel too (#321).
      reveal(e);
      applyDamage(target, shotDamage(state, e, target, true), observer);
      e.weapon!.nextAttack = state.tick + def.weapon!.cooldown;
      event(state, "shot", e, target);
      releaseHealPulse(state, e);
    }
    return;
  }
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

import type { DamageObserver } from "../entities";
import {
  TILE,
  type Entity,
  type FallingWreck,
  type GameState,
} from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { applyDamage } from "../entities";
import { distance } from "../geometry";
import { protectedTunnel } from "../tunnels/protection";
import { layerOf } from "../targeting";
import { garrisonDistance } from "../garrisons/state";
import { damageGarrison } from "../garrisons/damage";

/**
 * A destroyed unit with a `crash` rule (the Attack Helicopter) does not vanish:
 * it becomes a falling wreck at the spot where it was shot down. Called once,
 * on the tick it is removed.
 */
export function startCrash(state: GameState, entity: Entity): void {
  const crash = DEFINITIONS[entity.kind].crash;
  if (!crash) return;
  state.wrecks.push({
    id: entity.id,
    owner: entity.owner,
    kind: entity.kind,
    x: entity.x,
    y: entity.y,
    facing: entity.facing,
    startTick: state.tick,
    landTick: state.tick + crash.ticks,
  });
}

/**
 * Wrecks that land this tick damage every ground entity of either side within
 * their radius, by a flat amount like an airstrike missile (no armor scaling),
 * and are then gone. Runs before the outcome, so what they destroy is removed
 * on the same tick. Entities are visited in state order, so the result does
 * not depend on anything but the state.
 */
export function resolveWrecks(
  state: GameState,
  observer?: DamageObserver,
): void {
  const landed = state.wrecks.filter((w) => w.landTick <= state.tick);
  if (landed.length === 0) return;
  state.wrecks = state.wrecks.filter((w) => w.landTick > state.tick);
  for (const wreck of landed) {
    const crash = DEFINITIONS[wreck.kind].crash;
    if (!crash) continue;
    for (const building of state.garrisons ?? [])
      if (garrisonDistance(building, wreck) <= crash.tileRadius * TILE)
        damageGarrison(state, building, crash.damage);
    for (const entity of state.entities)
      if (
        entity.health > 0 &&
        // An underground traveller (tunnels) is not beneath the wreck, as for
        // the Base Blast.
        !entity.tunnel &&
        // The wreck's own side keeps the friendly fire, but an enemy entrance
        // stays protected until its connection is built (as for airstrikes).
        !(entity.owner !== wreck.owner && protectedTunnel(state, entity)) &&
        layerOf(entity.kind) === "ground" &&
        distance(entity, wreck) <= crash.tileRadius * TILE
      )
        applyDamage(entity, crash.damage, observer);
    state.events.push({
      tick: state.tick,
      type: "wreck-impact",
      entityId: 0,
      from: { x: wreck.x, y: wreck.y },
      to: { x: wreck.x, y: wreck.y },
      owner: wreck.owner,
    });
  }
}

/**
 * Checks the falling wrecks of a restored snapshot (#328). Each must be a
 * wreck this simulation could have made and not yet landed: a known kind with
 * a `crash` rule, a destroyed unit's id that no living entity or other wreck
 * has (so its landing damage cannot be applied twice), a position on the
 * battlefield, and a fall of exactly that kind's length that started at tick
 * 0 or later but before the snapshot's tick, and lands at it or later.
 * Anything else would make a later tick throw or deal damage twice, so
 * restore rejects it.
 */
export function restoreWrecks(state: GameState): void {
  const invalid = () => new Error("Invalid falling wrecks in snapshot");
  if (!Object.hasOwn(state, "wrecks")) state.wrecks = [];
  if (!Array.isArray(state.wrecks)) throw invalid();
  const living = new Set(state.entities.map((e) => e.id));
  const seen = new Set<number>();
  const int = (v: unknown): v is number =>
    typeof v === "number" && Number.isSafeInteger(v);
  for (const wreck of state.wrecks as unknown[]) {
    if (!wreck || typeof wreck !== "object") throw invalid();
    const w = wreck as Partial<FallingWreck>;
    const crash =
      typeof w.kind === "string" && Object.hasOwn(DEFINITIONS, w.kind)
        ? DEFINITIONS[w.kind].crash
        : undefined;
    if (
      !crash ||
      !int(w.id) ||
      w.id <= 0 ||
      !(int(state.nextId) && w.id < state.nextId) ||
      living.has(w.id) ||
      seen.has(w.id) ||
      (w.owner !== 0 && w.owner !== 1) ||
      !int(w.x) ||
      !int(w.y) ||
      w.x < 0 ||
      w.y < 0 ||
      w.x > state.map.width * TILE ||
      w.y > state.map.height * TILE ||
      typeof w.facing !== "number" ||
      !Number.isFinite(w.facing) ||
      !int(w.startTick) ||
      !int(w.landTick) ||
      w.landTick - w.startTick !== crash.ticks ||
      w.startTick < 0 ||
      w.startTick >= state.tick ||
      w.landTick < state.tick
    )
      throw invalid();
    seen.add(w.id);
  }
}

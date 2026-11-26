import type { Entity, EntityKind, Layer } from "@bac/shared";
import { DEFINITIONS, isDroneTarget } from "@bac/content";

const ALL_LAYERS: readonly Layer[] = ["ground", "air"];

/** The layer an entity kind occupies. Everything is on the ground unless its definition says otherwise. */
export function layerOf(kind: EntityKind): Layer {
  return DEFINITIONS[kind].layer ?? "ground";
}

/** True for entities that fly, so ground terrain, structures and ground traffic do not affect them. */
export function isAirborne(entity: { kind: EntityKind }): boolean {
  return layerOf(entity.kind) === "air";
}

/**
 * The single rule for whether an attacker's weapon can hit a target. Combat
 * units, defenses, attack orders and the interface all ask this, so
 * ground-only or air-capable weapons are declared in a definition instead of
 * inferred from a kind check. An interceptor (the Anti-Tank Drone) is the
 * exception that names its target: it only ever attacks what `isDroneTarget`
 * allows (Tanks and infantry).
 */
export function canTarget(
  attacker: Pick<Entity, "kind" | "tunnel">,
  target: Pick<Entity, "kind" | "tunnel">,
): boolean {
  if (attacker.tunnel?.id !== target.tunnel?.id) return false;
  const def = DEFINITIONS[attacker.kind];
  if (def.behavior === "intercept" && !isDroneTarget(target.kind)) return false;
  // A high-flying UAV (#589) is out of reach of every weapon that does not
  // declare `reachesHighAltitude`: only the Attack Helicopter and Iron Dome.
  if (DEFINITIONS[target.kind].highAltitude && !def.reachesHighAltitude)
    return false;
  return (def.targets ?? ALL_LAYERS).includes(layerOf(target.kind));
}

/**
 * Player-facing explanation when a layer rule refuses an explicit attack order.
 * Shared by command validation and browser click feedback so both always agree.
 */
export function targetLayerRefusal(
  attackers: readonly Pick<Entity, "kind" | "tunnel">[],
  target: Pick<Entity, "kind" | "tunnel">,
): string {
  if (attackers.some((unit) => unit.tunnel?.id !== target.tunnel?.id))
    return "Selected units cannot hit that target.";
  // A high flyer (#589) is refused to anti-air weapons too, so the reason
  // names the altitude and the only counters, rather than "air targets".
  if (
    DEFINITIONS[target.kind].highAltitude &&
    attackers.some((unit) => !DEFINITIONS[unit.kind].reachesHighAltitude)
  )
    return `The ${DEFINITIONS[target.kind].name} flies too high: only Attack Helicopters and Iron Domes can reach it.`;
  return isAirborne(target)
    ? "Selected units cannot attack air targets."
    : "Selected units can only attack air targets.";
}

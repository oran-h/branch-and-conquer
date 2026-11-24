import type { Entity } from "@bac/shared";
import { distance } from "./geometry";

/** Surface units and each separate tunnel are distinct combat/healing spaces. */
export function sameBattlefield(a: Entity, b: Entity): boolean {
  return a.tunnel?.id === b.tunnel?.id;
}

export function battleDistance(a: Entity, b: Entity): number {
  if (!sameBattlefield(a, b)) return Infinity;
  return a.tunnel && b.tunnel
    ? Math.abs(a.tunnel.progress - b.tunnel.progress)
    : distance(a, b);
}

export const tunnelEligible = (entity: Pick<Entity, "kind">): boolean =>
  entity.kind === "soldier" || entity.kind === "medic";

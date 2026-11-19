import type { EntityKind, Layer } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";

export function layerOf(kind: EntityKind): Layer {
  return DEFINITIONS[kind].layer ?? "ground";
}

export function isAirborne(entity: { kind: EntityKind }): boolean {
  return layerOf(entity.kind) === "air";
}

import type { EntityKind, GameMode } from "@bac/shared";
import { DEFINITIONS, producerKindOf } from "./units";

export const NAVAL_BATTLEFIELD = "tidal-reach" as const;

/** Symmetric beachheads on Tidal Reach's contested central island. */
export const NAVAL_ISLAND_PORT_SITES = [
  { tileX: 32, tileY: 24 },
  { tileX: 39, tileY: 23 },
] as const;

/** Naval Ports support a local economy as well as their ordinary ship queue. */
export function producerSupports(
  kind: EntityKind,
  producer: EntityKind,
  mode?: GameMode,
): boolean {
  return (
    availableInMode(kind, mode) &&
    (producerKindOf(kind) === producer ||
      (mode === "naval" && producer === "port" && kind === "harvester"))
  );
}

/** Watercraft transport is a Naval Warfare capability; jeeps retain their rules. */
export function transportAvailableInMode(
  kind: EntityKind,
  mode?: GameMode,
): boolean {
  const def = DEFINITIONS[kind];
  return !!def.transport && (def.domain !== "water" || mode === "naval");
}

/** The first naval roster shares the existing economy and ship contracts. */
export function availableInMode(kind: EntityKind, mode?: GameMode): boolean {
  if (kind === "jet-ski" || kind === "warship") return mode === "naval";
  return (
    mode !== "naval" ||
    kind === "headquarters" ||
    kind === "port" ||
    kind === "harvester" ||
    kind === "soldier" ||
    kind === "gunboat"
  );
}

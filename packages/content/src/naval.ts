import type { EntityKind, GameMode } from "@bac/shared";

export const NAVAL_BATTLEFIELD = "tidal-reach" as const;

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

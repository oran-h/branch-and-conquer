import { BATTLEFIELDS, NAVAL_BATTLEFIELD } from "@bac/content";
import type { BattlefieldId, GameMode } from "@bac/shared";
import verdantDividePreview from "../assets/map-previews/verdant-divide.jpg";
import copperSpringPreview from "../assets/map-previews/copper-spring.jpg";
import alpineSpringPreview from "../assets/map-previews/alpine-spring.jpg";
import tidalReachPreview from "../assets/map-previews/tidal-reach.jpg";

export interface BattlefieldMeta {
  readonly id: BattlefieldId;
  readonly name: string;
  readonly feature: string;
  readonly summary: string;
  readonly modes: readonly GameMode[];
  readonly previewImage?: string;
  readonly procedural?: boolean;
}

/**
 * Declarative battlefield metadata powering the Selected Map Preview card and
 * the dedicated Map Selection modal. Adding future maps (e.g. Frontier
 * Dominion) only requires adding an entry here alongside its content module.
 */
export const BATTLEFIELD_CATALOG: readonly BattlefieldMeta[] = [
  {
    id: "verdant-divide",
    name: BATTLEFIELDS["verdant-divide"].name,
    feature: "Vantage Points",
    summary: "Bridged river valley with flanking roads and hilltop beacons.",
    modes: ["skirmish", "survival", "sandbox"],
    previewImage: verdantDividePreview,
  },
  {
    id: "copper-spring",
    name: BATTLEFIELDS["copper-spring"].name,
    feature: "Central Lake",
    summary: "Permanent copper cliffs framing north and south choke shelves.",
    modes: ["skirmish", "survival", "sandbox"],
    previewImage: copperSpringPreview,
  },
  {
    id: "alpine-spring",
    name: BATTLEFIELDS["alpine-spring"].name,
    feature: "Cable Car",
    summary: "Snowy mountain pass with a cable car crossing for infantry.",
    modes: ["skirmish", "survival", "sandbox"],
    previewImage: alpineSpringPreview,
  },
  {
    id: "random",
    name: BATTLEFIELDS.random.name,
    feature: "Procedural Seed",
    summary: "Symmetrical generated battlefield — customize or roll any seed.",
    modes: ["skirmish", "survival", "sandbox"],
    procedural: true,
  },
  {
    id: "tidal-reach",
    name: BATTLEFIELDS["tidal-reach"].name,
    feature: "Island Fleet",
    summary: "Archipelago channels built for coastal Ports and Gunboat fleets.",
    modes: ["naval"],
    previewImage: tidalReachPreview,
  },
];

export function getBattlefieldMeta(id: BattlefieldId): BattlefieldMeta {
  return (
    BATTLEFIELD_CATALOG.find((entry) => entry.id === id) ??
    BATTLEFIELD_CATALOG[0]!
  );
}

/** Returns only battlefields legally playable in `mode`. */
export function compatibleBattlefields(mode: GameMode): BattlefieldMeta[] {
  return BATTLEFIELD_CATALOG.filter((entry) => entry.modes.includes(mode));
}

/** True when `mode` is locked to a single fixed battlefield (e.g. Naval Warfare). */
export function isFixedBattlefieldMode(mode: GameMode): boolean {
  return compatibleBattlefields(mode).length <= 1;
}

export function defaultBattlefieldForMode(mode: GameMode): BattlefieldId {
  if (mode === "naval") return NAVAL_BATTLEFIELD;
  return compatibleBattlefields(mode)[0]?.id ?? "verdant-divide";
}

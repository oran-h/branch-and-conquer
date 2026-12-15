import { SHEETS } from "./sheets.js";

/**
 * Sprite sheets owned by the PBR render studio (`tools/render-studio`).
 * The legacy sprite baker must never overwrite or check these outputs,
 * while retaining source models in `MODELS` for remaining legacy assets.
 */
export const PBR_OWNED_SHEETS = new Set([
  // Core units/HQ (tools/render-studio/bake-units.mjs)
  "tank",
  "harvester",
  "headquarters",
  // Full 42° PBR roster + rigged infantry (tools/render-studio/bake-roster.mjs)
  "soldier",
  "medic",
  "rpg-soldier",
  "grenadier",
  "machine-gunner",
  "flame-trooper",
  "shielded-sentinel",
  "heavy-harvester",
  "artillery",
  "bulldozer",
  "pontoon-bridgelayer",
  "attack-helicopter",
  "anti-tank-drone",
  "drone",
  "gunboat",
  "jet-ski",
  "warship",
  "turret",
  "sniper-tower",
  "iron-dome",
  "refinery",
  "port",
  "tunnel-entrance",
  "repair-depot",
  "scout",
  "wall",
  "storm-beacon",
  "flak-truck",
  "attack-jeep",
  "cryo-trooper",
  "thief",
  // PBR props & hero portraits (bake-props.mjs / bake-portraits.mjs)
  "pines",
  "granite-rocks",
  "crystals",
  "portraits",
]);

/**
 * Selects the legacy sheets that `pnpm bake:sprites` is allowed to bake or
 * check. Explicitly rejects any PBR-owned sheet name so each shipped PNG has
 * exactly one active bake pipeline.
 */
export function selectLegacySheets(only) {
  if (only) {
    if (PBR_OWNED_SHEETS.has(only)) {
      throw new Error(
        `Sheet "${only}" is owned by the PBR render studio (tools/render-studio), not the legacy sprite baker. Rebuild it with tools/render-studio/bake-roster.mjs, bake-units.mjs, bake-portraits.mjs, or bake-props.mjs.`,
      );
    }
    if (!Object.hasOwn(SHEETS, only)) {
      throw new Error(`Unknown legacy sprite sheet "${only}".`);
    }
    return [[only, SHEETS[only]]];
  }
  return Object.entries(SHEETS).filter(([name]) => !PBR_OWNED_SHEETS.has(name));
}

import { SHEETS } from "./sheets.js";

/**
 * Sprite sheets owned by the PBR render studio (`tools/render-studio`).
 * The legacy sprite baker must never overwrite or check these outputs,
 * while retaining source models in `MODELS` for remaining legacy units.
 */
export const PBR_OWNED_SHEETS = new Set([
  "soldier",
  "tank",
  "harvester",
  "headquarters",
  "pines",
  "granite-rocks",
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
        `Sheet "${only}" is owned by the PBR render studio (tools/render-studio), not the legacy sprite baker. Rebuild it with tools/render-studio/bake-units.mjs or bake-props.mjs.`,
      );
    }
    if (!Object.hasOwn(SHEETS, only)) {
      throw new Error(`Unknown legacy sprite sheet "${only}".`);
    }
    return [[only, SHEETS[only]]];
  }
  return Object.entries(SHEETS).filter(([name]) => !PBR_OWNED_SHEETS.has(name));
}

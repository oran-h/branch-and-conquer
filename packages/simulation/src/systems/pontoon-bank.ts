import { terrainPassable } from "@bac/content";
import { TERRAIN_RAMP } from "@bac/shared";

/** A ramp is walkable for a pontoon bank even though terrainPassable excludes it. */
export function pontoonBankPassable(code: number | undefined): boolean {
  return code !== undefined && (code === TERRAIN_RAMP || terrainPassable(code));
}

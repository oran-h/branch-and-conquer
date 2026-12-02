import type { EntityKind, PlayerId } from "@bac/shared";
import { entityTexture } from "../art";
import { entitySheet, sheetTexture } from "../art/units3d";

/**
 * The texture key of a piece in its owner's colour: its direction sheet when
 * it has one, else its single image. A building that changes owner (#365)
 * asks again, so it is redrawn in the new colour.
 */
export function spriteTexture(
  kind: EntityKind,
  owner: PlayerId,
  upgraded = false,
): string {
  return entitySheet(kind)
    ? sheetTexture(kind, owner, upgraded)
    : entityTexture(kind, owner);
}

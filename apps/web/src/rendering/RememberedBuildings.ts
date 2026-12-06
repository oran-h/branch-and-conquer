import type Phaser from "phaser";
import type { GameState, RememberedBuilding } from "@bac/shared";
import { entityTexture } from "../art";
import { PRESENTATION } from "../art/presentation";
import { entitySheet, sheetFrame, sheetTexture } from "../art/units3d";
import { WORLD_TO_SCREEN as scale } from "./metrics";
import { REMEMBERED_ALPHA, SHROUD_DEPTH } from "./ShroudRenderer";

/**
 * Enemy buildings the player saw earlier and does not see now (#358), drawn
 * faded where they were last seen, on top of the fog so they stay readable.
 * They are images only: no health, construction or production is known or
 * drawn, and they are not entities, so they cannot be selected, hovered or
 * targeted. One stays until the player sees its tile again, even if it has
 * been destroyed since.
 */
export class RememberedBuildings {
  private readonly images = new Map<number, Phaser.GameObjects.Image>();

  constructor(private readonly scene: Phaser.Scene) {}

  render(state: GameState): void {
    const remembered = state.rememberedBuildings[0] ?? [];
    const ids = new Set(remembered.map((b) => b.id));
    for (const [id, image] of this.images)
      if (!ids.has(id)) {
        image.destroy();
        this.images.delete(id);
      }
    for (const building of remembered)
      if (!this.images.has(building.id))
        this.images.set(building.id, this.create(building));
  }

  /** The ids drawn, for development checks and tests. */
  drawn(): number[] {
    return [...this.images.keys()];
  }

  reset(): void {
    for (const image of this.images.values()) image.destroy();
    this.images.clear();
  }

  private create(building: RememberedBuilding): Phaser.GameObjects.Image {
    const sheet = entitySheet(building.kind);
    const x = building.x * scale,
      y = building.y * scale;
    const image = this.scene.add.image(
      x,
      y,
      sheet
        ? sheetTexture(building.kind, building.owner)
        : entityTexture(building.kind, building.owner),
    );
    if (sheet) {
      image.setOrigin(sheet.origin.x, sheet.origin.y);
      image.setFrame(sheetFrame(building.kind, 0));
    }
    const size = sheet?.displaySize ?? PRESENTATION[building.kind].displaySize;
    return image
      .setDisplaySize(size, size)
      .setAlpha(REMEMBERED_ALPHA)
      .setDepth(SHROUD_DEPTH + 1 + y / 1000);
  }
}

import type Phaser from "phaser";
import { GARRISON } from "@bac/content";
import type { GameState } from "@bac/shared";
import { selectedGarrisonId } from "../input/garrison";
import {
  STRONGPOINT_TEXTURE,
  STRONGPOINT_ORIGIN_Y,
  strongpointFrame,
} from "../art/strongpoint";
import { WORLD_TO_SCREEN as scale } from "./metrics";

/** Observed shells only. The baked ruin is cosmetic and never blocks movement. */
export class GarrisonRenderer {
  private readonly sprites = new Map<number, Phaser.GameObjects.Image>();
  constructor(private readonly scene: Phaser.Scene) {}

  reset(): void {
    for (const sprite of this.sprites.values()) sprite.destroy();
    this.sprites.clear();
  }

  render(g: Phaser.GameObjects.Graphics, state: GameState): void {
    const present = new Set<number>();
    for (const building of state.garrisons ?? []) {
      present.add(building.id);
      const x = building.x * scale,
        y = building.y * scale;
      const half = 1500 * scale;
      let sprite = this.sprites.get(building.id);
      if (!sprite) {
        sprite = this.scene.add
          .image(x, y, STRONGPOINT_TEXTURE)
          .setOrigin(0.5, STRONGPOINT_ORIGIN_Y);
        this.sprites.set(building.id, sprite);
      }
      sprite
        .setPosition(x, y)
        .setFrame(strongpointFrame(building.health))
        .setDisplaySize(half * 2.85, half * 2.85)
        .setDepth(building.health > 0 ? y : -0.7);
      const selected = selectedGarrisonId() === building.id;
      const team =
        building.owner === 0
          ? 0x60a5fa
          : building.owner === 1
            ? 0xf87171
            : 0xd6c9a0;
      if (selected) {
        g.lineStyle(2, 0xe7f7be, 0.85);
        // Ground corners show the actual square gameplay footprint.
        for (const dx of [-1, 1])
          for (const dy of [-1, 1]) {
            g.lineBetween(
              x + dx * half,
              y + dy * half,
              x + dx * (half - 13),
              y + dy * half,
            );
            g.lineBetween(
              x + dx * half,
              y + dy * half,
              x + dx * half,
              y + dy * (half - 13),
            );
          }
      }
      if (building.health <= 0) continue;
      g.fillStyle(0x101815, 0.9);
      g.fillRect(x - 35, y + half + 5, 70, 5);
      g.fillStyle(building.health < 200 ? 0xff7a5c : team);
      g.fillRect(
        x - 35,
        y + half + 5,
        (70 * building.health) / GARRISON.health,
        5,
      );
      if (building.owner === 0)
        for (let seat = 0; seat < GARRISON.capacity; seat++) {
          g.lineStyle(1, team);
          g.strokeCircle(x - 14 + seat * 14, y + half + 19, 4);
          if (seat < building.occupants.length) {
            g.fillStyle(team);
            g.fillCircle(x - 14 + seat * 14, y + half + 19, 3);
          }
        }
    }
    for (const [id, sprite] of this.sprites)
      if (!present.has(id)) {
        sprite.destroy();
        this.sprites.delete(id);
      }
  }
}

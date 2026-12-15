import type Phaser from "phaser";
import { selectedHeadquarters } from "../input/rally";
import { WORLD_TO_SCREEN as scale } from "./metrics";
import { flagCloth, rallyFlags, type RallyFlag } from "./rally-flags";

/**
 * Shows where new units will gather while the player's headquarters is
 * selected: the default rally point, and the infantry and vehicle points
 * when they are set (#544), each with its own colour and flag shape.
 */
export class RallyRenderer {
  render(g: Phaser.GameObjects.Graphics): void {
    const hq = selectedHeadquarters();
    if (!hq) return;
    for (const flag of rallyFlags(hq)) this.flag(g, hq, flag);
  }

  private flag(
    g: Phaser.GameObjects.Graphics,
    hq: { x: number; y: number },
    flag: RallyFlag,
  ): void {
    const fromX = hq.x * scale,
      fromY = hq.y * scale,
      x = flag.point.x * scale,
      y = flag.point.y * scale;
    const length = Math.hypot(x - fromX, y - fromY);
    const dashes = Math.floor(length / 14);
    g.lineStyle(1.5, flag.category === "default" ? 0xcde79b : flag.color, 0.45);
    for (let i = 0; i < dashes; i += 2) {
      const a = i / dashes,
        b = Math.min(1, (i + 1) / dashes);
      g.lineBetween(
        fromX + (x - fromX) * a,
        fromY + (y - fromY) * a,
        fromX + (x - fromX) * b,
        fromY + (y - fromY) * b,
      );
    }
    g.fillStyle(0x18251b, 0.55);
    g.fillEllipse(x, y, 16, 6);
    g.lineStyle(2, 0xe3f6cf, 1);
    g.lineBetween(x, y, x, y - 26);
    const cloth = flagCloth(flag.shape, 15);
    const trace = () => {
      g.beginPath();
      cloth.forEach(([dx, dy], k) =>
        k ? g.lineTo(x + dx, y - 26 + dy) : g.moveTo(x + dx, y - 26 + dy),
      );
      g.closePath();
    };
    g.fillStyle(flag.color, 1);
    trace();
    g.fillPath();
    g.lineStyle(1, 0x18251b, 0.8);
    trace();
    g.strokePath();
  }
}

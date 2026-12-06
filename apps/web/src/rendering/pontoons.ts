import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { pontoonPreviewAtHover } from "../input/pontoon";
import { TILE_PIXELS } from "./metrics";

export class PontoonRenderer {
  render(
    marks: Phaser.GameObjects.Graphics,
    g: Phaser.GameObjects.Graphics,
    state: GameState,
  ): void {
    const s = TILE_PIXELS;
    const preview = pontoonPreviewAtHover();
    if (preview) {
      const { hover, plan } = preview;
      if (plan.ok) {
        g.fillStyle(0x4ade80, 0.35);
        g.lineStyle(2, 0x22c55e, 0.9);
        for (const t of plan.tiles) {
          g.fillRect(t.tileX * s + 2, t.tileY * s + 2, s - 4, s - 4);
          g.strokeRect(t.tileX * s + 2, t.tileY * s + 2, s - 4, s - 4);
        }
        // Highlight Bridgelayer work-point bank
        g.lineStyle(2, 0xfacc15, 0.95);
        g.strokeCircle(
          (plan.nearBank.tileX + 0.5) * s,
          (plan.nearBank.tileY + 0.5) * s,
          s * 0.38,
        );
      } else {
        g.fillStyle(0xf87171, 0.35);
        g.lineStyle(2, 0xef4444, 0.9);
        g.fillRect(hover.tileX * s + 2, hover.tileY * s + 2, s - 4, s - 4);
        g.strokeRect(hover.tileX * s + 2, hover.tileY * s + 2, s - 4, s - 4);
      }
    }
    for (const pontoon of state.pontoons ?? []) {
      const ratio =
        pontoon.status === "building"
          ? Math.max(0.1, pontoon.progress / pontoon.buildTicks)
          : 1;
      const visibleCount = Math.max(1, Math.ceil(pontoon.tiles.length * ratio));
      const horiz =
        pontoon.tiles.length > 1
          ? pontoon.tiles[1]!.tileX !== pontoon.tiles[0]!.tileX
          : Math.abs(pontoon.farBank.tileX - pontoon.nearBank.tileX) > 0;
      const team = pontoon.owner === 0 ? 0x60a5fa : 0xf87171;
      const damaged = pontoon.health < pontoon.maxHealth * 0.55;

      for (let i = 0; i < visibleCount; i++) {
        const t = pontoon.tiles[i]!;
        const x = t.tileX * s;
        const y = t.tileY * s;
        // Twin floating pontoons + olive-drab steel deck drawn under units
        marks.fillStyle(0x28362e, pontoon.status === "building" ? 0.65 : 0.95);
        if (horiz) {
          marks.fillRect(x + 1, y + 4, s - 2, s - 8);
          marks.fillStyle(damaged ? 0x5c4638 : 0x5d6854, 0.95);
          marks.fillRect(x + 1, y + 7, s - 2, s - 14);
          marks.fillStyle(team, 0.85);
          marks.fillRect(x + 2, y + 6, s - 4, 2);
          marks.fillRect(x + 2, y + s - 8, s - 4, 2);
        } else {
          marks.fillRect(x + 4, y + 1, s - 8, s - 2);
          marks.fillStyle(damaged ? 0x5c4638 : 0x5d6854, 0.95);
          marks.fillRect(x + 7, y + 1, s - 14, s - 2);
          marks.fillStyle(team, 0.85);
          marks.fillRect(x + 6, y + 2, 2, s - 4);
          marks.fillRect(x + s - 8, y + 2, 2, s - 4);
        }
      }

      const mid = pontoon.tiles[Math.floor(pontoon.tiles.length / 2)]!;
      const cx = (mid.tileX + 0.5) * s;
      const cy = (mid.tileY + 0.5) * s;
      if (pontoon.status === "building") {
        g.fillStyle(0x101815, 0.9);
        g.fillRect(cx - 20, cy - 16, 40, 5);
        g.fillStyle(0xfacc15, 0.95);
        g.fillRect(cx - 20, cy - 16, 40 * ratio, 5);
      } else if (pontoon.health < pontoon.maxHealth) {
        g.fillStyle(0x101815, 0.9);
        g.fillRect(cx - 20, cy - 16, 40, 4);
        g.fillStyle(damaged ? 0xff7a5c : team, 0.95);
        g.fillRect(
          cx - 20,
          cy - 16,
          (40 * pontoon.health) / pontoon.maxHealth,
          4,
        );
      }
    }

    // Expanding water ripples when a pontoon collapses
    for (const ev of state.events) {
      if (ev.type !== "pontoon-destroyed") continue;
      const age = state.tick - ev.tick;
      if (age < 0 || age > 24) continue;
      const alpha = 1 - age / 24;
      const radius = 10 + age * 1.8;
      g.lineStyle(2, 0x93c5fd, alpha);
      g.strokeCircle((ev.to.x / 1000) * s, (ev.to.y / 1000) * s, radius);
    }
  }
}

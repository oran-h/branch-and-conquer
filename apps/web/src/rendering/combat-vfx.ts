import type Phaser from "phaser";
import { HIDDEN_SOURCE } from "@bac/simulation";
import type { BattleEvent } from "@bac/shared";

/** True when Fog of War redacted the shooter's identity/origin onto `to`. */
export function isHiddenOrigin(event: Pick<BattleEvent, "entityId">): boolean {
  return event.entityId === HIDDEN_SOURCE;
}

/** True when Fog of War redacted an unseen target onto the visible shooter's `from`. */
export function isHiddenTarget(
  event: Pick<BattleEvent, "entityId" | "from" | "to">,
): boolean {
  return (
    event.entityId !== HIDDEN_SOURCE &&
    event.from.x === event.to.x &&
    event.from.y === event.to.y
  );
}

/**
 * Draws a directional cone muzzle flash aimed along `angle`, replacing flat
 * circular dots with an angled tactical flash + hot white-gold core.
 */
export function drawMuzzleCone(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  alpha: number,
  reduced: boolean,
): void {
  if (alpha <= 0) return;
  if (reduced) {
    g.fillStyle(0xffe5a8, alpha * 0.85);
    g.fillCircle(x, y, Math.max(2.5, width * 0.65));
    return;
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const px = -sin;
  const py = cos;
  const tipX = x + cos * length;
  const tipY = y + sin * length;
  const sideX = x + cos * (length * 0.35);
  const sideY = y + sin * (length * 0.35);

  // Outer warm amber-orange muzzle cone
  g.fillStyle(0xff9c3b, alpha * 0.78);
  g.fillTriangle(x, y, sideX + px * width, sideY + py * width, tipX, tipY);
  g.fillTriangle(x, y, sideX - px * width, sideY - py * width, tipX, tipY);
  // Inner hot white-gold core
  g.fillStyle(0xfff6d1, alpha * 0.96);
  g.fillCircle(x + cos * 2, y + sin * 2, Math.max(2, width * 0.55));
}

/** Draws a brief directional impact spark burst at `(x, y)`. */
export function drawImpactSparks(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  seed: number,
  radius: number,
  alpha: number,
  count: number,
  reduced: boolean,
): void {
  if (alpha <= 0) return;
  g.fillStyle(0xffefc2, alpha * 0.9);
  g.fillCircle(x, y, reduced ? radius * 0.55 : radius * 0.45);
  if (reduced) return;
  g.lineStyle(1.4, 0xffc766, alpha * 0.85);
  for (let i = 0; i < count; i++) {
    const a = (seed * 1.73 + i * ((Math.PI * 2) / count)) % (Math.PI * 2);
    const inner = radius * 0.35;
    const outer = radius * (0.95 + (i % 2) * 0.35);
    g.lineBetween(
      x + Math.cos(a) * inner,
      y + Math.sin(a) * inner,
      x + Math.cos(a) * outer,
      y + Math.sin(a) * outer,
    );
  }
}

/**
 * Multi-layered destruction fireball: hot white-gold core, orange flame envelope,
 * dark expanding smoke ring, and deterministic flying debris sparks.
 */
export function drawDestructionFireball(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  entityId: number,
  progress: number,
  reduced: boolean,
): void {
  const alpha = 1 - progress;
  if (alpha <= 0) return;
  g.fillStyle(0xff8c36, alpha * 0.8);
  g.fillCircle(x, y, reduced ? 15 : 8 + progress * 20);
  g.fillStyle(0xfff0b8, alpha * 0.95);
  g.fillCircle(x, y, reduced ? 8 : 4 + (1 - progress) * 7);
  if (!reduced) {
    g.lineStyle(1.8, 0xffd27d, alpha * 0.65);
    g.strokeCircle(x, y, 10 + progress * 24);
    g.fillStyle(0x272a26, alpha * 0.58);
    g.fillCircle(x, y - progress * 4, 4 + progress * 11);
    for (let shard = 0; shard < 8; shard++) {
      const angle = (entityId * 0.9 + shard * Math.PI * 0.25) % (Math.PI * 2);
      const distance = 6 + progress * 26;
      const size = Math.max(1, 3 - progress * 2);
      g.fillStyle(shard % 2 === 0 ? 0xffc864 : 0x2b322e, alpha * 0.9);
      g.fillCircle(
        x + Math.cos(angle) * distance,
        y + Math.sin(angle) * distance,
        size,
      );
    }
  }
}

import type Phaser from "phaser";

/** Brief ground-level dust/tread marker, distinct from an explosive kill. */
export function drawCrush(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  age: number,
  reduced: boolean,
): void {
  if (age < 0 || age >= 12) return;
  const alpha = reduced ? 0.8 : 1 - age / 12;
  const spread = reduced ? 10 : 8 + age;
  g.fillStyle(0xc6b38a, alpha * 0.3);
  g.fillEllipse(x, y, spread * 2, spread);
  // A dark outline keeps the brief tread cue legible over a Tank's hull.
  for (const [width, color] of [
    [7, 0x101815],
    [3, 0xf7d665],
  ] as const) {
    g.lineStyle(width, color, alpha);
    g.lineBetween(x - 9, y - 6, x + 9, y - 6);
    g.lineBetween(x - 9, y + 6, x + 9, y + 6);
  }
}

import type { Context } from "../drawing";
import { drawSoldier } from "./soldier";

/** A Sentinel in a long coat with a gold command star, so it reads apart at a glance. */
export function drawCommander(c: Context, accent: string): void {
  // Coat tails behind the body.
  c.fillStyle = "#1d2b28";
  c.beginPath();
  c.moveTo(22, 34);
  c.lineTo(42, 34);
  c.lineTo(46, 56);
  c.lineTo(18, 56);
  c.closePath();
  c.fill();
  drawSoldier(c, accent);
  // Gold command star above the helmet.
  const star = (cx: number, cy: number, r: number) => {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const radius = i % 2 ? r * 0.45 : r;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      c.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    }
    c.closePath();
  };
  star(32, 7, 7);
  c.fillStyle = "#f2c94c";
  c.fill();
  c.strokeStyle = "#3b2c08";
  c.lineWidth = 1.5;
  c.stroke();
}

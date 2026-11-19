import type Phaser from "phaser";
import type { PlayerId } from "@bac/shared";

const OUTLINE = 0x101814;
const css = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
const OUTLINE_CSS = css(OUTLINE);
const MARKERS = [
  { color: 0xc6efff, shape: "circle", css: css(0xc6efff) },
  { color: 0xffddab, shape: "diamond", css: css(0xffddab) },
] as const;

function fillDiamond(
  graphics: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  radius: number,
): void {
  graphics.fillTriangle(x - radius, y, x, y - radius, x + radius, y);
  graphics.fillTriangle(x - radius, y, x + radius, y, x, y + radius);
}

export function drawBattlefieldTeamMarker(
  graphics: Phaser.GameObjects.Graphics,
  owner: PlayerId,
  x: number,
  y: number,
  zoom: number,
): void {
  const { color, shape } = MARKERS[owner];
  const radius = 4.5 / zoom;
  const outline = radius + 1.25 / zoom;
  graphics.fillStyle(OUTLINE);
  if (shape === "circle") graphics.fillCircle(x, y, outline);
  else fillDiamond(graphics, x, y, outline);
  graphics.fillStyle(color);
  if (shape === "circle") graphics.fillCircle(x, y, radius);
  else fillDiamond(graphics, x, y, radius);
}

export function drawMinimapTeamMarker(
  context: CanvasRenderingContext2D,
  owner: PlayerId,
  x: number,
  y: number,
  radius: number,
): void {
  const marker = MARKERS[owner];
  context.beginPath();
  if (marker.shape === "circle") context.arc(x, y, radius, 0, Math.PI * 2);
  else {
    context.moveTo(x, y - radius);
    context.lineTo(x + radius, y);
    context.lineTo(x, y + radius);
    context.lineTo(x - radius, y);
    context.closePath();
  }
  context.fillStyle = marker.css;
  context.fill();
  context.strokeStyle = OUTLINE_CSS;
  context.lineWidth = 1;
  context.stroke();
}

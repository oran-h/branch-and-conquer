import { type Context, polygon } from "../drawing";

export function drawTunnelEntrance(c: Context, accent: string): void {
  c.fillStyle = "#07120f88";
  c.beginPath();
  c.ellipse(34, 49, 27, 10, 0, 0, Math.PI * 2);
  c.fill();
  polygon(
    c,
    [
      [8, 43],
      [15, 17],
      [47, 17],
      [57, 43],
      [48, 53],
      [16, 53],
    ],
    "#677665",
  );
  c.fillStyle = "#0a1511";
  c.beginPath();
  c.arc(32, 34, 15, Math.PI, 0);
  c.lineTo(47, 48);
  c.lineTo(17, 48);
  c.fill();
  c.strokeStyle = "#e5d4a0";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(32, 34, 18, Math.PI, 0);
  c.lineTo(50, 47);
  c.moveTo(14, 47);
  c.lineTo(14, 34);
  c.stroke();
  c.fillStyle = accent;
  c.fillRect(11, 12, 11, 5);
  // Neutral opposing arrows communicate shared access as well as builder color.
  c.strokeStyle = "#e5d4a0";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(22, 40);
  c.lineTo(42, 40);
  c.moveTo(27, 35);
  c.lineTo(22, 40);
  c.lineTo(27, 45);
  c.moveTo(37, 35);
  c.lineTo(42, 40);
  c.lineTo(37, 45);
  c.stroke();
}

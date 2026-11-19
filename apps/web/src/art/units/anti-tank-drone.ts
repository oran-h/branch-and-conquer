import { polygon, type Context } from "../drawing";

/** Quad-rotor silhouette, facing right. */
export function drawAntiTankDrone(c: Context, accent: string): void {
  c.fillStyle = "#09141065";
  c.beginPath();
  c.ellipse(30, 43, 22, 9, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#263638";
  c.lineWidth = 5;
  for (const [x, y] of [
    [14, 13],
    [46, 13],
    [14, 47],
    [46, 47],
  ] as const) {
    c.beginPath();
    c.moveTo(30, 30);
    c.lineTo(x, y);
    c.stroke();
    c.fillStyle = "#182b31";
    c.beginPath();
    c.arc(x, y, 9, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#9ab5b6";
    c.fillRect(x - 6, y - 1, 12, 2);
    c.fillStyle = accent;
    c.fillRect(x - 2, y - 2, 4, 4);
  }
  polygon(
    c,
    [
      [20, 23],
      [36, 21],
      [47, 30],
      [36, 39],
      [20, 36],
    ],
    "#233336",
  );
  polygon(
    c,
    [
      [24, 25],
      [36, 24],
      [42, 30],
      [36, 35],
      [24, 34],
    ],
    accent,
  );
  c.fillStyle = "#fff1b0";
  c.fillRect(37, 28, 6, 4);
}

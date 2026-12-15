import { polygon, type Context } from "../drawing";

/**
 * Storm Beacon: an octagonal concrete pad in the headquarters' three-quarter
 * style, four conductor pylons at its corners and a tapered mast ringed by
 * coils, topped by a team-coloured storm orb. Drawn into a 160 px texture.
 */
export function drawStormBeacon(c: Context, accent: string): void {
  // Ground shadow.
  c.fillStyle = "#06100e55";
  c.beginPath();
  c.ellipse(82, 118, 64, 34, 0, 0, Math.PI * 2);
  c.fill();
  // Pad: dark rim, lit top face and shaded front faces.
  polygon(
    c,
    [
      [22, 96],
      [48, 78],
      [116, 78],
      [142, 96],
      [142, 122],
      [116, 140],
      [48, 140],
      [22, 122],
    ],
    "#253631",
  );
  polygon(
    c,
    [
      [26, 96],
      [50, 81],
      [114, 81],
      [138, 96],
      [114, 112],
      [50, 112],
    ],
    "#8a9985",
  );
  polygon(
    c,
    [
      [26, 96],
      [50, 112],
      [50, 136],
      [26, 120],
    ],
    "#3e5146",
  );
  polygon(
    c,
    [
      [50, 112],
      [114, 112],
      [138, 96],
      [138, 120],
      [114, 136],
      [50, 136],
    ],
    "#2f433b",
  );
  // Hazard stripes along the front edge.
  c.fillStyle = "#d9b44a";
  for (let x = 56; x < 110; x += 12) c.fillRect(x, 124, 6, 4);

  // Corner conductor pylons, back pair first so the front pair overlaps.
  for (const [x, y] of [
    [44, 88],
    [120, 88],
    [36, 106],
    [128, 106],
  ] as const) {
    c.fillStyle = "#1b302a";
    c.fillRect(x - 3, y - 26, 6, 26);
    c.fillStyle = "#a8bbb0";
    c.fillRect(x - 3, y - 26, 2, 26);
    c.fillStyle = accent;
    c.beginPath();
    c.arc(x, y - 28, 3.5, 0, Math.PI * 2);
    c.fill();
  }

  // Tapered mast.
  polygon(
    c,
    [
      [70, 104],
      [94, 104],
      [88, 40],
      [76, 40],
    ],
    "#3a4f47",
  );
  polygon(
    c,
    [
      [70, 104],
      [80, 104],
      [79, 40],
      [76, 40],
    ],
    "#6f8378",
  );
  // Coils: three rings narrowing toward the top.
  c.lineWidth = 3;
  for (const [y, rx] of [
    [92, 20],
    [74, 16],
    [56, 12],
  ] as const) {
    c.strokeStyle = "#17282a";
    c.beginPath();
    c.ellipse(82, y, rx, rx * 0.35, 0, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = "#c4a35a";
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(82, y - 1, rx, rx * 0.35, 0, Math.PI, Math.PI * 2);
    c.stroke();
    c.lineWidth = 3;
  }
  // Storm orb with a soft glow and a highlight.
  const glow = c.createRadialGradient(82, 30, 2, 82, 30, 22);
  glow.addColorStop(0, `${accent}cc`);
  glow.addColorStop(1, `${accent}00`);
  c.fillStyle = glow;
  c.beginPath();
  c.arc(82, 30, 22, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = accent;
  c.strokeStyle = "#17282a";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(82, 30, 10, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.fillStyle = "#ffffffaa";
  c.beginPath();
  c.arc(78, 26, 3, 0, Math.PI * 2);
  c.fill();
}

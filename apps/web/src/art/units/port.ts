import { polygon, type Context } from "../drawing";

/**
 * A harbor in the headquarters' angled, three-quarter style: a timber quay,
 * a small warehouse with a team-coloured roof edge, and a loading crane. It
 * stands on the river bank, so its front edge is the water side.
 */
export function drawPort(c: Context, accent: string): void {
  // Drawn on a 96 grid, painted on a 128 texture.
  c.save();
  c.scale(128 / 96, 128 / 96);
  // Ground shadow.
  c.fillStyle = "#06100e55";
  c.beginPath();
  c.ellipse(48, 74, 42, 16, 0, 0, Math.PI * 2);
  c.fill();
  // Timber quay: lit top, shaded front, and posts along the water edge.
  polygon(
    c,
    [
      [8, 62],
      [24, 50],
      [84, 50],
      [90, 62],
      [70, 74],
      [16, 74],
    ],
    "#7a6a4c",
  );
  polygon(
    c,
    [
      [8, 62],
      [16, 74],
      [70, 74],
      [90, 62],
      [90, 68],
      [70, 80],
      [16, 80],
      [8, 68],
    ],
    "#4d4030",
  );
  c.fillStyle = "#2f271d";
  for (const x of [14, 30, 46, 62, 78]) c.fillRect(x, 74, 4, 8);
  // Warehouse: front wall, side wall, roof with a team-coloured edge.
  polygon(
    c,
    [
      [22, 38],
      [22, 58],
      [56, 58],
      [56, 38],
    ],
    "#6c7d84",
  );
  polygon(
    c,
    [
      [56, 38],
      [56, 58],
      [68, 52],
      [68, 34],
    ],
    "#4d5d64",
  );
  polygon(
    c,
    [
      [18, 38],
      [38, 26],
      [72, 30],
      [68, 34],
      [56, 38],
    ],
    "#33444b",
  );
  c.fillStyle = accent;
  c.fillRect(22, 40, 34, 3);
  c.fillStyle = "#1c2b31";
  c.fillRect(32, 46, 14, 12);
  // Loading crane on the quay: a mast, a jib over the water and a hook line.
  c.strokeStyle = "#26353b";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(78, 60);
  c.lineTo(78, 24);
  c.lineTo(58, 32);
  c.stroke();
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(60, 32);
  c.lineTo(60, 46);
  c.stroke();
  c.fillStyle = "#d0a24a";
  c.fillRect(57, 46, 6, 4);
  c.restore();
}

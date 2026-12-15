import { polygon, type Context } from "../drawing";

/**
 * A squat drilling rig (#350): a team-coloured base plate, a grey housing
 * and a drill head with a green crystal hopper, so it reads apart from the
 * Refinery's hall at battlefield scale.
 */
export function drawCrystalExtractor(c: Context, accent: string): void {
  c.fillStyle = "#09100e66";
  c.beginPath();
  c.ellipse(48, 66, 34, 14, 0, 0, Math.PI * 2);
  c.fill();
  // Base plate in the team colour.
  polygon(
    c,
    [
      [16, 58],
      [48, 46],
      [80, 58],
      [48, 72],
    ],
    accent,
  );
  // Housing.
  polygon(
    c,
    [
      [26, 56],
      [26, 38],
      [48, 30],
      [48, 50],
    ],
    "#5c666a",
  );
  polygon(
    c,
    [
      [48, 50],
      [48, 30],
      [70, 38],
      [70, 56],
    ],
    "#454e52",
  );
  polygon(
    c,
    [
      [26, 38],
      [48, 30],
      [70, 38],
      [48, 46],
    ],
    "#7d878b",
  );
  // Derrick and drill.
  polygon(
    c,
    [
      [44, 40],
      [48, 10],
      [52, 40],
    ],
    "#2b3235",
  );
  polygon(
    c,
    [
      [46, 14],
      [50, 14],
      [49, 6],
      [47, 6],
    ],
    "#c9a13b",
  );
  // Crystal hopper.
  polygon(
    c,
    [
      [56, 44],
      [64, 40],
      [68, 46],
      [60, 50],
    ],
    "#6fe3a1",
  );
}

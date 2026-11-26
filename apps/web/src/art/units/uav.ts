import { polygon, type Context } from "../drawing";

/**
 * A top-down observation-and-strike UAV (#589), nose to the right: a slim
 * fuselage, long straight wings, a V-tail and a pusher propeller, with the
 * team accent on the wing tips and a sensor ball under the nose. Used until
 * a baked sheet exists and for portraits.
 */
export function drawUav(c: Context, accent: string): void {
  // Wings and V-tail.
  polygon(
    c,
    [
      [40, 8],
      [46, 8],
      [44, 88],
      [38, 88],
    ],
    "#3c4a48",
  );
  polygon(
    c,
    [
      [16, 36],
      [22, 38],
      [22, 58],
      [16, 60],
      [10, 48],
    ],
    "#33413f",
  );
  // Fuselage.
  polygon(
    c,
    [
      [12, 44],
      [70, 42],
      [84, 48],
      [70, 54],
      [12, 52],
    ],
    "#5a6966",
  );
  // Team-colored wing tips.
  c.fillStyle = accent;
  c.fillRect(39, 8, 8, 6);
  c.fillRect(37, 82, 8, 6);
  // Sensor ball and pusher propeller.
  c.fillStyle = "#121a18";
  c.beginPath();
  c.arc(74, 48, 4, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#9ab5b6";
  c.fillRect(6, 40, 3, 16);
}

import { polygon, type Context } from "../drawing";

/**
 * A Sentinel-sized soldier carrying a long launcher tube on the shoulder, with
 * a rocket in its mouth, so it reads apart from rifle infantry at
 * battlefield scale.
 */
export function drawRpgSoldier(c: Context, accent: string): void {
  c.fillStyle = "#09100e66";
  c.beginPath();
  c.ellipse(32, 41, 16, 10, 0, 0, Math.PI * 2);
  c.fill();

  // Legs
  polygon(
    c,
    [
      [20, 34],
      [27, 33],
      [28, 47],
      [22, 50],
      [18, 44],
    ],
    "#2d3436",
  );
  polygon(
    c,
    [
      [34, 34],
      [41, 32],
      [45, 45],
      [40, 49],
      [34, 45],
    ],
    "#2d3436",
  );

  // Torso and team panel
  polygon(
    c,
    [
      [18, 22],
      [30, 18],
      [42, 23],
      [41, 38],
      [28, 42],
      [18, 35],
    ],
    "#5f6a6b",
  );
  polygon(
    c,
    [
      [21, 24],
      [30, 21],
      [38, 25],
      [35, 31],
      [25, 32],
    ],
    accent,
  );

  // Helmet
  polygon(
    c,
    [
      [22, 14],
      [29, 10],
      [37, 13],
      [39, 21],
      [31, 25],
      [23, 21],
    ],
    "#b9c4c2",
  );
  c.fillStyle = "#142b34";
  c.fillRect(30, 14, 8, 4);

  // Launcher tube over the shoulder, pointing forward
  polygon(
    c,
    [
      [10, 16],
      [56, 22],
      [56, 29],
      [10, 23],
    ],
    "#3c4a3a",
  );
  c.fillStyle = "#26302a";
  c.fillRect(8, 15, 5, 10);
  // Rocket warhead at the muzzle
  polygon(
    c,
    [
      [56, 21],
      [63, 25],
      [56, 30],
    ],
    "#c8573a",
  );
  c.fillStyle = accent;
  c.fillRect(30, 18, 6, 2);
}

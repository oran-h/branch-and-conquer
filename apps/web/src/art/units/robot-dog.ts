import { polygon, type Context } from "../drawing";

/** A steel quadruped with pointed ears, a tool at its muzzle, and team panels. */
export function drawRobotDog(c: Context, accent: string): void {
  c.fillStyle = "#111b17a8";
  c.beginPath();
  c.ellipse(32, 41, 26, 11, 0, 0, Math.PI * 2);
  c.fill();

  // Four articulated legs, with the far pair partly hidden by the torso.
  for (const [x, y] of [
    [23, 29],
    [39, 29],
    [18, 37],
    [38, 37],
  ] as const) {
    polygon(
      c,
      [
        [x, y],
        [x + 5, y],
        [x + 3, y + 7],
        [x + 7, y + 11],
        [x + 2, y + 12],
        [x - 2, y + 6],
      ],
      "#667875",
    );
    c.fillStyle = "#a7b8b3";
    c.fillRect(x, y + 4, 3, 3);
  }
  polygon(
    c,
    [
      [17, 31],
      [11, 26],
      [6, 27],
      [12, 32],
      [16, 35],
    ],
    "#84958d",
  );
  polygon(
    c,
    [
      [14, 32],
      [21, 24],
      [39, 24],
      [47, 33],
      [42, 40],
      [22, 41],
      [15, 37],
    ],
    "#6e8380",
  );
  polygon(
    c,
    [
      [21, 25],
      [39, 25],
      [44, 31],
      [22, 33],
      [17, 30],
    ],
    "#c1cfc8",
  );
  polygon(
    c,
    [
      [18, 34],
      [35, 33],
      [40, 36],
      [34, 39],
      [21, 38],
    ],
    accent,
  );

  // The raised head and paired ears distinguish it from a wheeled vehicle.
  polygon(
    c,
    [
      [41, 27],
      [39, 15],
      [46, 22],
      [49, 21],
      [52, 14],
      [54, 25],
      [60, 29],
      [59, 35],
      [50, 37],
      [44, 32],
    ],
    "#a9b9b3",
  );
  polygon(
    c,
    [
      [50, 32],
      [61, 30],
      [62, 34],
      [57, 37],
      [51, 36],
    ],
    "#4a5c5f",
  );
  c.fillStyle = "#23525b";
  c.fillRect(48, 27, 8, 3);
  c.fillStyle = "#d4f5bc";
  c.fillRect(52, 27, 4, 2);
}

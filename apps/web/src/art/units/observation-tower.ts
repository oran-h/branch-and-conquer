import { polygon, type Context } from "../drawing";

/**
 * A tall, slim lattice watchtower (#351) with a team-coloured roof over an
 * open lookout and a lens glinting toward the viewer, so it reads as a
 * watchpost rather than a gun tower.
 */
export function drawObservationTower(c: Context, accent: string): void {
  c.fillStyle = "#09100e66";
  c.beginPath();
  c.ellipse(48, 82, 22, 9, 0, 0, Math.PI * 2);
  c.fill();
  // Splayed legs and cross braces.
  for (const [x0, x1] of [
    [34, 42],
    [62, 54],
  ] as const)
    polygon(
      c,
      [
        [x0, 82],
        [x0 + 3, 82],
        [x1 + 3, 30],
        [x1, 30],
      ],
      "#3d4548",
    );
  for (const y of [70, 56, 42])
    polygon(
      c,
      [
        [37, y],
        [59, y],
        [59, y + 2],
        [37, y + 2],
      ],
      "#596266",
    );
  // Lookout cabin.
  polygon(
    c,
    [
      [36, 30],
      [60, 30],
      [60, 18],
      [36, 18],
    ],
    "#6b7478",
  );
  polygon(
    c,
    [
      [40, 28],
      [56, 28],
      [56, 21],
      [40, 21],
    ],
    "#1b2224",
  );
  // Roof in the team colour.
  polygon(
    c,
    [
      [32, 18],
      [48, 8],
      [64, 18],
    ],
    accent,
  );
  // Lens glint.
  c.fillStyle = "#bfe7ff";
  c.beginPath();
  c.arc(48, 24.5, 2.4, 0, Math.PI * 2);
  c.fill();
}

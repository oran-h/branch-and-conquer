import { polygon, type Context } from "../drawing";

/**
 * A lean dog seen from the side at an angle (#423): low body, raised head
 * and a team-coloured harness, so it reads as an animal, smaller than a
 * Sentinel, at battlefield scale.
 */
export function drawAttackDog(c: Context, accent: string): void {
  c.fillStyle = "#09100e66";
  c.beginPath();
  c.ellipse(32, 44, 17, 7, 0, 0, Math.PI * 2);
  c.fill();

  // Legs
  for (const [x, lean] of [
    [19, -1],
    [24, 1],
    [38, -1],
    [43, 1],
  ] as const)
    polygon(
      c,
      [
        [x, 34],
        [x + 3, 34],
        [x + 3 + lean, 45],
        [x + lean, 45],
      ],
      "#4a3a2c",
    );

  // Tail
  polygon(
    c,
    [
      [16, 30],
      [9, 24],
      [11, 22],
      [18, 28],
    ],
    "#5e4a37",
  );

  // Body
  polygon(
    c,
    [
      [15, 29],
      [42, 26],
      [47, 30],
      [45, 36],
      [17, 37],
    ],
    "#6b543d",
  );

  // Harness in the team colour
  polygon(
    c,
    [
      [27, 27],
      [35, 26],
      [36, 36],
      [28, 37],
    ],
    accent,
  );

  // Head, snout and ear
  polygon(
    c,
    [
      [42, 27],
      [47, 19],
      [53, 19],
      [57, 24],
      [55, 27],
      [47, 30],
    ],
    "#6b543d",
  );
  polygon(
    c,
    [
      [47, 19],
      [48, 13],
      [51, 18],
    ],
    "#4a3a2c",
  );
  c.fillStyle = "#101614";
  c.beginPath();
  c.arc(57, 24, 1.6, 0, Math.PI * 2);
  c.fill();
}

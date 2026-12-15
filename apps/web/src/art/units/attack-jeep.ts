import { polygon, type Context } from "../drawing";

/** Open cab and rear gun platform, with the nose facing right. */
export function drawAttackJeep(c: Context, accent: string): void {
  c.fillStyle = "#08100d66";
  c.beginPath();
  c.ellipse(49, 56, 40, 20, 0, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = "#151c20";
  for (const axle of [20, 63]) {
    c.fillRect(axle, 25, 15, 10);
    c.fillRect(axle, 61, 15, 10);
  }

  polygon(
    c,
    [
      [12, 34],
      [70, 33],
      [87, 39],
      [87, 57],
      [70, 63],
      [12, 62],
    ],
    "#65747a",
  );
  c.fillStyle = "#26323a";
  c.fillRect(17, 37, 44, 22);
  c.fillStyle = accent;
  c.fillRect(67, 42, 16, 12);

  // Windshield separates the hood from the open cab.
  c.fillStyle = "#a2bdc2";
  c.fillRect(61, 37, 4, 22);

  // The driver sits low in the cab. The gunner stands at the rear mount.
  for (const [x, y, helmetRadius] of [
    [49, 53, 5],
    [23, 43, 6],
  ] as const) {
    c.fillStyle = "#111820";
    c.fillRect(x - 6, y - 8, 14, 16);
    c.fillStyle = accent;
    c.fillRect(x - 5, y - 6, 9, 12);
    c.fillStyle = "#f4e0b8";
    c.beginPath();
    c.arc(x + 4, y, helmetRadius, 0, Math.PI * 2);
    c.fill();
  }

  // Raised mount and a barrel that projects beyond the gunner's platform.
  polygon(
    c,
    [
      [30, 34],
      [43, 34],
      [43, 38],
      [61, 38],
      [61, 43],
      [43, 43],
      [43, 46],
      [30, 46],
    ],
    "#10171d",
  );
  c.fillStyle = "#d1dce0";
  c.fillRect(32, 35, 10, 3);
  c.fillRect(43, 38, 17, 2);
  c.fillStyle = "#8c9ca5";
  c.fillRect(34, 44, 5, 5);
}

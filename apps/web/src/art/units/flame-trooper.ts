import { polygon, type Context } from "../drawing";

export function drawFlameTrooper(c: Context, accent: string): void {
  c.fillStyle = "#09100e77";
  c.beginPath();
  c.ellipse(31, 47, 21, 8, 0, 0, Math.PI * 2);
  c.fill();

  polygon(
    c,
    [
      [20, 36],
      [30, 38],
      [28, 50],
      [20, 52],
      [16, 46],
    ],
    "#333a3c",
  );
  polygon(
    c,
    [
      [31, 37],
      [43, 36],
      [46, 48],
      [40, 52],
      [34, 49],
    ],
    "#333a3c",
  );

  // Two tanks sit behind the shoulder and read as one backpack at game zoom.
  for (const [x, y] of [
    [10, 18],
    [17, 15],
  ] as const) {
    c.beginPath();
    c.roundRect(x, y, 10, 24, 4);
    c.fillStyle = "#bd5c32";
    c.fill();
    c.strokeStyle = "#222b2d";
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = "#ffbd63";
    c.fillRect(x + 2, y + 4, 2, 14);
  }
  polygon(
    c,
    [
      [22, 22],
      [34, 17],
      [45, 23],
      [43, 38],
      [32, 43],
      [22, 38],
    ],
    "#5c5b4b",
  );
  polygon(
    c,
    [
      [22, 23],
      [31, 20],
      [34, 25],
      [30, 31],
      [22, 30],
    ],
    accent,
  );
  polygon(
    c,
    [
      [26, 12],
      [34, 9],
      [42, 13],
      [43, 21],
      [35, 25],
      [27, 20],
    ],
    "#d1b383",
  );
  polygon(
    c,
    [
      [33, 14],
      [43, 15],
      [43, 19],
      [35, 21],
    ],
    "#24383e",
  );

  c.beginPath();
  c.moveTo(18, 39);
  c.bezierCurveTo(24, 50, 43, 45, 44, 34);
  c.strokeStyle = "#211f20";
  c.lineWidth = 4;
  c.stroke();
  polygon(
    c,
    [
      [37, 29],
      [53, 25],
      [58, 27],
      [57, 33],
      [41, 37],
    ],
    "#37484c",
  );
  c.fillStyle = "#ffc467";
  c.fillRect(53, 27, 4, 4);
}

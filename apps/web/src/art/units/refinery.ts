import { polygon, type Context } from "../drawing";

export function drawRefinery(c: Context, accent: string): void {
  c.fillStyle = "#06100e66";
  c.beginPath();
  c.ellipse(49, 68, 38, 17, 0, 0, Math.PI * 2);
  c.fill();

  // Low concrete loading apron and a recessed bay facing the player.
  polygon(
    c,
    [
      [10, 57],
      [31, 40],
      [69, 40],
      [86, 55],
      [86, 67],
      [64, 81],
      [26, 81],
      [10, 68],
    ],
    "#273633",
  );
  polygon(
    c,
    [
      [10, 57],
      [31, 40],
      [69, 40],
      [86, 55],
      [64, 72],
      [26, 72],
    ],
    "#899182",
  );
  polygon(
    c,
    [
      [28, 64],
      [50, 64],
      [39, 73],
      [17, 73],
    ],
    "#545e54",
  );
  polygon(
    c,
    [
      [27, 48],
      [44, 36],
      [66, 36],
      [66, 57],
      [49, 68],
      [27, 68],
    ],
    "#465650",
  );
  c.fillStyle = "#172822";
  c.fillRect(30, 51, 17, 17);
  c.fillStyle = accent;
  c.fillRect(28, 48, 21, 4);
  c.fillStyle = "#e4c571";
  c.fillRect(28, 67, 3, 5);
  c.fillRect(46, 67, 3, 5);

  // Two tanks above the bay, with a bright crystal hopper beside them.
  for (const x of [40, 57]) {
    c.fillStyle = "#41594e";
    c.fillRect(x - 7, 30, 14, 17);
    c.beginPath();
    c.ellipse(x, 47, 7, 4, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#9cae9e";
    c.beginPath();
    c.ellipse(x, 30, 7, 4, 0, 0, Math.PI * 2);
    c.fill();
  }
  polygon(
    c,
    [
      [61, 50],
      [72, 42],
      [82, 47],
      [78, 60],
      [68, 65],
    ],
    "#273d34",
  );
  polygon(
    c,
    [
      [63, 50],
      [72, 44],
      [80, 48],
      [72, 55],
    ],
    "#a2cf72",
  );
  polygon(
    c,
    [
      [66, 49],
      [72, 37],
      [77, 46],
      [72, 52],
    ],
    "#d5ef9d",
  );
  polygon(
    c,
    [
      [72, 37],
      [77, 46],
      [72, 52],
    ],
    "#6c9e54",
  );
}

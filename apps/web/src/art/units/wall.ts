import { type Context, polygon } from "../drawing";

export function drawWall(c: Context, accent: string): void {
  c.fillStyle = "#08131099";
  c.fillRect(5, 23, 54, 24);
  polygon(
    c,
    [
      [3, 24],
      [12, 15],
      [53, 15],
      [61, 24],
    ],
    "#abb6aa",
  );
  polygon(
    c,
    [
      [3, 24],
      [61, 24],
      [57, 42],
      [7, 42],
    ],
    "#68766f",
  );
  c.fillStyle = "#3a4843";
  c.fillRect(7, 38, 50, 4);
  for (const x of [13, 43]) {
    polygon(
      c,
      [
        [x, 20],
        [x + 8, 20],
        [x + 10, 42],
        [x - 2, 42],
      ],
      "#8c9a90",
    );
    c.fillStyle = accent;
    c.fillRect(x, 25, 8, 3);
  }
  c.fillStyle = "#46534e";
  c.fillRect(29, 24, 2, 14);
  c.fillRect(23, 31, 19, 2);
}

import { polygon, type Context } from "../drawing";
export function drawSoldier(c: Context, accent: string, armed = true): void {
  c.fillStyle = "#09100e66";
  c.beginPath();
  c.ellipse(33, 40, 16, 10, 0, 0, Math.PI * 2);
  c.fill();
  polygon(
    c,
    [
      [20, 34],
      [27, 33],
      [29, 47],
      [23, 50],
      [18, 44],
    ],
    "#283d40",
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
    "#283d40",
  );
  polygon(
    c,
    [
      [18, 22],
      [30, 17],
      [43, 23],
      [42, 38],
      [28, 42],
      [18, 35],
    ],
    "#617778",
  );
  polygon(
    c,
    [
      [21, 23],
      [31, 20],
      [39, 24],
      [36, 31],
      [26, 32],
    ],
    accent,
  );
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
    "#c0cccc",
  );
  c.fillStyle = "#142b34";
  c.fillRect(31, 13, 8, 5);
  c.fillStyle = accent;
  c.fillRect(35, 14, 4, 3);
  if (!armed) return;
  polygon(
    c,
    [
      [38, 27],
      [56, 26],
      [58, 31],
      [41, 34],
    ],
    "#192d31",
  );
  c.fillStyle = "#d0ddda";
  c.fillRect(46, 27, 10, 2);
}

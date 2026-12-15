import { polygon, type Context } from "../drawing";

/** Compact canvas fallbacks for the corresponding original baked 3D models. */
export function drawJetSki(c: Context, accent: string): void {
  polygon(
    c,
    [
      [12, 59],
      [69, 53],
      [90, 61],
      [73, 72],
      [18, 70],
    ],
    accent,
  );
  polygon(
    c,
    [
      [12, 65],
      [84, 65],
      [73, 74],
      [18, 72],
    ],
    "#263945",
  );
  c.fillStyle = "#182731";
  c.fillRect(25, 51, 33, 7);
  c.fillStyle = accent;
  c.fillRect(37, 28, 18, 24);
  c.beginPath();
  c.arc(46, 22, 10, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#e7b457";
  c.fillRect(47, 19, 10, 5);
  c.fillStyle = "#27333d";
  c.fillRect(49, 35, 34, 5);
  c.fillRect(33, 48, 11, 17);
  c.fillRect(41, 59, 18, 6);
}

export function drawWarship(c: Context, accent: string): void {
  polygon(
    c,
    [
      [4, 58],
      [81, 58],
      [94, 64],
      [79, 78],
      [14, 76],
    ],
    "#525c66",
  );
  c.fillStyle = accent;
  c.fillRect(15, 66, 65, 4);
  c.fillRect(31, 35, 29, 23);
  c.fillRect(35, 26, 21, 9);
  c.fillStyle = "#e7b457";
  c.fillRect(39, 29, 16, 4);
  c.fillStyle = "#27333d";
  c.fillRect(22, 40, 7, 18);
  c.fillRect(17, 44, 5, 14);
  c.fillRect(45, 11, 2, 15);
  c.fillRect(35, 13, 22, 3);
  c.fillRect(66, 49, 15, 9);
  c.fillRect(75, 49, 20, 3);
  c.fillRect(75, 54, 20, 3);
}

import { polygon, type Context } from "../drawing";

/** Heavy tracked bulldozer with a wide front steel blade and team-colored cab. */
export function drawBulldozer(c: Context, accent: string): void {
  // Ground shadow
  c.fillStyle = "#08100d66";
  c.beginPath();
  c.ellipse(50, 62, 38, 22, 0, 0, Math.PI * 2);
  c.fill();

  // Heavy tracks
  c.fillStyle = "#182220";
  c.fillRect(14, 21, 52, 15);
  c.fillRect(14, 60, 52, 15);
  c.fillStyle = "#4b5c58";
  for (let i = 0; i < 7; i++) {
    c.fillRect(16 + i * 7, 22, 4, 13);
    c.fillRect(16 + i * 7, 61, 4, 13);
  }

  // Hydraulic push-arms connecting chassis to front blade
  c.fillStyle = "#4c5b58";
  c.fillRect(58, 26, 17, 6);
  c.fillRect(58, 64, 17, 6);
  c.fillStyle = "#8a9994";
  c.fillRect(62, 28, 12, 2);
  c.fillRect(62, 66, 12, 2);

  // Armored engine hood & chassis (industrial yellow-ochre)
  polygon(
    c,
    [
      [16, 35],
      [64, 33],
      [70, 39],
      [70, 57],
      [64, 63],
      [16, 61],
    ],
    "#d4a02e",
  );
  // Engine grille & exhaust stack
  c.fillStyle = "#5b481d";
  c.fillRect(46, 37, 18, 22);
  c.fillStyle = "#2b3330";
  for (let i = 0; i < 4; i++) c.fillRect(49, 39 + i * 5, 13, 2);
  c.fillStyle = "#232a28";
  c.beginPath();
  c.arc(54, 34, 3.2, 0, Math.PI * 2);
  c.fill();

  // Team-colored armored cab & roof
  polygon(
    c,
    [
      [20, 34],
      [44, 34],
      [48, 39],
      [48, 57],
      [44, 62],
      [20, 62],
    ],
    accent,
  );
  // Cab dark windshield
  polygon(
    c,
    [
      [35, 37],
      [44, 38],
      [45, 58],
      [35, 59],
    ],
    "#152a30",
  );
  // Cab roof highlight & warning beacon
  c.fillStyle = "#ffffff33";
  c.fillRect(23, 38, 10, 20);
  c.fillStyle = "#ffcf4a";
  c.beginPath();
  c.arc(28, 48, 3.2, 0, Math.PI * 2);
  c.fill();

  // Wide curved front dozer blade
  polygon(
    c,
    [
      [72, 16],
      [81, 20],
      [86, 48],
      [81, 76],
      [72, 80],
      [76, 48],
    ],
    "#8e9c98",
  );
  // Cutting edge highlight
  polygon(
    c,
    [
      [80, 19],
      [84, 22],
      [89, 48],
      [84, 74],
      [80, 77],
      [84, 48],
    ],
    "#d7e0dc",
  );
  // Blade reinforcement ribs
  c.fillStyle = "#4c5855";
  c.fillRect(74, 28, 8, 4);
  c.fillRect(75, 46, 8, 4);
  c.fillRect(74, 64, 8, 4);
}

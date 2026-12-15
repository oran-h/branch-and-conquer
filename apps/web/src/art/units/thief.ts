import { polygon, type Context } from "../drawing";

/**
 * The Thief (#830): a hooded, unarmed infiltrator in dark clothes with a
 * team-colored mask and belt, carrying a loot sack marked with a gold "$".
 * Same footprint as the other foot soldiers so it reads as infantry.
 */
export function drawThief(c: Context, accent: string): void {
  c.fillStyle = "#09100e66";
  c.beginPath();
  c.ellipse(33, 40, 15, 9, 0, 0, Math.PI * 2);
  c.fill();
  // Legs, mid-stride: it moves quietly but quickly.
  polygon(
    c,
    [
      [20, 34],
      [26, 33],
      [27, 46],
      [21, 49],
      [17, 43],
    ],
    "#1c2124",
  );
  polygon(
    c,
    [
      [34, 34],
      [40, 32],
      [45, 44],
      [40, 48],
      [34, 44],
    ],
    "#1c2124",
  );
  // Loot sack slung behind the shoulder, drawn before the body.
  polygon(
    c,
    [
      [37, 18],
      [47, 17],
      [54, 24],
      [55, 35],
      [48, 41],
      [39, 39],
      [36, 30],
    ],
    "#b8975a",
    "#3b2d16",
  );
  // Tied neck of the sack.
  polygon(
    c,
    [
      [39, 15],
      [45, 14],
      [47, 18],
      [38, 19],
    ],
    "#8a6c38",
    "#3b2d16",
  );
  // Gold "$" on the sack.
  c.strokeStyle = "#f4cf4a";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(50, 24);
  c.lineTo(46, 24);
  c.quadraticCurveTo(43, 24.5, 43.5, 27.5);
  c.quadraticCurveTo(44, 29.5, 47, 29.5);
  c.quadraticCurveTo(50, 29.5, 50.5, 32);
  c.quadraticCurveTo(50.5, 34.5, 47, 35);
  c.lineTo(43, 35);
  c.moveTo(47, 22);
  c.lineTo(47, 37);
  c.stroke();
  // Dark coat.
  polygon(
    c,
    [
      [18, 22],
      [30, 17],
      [42, 23],
      [41, 38],
      [28, 41],
      [18, 35],
    ],
    "#3a444b",
  );
  // Team-colored scarf over the shoulders, so the side reads at game size.
  polygon(
    c,
    [
      [19, 22],
      [30, 18],
      [41, 23],
      [40, 27],
      [30, 23],
      [20, 27],
    ],
    accent,
  );
  // Team-colored belt.
  polygon(
    c,
    [
      [19, 31],
      [41, 30],
      [41, 34.5],
      [19, 35.5],
    ],
    accent,
  );
  // Strap of the sack across the chest.
  polygon(
    c,
    [
      [22, 24],
      [25, 22],
      [41, 28],
      [40, 31],
    ],
    "#6e5530",
    "#3b2d16",
  );
  // Hood.
  polygon(
    c,
    [
      [21, 15],
      [28, 8],
      [37, 10],
      [40, 19],
      [34, 25],
      [24, 23],
    ],
    "#2a3237",
  );
  // Face opening with a team-colored mask over the lower half.
  polygon(
    c,
    [
      [27, 14],
      [35, 13],
      [37, 20],
      [29, 22],
    ],
    "#c9b49a",
  );
  polygon(
    c,
    [
      [27.5, 17.5],
      [36, 16.5],
      [37, 20],
      [29, 22],
    ],
    accent,
  );
  // Eyes peering out between hood and mask.
  c.fillStyle = "#0f1a1f";
  c.fillRect(30, 14.5, 2, 2);
  c.fillRect(33.5, 14, 2, 2);
}

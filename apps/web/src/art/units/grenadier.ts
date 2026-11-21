import { polygon, type Context } from "../drawing";

/**
 * A Sentinel-sized soldier without a rifle: one arm raised with a grenade,
 * a bandolier of grenades across the chest and a round helmet, so it reads
 * apart from the rifle-carrying Sentinels at battlefield scale.
 */
export function drawGrenadier(c: Context, accent: string): void {
  c.fillStyle = "#09100e66";
  c.beginPath();
  c.ellipse(32, 41, 16, 10, 0, 0, Math.PI * 2);
  c.fill();

  // Legs
  polygon(
    c,
    [
      [20, 34],
      [27, 33],
      [28, 47],
      [22, 50],
      [18, 44],
    ],
    "#2f3a2c",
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
    "#2f3a2c",
  );

  // Torso
  polygon(
    c,
    [
      [18, 22],
      [30, 18],
      [42, 23],
      [41, 38],
      [28, 42],
      [18, 35],
    ],
    "#6b6f55",
  );
  polygon(
    c,
    [
      [21, 24],
      [30, 21],
      [38, 25],
      [35, 31],
      [25, 32],
    ],
    accent,
  );

  // Bandolier with three grenades
  c.strokeStyle = "#2a2a1e";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(20, 24);
  c.lineTo(40, 37);
  c.stroke();
  c.fillStyle = "#3f4a2a";
  c.strokeStyle = "#16200f";
  c.lineWidth = 1.5;
  for (const [x, y] of [
    [24, 27],
    [30, 31],
    [36, 35],
  ] as const) {
    c.beginPath();
    c.arc(x, y, 2.6, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }

  // Throwing arm raised behind the head, grenade in hand
  polygon(
    c,
    [
      [38, 23],
      [44, 21],
      [50, 10],
      [46, 8],
      [40, 18],
    ],
    "#5d624a",
  );
  c.fillStyle = "#3f4a2a";
  c.strokeStyle = "#16200f";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(49, 7, 4, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.fillStyle = "#c9b98a";
  c.fillRect(48, 1, 3, 3);

  // Round helmet and visor
  c.fillStyle = "#4d5a3c";
  c.strokeStyle = "#17282a";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(30, 16, 8, Math.PI, 0);
  c.lineTo(38, 20);
  c.lineTo(22, 20);
  c.closePath();
  c.fill();
  c.stroke();
  c.fillStyle = "#142b34";
  c.fillRect(30, 15, 7, 4);
  c.fillStyle = accent;
  c.fillRect(33, 16, 4, 2);
}

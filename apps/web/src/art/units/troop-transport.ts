import { polygon, type Context } from "../drawing";

/**
 * A top-down troop transport jeep (#392), nose to the right: an open-topped
 * body with a bench of four seats, a windshield and a team-colored hood
 * stripe. Used until a baked sheet exists and for portraits.
 */
export function drawTroopTransport(c: Context, accent: string): void {
  // Ground shadow.
  c.fillStyle = "#08100d66";
  c.beginPath();
  c.ellipse(50, 56, 38, 20, 0, 0, Math.PI * 2);
  c.fill();
  // Wheels.
  c.fillStyle = "#121a18";
  c.fillRect(20, 24, 14, 8);
  c.fillRect(20, 64, 14, 8);
  c.fillRect(60, 24, 14, 8);
  c.fillRect(60, 64, 14, 8);
  // Body.
  polygon(
    c,
    [
      [12, 32],
      [72, 32],
      [86, 40],
      [86, 56],
      [72, 64],
      [12, 64],
    ],
    "#6a7a54",
  );
  // Open troop bed with four seats.
  c.fillStyle = "#3e4a33";
  c.fillRect(18, 36, 34, 24);
  c.fillStyle = "#8c9a74";
  for (let i = 0; i < 4; i++) c.fillRect(21 + i * 8, 40, 6, 16);
  // Windshield and hood stripe.
  c.fillStyle = "#9ab5b6";
  c.fillRect(56, 38, 5, 20);
  c.fillStyle = accent;
  c.fillRect(64, 44, 18, 8);
}

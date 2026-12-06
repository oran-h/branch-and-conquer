import { type Context, polygon } from "../drawing";

/**
 * A Repair Depot (#747): a low garage with a dark roll-up door that vehicles
 * drive into, a striped apron, the owner's color on the roof and a wrench
 * sign, so it reads as "repairs vehicles" at a glance.
 */
export function drawRepairDepot(c: Context, accent: string): void {
  // Ground shadow.
  c.fillStyle = "#07120f88";
  c.beginPath();
  c.ellipse(48, 74, 40, 13, 0, 0, Math.PI * 2);
  c.fill();
  // Concrete apron in front of the door.
  polygon(
    c,
    [
      [14, 64],
      [82, 64],
      [88, 80],
      [8, 80],
    ],
    "#8a8f86",
  );
  // Yellow-black hazard stripes along the apron edge.
  for (let i = 0; i < 8; i++) {
    c.fillStyle = i % 2 === 0 ? "#e2b23c" : "#1d2420";
    c.fillRect(10 + i * 10, 76, 10, 4);
  }
  // Garage walls.
  polygon(
    c,
    [
      [16, 30],
      [80, 30],
      [80, 66],
      [16, 66],
    ],
    "#6f7d6c",
  );
  // Roof with the owner's color.
  polygon(
    c,
    [
      [10, 32],
      [48, 14],
      [86, 32],
    ],
    "#4d5a4b",
  );
  c.fillStyle = accent;
  c.fillRect(30, 24, 36, 5);
  // Dark roll-up door with slats.
  c.fillStyle = "#0b1512";
  c.fillRect(30, 40, 36, 26);
  c.strokeStyle = "#2b3833";
  c.lineWidth = 1.5;
  for (let y = 45; y < 66; y += 5) {
    c.beginPath();
    c.moveTo(31, y);
    c.lineTo(65, y);
    c.stroke();
  }
  // Wrench sign above the door.
  c.strokeStyle = "#e5d4a0";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(42, 37);
  c.lineTo(54, 33);
  c.stroke();
  c.beginPath();
  c.arc(56, 32, 3.5, -Math.PI / 2, Math.PI);
  c.stroke();
  c.beginPath();
  c.arc(40, 38, 3.5, 0, (Math.PI * 3) / 2);
  c.stroke();
}

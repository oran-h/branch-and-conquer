import { polygon, type Context } from "../drawing";

/**
 * Top-down light mobile anti-air half-track / truck facing right (#429).
 * Distinct silhouette from Tanks and Harvesters: wheeled armored cab up front
 * and a rear flatbed mounting a twin-barrel rotating flak gun with radar trim.
 */
export function drawFlakTruck(c: Context, accent: string): void {
  // Ground shadow.
  c.fillStyle = "#08100d66";
  c.beginPath();
  c.ellipse(49, 52, 34, 22, 0, 0, Math.PI * 2);
  c.fill();

  // Four rugged tires (front and rear pairs).
  c.fillStyle = "#182320";
  for (const x of [22, 62]) {
    c.fillRect(x, 22, 16, 9);
    c.fillRect(x, 65, 16, 9);
  }
  c.fillStyle = "#3f4d48";
  for (const x of [25, 65]) {
    c.fillRect(x, 24, 10, 5);
    c.fillRect(x, 67, 10, 5);
  }

  // Rear flatbed chassis + armored front cab.
  polygon(
    c,
    [
      [16, 31],
      [76, 31],
      [84, 38],
      [84, 58],
      [76, 65],
      [16, 65],
    ],
    "#5b6959",
  );

  // Armored cab windshield and hood vents (front right).
  c.fillStyle = "#203338";
  c.fillRect(64, 37, 8, 22);
  c.fillStyle = "#88b4b888";
  c.fillRect(66, 39, 3, 18);
  c.fillStyle = "#344038";
  c.fillRect(75, 39, 5, 18);

  // Team-colored side stripe along the chassis.
  c.fillStyle = accent;
  c.fillRect(20, 32, 38, 4);
  c.fillRect(20, 60, 38, 4);

  // Turret ring on the rear bed.
  c.fillStyle = "#28332f";
  c.beginPath();
  c.arc(40, 48, 15, 0, Math.PI * 2);
  c.fill();

  // Twin elevated anti-air flak barrels pointing right.
  c.fillStyle = "#1f2926";
  c.fillRect(44, 39, 36, 4);
  c.fillRect(44, 53, 36, 4);
  // Muzzle brakes.
  c.fillStyle = "#9aa796";
  c.fillRect(77, 38, 5, 6);
  c.fillRect(77, 52, 5, 6);

  // Rotating flak turret housing in team color.
  polygon(
    c,
    [
      [28, 39],
      [48, 38],
      [53, 43],
      [53, 53],
      [48, 58],
      [28, 57],
    ],
    accent,
  );

  // Compact tracking radar bar on the turret rear.
  c.fillStyle = "#dce6d4";
  c.fillRect(26, 42, 4, 12);
  c.fillStyle = "#16292e";
  c.beginPath();
  c.arc(41, 48, 5, 0, Math.PI * 2);
  c.fill();
}

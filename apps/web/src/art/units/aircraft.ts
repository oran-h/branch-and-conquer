import { polygon, type Context } from "../drawing";

function ellipse(
  c: Context,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string | CanvasGradient,
): void {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fill();
}

/** One rocket pod at the end of a stub wing: a tube with a dark muzzle ring. */
function rocketPod(c: Context, y: number): void {
  c.fillStyle = "#2b3a36";
  c.beginPath();
  c.roundRect(46, y - 4, 20, 8, 3);
  c.fill();
  c.fillStyle = "#56645d";
  c.fillRect(48, y - 3, 14, 2);
  c.fillStyle = "#121a18";
  for (const dy of [-2, 1]) c.fillRect(64, y + dy, 2, 2);
}

/**
 * A top-down attack helicopter (#328), nose to the right. The battlefield and
 * the portraits use the baked 3D sheet (units3d); this painted version is the
 * fallback texture every kind has: a narrow armored fuselage with a tandem cockpit, stub wings
 * with rocket pods, twin engine housings, a chin gun, and a long tail boom with
 * a stabilizer. It has no shadow and no rotor blades of its own: the entity
 * renderer draws the shadow on the ground, lifts this body above it, and spins
 * the rotors over it.
 */
export function drawAircraft(c: Context, accent: string): void {
  const hull = "#4e5e4f";
  const dark = "#2f3b33";
  const light = "#7a8a74";

  // Tail boom, tapering to the tail rotor.
  polygon(
    c,
    [
      [46, 44],
      [12, 46.5],
      [9, 48],
      [12, 49.5],
      [46, 52],
    ],
    hull,
  );
  c.fillStyle = light;
  c.fillRect(14, 47, 30, 1);
  // Horizontal stabilizer and the tail fin with its rotor mount.
  polygon(
    c,
    [
      [22, 47],
      [17, 38],
      [13, 38],
      [15, 47],
      [13, 58],
      [17, 58],
      [22, 49],
    ],
    dark,
  );
  ellipse(c, 12, 52, 3, 2.5, dark);

  // Stub wings, each ending in a rocket pod.
  polygon(
    c,
    [
      [60, 40],
      [56, 22],
      [50, 22],
      [50, 40],
    ],
    dark,
  );
  polygon(
    c,
    [
      [60, 56],
      [56, 74],
      [50, 74],
      [50, 56],
    ],
    dark,
  );
  rocketPod(c, 22);
  rocketPod(c, 74);
  // Inner hardpoints: a pair of missiles under each wing.
  c.fillStyle = "#c9cfbf";
  for (const y of [31, 33, 63, 65]) c.fillRect(51, y, 9, 1.4);

  // Fuselage, lit from the top left.
  const body = c.createLinearGradient(0, 36, 0, 60);
  body.addColorStop(0, light);
  body.addColorStop(0.45, hull);
  body.addColorStop(1, dark);
  c.fillStyle = body;
  c.beginPath();
  c.moveTo(88, 48);
  for (const [x, y] of [
    [84, 42],
    [72, 39],
    [48, 38],
    [40, 42],
    [38, 48],
    [40, 54],
    [48, 58],
    [72, 57],
    [84, 54],
  ] as const)
    c.lineTo(x, y);
  c.closePath();
  c.fill();

  // Twin engine housings with exhausts, either side of the rotor mast.
  ellipse(c, 50, 41, 9, 3.5, dark);
  ellipse(c, 50, 55, 9, 3.5, dark);
  c.fillStyle = "#141b18";
  c.fillRect(40, 39.5, 3, 3);
  c.fillRect(40, 53.5, 3, 3);

  // Tandem cockpit: gunner in front, pilot behind and higher, in team color.
  ellipse(c, 77, 48, 6, 4.2, "#1b2622");
  ellipse(c, 77, 48, 5, 3.4, accent);
  ellipse(c, 66, 48, 6.5, 4.8, "#1b2622");
  ellipse(c, 66, 48, 5.5, 4, accent);
  // Glare on the canopies.
  c.fillStyle = "#ffffff70";
  c.fillRect(74, 45.5, 4, 1);
  c.fillRect(63, 45, 4, 1);

  // Chin gun under the nose.
  c.fillStyle = "#1a2320";
  c.fillRect(84, 47, 9, 2);
  ellipse(c, 85, 48, 2.5, 2.5, "#1a2320");

  // Rotor mast and hub; the blades are drawn spinning over it.
  ellipse(c, 54, 48, 4.5, 4.5, dark);
  ellipse(c, 54, 48, 2.2, 2.2, "#8d9a8a");
}

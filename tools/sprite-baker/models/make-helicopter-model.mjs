// Writes the original Attack Helicopter model (#328):
//   node tools/sprite-baker/models/make-helicopter-model.mjs
// Nose towards +Z, the main rotor mast at the origin of the ground plan, so the
// game can draw the spinning blades straight above the sprite's position at
// every heading. The main blades are not part of the model: the game draws
// them every frame (apps/web/src/rendering/helicopter.ts), so they spin
// smoothly at any speed. The tail blades are their own node, `Tail_Rotor`,
// which the sheet hides so the game can spin them too; hidden, they still
// count in the bake's fit, so the body's size and centre do not depend on
// them. `Heli_Paint` takes the team color.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Builder, glb } from "./gltf-builder.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

const PALETTE = {
  Heli_Paint: [0.18, 0.5, 0.86],
  Heli_Dark: [0.16, 0.19, 0.17],
  Steel: [0.46, 0.5, 0.52],
  Dark_Steel: [0.17, 0.19, 0.21],
  Glass: [0.3, 0.48, 0.58],
  Rotor: [0.1, 0.11, 0.12],
};

/** Height of the top of the rotor hub; the game draws the blades there. */
export const HUB_HEIGHT = 0.92;
/** Centre of the tail rotor (x to the side, y up, z along the body). */
export const TAIL_HUB = [0.08, 0.66, -1.13];
/** Reach of a tail blade from that centre. */
export const TAIL_RADIUS = 0.19;

/** An octagonal cross-section: half-width `w`, from `y0` up to `y1`. */
function section(z, w, y0, y1, x = 0) {
  const c = Math.min(w, (y1 - y0) / 2) * 0.45;
  return {
    z,
    ring: [
      [x - w + c, y0],
      [x + w - c, y0],
      [x + w, y0 + c],
      [x + w, y1 - c],
      [x + w - c, y1],
      [x - w + c, y1],
      [x - w, y1 - c],
      [x - w, y0 + c],
    ],
  };
}

/** A round tube along Z, centred on (x, y). */
function tube(b, material, x, y, radius, z0, z1) {
  const ring = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2;
    return [x + Math.cos(a) * radius, y + Math.sin(a) * radius];
  });
  b.loft(material, [
    { z: z0, ring },
    { z: z1, ring },
  ]);
}

function helicopter() {
  const b = new Builder();
  // Fuselage: a narrow armored body, a slim nose with the gunner's seat,
  // widest under the rotor, tapering into the tail boom.
  b.loft("Heli_Paint", [
    section(-0.46, 0.15, 0.3, 0.52),
    section(-0.2, 0.27, 0.18, 0.62),
    section(0.25, 0.28, 0.15, 0.66),
    section(0.7, 0.23, 0.18, 0.6),
    section(1.05, 0.16, 0.23, 0.48),
    section(1.24, 0.06, 0.3, 0.4),
  ]);
  // A dark belly panel along the bottom.
  b.loft("Heli_Dark", [
    section(-0.2, 0.24, 0.14, 0.2),
    section(0.7, 0.2, 0.16, 0.22),
  ]);
  // Tail boom, fin, stabilizer and the tail rotor's hub.
  b.loft("Heli_Paint", [
    section(-1.12, 0.05, 0.38, 0.47),
    section(-0.46, 0.12, 0.33, 0.5),
  ]);
  b.box("Heli_Paint", [0, 0.64, -1.11], [0.05, 0.46, 0.22]);
  b.box("Heli_Dark", [0, 0.44, -0.98], [0.56, 0.03, 0.15]);
  b.cylinder("Dark_Steel", [0.06, -1.13], 0.03, 0.62, 0.7, 8);

  // Tandem canopy: the gunner in front, the pilot behind and higher.
  b.loft("Glass", [
    section(0.6, 0.15, 0.5, 0.66),
    section(0.98, 0.11, 0.44, 0.56),
  ]);
  b.loft("Glass", [
    section(0.12, 0.18, 0.58, 0.8),
    section(0.56, 0.16, 0.56, 0.72),
  ]);
  b.box("Dark_Steel", [0, 0.74, 0.58], [0.3, 0.05, 0.05]);

  // Twin engine housings either side of the mast, with dark exhausts.
  for (const side of [-1, 1]) {
    b.loft("Heli_Paint", [
      section(-0.42, 0.08, 0.5, 0.66, side * 0.27),
      section(0.12, 0.1, 0.48, 0.7, side * 0.27),
      section(0.24, 0.07, 0.52, 0.66, side * 0.27),
    ]);
    b.box("Dark_Steel", [side * 0.27, 0.58, -0.46], [0.12, 0.1, 0.06]);
  }

  // Stub wings with a rocket pod under each tip and missile rails inside.
  for (const side of [-1, 1]) {
    b.box("Heli_Paint", [side * 0.48, 0.38, 0.05], [0.46, 0.05, 0.3]);
    b.box("Heli_Dark", [side * 0.48, 0.41, 0.05], [0.46, 0.01, 0.3]);
    tube(b, "Heli_Dark", side * 0.66, 0.29, 0.085, -0.18, 0.32);
    tube(b, "Dark_Steel", side * 0.66, 0.29, 0.06, 0.32, 0.35);
    b.box("Steel", [side * 0.4, 0.31, 0.06], [0.1, 0.05, 0.4]);
    for (const dx of [-0.03, 0.03])
      tube(b, "Steel", side * 0.4 + dx, 0.26, 0.022, -0.1, 0.24);
  }

  // Chin gun turret under the nose.
  b.cylinder("Dark_Steel", [0, 0.98], 0.07, 0.1, 0.2, 10);
  b.box("Dark_Steel", [0, 0.13, 1.16], [0.035, 0.035, 0.32]);

  // Landing gear: two main wheels and a tail wheel.
  for (const side of [-1, 1])
    b.box("Dark_Steel", [side * 0.22, 0.09, 0.62], [0.06, 0.16, 0.1]);
  b.box("Dark_Steel", [0, 0.3, -1.0], [0.04, 0.12, 0.06]);

  // Rotor mast and hub. The blades are drawn by the game.
  b.cylinder("Dark_Steel", [0, 0], 0.06, 0.62, HUB_HEIGHT - 0.06, 10);
  b.cylinder("Steel", [0, 0], 0.13, HUB_HEIGHT - 0.06, HUB_HEIGHT, 12);

  // The tail blades, in a vertical plane along the boom. Hidden in the sheet
  // and drawn spinning by the game.
  const tail = new Builder();
  tail.box("Rotor", TAIL_HUB, [0.02, TAIL_RADIUS * 2, 0.05]);
  tail.box("Rotor", TAIL_HUB, [0.02, 0.05, TAIL_RADIUS * 2]);
  return glb(b, PALETTE, "make-helicopter-model.mjs", { Tail_Rotor: tail });
}

await writeFile(path.join(here, "attack-helicopter.glb"), helicopter());
console.log("wrote attack-helicopter.glb");

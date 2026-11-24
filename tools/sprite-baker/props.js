import * as THREE from "three";

/**
 * Props built from simple shapes, for weapons the source models do not have.
 * A prop replaces a node of the model (see `replace` in sheets.js): it takes
 * that node's place in the hand, so it follows the same bone and pose.
 * Coordinates are in the replaced node's own units; the kit's launcher lies
 * along +x (muzzle forward, like the rifle), about 6 units long.
 */

const material = (color, roughness = 0.75) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.15 });

/** A solid of revolution along +x through the given (x, radius) points. */
function lathe(points, color) {
  const shape = points.map(([x, r]) => new THREE.Vector2(r, x));
  const mesh = new THREE.Mesh(
    new THREE.LatheGeometry(shape, 24),
    material(color),
  );
  // LatheGeometry turns around +y; lay it along +x.
  mesh.rotation.z = -Math.PI / 2;
  return mesh;
}

function box(size, at, color) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color));
  mesh.position.set(...at);
  return mesh;
}

/**
 * An RPG-7: a thin olive tube with a flared exhaust behind, wooden heat
 * guards in the middle, two grips and a sight, and the long pointed warhead
 * with its bulbous body sticking out in front.
 */
export function rpg7() {
  const olive = "#4f5a2c",
    wood = "#7a4a22",
    dark = "#22261b",
    warhead = "#5d6b33";
  const group = new THREE.Group();
  // Tube from the exhaust (x = -4.4) to the muzzle (x = 2.2): the long rear
  // section that sits behind the shoulder.
  group.add(
    lathe(
      [
        [-4.4, 0.66],
        [-3.9, 0.42],
        [-3.6, 0.3],
        [2.2, 0.3],
        [2.2, 0.0],
      ],
      olive,
    ),
  );
  // Wooden heat guards around the middle of the tube.
  group.add(
    lathe(
      [
        [-0.6, 0.0],
        [-0.6, 0.42],
        [0.9, 0.42],
        [0.9, 0.0],
      ],
      wood,
    ),
  );
  // The warhead: a short neck, the bulbous body, and the pointed nose.
  group.add(
    lathe(
      [
        [2.1, 0.0],
        [2.1, 0.22],
        [2.6, 0.22],
        [3.0, 0.62],
        [3.6, 0.72],
        [4.3, 0.42],
        [5.1, 0.06],
        [5.15, 0.0],
      ],
      warhead,
    ),
  );
  // Fins behind the warhead neck.
  for (const angle of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
    const fin = box([0.4, 0.04, 0.5], [2.35, 0, 0], dark);
    fin.position.set(2.35, Math.sin(angle) * 0.3, Math.cos(angle) * 0.3);
    fin.rotation.x = angle;
    group.add(fin);
  }
  // Two pistol grips below and an optical sight on top.
  group.add(box([0.22, 0.75, 0.2], [0.15, -0.6, 0], dark));
  group.add(box([0.22, 0.65, 0.2], [1.2, -0.55, 0], dark));
  group.add(box([0.55, 0.28, 0.22], [0.6, 0.48, -0.2], dark));
  return group;
}

/**
 * A cloth bandana for the soldier's bare head, in the helmet's coordinates
 * (it replaces the helmet node): a band around the forehead, a knot at the
 * back and two short tails. Its material is named `teamMaterial`, so the
 * baker paints it in the team color like the helmet it replaces.
 */
export function bandana(teamMaterial = "Character_Main") {
  const cloth = new THREE.MeshStandardMaterial({
    color: "#888888",
    roughness: 0.9,
    metalness: 0,
  });
  cloth.name = teamMaterial;
  const group = new THREE.Group();
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.6, 0.62, 0.26, 28, 1, true),
    cloth,
  );
  band.material.side = THREE.DoubleSide;
  band.position.set(0, 3.42, 0.06);
  band.rotation.x = -0.12;
  group.add(band);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), cloth);
  knot.position.set(0, 3.42, -0.6);
  group.add(knot);
  for (const side of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.05), cloth);
    tail.position.set(side * 0.1, 3.22, -0.66);
    tail.rotation.set(0.35, 0, side * 0.3);
    group.add(tail);
  }
  return group;
}

export const PROPS = { rpg7, bandana };

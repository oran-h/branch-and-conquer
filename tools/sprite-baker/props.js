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

/**
 * A heavy ballistic riot shield with a glowing energy visor trim for the
 * Shielded Sentinel portrait so the shield reads unmistakably at card size.
 */
export function riotShield(teamMaterial = "Character_Main") {
  const plate = new THREE.MeshStandardMaterial({
    color: "#2b6eb0",
    roughness: 0.35,
    metalness: 0.35,
  });
  plate.name = teamMaterial;
  const frameMat = new THREE.MeshStandardMaterial({
    color: "#1b232a",
    roughness: 0.45,
    metalness: 0.6,
  });
  const energyTrim = new THREE.MeshStandardMaterial({
    color: "#6be8ff",
    emissive: "#22b8e6",
    emissiveIntensity: 1.15,
    roughness: 0.15,
    metalness: 0.3,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: "#0f2230",
    roughness: 0.08,
    metalness: 0.7,
  });
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.78, 0.07),
    frameMat,
  );
  group.add(body);
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(0.59, 0.81, 0.03),
    energyTrim,
  );
  rim.position.z = 0.015;
  group.add(rim);
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.66, 0.04), plate);
  front.position.z = 0.032;
  group.add(front);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.045), glass);
  visor.position.set(0, 0.2, 0.04);
  group.add(visor);
  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.045, 0.045),
    energyTrim,
  );
  bar.position.set(0, 0.04, 0.044);
  group.add(bar);
  return group;
}

/**
 * Heavy chest bandolier with three olive/amber grenades so the Grenadier
 * reads distinctly from the standard Sentinel.
 */
export function grenadierGear() {
  const strapMat = new THREE.MeshStandardMaterial({
    color: "#262b22",
    roughness: 0.75,
    metalness: 0.15,
  });
  const grenadeMat = new THREE.MeshStandardMaterial({
    color: "#5b6e2d",
    roughness: 0.45,
    metalness: 0.3,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: "#f2b824",
    emissive: "#c47d0e",
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.2,
  });
  const group = new THREE.Group();
  const strap = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 0.08, 0.32),
    strapMat,
  );
  strap.rotation.z = -0.58;
  group.add(strap);
  for (const offset of [-0.14, 0, 0.14]) {
    const pod = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 14, 10),
      grenadeMat,
    );
    shell.scale.set(0.88, 1.18, 0.88);
    pod.add(shell);
    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.064, 0.026, 14),
      bandMat,
    );
    pod.add(stripe);
    pod.position.set(offset, -offset * 0.65, 0.18);
    group.add(pod);
  }
  return group;
}

export const PROPS = { rpg7, bandana, riotShield, grenadierGear };

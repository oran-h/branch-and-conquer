import * as THREE from "three";

// Original procedural models; no downloaded models or textures. +Z is the bow.
// Match the roster's faction paint and metallic lighting at the same 42° pitch.
export function navalMaterials(team) {
  const material = (color, metalness = 0.45) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness: 0.48 });
  return {
    paint: material(team === 1 ? 0xb5392c : 0x2c68ad),
    dark: material(team === 1 ? 0x7d231a : 0x1e4a7d),
    steel: material(0x869099, 0.62),
    hull: material(0x525c66, 0.62),
    black: material(0x202830, 0.3),
    visor: material(0xe7b457, 0.65),
    trim: material(0xe0e2db, 0.25),
  };
}

function builder() {
  const group = new THREE.Group();
  const mesh = (geometry, material, x, y, z, rx = 0) => {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    part.rotation.x = rx;
    part.castShadow = part.receiveShadow = true;
    group.add(part);
    return part;
  };
  const box = (w, h, d, mat, x, y, z) =>
    mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const cylinder = (r, h, mat, x, y, z, rx = 0) =>
    mesh(new THREE.CylinderGeometry(r, r, h, 12), mat, x, y, z, rx);
  const beam = (a, b, radius, mat) => {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const part = cylinder(radius, start.distanceTo(end), mat, 0, 0, 0);
    part.position.copy(start.add(end).multiplyScalar(0.5));
    part.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize(),
    );
  };
  const hull = (width, length, height, mat, y) => {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, -length * 0.45);
    shape.lineTo(width / 2, -length * 0.45);
    shape.lineTo(width * 0.48, length * 0.24);
    shape.lineTo(0, length * 0.55);
    shape.lineTo(-width * 0.48, length * 0.24);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: true,
      bevelSize: 0.035,
      bevelThickness: 0.025,
      bevelSegments: 2,
      steps: 1,
    });
    geometry.rotateX(Math.PI / 2);
    mesh(geometry, mat, 0, y + height, 0);
  };
  return { group, mesh, box, cylinder, beam, hull };
}

export function buildJetSki(m) {
  const { group, mesh, box, cylinder, beam, hull } = builder();
  hull(0.78, 2.05, 0.24, m.dark, 0.04);
  hull(0.72, 1.92, 0.13, m.paint, 0.28);
  box(0.38, 0.15, 0.78, m.black, 0, 0.49, -0.28); // saddle
  box(0.52, 0.14, 0.43, m.steel, 0, 0.51, 0.48); // console
  cylinder(0.1, 0.16, m.black, 0, 0.18, -0.98, Math.PI / 2); // jet outlet
  // Seated armored Sentinel: bent legs straddle the saddle.
  for (const side of [-1, 1]) {
    beam([side * 0.15, 0.68, -0.34], [side * 0.31, 0.5, 0.03], 0.1, m.paint);
    beam([side * 0.31, 0.5, 0.03], [side * 0.29, 0.24, -0.11], 0.08, m.dark);
    box(0.16, 0.1, 0.3, m.black, side * 0.29, 0.22, -0.02);
  }
  box(0.4, 0.4, 0.28, m.paint, 0, 0.92, -0.3);
  box(0.3, 0.23, 0.08, m.steel, 0, 0.94, -0.12);
  mesh(new THREE.SphereGeometry(0.205, 16, 12), m.paint, 0, 1.27, -0.24);
  box(0.31, 0.1, 0.12, m.visor, 0, 1.27, -0.06);
  // Both hands hold the forward rifle; no separate passenger simulation.
  for (const side of [-1, 1]) {
    beam([side * 0.25, 1.05, -0.28], [side * 0.25, 0.84, 0.04], 0.085, m.paint);
    beam([side * 0.25, 0.84, 0.04], [0.08, 0.98, 0.35], 0.07, m.dark);
  }
  box(0.13, 0.14, 0.58, m.black, 0.08, 1.0, 0.38);
  cylinder(0.035, 0.4, m.steel, 0.08, 1.03, 0.78, Math.PI / 2);
  return group;
}

export function buildWarship(m) {
  const { group, box, cylinder, hull } = builder();
  hull(1.38, 4.7, 0.4, m.hull, 0.04);
  hull(1.29, 4.45, 0.09, m.steel, 0.45);
  for (const side of [-1, 1])
    box(0.08, 0.13, 2.8, m.paint, side * 0.65, 0.44, -0.22);
  // Tiered bridge, windows, two funnels, and radar make a larger silhouette.
  box(0.94, 0.52, 1.45, m.paint, 0, 0.82, -0.25);
  box(0.72, 0.34, 0.78, m.dark, 0, 1.24, -0.07);
  box(0.64, 0.12, 0.06, m.visor, 0, 1.29, 0.34);
  box(0.83, 0.08, 0.86, m.steel, 0, 1.45, -0.07);
  for (const z of [-0.85, -1.32]) {
    cylinder(0.17, 0.65, m.hull, 0, 0.98, z);
    cylinder(0.18, 0.1, m.black, 0, 1.32, z);
  }
  cylinder(0.04, 0.75, m.steel, 0, 1.82, -0.24);
  box(0.68, 0.13, 0.09, m.trim, 0, 2.08, -0.24);
  // Heavy twin-barrel bow turret, and a smaller aft mount.
  for (const [z, radius] of [
    [1.2, 0.39],
    [-1.8, 0.26],
  ]) {
    cylinder(radius, 0.23, m.paint, 0, 0.66, z);
    box(radius * 1.6, 0.19, radius, m.dark, 0, 0.82, z);
    for (const x of [-0.12, 0.12])
      cylinder(0.045, 0.85, m.black, x, 0.82, z + 0.5, Math.PI / 2);
  }
  return group;
}

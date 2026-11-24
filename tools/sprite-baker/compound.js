// The headquarters as an army base (#316), built from simple
// shapes: original project art, so it adds no licensed asset. The footprint is
// a square centred on the origin, standing on y = 0. Material names match the
// headquarters sheet in sheets.js: `TeamPaint` takes the team color (flag and
// trim), every other material keeps the fixed color it is created with.
import * as THREE from "three";

const material = (name, color, extra = {}) =>
  new THREE.MeshStandardMaterial({
    name,
    color,
    roughness: 0.85,
    metalness: 0,
    ...extra,
  });

function box(group, mat, size, position, rotationY = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
  mesh.position.set(...position);
  mesh.rotation.y = rotationY;
  group.add(mesh);
  return mesh;
}

function cylinder(group, mat, radius, height, position, segments = 12) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, segments),
    mat,
  );
  mesh.position.set(...position);
  group.add(mesh);
  return mesh;
}

/** A sagging camouflage net on four posts, with leaf patches. */
function camoNet(group, net, leaf, post, center, width, depth, height) {
  for (const [dx, dz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ])
    cylinder(
      group,
      post,
      0.02,
      height,
      [center[0] + (dx * width) / 2, height / 2, center[1] + (dz * depth) / 2],
      6,
    );
  // The net is wider than the frame: it sags between the posts and its
  // edges hang down past them, like netting thrown over a frame.
  const geometry = new THREE.PlaneGeometry(width * 1.35, depth * 1.35, 12, 12);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) / (width / 2),
      z = positions.getZ(i) / (depth / 2);
    const inside = Math.max(Math.abs(x), Math.abs(z));
    const hang = inside > 1 ? (inside - 1) * height * 1.6 : 0;
    const sag = (1 - Math.min(1, x * x)) * (1 - Math.min(1, z * z)) * 0.08;
    positions.setY(i, -sag - hang + Math.sin(i * 1.7) * 0.015);
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, net);
  mesh.material.side = THREE.DoubleSide;
  mesh.position.set(center[0], height, center[1]);
  group.add(mesh);
  // Flat cloth strips tied into the net break up its outline.
  for (let i = 0; i < 10; i++) {
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.08),
      i % 2 ? leaf : net,
    );
    strip.material.side = THREE.DoubleSide;
    strip.rotation.x = -Math.PI / 2;
    strip.rotation.z = i * 0.9;
    strip.position.set(
      center[0] + Math.sin(i * 2.3) * width * 0.4,
      height + 0.005,
      center[1] + Math.cos(i * 1.9) * depth * 0.4,
    );
    group.add(strip);
  }
}

/**
 * A production factory: a tall corrugated hall with a sawtooth roof, a roller
 * door, a team-colored stripe and a big banded chimney with
 * smoke rising from it.
 */
function factory(group, wall, roof, dark, metal, team, smoke, x, z) {
  const w = 1.05,
    d = 0.85,
    h = 0.95;
  box(group, wall, [w, h, d], [x, h / 2, z]);
  box(group, team, [w + 0.01, 0.07, d + 0.01], [x, h - 0.12, z]);
  // Sawtooth roof: slanted panels running across the hall.
  const teeth = 3;
  for (let i = 0; i < teeth; i++) {
    const tooth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.17, w, 3, 1),
      roof,
    );
    tooth.rotation.z = Math.PI / 2;
    tooth.rotation.x = Math.PI / 6;
    tooth.position.set(x, h + 0.07, z - d / 2 + (i + 0.5) * (d / teeth));
    group.add(tooth);
  }
  // Roller door and window strips on the front.
  box(group, metal, [0.4, 0.46, 0.02], [x + 0.22, 0.23, z + d / 2 + 0.01]);
  box(group, dark, [0.34, 0.08, 0.02], [x - 0.25, 0.55, z + d / 2 + 0.01]);
  box(group, dark, [0.34, 0.08, 0.02], [x - 0.25, 0.72, z + d / 2 + 0.01]);
  // A big chimney with dark bands and a team-colored ring near the top.
  const cx = x - 0.32,
    cz = z - 0.25,
    tall = 2.1;
  cylinder(group, wall, 0.14, tall, [cx, tall / 2, cz], 14);
  for (const y of [0.6, 1.1, 1.6])
    cylinder(group, dark, 0.15, 0.06, [cx, y, cz], 14);
  cylinder(group, team, 0.152, 0.1, [cx, tall - 0.18, cz], 14);
  cylinder(group, dark, 0.17, 0.08, [cx, tall, cz], 14);
  // Smoke drifting away from the chimney.
  const puff = new THREE.SphereGeometry(1, 12, 8);
  for (const [dx, dy, size] of [
    [0.02, 0.18, 0.15],
    [0.12, 0.36, 0.19],
    [0.26, 0.55, 0.23],
  ]) {
    const cloud = new THREE.Mesh(puff, smoke);
    cloud.scale.setScalar(size);
    cloud.position.set(cx + dx, tall + dy, cz - dx * 0.5);
    group.add(cloud);
  }
}

/** A small open-top army jeep, parked at `x, z` facing `angle`. */
function jeep(group, body, dark, metal, x, z, angle) {
  const car = new THREE.Group();
  box(car, body, [0.8, 0.2, 0.44], [0, 0.2, 0]);
  box(car, body, [0.3, 0.08, 0.42], [0.26, 0.33, 0]);
  box(car, dark, [0.03, 0.18, 0.4], [0.1, 0.4, 0]);
  box(car, dark, [0.22, 0.1, 0.36], [-0.16, 0.34, 0]);
  box(car, metal, [0.03, 0.04, 0.44], [0.42, 0.17, 0]);
  for (const [dx, dz] of [
    [0.27, 0.24],
    [-0.25, 0.24],
    [0.27, -0.24],
    [-0.25, -0.24],
  ]) {
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.1, 0.08, 12),
      dark,
    );
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(dx, 0.1, dz);
    car.add(wheel);
  }
  car.position.set(x, 0, z);
  car.rotation.y = angle;
  group.add(car);
}

/** A row of sandbags from `a` to `b` (x, z), stacked `layers` high. */
function sandbagWall(group, mat, a, b, layers = 2) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const count = Math.max(1, Math.round(length / 0.26));
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const bag = new THREE.SphereGeometry(1, 10, 6);
  for (let layer = 0; layer < layers; layer++)
    for (let i = 0; i < count - (layer % 2); i++) {
      const t = (i + 0.5 + (layer % 2) * 0.5) / count;
      const mesh = new THREE.Mesh(bag, mat);
      mesh.scale.set(0.145, 0.075, 0.095);
      mesh.position.set(
        a[0] + (b[0] - a[0]) * t,
        0.07 + layer * 0.12,
        a[1] + (b[1] - a[1]) * t,
      );
      mesh.rotation.y = -angle;
      group.add(mesh);
    }
}

/**
 * A sandbag emplacement: a horseshoe of sandbags three layers high, open
 * toward the bunker, with a machine gun over its front wall.
 */
function sandbagNest(group, sand, dark, x, z) {
  const r = 0.42;
  sandbagWall(group, sand, [x - r, z - r * 0.4], [x - r, z + r], 3);
  sandbagWall(group, sand, [x - r, z + r], [x + r, z + r], 3);
  sandbagWall(group, sand, [x + r, z + r], [x + r, z - r * 0.4], 3);
  const gun = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.45, 6),
    dark,
  );
  gun.rotation.x = Math.PI / 2;
  gun.position.set(x + 0.05, 0.42, z + r + 0.1);
  group.add(gun);
  box(group, dark, [0.1, 0.1, 0.16], [x + 0.05, 0.4, z + r - 0.1]);
}

/** A shipping container with ribbed sides and door bars. */
function container(group, steel, dark, x, y, z, angle) {
  const c = new THREE.Group();
  box(c, steel, [0.95, 0.38, 0.4], [0, 0.19, 0]);
  for (let i = 0; i < 9; i++)
    box(c, dark, [0.015, 0.34, 0.41], [-0.42 + i * 0.105, 0.19, 0]);
  box(c, dark, [0.02, 0.36, 0.36], [0.48, 0.19, 0]);
  c.position.set(x, y, z);
  c.rotation.y = angle;
  group.add(c);
}

/** A tall lattice radio mast with a red warning light at the top. */
function radioMast(group, steel, light, x, z, height) {
  const spread = 0.16;
  for (const [dx, dz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.018, height, 5),
      steel,
    );
    leg.position.set(x + dx * spread * 0.5, height / 2, z + dz * spread * 0.5);
    leg.rotation.z = (-dx * (spread * 0.5)) / height;
    leg.rotation.x = (dz * (spread * 0.5)) / height;
    group.add(leg);
  }
  for (let i = 1; i < 7; i++) {
    const y = (i / 7) * height,
      w = spread * (1 - (i / 7) * 0.5);
    box(group, steel, [w, 0.012, 0.012], [x, y, z + w / 2]);
    box(group, steel, [0.012, 0.012, w], [x + w / 2, y, z]);
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), light);
  lamp.position.set(x, height + 0.03, z);
  group.add(lamp);
}

/** A floodlight on a pole, its lamp head tilted down toward the yard. */
function floodlight(group, steel, lamp, x, z, facing) {
  cylinder(group, steel, 0.02, 1.2, [x, 0.6, z], 6);
  const head = box(group, steel, [0.18, 0.1, 0.06], [x, 1.22, z], facing);
  head.rotation.x = 0.4;
  const glow = box(group, lamp, [0.15, 0.07, 0.01], [x, 1.21, z], facing);
  glow.position.x += Math.sin(facing) * 0.035;
  glow.position.z += Math.cos(facing) * 0.035;
  glow.rotation.x = 0.4;
}

/** A horizontal fuel tank on two concrete cradles. */
function fuelTank(group, steel, concrete, team, x, z, angle) {
  const f = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.18, 0.8, 16),
    steel,
  );
  body.rotation.z = Math.PI / 2;
  body.position.set(0, 0.26, 0);
  f.add(body);
  for (const end of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), steel);
    cap.scale.set(0.35, 1, 1);
    cap.position.set(end * 0.4, 0.26, 0);
    f.add(cap);
    box(f, concrete, [0.08, 0.12, 0.3], [end * 0.26, 0.06, 0]);
  }
  box(f, team, [0.3, 0.06, 0.37], [0, 0.26, 0]);
  f.position.set(x, 0, z);
  f.rotation.y = angle;
  group.add(f);
}

/** The fortified army compound that replaces the headquarters model. */
export function buildArmyHeadquarters() {
  const olive = material("Olive", "#4a5530"),
    oliveDark = material("OliveDark", "#323a1f"),
    metal = material("Metal", "#9aa1a6", { metalness: 0.5, roughness: 0.4 }),
    dark = material("Slit", "#1c201a"),
    net = material("Camo", "#3e4a28"),
    leaf = material("Leaf", "#6b5530"),
    wood = material("Crate", "#5a4a2e"),
    sand = material("Sandbag", "#8f7c55"),
    rust = material("ContainerRust", "#6e3b2a"),
    concreteGrey = material("Concrete", "#77756d"),
    redLight = material("WarningLight", "#ff3b2f", {
      emissive: "#ff2010",
      emissiveIntensity: 0.8,
    }),
    lamp = material("Lamp", "#fff4c8", {
      emissive: "#fff0b0",
      emissiveIntensity: 0.9,
    }),
    factoryWall = material("FactoryWall", "#6c705f"),
    smoke = material("Smoke", "#b9b8b2", { roughness: 1 }),
    team = material("TeamPaint", "#2f8fdc");
  const hq = new THREE.Group();
  hq.name = "ArmyHeadquarters";

  // Main bunker: a low olive block with a darker roof slab, a team-colored
  // trim band, a firing slit along the front and a steel door.
  box(hq, olive, [1.7, 0.9, 1.3], [0, 0.45, -0.15]);
  box(hq, oliveDark, [1.84, 0.12, 1.44], [0, 0.96, -0.15]);
  box(hq, team, [1.72, 0.12, 1.32], [0, 0.82, -0.15]);
  // A broad team-colored roof panel, the side seen most from above, so the
  // owner reads even at overview zoom, framed in a darker border.
  box(hq, oliveDark, [0.86, 0.02, 0.86], [0.38, 1.025, 0.1]);
  box(hq, team, [0.74, 0.03, 0.74], [0.38, 1.035, 0.1]);
  box(hq, dark, [1.1, 0.08, 0.02], [0, 0.64, 0.505]);
  box(hq, metal, [0.34, 0.5, 0.03], [0.55, 0.25, 0.51]);
  // Command tower on the roof.
  box(hq, olive, [0.62, 0.5, 0.58], [-0.35, 1.27, -0.3]);
  box(hq, oliveDark, [0.72, 0.07, 0.68], [-0.35, 1.55, -0.3]);
  box(hq, dark, [0.42, 0.07, 0.02], [-0.35, 1.37, -0.005]);
  box(hq, team, [0.64, 0.06, 0.6], [-0.35, 1.48, -0.3]);

  // Radar dish on a mast, tilted up toward the sky.
  cylinder(hq, metal, 0.035, 0.45, [0.62, 1.22, -0.62], 8);
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 18, 8, 0, Math.PI * 2, 0, Math.PI / 3),
    metal,
  );
  dish.material.side = THREE.DoubleSide;
  dish.position.set(0.62, 1.5, -0.62);
  dish.rotation.x = -Math.PI * 0.62;
  dish.rotation.z = 0.35;
  hq.add(dish);
  cylinder(hq, metal, 0.012, 0.22, [0.62, 1.55, -0.55], 6);
  // Antenna mast on the tower.
  cylinder(hq, metal, 0.012, 0.6, [-0.55, 1.87, -0.45], 6);

  // Rooftop equipment: air-conditioning units and vents.
  box(hq, metal, [0.26, 0.14, 0.2], [0.2, 1.1, -0.65]);
  box(hq, metal, [0.26, 0.14, 0.2], [-0.05, 1.1, -0.65]);
  cylinder(hq, dark, 0.05, 0.12, [-0.7, 1.08, 0.3], 8);

  // Flag pole by the gate, flying the team flag.
  cylinder(hq, metal, 0.022, 1.9, [-0.3, 0.95, 1.6], 8);
  const flag = new THREE.PlaneGeometry(0.6, 0.36, 6, 1);
  const fp = flag.attributes.position;
  for (let i = 0; i < fp.count; i++)
    fp.setZ(i, Math.sin((fp.getX(i) + 0.3) * 8) * 0.035);
  flag.computeVertexNormals();
  const flagMesh = new THREE.Mesh(flag, team);
  flagMesh.material.side = THREE.DoubleSide;
  flagMesh.position.set(-0.3 + 0.32, 1.66, 1.6);
  hq.add(flagMesh);

  // Production factory with its chimney in the back corner.
  factory(hq, factoryWall, oliveDark, dark, metal, team, smoke, -1.4, -1.35);
  // Stacked shipping containers and a radio mast on the right.
  container(hq, rust, dark, 1.45, 0, -1.55, 0);
  container(hq, oliveDark, dark, 1.45, 0.38, -1.5, 0.08);
  container(hq, olive, dark, 1.5, 0, -1.05, 0);
  radioMast(hq, metal, redLight, 1.85, -0.35, 2.4);
  // Fuel tank and generator by the bunker.
  fuelTank(hq, metal, concreteGrey, team, 1.45, 0.25, Math.PI / 2);
  box(hq, oliveDark, [0.34, 0.24, 0.26], [1.05, 0.12, -0.55]);
  cylinder(hq, metal, 0.025, 0.3, [1.12, 0.36, -0.6], 6);
  // A sandbag machine-gun emplacement covering the gate, and a jeep.
  sandbagNest(hq, sand, dark, 1.25, 1.2);
  jeep(hq, olive, dark, metal, -1.3, 1.45, 0.5);
  // Camouflage net over the supply corner, with ammo crates under it.
  camoNet(hq, net, leaf, wood, [-1.45, 0.15], 0.85, 0.9, 0.62);
  box(hq, wood, [0.26, 0.2, 0.2], [-1.6, 0.1, 0.1]);
  box(hq, wood, [0.26, 0.2, 0.2], [-1.3, 0.1, 0.3], 0.3);
  box(hq, oliveDark, [0.24, 0.18, 0.2], [-1.55, 0.29, 0.15], 0.15);
  // Floodlights at two corners of the yard.
  floodlight(hq, metal, lamp, -1.95, -0.4, 0.8);
  floodlight(hq, metal, lamp, 0.55, 1.9, Math.PI);

  return hq;
}

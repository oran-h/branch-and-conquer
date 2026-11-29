// The Flame Trooper's kit (#718, #749), built from simple shapes: original
// project art, so it adds no licensed asset.
// - A flamethrower wand built in the local space of the soldier model's AK
//   (barrel along +x, up +y) and mounted on the same bone in place of the AK,
//   so the pose holds it exactly as it held the rifle. A pilot light glows at
//   the nozzle, and a "Muzzle" marker lets the baker record where the flame
//   starts in each frame.
// - Twin orange fuel tanks on the back, hung on the `Torso` bone (y up the
//   spine, x to the left, z to the front), with a hose down to the right hip,
//   so they follow the pose and read as one backpack at game zoom.
// A team-colored band on the tanks shows ownership from behind; the rest keeps
// its own colors.
import * as THREE from "three";

const material = (name, color, extra = {}) =>
  new THREE.MeshStandardMaterial({
    name,
    color,
    roughness: 0.55,
    metalness: 0.45,
    ...extra,
  });

function box(group, mat, [x0, y0, z0], [x1, y1, z1]) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0),
    mat,
  );
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  group.add(mesh);
  return mesh;
}

/** A cylinder along +x from `x0` to `x1`, centred on (y, z). */
function tube(group, mat, radius, x0, x1, y = 0, z = 0, segments = 14) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, x1 - x0, segments),
    mat,
  );
  mesh.rotation.z = Math.PI / 2;
  mesh.position.set((x0 + x1) / 2, y, z);
  group.add(mesh);
  return mesh;
}

function buildFlameWand() {
  const gunmetal = material("WandMetal", "#30383b"),
    steel = material("WandSteel", "#7a8288", { metalness: 0.65 }),
    heatShield = material("HeatShield", "#8b8a76", {
      metalness: 0.25,
      roughness: 0.7,
    }),
    pilot = material("PilotLight", "#ffb43b", {
      emissive: "#ff7a1a",
      emissiveIntensity: 1.6,
      metalness: 0,
      roughness: 0.4,
    });
  const wand = new THREE.Group();
  wand.name = "FlameWand";
  const axisY = 0.3,
    muzzle = 2.0;

  // Rear grip block with a fuel valve, a pistol grip and a fore grip.
  box(wand, gunmetal, [-0.7, 0.05, -0.2], [0.2, 0.55, 0.2]);
  box(wand, steel, [-0.55, 0.55, -0.12], [-0.2, 0.7, 0.12]);
  box(wand, gunmetal, [-0.45, -0.55, -0.1], [-0.2, 0.05, 0.1]);
  box(wand, gunmetal, [0.45, -0.4, -0.08], [0.65, 0.1, 0.08]);
  // A long barrel inside a vented heat shield, ending in a wide nozzle.
  tube(wand, steel, 0.09, 0.2, muzzle, axisY);
  tube(wand, heatShield, 0.22, 0.25, 1.35, axisY, 0, 16);
  for (let x = 0.35; x < 1.3; x += 0.22)
    tube(wand, gunmetal, 0.235, x, x + 0.05, axisY, 0, 16);
  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.12, 0.34, 16),
    gunmetal,
  );
  nozzle.rotation.z = -Math.PI / 2;
  nozzle.position.set(muzzle - 0.1, axisY, 0);
  wand.add(nozzle);
  // The pilot light under the nozzle: the one hot color on the weapon.
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), pilot);
  flame.position.set(muzzle - 0.06, axisY - 0.26, 0);
  wand.add(flame);
  tube(wand, steel, 0.04, 1.4, muzzle - 0.15, axisY - 0.22);

  const tip = new THREE.Object3D();
  tip.name = "Muzzle";
  tip.position.set(muzzle + 0.08, axisY, 0);
  wand.add(tip);
  return wand;
}

/**
 * Replaces the model's AK with the flamethrower wand: same parent bone,
 * position, rotation and scale, so the pose holds it as it held the rifle.
 */
export function mountFlameWand(model) {
  const ak = model.getObjectByName("AK");
  if (!ak?.parent) throw new Error("the model has no AK to replace");
  const wand = buildFlameWand();
  wand.position.copy(ak.position);
  wand.quaternion.copy(ak.quaternion);
  wand.scale.copy(ak.scale);
  ak.parent.add(wand);
  ak.visible = false;
}

function buildFuelTanks() {
  const paint = material("FuelTank", "#e08a2a", {
      metalness: 0.3,
      roughness: 0.42,
    }),
    caps = material("TankCap", "#262d30", { metalness: 0.6 }),
    stripe = material("TankStripe", "#2a2f31", {
      metalness: 0.2,
      roughness: 0.5,
    }),
    // Named after the team material, so the baker paints the band in the
    // team color: ownership shows on the tanks from behind.
    band = material("Character_Main", "#888888", {
      metalness: 0.2,
      roughness: 0.5,
    }),
    hoseMat = material("FuelHose", "#1f2224", {
      metalness: 0.1,
      roughness: 0.8,
    });
  const pack = new THREE.Group();
  pack.name = "FuelTanks";
  const z = -0.3;
  // A harness plate against the back.
  box(pack, caps, [-0.22, -0.04, z + 0.09], [0.22, 0.5, z + 0.12]);
  for (const x of [-0.12, 0.12]) {
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.6, 18),
      paint,
    );
    body.position.set(x, 0.26, z);
    pack.add(body);
    for (const y of [0.56, -0.04]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 8), paint);
      cap.scale.y = 0.45;
      cap.position.set(x, y, z);
      pack.add(cap);
    }
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.06, 18),
      band,
    );
    ring.position.set(x, 0.44, z);
    pack.add(ring);
    box(pack, stripe, [x - 0.02, 0.08, z - 0.105], [x + 0.02, 0.34, z - 0.095]);
    const valve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.08, 10),
      caps,
    );
    valve.position.set(x, 0.62, z);
    pack.add(valve);
  }
  // A crossbar joining the valves.
  box(pack, caps, [-0.14, 0.63, z - 0.02], [0.14, 0.67, z + 0.02]);
  // The hose runs from under the tanks around the right hip to the front.
  const hose = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.12, -0.08, z),
        new THREE.Vector3(-0.2, -0.28, z + 0.12),
        new THREE.Vector3(-0.24, -0.24, 0.02),
        new THREE.Vector3(-0.18, -0.12, 0.2),
      ]),
      20,
      0.03,
      8,
    ),
    hoseMat,
  );
  pack.add(hose);
  return pack;
}

/** Hangs the twin fuel tanks and hose on the chest bone, so they follow the pose. */
export function mountFuelTanks(model) {
  let torso;
  model.traverse((node) => {
    if (!torso && node.isBone && node.name === "Torso") torso = node;
  });
  if (!torso) throw new Error("the model has no Torso bone");
  torso.add(buildFuelTanks());
}

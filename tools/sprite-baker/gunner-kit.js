// The Machine Gunner's kit (#253), built from simple shapes: original project
// art, so it adds no licensed asset.
// - A rotary machine gun with six barrels and an ammunition drum, built in
//   the local space of the soldier model's AK
//   (barrels along +x, up +y), mounted on the same bone in place of the AK, so
//   the pose holds it exactly as it held the rifle.
// - A boonie hat and sunglasses, built in the helmet's local space (the
//   `Head` part, about y 2.9 to 3.9), in place of the helmet.
// - An ammunition belt across the chest, hung on the `Torso` bone.
// - A two-hand hold: the right hand lowered to the hip, the left hand on the
//   gun's top handle.
// Only the hat band uses the team material; the rest keeps its own colors.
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

function buildMachineGun() {
  const gunmetal = material("GunMetal", "#2c3034"),
    steel = material("GunSteel", "#6b7279", { metalness: 0.6 }),
    drumPaint = material("AmmoDrum", "#4b5530", {
      metalness: 0.15,
      roughness: 0.7,
    }),
    brass = material("Brass", "#c9a24a", { metalness: 0.7, roughness: 0.35 });
  const gun = new THREE.Group();
  gun.name = "RotaryGun";
  const axisY = 0.42,
    muzzle = 1.85;

  // A chunky motor housing at the back, with spade grips and a top handle.
  box(gun, gunmetal, [-0.75, -0.05, -0.4], [0.45, 0.9, 0.4]);
  box(gun, steel, [-0.95, 0.15, -0.05], [-0.75, 0.75, 0.05]);
  for (const side of [-1, 1])
    box(
      gun,
      gunmetal,
      [-1.05, 0.2, side * 0.32 - 0.06],
      [-0.9, 0.7, side * 0.32 + 0.06],
    );
  box(gun, steel, [-0.3, 1.0, -0.05], [0.25, 1.1, 0.05]);
  box(gun, steel, [-0.3, 0.9, -0.05], [-0.22, 1.05, 0.05]);
  box(gun, steel, [0.17, 0.9, -0.05], [0.25, 1.05, 0.05]);
  // Six short, thick barrels in a ring around the gun's axis, held by a rear
  // collar, a clamp and a muzzle collar.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    tube(
      gun,
      steel,
      0.07,
      0.45,
      muzzle,
      axisY + Math.sin(a) * 0.2,
      Math.cos(a) * 0.2,
      8,
    );
  }
  tube(gun, gunmetal, 0.08, 0.45, muzzle, axisY);
  tube(gun, gunmetal, 0.33, 0.45, 0.8, axisY, 0, 18);
  tube(gun, gunmetal, 0.3, 1.2, 1.32, axisY, 0, 18);
  tube(gun, gunmetal, 0.33, muzzle - 0.25, muzzle + 0.05, axisY, 0, 18);
  // A big ammunition drum slung under the barrels, feeding a brass belt.
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.52, 0.52, 0.7, 24),
    drumPaint,
  );
  drum.rotation.x = Math.PI / 2;
  drum.position.set(0.55, -0.42, 0.05);
  gun.add(drum);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.74, 16),
    steel,
  );
  cap.rotation.x = Math.PI / 2;
  cap.position.copy(drum.position);
  gun.add(cap);
  for (let i = 0; i < 5; i++) {
    const round = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.22, 8),
      brass,
    );
    round.rotation.x = Math.PI / 2;
    round.position.set(0.25 + i * 0.06, 0.0 + i * 0.08, 0.3);
    gun.add(round);
  }
  // An empty marker at the end of the barrels: the baker records where it
  // lands in each frame, so the game starts a shot at the drawn muzzle.
  const tip = new THREE.Object3D();
  tip.name = "Muzzle";
  tip.position.set(muzzle + 0.05, axisY, 0);
  gun.add(tip);
  return gun;
}

/**
 * Replaces the model's AK with the machine gun: same parent bone, position,
 * rotation and scale, so the pose holds it as it held the rifle.
 */
export function mountMachineGun(model) {
  const ak = model.getObjectByName("AK");
  if (!ak?.parent) throw new Error("the model has no AK to replace");
  const gun = buildMachineGun();
  gun.position.copy(ak.position);
  gun.quaternion.copy(ak.quaternion);
  gun.scale.copy(ak.scale);
  ak.parent.add(gun);
  ak.visible = false;
}

/** An olive boonie hat with a team-colored band, and dark sunglasses. */
function buildBoonieHat() {
  const cloth = material("BoonieHat", "#5a6440", {
      metalness: 0,
      roughness: 0.95,
    }),
    // Named after the team material, so the baker paints the band in the
    // team color: ownership shows on the hat from above.
    band = material("Character_Main", "#888888", {
      metalness: 0,
      roughness: 0.9,
    }),
    shades = material("Sunglasses", "#14171a", {
      metalness: 0.3,
      roughness: 0.25,
    });
  const hat = new THREE.Group();
  hat.name = "BoonieHat";
  // Crown: a short rounded cylinder over the top of the head.
  const crown = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.64, 0.42, 24),
    cloth,
  );
  crown.position.set(0, 3.66, 0.05);
  hat.add(crown);
  const top = new THREE.Mesh(
    new THREE.SphereGeometry(0.56, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    cloth,
  );
  top.scale.y = 0.35;
  top.position.set(0, 3.87, 0.05);
  hat.add(top);
  const hatBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.645, 0.655, 0.13, 24),
    band,
  );
  hatBand.position.set(0, 3.5, 0.05);
  hat.add(hatBand);
  // Brim: a wide, soft disc that droops a little at the edge.
  const brim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 0.84, 0.05, 32),
    cloth,
  );
  brim.position.set(0, 3.44, 0.08);
  hat.add(brim);
  // Sunglasses across the eyes.
  const lenses = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.15, 0.08),
    shades,
  );
  lenses.position.set(0, 3.22, 0.74);
  hat.add(lenses);
  return hat;
}

/** Replaces the helmet (`Head`) with the boonie hat and sunglasses. */
export function mountBoonieHat(model) {
  // The helmet is the first non-bone part named "Head" (its pieces load as
  // Head_1, Head_2 and so on); the bone of the same name carries it.
  let helmet;
  model.traverse((node) => {
    if (!helmet && !node.isBone && node.name.replace(/_\d+$/, "") === "Head")
      helmet = node;
  });
  if (!helmet) throw new Error("the model has no helmet to replace");
  const hat = buildBoonieHat();
  hat.position.copy(helmet.position);
  hat.quaternion.copy(helmet.quaternion);
  hat.scale.copy(helmet.scale);
  helmet.parent.add(hat);
  helmet.visible = false;
}

/**
 * An ammunition belt worn across the chest, from the left shoulder to the right
 * hip, in the `Torso` bone's local space (y up the spine, x to the left, z to
 * the front): a leather strap with brass rounds along it, front and back.
 */
function buildBandolier(depth) {
  const leather = material("Bandolier", "#3b2c1c", {
      metalness: 0,
      roughness: 0.85,
    }),
    brass = material("Brass", "#c9a24a", { metalness: 0.7, roughness: 0.35 });
  const belt = new THREE.Group();
  belt.name = "Bandolier";
  const from = new THREE.Vector3(0.17, 0.32, 0),
    to = new THREE.Vector3(-0.17, -0.08, 0),
    length = from.distanceTo(to),
    angle = Math.atan2(to.y - from.y, to.x - from.x);
  for (const side of [1, -1]) {
    const z = side * depth;
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.09, 0.03),
      leather,
    );
    strap.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, z);
    strap.rotation.z = angle;
    belt.add(strap);
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const round = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.12, 6),
        brass,
      );
      round.position.set(
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t,
        z + side * 0.03,
      );
      round.rotation.z = angle + Math.PI / 2;
      belt.add(round);
    }
  }
  return belt;
}

/** Hangs the ammunition belt on the chest bone, so it follows the pose. */
export function mountBandolier(model, depth = 0.24) {
  let torso;
  model.traverse((node) => {
    if (!torso && node.isBone && node.name === "Torso") torso = node;
  });
  if (!torso) throw new Error("the model has no Torso bone");
  torso.add(buildBandolier(depth));
}

/** Turns `bone` by a world-space rotation of `angle` about `axis`. */
function turnInWorld(bone, axis, angle) {
  const turn = new THREE.Quaternion().setFromAxisAngle(axis, angle),
    parent = bone.parent.getWorldQuaternion(new THREE.Quaternion()),
    world = bone.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(turn).multiply(world));
  bone.updateMatrixWorld(true);
}

const at = (node) => node.getWorldPosition(new THREE.Vector3()),
  clamp = (x) => Math.min(1, Math.max(-1, x));

/**
 * Two-bone arm reach: bends the elbow to the needed angle in the arm's own
 * plane, then swings the upper arm so `hand` lands on `target` (world space).
 */
function reach(upper, lower, hand, target) {
  let shoulder = at(upper),
    palm = at(hand);
  const elbow = at(lower),
    a = shoulder.distanceTo(elbow),
    b = elbow.distanceTo(palm),
    span = Math.min(
      Math.max(shoulder.distanceTo(target), Math.abs(a - b) * 1.01),
      (a + b) * 0.999,
    );
  const toShoulder = shoulder.clone().sub(elbow).normalize(),
    toPalm = palm.clone().sub(elbow).normalize(),
    bend = new THREE.Vector3().crossVectors(toShoulder, toPalm);
  if (bend.lengthSq() < 1e-8) bend.set(1, 0, 0);
  const now = Math.acos(clamp(toShoulder.dot(toPalm))),
    wanted = Math.acos(clamp((a * a + b * b - span * span) / (2 * a * b)));
  turnInWorld(lower, bend.normalize(), wanted - now);
  shoulder = at(upper);
  palm = at(hand);
  turnTowards(upper, palm.sub(shoulder), target.clone().sub(shoulder));
}

/** Turns `bone` in world space so direction `from` points along `to`. */
function turnTowards(bone, from, to) {
  const swing = new THREE.Quaternion().setFromUnitVectors(
    from.normalize(),
    to.normalize(),
  );
  const axis = new THREE.Vector3(swing.x, swing.y, swing.z);
  if (axis.lengthSq() > 1e-12)
    turnInWorld(bone, axis.normalize(), 2 * Math.acos(clamp(swing.w)));
}

/**
 * Holds the gun low in both hands, applied after the pose: drops the right
 * hand (which carries the gun) by `drop` of the shoulder-to-hand distance,
 * turns the wrist so the barrels point where they did before, then reaches
 * the left hand onto `grip`, a point in the gun's local space.
 */
export function holdGunLow(model, { drop = 1, grip = [0, 1.05, 0] } = {}) {
  // The glTF loader drops the dots from node names ("UpperArm.L").
  const bone = (name) =>
    model.getObjectByName(name) ?? model.getObjectByName(name.replace(".", ""));
  const gun = model.getObjectByName("RotaryGun"),
    arm = (side) => [
      bone(`UpperArm.${side}`),
      bone(`LowerArm.${side}`),
      bone(`Index1.${side}`),
    ];
  const right = arm("R"),
    left = arm("L");
  if (!gun || [...right, ...left].some((node) => !node))
    throw new Error("the arms cannot hold the gun");
  model.updateMatrixWorld(true);
  const barrel = () =>
    gun
      .localToWorld(new THREE.Vector3(1, 0, 0))
      .sub(gun.localToWorld(new THREE.Vector3()));
  const aim = barrel(),
    hand = at(right[2]),
    lowered = hand
      .clone()
      .add(new THREE.Vector3(0, -drop * hand.distanceTo(at(right[0])), 0));
  reach(...right, lowered);
  turnTowards(right[2], barrel(), aim);
  reach(...left, gun.localToWorld(new THREE.Vector3(...grip)));
}

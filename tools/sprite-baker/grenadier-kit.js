// The Grenadier's kit (#192), built from simple shapes: original project art,
// so it adds no licensed asset.
// - A knit cap with a team-colored cuff, built in the helmet's local space (the
//   `Head` part, about y 2.9 to 3.9), in place of the helmet.
// - A belt of grenade shells across the chest, hung on the `Torso` bone.
// - A two-hand hold: after the pose, the model's own grenade launcher is raised
//   45 degrees for a lobbed shot and the left hand holds the front of it.
// Only the cuff uses the team material; the rest keeps its own colors.
import * as THREE from "three";

const material = (name, color, extra = {}) =>
  new THREE.MeshStandardMaterial({
    name,
    color,
    roughness: 0.6,
    metalness: 0.2,
    ...extra,
  });

/** The first non-bone part named "Head" (its pieces load as Head_1, ...). */
function helmetOf(model) {
  let helmet;
  model.traverse((node) => {
    if (!helmet && !node.isBone && node.name.replace(/_\d+$/, "") === "Head")
      helmet = node;
  });
  if (!helmet) throw new Error("the model has no helmet to replace");
  return helmet;
}

/** A dark knit cap with a rolled, team-colored cuff. */
function buildKnitCap() {
  const knit = material("KnitCap", "#2b2f33", { metalness: 0, roughness: 1 }),
    // Named after the team material, so the baker paints the cuff in the team
    // color: ownership shows on the cap from above.
    cuff = material("Character_Main", "#888888", {
      metalness: 0,
      roughness: 0.95,
    });
  const cap = new THREE.Group();
  cap.name = "KnitCap";
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    knit,
  );
  dome.scale.y = 0.78;
  dome.position.set(0, 3.52, 0.02);
  cap.add(dome);
  const roll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.63, 0.64, 0.2, 24),
    cuff,
  );
  roll.position.set(0, 3.47, 0.02);
  cap.add(roll);
  return cap;
}

/** Replaces the model's helmet with the knit cap. */
export function mountKnitCap(model) {
  const helmet = helmetOf(model);
  const cap = buildKnitCap();
  cap.position.copy(helmet.position);
  cap.quaternion.copy(helmet.quaternion);
  cap.scale.copy(helmet.scale);
  helmet.parent.add(cap);
  helmet.visible = false;
}

/**
 * A belt of grenade shells worn across the chest, from the left shoulder to
 * the right hip, in the `Torso` bone's local space (y up the spine, x to the
 * left, z to the front): a leather strap with fat shells, front and back.
 */
function buildGrenadeBelt(depth) {
  const leather = material("GrenadeBelt", "#3b2c1c", {
      metalness: 0,
      roughness: 0.85,
    }),
    shell = material("GrenadeShell", "#6b7339", { roughness: 0.7 }),
    tip = material("GrenadeTip", "#d19a3c", { metalness: 0.6, roughness: 0.4 });
  const belt = new THREE.Group();
  belt.name = "GrenadeBelt";
  const from = new THREE.Vector3(0.17, 0.32, 0),
    to = new THREE.Vector3(-0.17, -0.08, 0),
    length = from.distanceTo(to),
    angle = Math.atan2(to.y - from.y, to.x - from.x);
  for (const side of [1, -1]) {
    const z = side * depth;
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.1, 0.03),
      leather,
    );
    strap.position.set((from.x + to.x) / 2, (from.y + to.y) / 2, z);
    strap.rotation.z = angle;
    belt.add(strap);
    // Fat shells sticking out sideways from the strap, tips outward.
    for (let i = 0; i < 4; i++) {
      const t = (i + 0.5) / 4,
        x = from.x + (to.x - from.x) * t,
        y = from.y + (to.y - from.y) * t;
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.11, 10),
        shell,
      );
      body.rotation.x = Math.PI / 2;
      body.position.set(x, y, z + side * 0.06);
      belt.add(body);
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.04, 0.04, 10),
        tip,
      );
      cap.rotation.x = Math.PI / 2;
      cap.position.set(x, y, z + side * 0.13);
      belt.add(cap);
    }
  }
  return belt;
}

/** Hangs the grenade belt on the chest bone, so it follows the pose. */
export function mountGrenadeBelt(model, depth = 0.24) {
  let torso;
  model.traverse((node) => {
    if (!torso && node.isBone && node.name === "Torso") torso = node;
  });
  if (!torso) throw new Error("the model has no Torso bone");
  torso.add(buildGrenadeBelt(depth));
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

/** Turns `bone` in world space so direction `from` points along `to`. */
function turnTowards(bone, from, to) {
  const swing = new THREE.Quaternion().setFromUnitVectors(
    from.clone().normalize(),
    to.clone().normalize(),
  );
  const axis = new THREE.Vector3(swing.x, swing.y, swing.z);
  if (axis.lengthSq() > 1e-12)
    turnInWorld(bone, axis.normalize(), 2 * Math.acos(clamp(swing.w)));
}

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

/**
 * Holds the grenade launcher for a lobbed shot, applied after the pose: turns
 * the right wrist (which carries it) so the barrel points `raise` radians
 * above the horizontal, in the direction it already faced, then puts the left
 * hand on `grip`, a point in the launcher's local space (its barrel runs along
 * -x; the wooden grip at +x is where the right hand holds it) under the front
 * of the barrel.
 */
export function gripLauncher(
  model,
  { raise = Math.PI / 4, grip = [-0.3, -0.22, 0] } = {},
) {
  // The glTF loader drops the dots from node names ("UpperArm.L").
  const bone = (name) =>
    model.getObjectByName(name) ?? model.getObjectByName(name.replace(".", ""));
  const launcher = model.getObjectByName("GrenadeLauncher"),
    wrist = bone("Index1.R"),
    upper = bone("UpperArm.L"),
    lower = bone("LowerArm.L"),
    hand = bone("Index1.L");
  if (!launcher || !wrist || !upper || !lower || !hand)
    throw new Error("the hands cannot hold the launcher");
  model.updateMatrixWorld(true);
  const barrel = launcher
      .localToWorld(new THREE.Vector3(-1, 0, 0))
      .sub(launcher.localToWorld(new THREE.Vector3())),
    level = new THREE.Vector3(barrel.x, 0, barrel.z).normalize(),
    aim = level
      .multiplyScalar(Math.cos(raise))
      .add(new THREE.Vector3(0, Math.sin(raise), 0));
  turnTowards(wrist, barrel, aim);
  reach(upper, lower, hand, launcher.localToWorld(new THREE.Vector3(...grip)));
}

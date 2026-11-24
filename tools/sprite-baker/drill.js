// A mining drill built from simple shapes, mounted on the front of a vehicle
// model: the Harvester 3000 Pro Max (#251). Original project art, so it adds
// no licensed asset. Material names match `colors` in sheets.js, which keeps
// the drill steel-colored instead of tinted toward the team color.
import * as THREE from "three";

const steel = () =>
  new THREE.MeshStandardMaterial({
    name: "DrillSteel",
    color: "#b4bac0",
    metalness: 0.55,
    roughness: 0.35,
  });
const dark = () =>
  new THREE.MeshStandardMaterial({
    name: "DrillDark",
    color: "#454b51",
    metalness: 0.4,
    roughness: 0.5,
  });

/**
 * Adds a large conical drill bit with a spiral flute and a mounting collar to
 * the front (+Z) of `model`, sized from the model's bounding `box`.
 */
export function addDrill(model, box) {
  const size = box.getSize(new THREE.Vector3());
  const radius = size.y * 0.3,
    length = size.z * 0.55,
    center = new THREE.Vector3(
      (box.min.x + box.max.x) / 2,
      box.min.y + size.y * 0.42,
      box.max.z,
    );
  const drill = new THREE.Group();
  drill.name = "Drill";

  // Collar: a short wide cylinder bolted to the hull.
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.15, radius * 1.15, length * 0.16, 24),
    dark(),
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.z = length * 0.08;
  drill.add(collar);

  // Bit: a cone pointing forward.
  const bit = new THREE.Mesh(
    new THREE.ConeGeometry(radius, length, 24),
    steel(),
  );
  bit.rotation.x = Math.PI / 2;
  bit.position.z = length * 0.16 + length / 2;
  drill.add(bit);

  // Flute: a raised spiral ridge wound around the cone, narrowing to the tip.
  const turns = 3.5,
    points = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120,
      angle = t * turns * Math.PI * 2,
      r = radius * (1 - t) * 1.04;
    points.push(
      new THREE.Vector3(
        Math.cos(angle) * r,
        Math.sin(angle) * r,
        length * 0.16 + t * length,
      ),
    );
  }
  const flute = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points),
      240,
      radius * 0.09,
      8,
    ),
    dark(),
  );
  drill.add(flute);

  drill.position.copy(center);
  model.add(drill);
}

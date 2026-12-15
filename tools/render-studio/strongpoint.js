import * as THREE from "three";

// Original procedural artwork. Seeded surface wear is baked, never simulated.
function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function concreteTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const c = canvas.getContext("2d"),
    random = randomSource(632);
  c.fillStyle = "#8a897c";
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 75; i++) {
    const x = random() * 512,
      y = random() * 512,
      radius = 15 + random() * 70;
    const gradient = c.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(
      0,
      i % 2 ? "rgba(34,40,25,0.23)" : "rgba(205,196,168,0.25)",
    );
    gradient.addColorStop(1, "rgba(90,90,80,0)");
    c.fillStyle = gradient;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  for (let i = 0; i < 24000; i++) {
    const shade = Math.floor(65 + random() * 110);
    c.fillStyle = `rgba(${shade},${shade},${shade - 9},0.24)`;
    c.fillRect(
      random() * 512,
      random() * 512,
      1 + random() * 5,
      1 + random() * 3,
    );
  }
  for (let i = 0; i < 45; i++) {
    c.fillStyle = "rgba(40,36,27,0.08)";
    c.fillRect(
      random() * 512,
      random() * 512,
      2 + random() * 12,
      30 + random() * 100,
    );
  }
  for (let y = 85; y < 512; y += 85) {
    c.fillStyle = "#68695f";
    c.fillRect(0, y, 512, 2);
    c.fillStyle = "#a3a294";
    c.fillRect(0, y + 2, 512, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Reinforced field pillbox: intact, battered, then collapsed on the same slab. */
export function buildStrongpoint(stage = 0) {
  const root = new THREE.Group(),
    random = randomSource(632);
  const texture = concreteTexture();
  const concrete = new THREE.MeshStandardMaterial({
    map: texture,
    bumpMap: texture,
    bumpScale: 0.025,
    roughness: 0.96,
    color: stage === 2 ? 0x88847b : 0xffffff,
  });
  const edge = new THREE.MeshStandardMaterial({
    color: 0x686b60,
    roughness: 0.95,
  });
  const steel = new THREE.MeshStandardMaterial({
    color: 0x454c43,
    roughness: 0.72,
    metalness: 0.55,
  });
  const rust = new THREE.MeshStandardMaterial({
    color: 0x644735,
    roughness: 0.85,
    metalness: 0.4,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x171c17,
    roughness: 1,
  });
  const sack = new THREE.MeshStandardMaterial({
    color: 0x8b8060,
    roughness: 1,
  });
  const earth = new THREE.MeshStandardMaterial({
    color: 0x514d3b,
    roughness: 1,
  });
  function box(w, h, d, x, y, z, material = concrete) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }
  function rod(a, b, radius = 0.018, material = rust) {
    const start = new THREE.Vector3(...a),
      end = new THREE.Vector3(...b);
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, start.distanceTo(end), 6),
      material,
    );
    mesh.position.copy(start.clone().add(end).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      end.sub(start).normalize(),
    );
    mesh.castShadow = true;
    root.add(mesh);
  }
  function bag(x, y, z, angle = 0, broken = false) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), sack);
    mesh.scale.set(broken ? 0.2 : 0.24, broken ? 0.065 : 0.1, 0.14);
    mesh.position.set(x, y, z);
    mesh.rotation.y = angle;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    // Raised stitched seam, visible on the larger selection portrait.
    rod([x - 0.17, y + 0.07, z], [x + 0.17, y + 0.07, z], 0.006, earth);
  }
  box(3.3, 0.11, 2.8, 0, 0.055, 0, edge);
  box(2.95, 0.08, 2.45, 0, 0.14, 0, dark);
  // Thick parapet walls, narrow horizontal firing embrasures, reinforced entry.
  box(2.9, stage === 2 ? 0.36 : 0.68, 0.28, 0, stage === 2 ? 0.3 : 0.46, -1.02);
  for (const side of [-1, 1]) {
    box(
      0.32,
      stage === 2 ? 0.38 : 0.78,
      2.25,
      side * 1.31,
      stage === 2 ? 0.31 : 0.51,
      0,
    );
    if (stage < 2) {
      box(0.34, 0.24, 2.25, side * 1.31, 1.06, 0);
      for (const z of [-0.85, 0.2, 0.88])
        box(0.34, 0.16, 0.3, side * 1.31, 0.88, z);
      box(0.06, 0.14, 1.7, side * 1.2, 0.88, 0, dark);
    }
    box(
      1.05,
      stage === 2 ? 0.4 : 0.68,
      0.32,
      side * 0.91,
      stage === 2 ? 0.32 : 0.46,
      1.02,
    );
    if (stage < 2) {
      box(1.05, 0.28, 0.36, side * 0.91, 1.04, 1.02);
      box(0.7, 0.105, 0.025, side * 0.91, 0.85, 1.185, dark);
      for (const x of [side * 1.32, side * 0.49])
        box(0.18, 0.18, 0.34, x, 0.87, 1.02);
    }
    // Sandbag barricades leave the doorway clear.
    for (let row = 0; row < (stage === 2 ? 1 : 2); row++)
      for (let i = 0; i < 3; i++)
        bag(
          side * (0.62 + i * 0.38) + row * 0.07,
          0.19 + row * 0.16,
          1.32,
          0,
          stage === 2,
        );
  }
  box(0.72, 0.08, 0.6, 0, 0.16, 1.22, edge);
  if (stage < 2) {
    box(0.6, 0.91, 0.1, 0, 0.61, 0.92, steel);
    for (const x of [-0.28, 0.28]) box(0.06, 0.95, 0.16, x, 0.61, 1.0, rust);
    for (const y of [0.32, 0.78]) box(0.57, 0.055, 0.05, 0, y, 0.99, rust);
    box(0.07, 0.1, 0.05, 0.18, 0.57, 1.03, edge);
    // Low flat reinforced slab, bevelled rim and roof access hatch: no house roof.
    box(3.08, 0.23, 2.48, 0, 1.28, 0);
    box(2.93, 0.06, 2.34, 0, 1.425, 0, edge);
    box(0.66, 0.06, 0.62, -0.58, 1.48, -0.34, steel);
    for (const x of [-0.8, -0.35])
      rod([x, 1.51, -0.55], [x, 1.51, -0.12], 0.022, rust);
    box(0.35, 0.14, 0.4, 0.86, 1.52, -0.7, steel);
    for (let i = 0; i < 4; i++)
      box(0.28, 0.015, 0.035, 0.86, 1.6, -0.84 + i * 0.09, dark);
    rod(
      [1.05, 1.44, -0.92],
      [stage === 1 ? 0.82 : 1.05, 2.2, -0.92],
      0.018,
      steel,
    );
    for (let i = 0; i < 5; i++) bag(-0.98 + i * 0.44, 1.54, 0.88);
  } else {
    // The door and wall stumps remain recognizable under the collapsed roof.
    const door = box(0.64, 0.08, 0.91, 0.1, 0.26, 1.01, steel);
    door.rotation.y = -0.28;
    for (let i = 0; i < 8; i++) {
      const slab = box(
        0.55 + random() * 0.6,
        0.2,
        0.52 + random() * 0.4,
        (random() - 0.5) * 2.2,
        0.3 + random() * 0.34,
        (random() - 0.5) * 1.8,
      );
      slab.rotation.set(
        (random() - 0.5) * 0.9,
        random() * 3,
        (random() - 0.5) * 0.9,
      );
    }
    for (let i = 0; i < 13; i++) {
      const x = (random() - 0.5) * 2.3,
        z = (random() - 0.5) * 1.7;
      rod([x, 0.3, z], [x + 0.2, 0.7 + random() * 0.35, z + 0.15]);
    }
    rod([1.05, 0.22, -0.92], [1.48, 0.28, 0.4], 0.018, steel);
  }
  // Chipped concrete at the base; extra blast scars only on damaged frames.
  for (let i = 0; i < (stage === 2 ? 55 : 14); i++) {
    const x = (random() - 0.5) * 3.5,
      z = (random() - 0.5) * 2.9;
    const chip = box(
      0.07 + random() * 0.19,
      0.06 + random() * 0.12,
      0.08 + random() * 0.18,
      x,
      0.14,
      z,
      i % 3 ? concrete : earth,
    );
    chip.rotation.set(random(), random() * 3, random());
  }
  if (stage === 1) {
    for (const [x, z] of [
      [0.6, 0.38],
      [-1.0, -0.6],
    ]) {
      const scorch = new THREE.Mesh(new THREE.CircleGeometry(0.26, 9), dark);
      scorch.rotation.x = -Math.PI / 2;
      scorch.scale.set(1, 0.7, 1);
      scorch.position.set(x, 1.46, z);
      root.add(scorch);
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9;
        rod(
          [x, 1.47, z],
          [x + Math.cos(a) * 0.35, 1.47, z + Math.sin(a) * 0.27],
          0.005,
          dark,
        );
        const chip = box(
          0.1 + random() * 0.1,
          0.045,
          0.08,
          x + Math.cos(a) * 0.26,
          1.49,
          z + Math.sin(a) * 0.2,
          concrete,
        );
        chip.rotation.set(random(), a, random());
      }
    }
  }
  root.rotation.y = -0.22;
  return root;
}

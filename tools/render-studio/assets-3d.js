import * as THREE from "three";
import { createFactionEmblemTexture } from "./materials.js";

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Helper for beveled extruded military armor shapes (no raw sharp boxes). */
function extrudedPolygon(pts, depth, bevel = 0.05) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, depth - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Crisp high-detail pine-needle bough sprite with alpha cutout.
 */
export function createPineBoughTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext("2d");
  const rng = makeRng(7711);

  c.strokeStyle = "#3a291a";
  c.lineWidth = 5;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(size * 0.5, size * 0.96);
  c.lineTo(size * 0.5, size * 0.14);
  c.stroke();

  const twigs = [
    [0.5, 0.82, 0.14, 0.54],
    [0.5, 0.82, 0.86, 0.54],
    [0.5, 0.64, 0.12, 0.38],
    [0.5, 0.64, 0.88, 0.38],
    [0.5, 0.46, 0.2, 0.22],
    [0.5, 0.46, 0.8, 0.22],
    [0.5, 0.28, 0.32, 0.11],
    [0.5, 0.28, 0.68, 0.11],
    [0.5, 0.92, 0.5, 0.08],
  ];

  const colors = ["#1a2d15", "#243b1b", "#2f4a21", "#3e5b27", "#4f6d2e"];
  for (const [x0, y0, x1, y1] of twigs) {
    const steps = 26;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const baseAng = Math.atan2(dy, dx);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = (x0 + dx * t) * size;
      const py = (y0 + dy * t) * size;
      for (let n = 0; n < 8; n++) {
        const side = n % 2 === 0 ? 1 : -1;
        const ang = baseAng + side * (0.28 + rng() * 0.72);
        const len = (16 + rng() * 20) * (1 - t * 0.42);
        const colIdx = Math.min(
          colors.length - 1,
          Math.floor(t * 2.2 + rng() * 3.1),
        );
        c.strokeStyle = colors[colIdx];
        c.lineWidth = 1.6 + rng() * 1.4;
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
        c.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Multi-tier botanical conifer pine from alpha-cutout needle-bough cards.
 */
export function buildBotanicalPine(seed, boughTex, height = 3.2, radius = 1.1) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a1c,
    roughness: 0.95,
  });
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.13, height * 0.88, 7),
    barkMat,
  );
  trunk.position.y = height * 0.44;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  const boughGeo = new THREE.PlaneGeometry(1, 1);
  boughGeo.translate(0, 0.46, 0);

  const hueShift = (rng() - 0.5) * 0.03;
  const tiers = 10;
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1);
    const y = height * (0.14 + t * 0.8);
    const tierR = radius * Math.pow(1 - t * 0.84, 0.88) * (0.88 + rng() * 0.24);
    const count = Math.max(4, Math.round(8 - t * 3.6));
    const phase = rng() * Math.PI * 2;
    const tone = new THREE.Color().setHSL(
      0.24 + hueShift + (rng() - 0.5) * 0.018,
      0.35 + t * 0.09,
      0.36 + t * 0.21,
    );
    const mat = new THREE.MeshStandardMaterial({
      map: boughTex,
      color: tone,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.9,
    });

    for (let b = 0; b < count; b++) {
      const ang = phase + (b / count) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const card = new THREE.Mesh(boughGeo, mat);
      const len = tierR * (0.95 + rng() * 0.32);
      card.scale.set(len * 0.88, len * 1.05, 1);
      card.position.set(
        Math.sin(ang) * 0.06,
        y + (rng() - 0.5) * 0.08,
        Math.cos(ang) * 0.06,
      );
      card.rotation.order = "YXZ";
      card.rotation.y = ang;
      card.rotation.x = 1.12 - t * 0.48 + (rng() - 0.5) * 0.18;
      card.rotation.z = (rng() - 0.5) * 0.22;
      card.castShadow = true;
      card.receiveShadow = true;
      group.add(card);
    }
  }

  const topMat = new THREE.MeshStandardMaterial({
    map: boughTex,
    color: 0x6c8744,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.88,
  });
  for (let i = 0; i < 3; i++) {
    const spire = new THREE.Mesh(boughGeo, topMat);
    spire.scale.set(radius * 0.42, height * 0.26, 1);
    spire.position.y = height * 0.82;
    spire.rotation.y = (i * Math.PI) / 3;
    spire.castShadow = true;
    group.add(spire);
  }

  group.rotation.z = (rng() - 0.5) * 0.05;
  group.rotation.x = (rng() - 0.5) * 0.04;
  return group;
}

/**
 * Creates instanced 3D alpha-cutout grass blade tufts across open meadows and
 * road shoulders (skipping roads, apron, and rock footprints via registry).
 */
export function buildInstancedGrassTufts(
  terrainHeight,
  roadDistance,
  registry,
) {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext("2d");
  const rng = makeRng(9123);

  // Harmonized warm-olive meadow blade tones (blends naturally into terrain, never dark confetti)
  const greens = ["#4c5e27", "#596b2d", "#667834", "#72813b", "#7c8843"];
  for (let i = 0; i < 42; i++) {
    const bx = size * (0.12 + rng() * 0.76);
    const lean = (rng() - 0.5) * 48;
    const h = size * (0.28 + rng() * 0.46);
    c.strokeStyle = greens[Math.floor(rng() * greens.length)];
    c.lineWidth = 2.0 + rng() * 1.8;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(bx, size);
    c.quadraticCurveTo(bx + lean * 0.5, size - h * 0.55, bx + lean, size - h);
    c.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const p1 = new THREE.PlaneGeometry(0.46, 0.24);
  p1.translate(0, 0.1, 0);
  const p2 = p1.clone();
  p2.rotateY(Math.PI / 2);

  const positions = new Float32Array([
    ...p1.attributes.position.array,
    ...p2.attributes.position.array,
  ]);
  const normals = new Float32Array([
    ...p1.attributes.normal.array,
    ...p2.attributes.normal.array,
  ]);
  const uvs = new Float32Array([
    ...p1.attributes.uv.array,
    ...p2.attributes.uv.array,
  ]);
  const idx1 = [...p1.index.array];
  const idx2 = [...p2.index.array].map((v) => v + 4);
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  merged.setIndex([...idx1, ...idx2]);

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.48,
    side: THREE.DoubleSide,
    roughness: 0.94,
  });

  const placements = [];
  const prng = makeRng(4409);
  for (let i = 0; i < 2400 && placements.length < 520; i++) {
    const x = (prng() - 0.5) * 34;
    const z = (prng() - 0.5) * 24;
    const rd = roadDistance(x, z);
    if (rd < 1.25) continue;
    if (
      !registry.canPlace(x, z, 0.24, {
        hq: 1.08,
        rock: 0.96,
        unit: 1.2,
        tree: 0.35,
      })
    )
      continue;
    const y = terrainHeight(x, z);
    const dx = terrainHeight(x + 0.2, z) - terrainHeight(x - 0.2, z);
    const dz = terrainHeight(x, z + 0.2) - terrainHeight(x, z - 0.2);
    if (Math.hypot(dx, dz) / 0.4 > 0.48) continue;

    // Organic clustering: favor road verges, rock borders, and natural meadow clumps
    const nearVerge = rd < 2.25;
    const nearRock = registry.clearanceTo(x, z, "rock") < 1.2;
    const clumpWave = 0.5 + 0.5 * Math.sin(x * 0.42 + Math.cos(z * 0.38) * 1.9);
    if (!nearVerge && !nearRock && clumpWave < 0.62) continue;

    placements.push({
      x,
      y,
      z,
      sc: 0.72 + prng() * 0.78,
      rot: prng() * Math.PI,
      warm: prng(),
    });
  }

  const inst = new THREE.InstancedMesh(merged, mat, placements.length);
  inst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  placements.forEach((p, idx) => {
    dummy.position.set(p.x, p.y - 0.03, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(p.sc, p.sc * (0.78 + p.warm * 0.3), p.sc);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
    color.setHSL(0.2 + p.warm * 0.04, 0.3, 0.76 + p.warm * 0.2);
    inst.setColorAt(idx, color);
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  return inst;
}

/**
 * Redesigned Armored Blue Command Headquarters matching the reference's
 * industrial-military silhouette: beveled composite command hall, sloped blue
 * armor roof with white striping & faction "B" emblem plaque, heavy golden-tan
 * blast buttresses flanking a recessed vehicle bay with gantry & warm glow,
 * detailed power/generator annex with vents & pipes, and cylindrical comms
 * spire with radar dish & observation deck.
 */
export function buildPbrHeadquarters(mats) {
  const group = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(
      new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );

  // 1. Beveled main armored command bunker hull (chamfered corners, not raw box)
  const mainHullGeo = extrudedPolygon(
    [
      [-1.55, -1.15],
      [1.55, -1.15],
      [1.75, -0.92],
      [1.75, 0.92],
      [1.55, 1.15],
      [-1.55, 1.15],
      [-1.75, 0.92],
      [-1.75, -0.92],
    ],
    1.35,
    0.07,
  );
  add(new THREE.Mesh(mainHullGeo, mats.concrete), 0.18, 0.05, 0.08);

  // Stepped armored steel base plinth gripping the concrete apron
  const plinthGeo = extrudedPolygon(
    [
      [-1.68, -1.24],
      [1.68, -1.24],
      [1.86, -1.02],
      [1.86, 1.02],
      [1.68, 1.24],
      [-1.68, 1.24],
      [-1.86, 1.02],
      [-1.86, -1.02],
    ],
    0.26,
    0.04,
  );
  add(new THREE.Mesh(plinthGeo, mats.steelMid), 0.18, 0.02, 0.08);

  // 2. Stepped sloped Blue Armor upper carapace & structural roof ribs
  const roofGeo = extrudedPolygon(
    [
      [-1.48, -1.06],
      [1.48, -1.06],
      [1.66, -0.84],
      [1.66, 0.84],
      [1.48, 1.06],
      [-1.48, 1.06],
      [-1.66, 0.84],
      [-1.66, -0.84],
    ],
    0.34,
    0.07,
  );
  add(new THREE.Mesh(roofGeo, mats.blueArmor), 0.18, 1.38, 0.08);

  const upperDeckGeo = extrudedPolygon(
    [
      [-1.12, -0.78],
      [1.12, -0.78],
      [1.26, -0.6],
      [1.26, 0.6],
      [1.12, 0.78],
      [-1.12, 0.78],
      [-1.26, 0.6],
      [-1.26, -0.6],
    ],
    0.26,
    0.06,
  );
  add(new THREE.Mesh(upperDeckGeo, mats.blueArmorDark), 0.18, 1.72, 0.04);

  // Crisp tactical white stripes & heavy steel roof trusses
  box(2.42, 0.045, 0.11, mats.whiteTrim, 0.18, 1.98, 0.52);
  box(2.42, 0.045, 0.11, mats.whiteTrim, 0.18, 1.98, -0.44);
  for (const rx of [-0.95, -0.35, 0.85]) {
    box(0.14, 0.12, 1.75, mats.steelLight, 0.18 + rx, 1.88, 0.04);
  }

  // 3. Faction "B" armored emblem plaque on front-left blue wall (matches reference!)
  const emblemMat = new THREE.MeshStandardMaterial({
    map: createFactionEmblemTexture(),
    roughness: 0.45,
    metalness: 0.35,
  });
  add(
    new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.66), emblemMat),
    -0.48,
    0.94,
    1.24,
  );

  // 4. Deep Recessed Armored Vehicle Bay + Heavy Golden-Tan Blast Buttresses
  box(1.38, 1.02, 0.24, mats.gunmetal, 0.56, 0.52, 1.18);
  // Ribbed shutter slats inside bay
  for (let sy = 0.34; sy <= 0.88; sy += 0.12) {
    box(1.22, 0.06, 0.08, mats.steelMid, 0.56, sy, 1.28);
  }
  // Overhead gantry crane beam & warm amber interior bay light
  box(1.56, 0.16, 0.32, mats.steelLight, 0.56, 1.06, 1.28);
  box(1.16, 0.16, 0.08, mats.bayGlow, 0.56, 0.14, 1.3);
  // Twin sloped golden-tan blast buttress piers flanking bay
  for (const bx of [-0.24, 1.38]) {
    const pierGeo = extrudedPolygon(
      [
        [-0.28, -0.34],
        [0.28, -0.34],
        [0.34, 0.22],
        [0.18, 0.42],
        [-0.18, 0.42],
        [-0.34, 0.22],
      ],
      1.08,
      0.04,
    );
    add(new THREE.Mesh(pierGeo, mats.tanArmor), bx, 0.04, 1.14);
    box(0.5, 0.42, 0.5, mats.tanArmor, bx, 1.16, 1.02, -0.42, 0, 0);
    box(0.56, 0.08, 0.24, mats.steelMid, bx, 0.46, 1.42);
  }
  // Tactical cyan status lights above bay
  box(0.24, 0.06, 0.06, mats.cyanGlow, 0.56, 1.2, 1.36);

  // 5. Rear-Left Industrial Power & Coolant Annex (pipes, heat sinks, exhaust stacks)
  const annexGeo = extrudedPolygon(
    [
      [-0.86, -0.96],
      [0.86, -0.96],
      [0.98, -0.82],
      [0.98, 0.82],
      [0.86, 0.96],
      [-0.86, 0.96],
      [-0.98, 0.82],
      [-0.98, -0.82],
    ],
    1.04,
    0.05,
  );
  add(new THREE.Mesh(annexGeo, mats.steelMid), -1.85, 0.04, -0.32);
  box(1.56, 0.16, 1.62, mats.concrete, -1.85, 1.12, -0.32);
  // Industrial HVAC vents & ribbed cooling fins
  for (let i = 0; i < 3; i++) {
    box(0.36, 0.22, 0.44, mats.gunmetal, -1.85 + (i - 1) * 0.48, 1.3, -0.36);
    box(0.28, 0.06, 0.34, mats.steelLight, -1.85 + (i - 1) * 0.48, 1.43, -0.36);
  }
  // Coolant pipes linking annex into main bunker
  for (const pz of [-0.6, -0.2, 0.2]) {
    add(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.85, 10),
        mats.steelLight,
      ),
      -1.1,
      0.86,
      pz,
      0,
      0,
      Math.PI / 2,
    );
  }
  // Armored ammo/supply crates tucked beside annex
  box(0.55, 0.34, 0.42, mats.tanArmor, -1.55, 0.21, 0.86);
  box(0.42, 0.26, 0.36, mats.steelMid, -2.08, 0.17, 0.88);

  // 6. Armored Cylindrical Command & Radar Spire (reference centerpiece tower)
  const tx = 0.28;
  const tz = -0.32;
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.78, 0.45, 20),
      mats.steelMid,
    ),
    tx,
    2.12,
    tz,
  );
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.64, 0.96, 20),
      mats.concrete,
    ),
    tx,
    2.78,
    tz,
  );
  // Catwalk collar & observation viewport ring
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.74, 0.74, 0.12, 20),
      mats.gunmetal,
    ),
    tx,
    3.08,
    tz,
  );
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.61, 0.61, 0.11, 20),
      mats.cyanGlow,
    ),
    tx,
    2.9,
    tz,
  );
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.52, 0.6, 0.34, 20),
      mats.steelLight,
    ),
    tx,
    3.38,
    tz,
  );
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.56, 0.07, 20),
      mats.blueArmor,
    ),
    tx,
    3.56,
    tz,
  );

  // Angled rooftop satellite radar dish + twin comm antennas
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
    mats.steelLight,
  );
  dish.material = mats.steelLight.clone();
  dish.material.side = THREE.DoubleSide;
  add(dish, tx - 0.15, 3.74, tz + 0.05, 0.78, 0.4, 0);
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.045, 1.05, 8),
      mats.gunmetal,
    ),
    tx + 0.34,
    3.92,
    tz - 0.18,
  );
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.03, 0.72, 8),
      mats.gunmetal,
    ),
    tx + 0.18,
    3.82,
    tz - 0.32,
  );

  // Side armored reinforcement buttresses along right wall
  for (let z = -0.68; z <= 0.72; z += 0.46) {
    box(0.24, 1.24, 0.18, mats.steelMid, 1.96, 0.64, z);
    box(0.16, 0.24, 0.22, mats.blueArmor, 1.98, 1.28, z);
  }

  return group;
}

/**
 * Redesigned Main Battle Tank: sculpted beveled composite hull, angled glacis,
 * bolted ERA side skirts, exposed road wheels & dual caterpillar tracks,
 * angular low-profile wedge turret with reactive armor cheeks, 120mm rifled
 * cannon with bore evacuator & muzzle brake, commander cupola & pintle MG.
 */
export function buildPbrTank(mats) {
  const group = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(
      new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );

  // 1. Dual caterpillar tracks + exposed road wheels + armored ERA side skirts
  for (const sx of [-0.66, 0.66]) {
    // Track belt loop (beveled capsule profile)
    box(0.36, 0.34, 2.18, mats.rubberDark, sx, 0.21, 0);
    // Front & rear angled track ramps
    box(0.36, 0.26, 0.36, mats.rubberDark, sx, 0.28, 1.12, 0.58, 0, 0);
    box(0.36, 0.26, 0.36, mats.rubberDark, sx, 0.28, -1.12, -0.58, 0, 0);
    // 6 detailed steel road wheels per side
    for (let wz = -0.88; wz <= 0.88; wz += 0.35) {
      add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.145, 0.145, 0.39, 14),
          mats.steelMid,
        ),
        sx,
        0.16,
        wz,
        0,
        0,
        Math.PI / 2,
      );
      add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.065, 0.065, 0.41, 10),
          mats.gunmetal,
        ),
        sx,
        0.16,
        wz,
        0,
        0,
        Math.PI / 2,
      );
    }
    // Armored side fenders + bolted ERA side-skirt panels
    box(0.42, 0.12, 2.48, mats.steelLight, sx, 0.44, 0.02);
    for (let pz = -0.82; pz <= 0.82; pz += 0.41) {
      box(0.08, 0.22, 0.36, mats.steelMid, sx + Math.sign(sx) * 0.2, 0.35, pz);
    }
    // Front mudguard lip
    box(0.42, 0.14, 0.28, mats.steelMid, sx, 0.4, 1.32, 0.48, 0, 0);
  }

  // 2. Beveled composite main hull with sloped front glacis
  const hullGeo = extrudedPolygon(
    [
      [-0.56, -1.16],
      [0.56, -1.16],
      [0.62, -0.92],
      [0.62, 0.84],
      [0.5, 1.24],
      [-0.5, 1.24],
      [-0.62, 0.84],
      [-0.62, -0.92],
    ],
    0.42,
    0.05,
  );
  add(new THREE.Mesh(hullGeo, mats.steelLight), 0, 0.28, 0);

  // Sloped blue armored glacis plate + white tactical stripe
  box(0.96, 0.16, 0.72, mats.blueArmor, 0, 0.62, 0.88, 0.34, 0, 0);
  box(0.92, 0.03, 0.09, mats.whiteTrim, 0, 0.69, 0.94, 0.34, 0, 0);

  // Headlights & front tow shackles
  for (const hx of [-0.42, 0.42]) {
    box(0.11, 0.09, 0.1, mats.bayGlow, hx, 0.56, 1.24);
    box(0.08, 0.08, 0.12, mats.gunmetal, hx * 0.72, 0.36, 1.28);
  }

  // Rear engine deck vents, fuel drums & exhaust grilles
  box(0.96, 0.1, 0.66, mats.gunmetal, 0, 0.71, -0.78);
  for (let lz = -1.0; lz <= -0.56; lz += 0.11) {
    box(0.84, 0.04, 0.05, mats.steelMid, 0, 0.76, lz);
  }
  for (const ex of [-0.42, 0.42]) {
    box(0.24, 0.18, 0.22, mats.gunmetal, ex, 0.62, -1.18);
  }

  // 3. Sculpted Angular Low-Profile MBT Turret (beveled wedge silhouette!)
  const turret = new THREE.Group();
  turret.position.set(0, 0.73, 0.08);
  turret.rotation.y = 0.06;
  const addT = (mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    turret.add(mesh);
    return mesh;
  };
  const boxT = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    addT(
      new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );

  // Angular wedge turret body (wide rear bustle, tapered armored cheeks)
  const turretGeo = extrudedPolygon(
    [
      [-0.48, -0.76],
      [0.48, -0.76],
      [0.58, -0.18],
      [0.44, 0.52],
      [0.24, 0.72],
      [-0.24, 0.72],
      [-0.44, 0.52],
      [-0.58, -0.18],
    ],
    0.38,
    0.05,
  );
  addT(new THREE.Mesh(turretGeo, mats.blueArmor), 0, 0.02, 0);

  // Rear turret bustle storage rack & side ERA reactive armor blocks
  boxT(0.86, 0.22, 0.26, mats.steelMid, 0, 0.2, -0.84);
  for (const side of [-1, 1]) {
    boxT(
      0.1,
      0.22,
      0.54,
      mats.steelLight,
      side * 0.56,
      0.2,
      0.14,
      0,
      side * -0.24,
      0,
    );
    // Triple smoke grenade dischargers
    for (let k = 0; k < 3; k++) {
      addT(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.032, 0.16, 8),
          mats.gunmetal,
        ),
        side * 0.52,
        0.26,
        0.38 - k * 0.09,
        0.45,
        side * 0.4,
        0,
      );
    }
  }

  // Commander cupola, loader hatch, optic sight & pintle MG
  addT(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.22, 0.13, 14),
      mats.steelMid,
    ),
    -0.2,
    0.45,
    -0.18,
  );
  addT(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.16, 0.07, 12),
      mats.steelLight,
    ),
    0.22,
    0.43,
    -0.22,
  );
  boxT(0.18, 0.14, 0.22, mats.gunmetal, 0.24, 0.46, 0.16);
  // Pintle machine gun
  addT(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.024, 0.56, 8),
      mats.gunmetal,
    ),
    -0.22,
    0.58,
    0.06,
    Math.PI / 2,
    0,
    0,
  );
  // Radio whip antenna
  addT(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.018, 0.92, 6),
      mats.gunmetal,
    ),
    -0.4,
    0.82,
    -0.66,
  );

  // Armored gun mantlet + 120mm rifled barrel + bore evacuator + muzzle brake
  boxT(0.38, 0.24, 0.28, mats.gunmetal, 0, 0.22, 0.72);
  addT(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.072, 1.85, 14),
      mats.steelMid,
    ),
    0,
    0.22,
    1.62,
    Math.PI / 2,
    0,
    0,
  );
  addT(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.088, 0.34, 14),
      mats.steelLight,
    ),
    0,
    0.22,
    1.48,
    Math.PI / 2,
    0,
    0,
  );
  addT(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.076, 0.064, 0.2, 14),
      mats.gunmetal,
    ),
    0,
    0.22,
    2.52,
    Math.PI / 2,
    0,
    0,
  );

  group.add(turret);
  return group;
}

/**
 * Redesigned Tactical Powered-Armor Sentinel built from the EXACT same unified
 * military PBR materials as the Tank and HQ (~1.52 units tall, crisp heroic
 * silhouette, angled helmet + glowing gold visor, layered blue chest/shoulder
 * armor, tactical backpack, and detailed long-barrelled pulse rifle).
 */
export function buildPbrSentinel(mats, options = {}) {
  const { showRing = true, stridePhase = null } = options;
  const group = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const cap = (r, l, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(
      new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 12), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );
  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(
      new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );

  // Subtle glowing tactical selection ring on ground (only in studio preview; Phaser draws live rings)
  if (showRing) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.48, 28),
      new THREE.MeshBasicMaterial({
        color: 0x4cc4ff,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    group.add(ring);
  }

  const stride =
    stridePhase === null ? 0 : Math.sin(stridePhase * Math.PI * 2) * 0.22;
  const bob =
    stridePhase === null
      ? 0
      : Math.abs(Math.cos(stridePhase * Math.PI * 2)) * 0.05;

  // Organic tapered boots, shins & thighs in heroic military RTS combat stance
  cap(
    0.1,
    0.15,
    mats.rubberDark,
    -0.17,
    0.09,
    0.08 + stride,
    Math.PI / 2,
    0,
    0,
  );
  cap(
    0.1,
    0.15,
    mats.rubberDark,
    0.17,
    0.09,
    -0.08 - stride,
    Math.PI / 2,
    0,
    0,
  );
  cap(
    0.09,
    0.25,
    mats.blueArmorDark,
    -0.17,
    0.29 + bob * 0.5,
    0.05 + stride * 0.7,
    -0.12 - stride * 1.1,
    0,
    0,
  );
  cap(
    0.09,
    0.25,
    mats.blueArmorDark,
    0.17,
    0.29 + bob * 0.5,
    -0.07 - stride * 0.7,
    0.14 + stride * 1.1,
    0,
    0,
  );
  cap(
    0.1,
    0.24,
    mats.gunmetal,
    -0.16,
    0.57 + bob,
    0.02 + stride * 0.35,
    0.06 - stride * 0.8,
    0,
    0,
  );
  cap(
    0.1,
    0.24,
    mats.gunmetal,
    0.16,
    0.57 + bob,
    -0.04 - stride * 0.35,
    -0.08 + stride * 0.8,
    0,
    0,
  );

  // Armored pelvis & broader tapered torso cuirass (readable at 100% RTS zoom)
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.2, 0.18, 12),
      mats.steelMid,
    ),
    0,
    0.72,
    0,
  );
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.23, 0.42, 12),
      mats.blueArmor,
    ),
    0,
    0.97,
    0,
  );
  box(0.38, 0.25, 0.12, mats.steelLight, 0, 1.01, 0.17);
  box(0.34, 0.32, 0.18, mats.steelMid, 0, 0.99, -0.22);

  // Broad rounded armored shoulder pauldrons & capsule arms aiming pulse rifle
  for (const sx of [-0.32, 0.32]) {
    add(
      new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), mats.blueArmor),
      sx,
      1.12,
      0.01,
    );
  }
  cap(0.08, 0.19, mats.gunmetal, 0.28, 0.93, 0.11, -0.85, 0, 0);
  cap(0.075, 0.19, mats.blueArmorDark, 0.22, 0.89, 0.29, -1.35, 0.35, 0);
  cap(0.08, 0.19, mats.gunmetal, -0.27, 0.93, 0.15, -1.0, -0.35, 0);
  cap(0.075, 0.19, mats.blueArmorDark, -0.09, 0.89, 0.33, -1.35, -0.55, 0);

  // Sculpted sci-fi combat helmet + bold glowing amber-gold visor
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.205, 14, 12), mats.blueArmor),
    0,
    1.33,
    0.02,
  );
  add(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.168, 12, 10, -0.95, 1.9, 0.85, 1.05),
      mats.visorGold,
    ),
    0,
    1.32,
    0.09,
  );
  box(0.21, 0.065, 0.24, mats.steelLight, 0, 1.49, 0.03);

  // Bold Tactical Pulse Rifle (thickened barrel & receiver for RTS silhouette clarity)
  const rifle = new THREE.Group();
  rifle.position.set(0.12, 0.91, 0.36);
  rifle.rotation.y = -0.1;
  const addR = (m, x, y, z, rx = 0) => {
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    rifle.add(m);
  };
  addR(
    new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.135, 0.54), mats.gunmetal),
    0,
    0,
    0.06,
  );
  addR(
    new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.24), mats.steelMid),
    0,
    -0.015,
    -0.23,
  );
  addR(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.036, 0.56, 10),
      mats.steelLight,
    ),
    0,
    0.02,
    0.45,
    Math.PI / 2,
  );
  addR(
    new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.18, 0.1), mats.rubberDark),
    0,
    -0.11,
    0.15,
    0.18,
  );
  group.add(rifle);

  return group;
}

/**
 * Industrial Armored Resource Harvester matching the reference's heavy tracked
 * mining vehicle beside the HQ: dual heavy treads, sloped armored cab with
 * faction trim, central ribbed mineral hopper loaded with faceted emerald
 * crystal shards, and twin hydraulic front collector jaws (+Z front).
 */
export function buildPbrHarvester(mats) {
  const group = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(
      new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );

  // 1. Heavy dual mining treads + armored mudguards
  for (const sx of [-0.66, 0.66]) {
    box(0.38, 0.36, 1.92, mats.rubberDark, sx, 0.2, -0.02);
    box(0.38, 0.24, 0.32, mats.rubberDark, sx, 0.26, 0.96, 0.5, 0, 0);
    box(0.38, 0.24, 0.32, mats.rubberDark, sx, 0.26, -1.0, -0.5, 0, 0);
    for (let wz = -0.74; wz <= 0.74; wz += 0.37) {
      add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.15, 0.15, 0.41, 12),
          mats.steelMid,
        ),
        sx,
        0.17,
        wz,
        0,
        0,
        Math.PI / 2,
      );
    }
    box(0.44, 0.14, 2.18, mats.steelLight, sx, 0.44, -0.02);
    box(0.1, 0.22, 1.66, mats.tanArmor, sx + Math.sign(sx) * 0.2, 0.36, -0.04);
  }

  // 2. Heavy armored chassis deck
  const chassisGeo = extrudedPolygon(
    [
      [-0.64, -1.05],
      [0.64, -1.05],
      [0.72, -0.82],
      [0.72, 0.85],
      [0.58, 1.06],
      [-0.58, 1.06],
      [-0.72, 0.85],
      [-0.72, -0.82],
    ],
    0.34,
    0.04,
  );
  add(new THREE.Mesh(chassisGeo, mats.steelMid), 0, 0.28, -0.02);

  // 3. Central Armored Ore Hopper + Emerald Crystal Load
  box(1.18, 0.42, 1.08, mats.steelLight, 0, 0.76, -0.22);
  box(0.96, 0.34, 0.86, mats.gunmetal, 0, 0.84, -0.22);
  // Side hopper ribs
  for (const rx of [-0.62, 0.62]) {
    for (const rz of [-0.56, -0.22, 0.12]) {
      box(0.1, 0.46, 0.12, mats.steelMid, rx, 0.76, rz);
    }
  }
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x72e838,
    emissive: 0x2b8c14,
    emissiveIntensity: 0.75,
    roughness: 0.22,
    metalness: 0.18,
  });
  const shards = [
    [-0.22, 1.02, -0.34, 0.22, 0.34, 0.2, 0.2, 0.4, -0.15],
    [0.16, 1.05, -0.26, 0.24, 0.38, 0.22, -0.15, 0.9, 0.2],
    [-0.04, 1.04, -0.04, 0.2, 0.32, 0.18, 0.12, 1.6, 0.1],
    [0.26, 0.98, -0.02, 0.18, 0.26, 0.16, -0.22, 0.3, -0.2],
    [-0.28, 0.98, -0.08, 0.16, 0.24, 0.16, 0.18, 1.1, 0.15],
  ];
  for (const [x, y, z, sx, sy, sz, rx, ry, rz] of shards) {
    const g = new THREE.OctahedronGeometry(0.5, 0);
    g.scale(sx, sy, sz);
    add(new THREE.Mesh(g, crystalMat), x, y, z, rx, ry, rz);
  }

  // 4. Forward Armored Cab + Faction Roof + Amber Visor
  const cabGeo = extrudedPolygon(
    [
      [-0.54, -0.36],
      [0.54, -0.36],
      [0.62, 0.12],
      [0.48, 0.44],
      [-0.48, 0.44],
      [-0.62, 0.12],
    ],
    0.46,
    0.04,
  );
  add(new THREE.Mesh(cabGeo, mats.blueArmor), 0, 0.62, 0.64);
  box(0.86, 0.14, 0.52, mats.blueArmorDark, 0, 1.1, 0.56);
  box(0.68, 0.14, 0.08, mats.visorGold, 0, 0.9, 1.08, -0.25, 0, 0);
  // Roof work-light bar & comms whip
  box(0.46, 0.08, 0.1, mats.steelLight, 0, 1.2, 0.72);
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.03, 0.52, 8),
      mats.gunmetal,
    ),
    0.34,
    1.32,
    0.42,
  );

  // 5. Front Hydraulic Mining Scoop / Collector Jaws (+Z)
  box(1.18, 0.26, 0.22, mats.tanArmor, 0, 0.34, 1.24, 0.35, 0, 0);
  for (const jx of [-0.46, 0.46]) {
    box(0.18, 0.32, 0.46, mats.steelMid, jx, 0.32, 1.28);
    box(0.12, 0.12, 0.28, mats.gunmetal, jx, 0.18, 1.48, 0.22, 0, 0);
  }
  add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.88, 12),
      mats.gunmetal,
    ),
    0,
    0.26,
    1.36,
    0,
    0,
    Math.PI / 2,
  );

  // 6. Rear Exhaust Stacks & Radiator Grille
  box(1.06, 0.38, 0.16, mats.gunmetal, 0, 0.62, -1.04);
  for (const ex of [-0.48, 0.48]) {
    add(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.065, 0.66, 10),
        mats.steelMid,
      ),
      ex,
      0.92,
      -0.96,
    );
  }

  return group;
}

/**
 * Creates a shared fractured grey-granite PBR material using the 2K Poly Haven
 * dark_rock_02 albedo + normal + roughness maps, with vertex-color support for
 * subtle top-shelf moss and crevice darkening.
 */
export function createGraniteRockMaterial(loader) {
  const load = (file, isColor) => {
    const t = loader.load(`/assets/dark_rock_02/${file}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    t.anisotropy = 8;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: load("albedo.jpg", true),
    normalMap: load("normal.jpg", false),
    normalScale: new THREE.Vector2(1.85, 1.85),
    roughnessMap: load("roughness.jpg", false),
    roughness: 0.92,
    metalness: 0.04,
    vertexColors: true,
    flatShading: false,
  });
}

/**
 * Sculpts a solid, angular, fractured grey-granite geological formation
 * (stepped horizontal rock strata, sharp cleaved faces, natural fissures,
 * subtle olive-moss on upward-facing ledges) matching the reference's sunlit
 * grey-granite cliffs and outcrops.
 * Supports `tier`: "hero" (broad terraced ridge), "medium" (asymmetric crag),
 * or "boulder" (compact angular edge stone).
 */
export function buildGraniteFormation(
  seed,
  rockMat,
  width = 1.8,
  height = 0.95,
  depth = 1.4,
  tier = "medium",
) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  // Sharp cleavage planes slice flat angular granite facets (eliminates rounded potato lumps!)
  const planes = Array.from({ length: 9 }, () => {
    const theta = rng() * Math.PI * 2;
    const phi = 0.22 + rng() * 1.18;
    return {
      nx: Math.sin(phi) * Math.cos(theta),
      ny: Math.cos(phi),
      nz: Math.sin(phi) * Math.sin(theta),
      dist: 0.48 + rng() * 0.32,
    };
  });

  const buildSlab = (sx, sy, sz, ox, oy, oz, rotY, subSeed) => {
    const srng = makeRng(subSeed);
    const geo = new THREE.SphereGeometry(1, 28, 20);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);

      // Slice crisply against angular cleavage planes for flat fractured granite faces
      for (const p of planes) {
        const d = x * p.nx + y * p.ny + z * p.nz;
        if (d > p.dist) {
          const excess = (d - p.dist) * 0.9;
          x -= p.nx * excess;
          y -= p.ny * excess;
          z -= p.nz * excess;
        }
      }

      // Stepped horizontal geological strata + crisp fracture ridges
      const strata = Math.sin(y * 10.5 + x * 2.3 + subSeed) * 0.06;
      const ridge = Math.abs(Math.sin(x * 5.6 + z * 4.9 + subSeed)) * 0.095;
      x *= sx * (0.93 + ridge + strata);
      y *= sy * (0.92 + Math.abs(strata));
      z *= sz * (0.93 + ridge - strata * 0.5);

      // Flatten bottom so slab seats solidly into the earth
      if (y < -sy * 0.34) y = -sy * 0.34 + (y + sy * 0.34) * 0.2;

      pos.setXYZ(i, x, y, z);

      // Sunlit cool-warm grey granite matching reference cliffs, subtle moss on upper shelves
      const upness = Math.max(0, y / Math.max(0.2, sy));
      const moss =
        upness > 0.48 ? (upness - 0.48) * 0.52 * (0.55 + srng() * 0.45) : 0;
      const baseLit = 1.34 + upness * 0.34 + (ridge - 0.04) * 1.15;
      colors[i * 3] = baseLit * (1.0 - moss * 0.28);
      colors[i * 3 + 1] = baseLit * (1.01 + moss * 0.1);
      colors[i * 3 + 2] = baseLit * (0.97 - moss * 0.38);
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, rockMat);
    mesh.position.set(ox, oy, oz);
    mesh.rotation.set((srng() - 0.5) * 0.12, rotY, (srng() - 0.5) * 0.12);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  if (tier === "boulder") {
    buildSlab(
      width * 0.55,
      height * 0.58,
      depth * 0.52,
      0,
      height * 0.06,
      0,
      rng() * Math.PI,
      seed + 11,
    );
    buildSlab(
      width * 0.28,
      height * 0.3,
      depth * 0.28,
      width * 0.32 * (rng() > 0.5 ? 1 : -1),
      -height * 0.05,
      depth * 0.18,
      rng() * Math.PI,
      seed + 41,
    );
  } else if (tier === "hero") {
    // Broad multi-tiered terraced granite shelf + flanking stepped crags
    buildSlab(
      width * 0.56,
      height * 0.56,
      depth * 0.52,
      0,
      height * 0.14,
      0,
      rng() * Math.PI,
      seed + 11,
    );
    buildSlab(
      width * 0.42,
      height * 0.42,
      depth * 0.4,
      width * 0.38 * (rng() > 0.5 ? 1 : -1),
      height * 0.02,
      depth * 0.22,
      rng() * Math.PI,
      seed + 37,
    );
    buildSlab(
      width * 0.34,
      height * 0.36,
      depth * 0.34,
      -width * 0.36,
      -height * 0.02,
      -depth * 0.22,
      rng() * Math.PI,
      seed + 71,
    );
    buildSlab(
      width * 0.24,
      height * 0.24,
      depth * 0.26,
      width * 0.18,
      -height * 0.08,
      -depth * 0.34,
      rng() * Math.PI,
      seed + 109,
    );
  } else {
    // Asymmetric 2-slab fractured granite crag
    buildSlab(
      width * 0.52,
      height * 0.55,
      depth * 0.5,
      0,
      height * 0.1,
      0,
      rng() * Math.PI,
      seed + 11,
    );
    buildSlab(
      width * 0.33,
      height * 0.36,
      depth * 0.35,
      width * 0.34 * (rng() > 0.5 ? 1 : -1),
      0,
      depth * 0.2,
      rng() * Math.PI,
      seed + 37,
    );
  }

  return group;
}

/**
 * 3D PBR Faceted Emerald-Lime Mineral Crystal Cluster embedded in a dark
 * fractured granite host rock bed. Supports active (luminous faceted spires)
 * and depleted (cracked dark mineral stubs) states at unified 42° PBR quality.
 */
export function buildPbrCrystalCluster(
  seed,
  rockMat,
  { depleted = false } = {},
) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  // Grounded fractured granite mineral host rock bed
  const bed = buildGraniteFormation(
    seed + 500,
    rockMat,
    1.45,
    0.42,
    1.28,
    "boulder",
  );
  bed.position.y = 0.06;
  group.add(bed);

  const crystalMat = depleted
    ? new THREE.MeshStandardMaterial({
        color: 0x424d3d,
        emissive: 0x0b1408,
        emissiveIntensity: 0.1,
        roughness: 0.82,
        metalness: 0.16,
        flatShading: true,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x7ef538,
        emissive: 0x30a814,
        emissiveIntensity: 0.82,
        roughness: 0.14,
        metalness: 0.26,
        flatShading: true,
      });

  const rimMat = depleted
    ? crystalMat
    : new THREE.MeshStandardMaterial({
        color: 0xb6ff6e,
        emissive: 0x4ec824,
        emissiveIntensity: 0.92,
        roughness: 0.1,
        metalness: 0.22,
        flatShading: true,
      });

  const spireCount = depleted ? 5 : 8;
  for (let i = 0; i < spireCount; i++) {
    const isCenter = i === 0;
    const isHero = i <= 2;
    const angle = (i / spireCount) * Math.PI * 2 + rng() * 0.42;
    const dist = isCenter
      ? 0.04
      : isHero
        ? 0.22 + rng() * 0.16
        : 0.32 + rng() * 0.24;
    const baseR = isCenter
      ? 0.27
      : isHero
        ? 0.2 + rng() * 0.05
        : 0.13 + rng() * 0.06;
    const spireH = depleted
      ? isCenter
        ? 0.4
        : 0.2 + rng() * 0.18
      : isCenter
        ? 1.48
        : isHero
          ? 1.05 + rng() * 0.34
          : 0.64 + rng() * 0.36;

    const spire = new THREE.Group();
    const mat = i % 3 === 0 ? rimMat : crystalMat;
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR * 0.76, baseR, spireH * 0.7, 6),
      mat,
    );
    shaft.position.y = spireH * 0.35;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    spire.add(shaft);

    if (!depleted) {
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(baseR * 0.76, spireH * 0.36, 6),
        mat,
      );
      tip.position.y = spireH * 0.7 + spireH * 0.18;
      tip.castShadow = true;
      tip.receiveShadow = true;
      spire.add(tip);
    }

    spire.position.set(Math.cos(angle) * dist, 0.14, Math.sin(angle) * dist);
    spire.rotation.set(
      (rng() - 0.5) * (isCenter ? 0.14 : 0.48),
      rng() * Math.PI * 2,
      (rng() - 0.5) * (isCenter ? 0.14 : 0.48),
    );
    group.add(spire);
  }

  // Subtle emerald mineral glow disc seated on the host rock for active deposits
  if (!depleted) {
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(0.74, 20),
      new THREE.MeshBasicMaterial({
        color: 0x62e82c,
        transparent: true,
        opacity: 0.18,
      }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.04;
    group.add(glow);
  }

  return group;
}

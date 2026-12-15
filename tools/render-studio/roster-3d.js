import * as THREE from "three";
import { buildTroopTransport } from "../sprite-baker/procedural.js";

/** Helper for beveled extruded military armor shapes (shared style with HQ & Tank). */
function extrudedPolygon(pts, depth, bevel = 0.04) {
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

function makeHelpers(group) {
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
  const cyl = (rt, rb, h, seg, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(
      new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );
  const cap = (r, l, mat, x, y, z, rx = 0, ry = 0, rz = 0) =>
    add(
      new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 10), mat),
      x,
      y,
      z,
      rx,
      ry,
      rz,
    );
  return { add, box, cyl, cap };
}

/** Shared heroic powered-armor infantry base body (matches Sentinel proportions). */
function buildInfantryBase(group, mats, { whiteHelmet = false } = {}) {
  const { add, box, cyl, cap } = makeHelpers(group);
  // Boots, shins, thighs
  cap(0.1, 0.15, mats.rubberDark, -0.17, 0.09, 0.08, Math.PI / 2);
  cap(0.1, 0.15, mats.rubberDark, 0.17, 0.09, -0.08, Math.PI / 2);
  cap(0.09, 0.25, mats.blueArmorDark, -0.17, 0.29, 0.05, -0.12);
  cap(0.09, 0.25, mats.blueArmorDark, 0.17, 0.29, -0.07, 0.14);
  cap(0.1, 0.24, mats.gunmetal, -0.16, 0.57, 0.02, 0.06);
  cap(0.1, 0.24, mats.gunmetal, 0.16, 0.57, -0.04, -0.08);
  // Pelvis & torso
  cyl(0.24, 0.2, 0.18, 12, mats.steelMid, 0, 0.72, 0);
  cyl(0.3, 0.23, 0.42, 12, mats.blueArmor, 0, 0.97, 0);
  box(0.38, 0.25, 0.12, mats.steelLight, 0, 1.01, 0.17);
  // Pauldrons
  for (const sx of [-0.32, 0.32]) {
    add(
      new THREE.Mesh(new THREE.SphereGeometry(0.165, 12, 10), mats.blueArmor),
      sx,
      1.12,
      0.01,
    );
  }
  // Helmet + amber visor
  add(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.205, 14, 12),
      whiteHelmet ? mats.whiteTrim : mats.blueArmor,
    ),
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
  return { add, box, cyl, cap };
}

/* ============================================================================
 * 1. INFANTRY (4)
 * ==========================================================================*/

export function buildPbrMedic(mats) {
  const group = new THREE.Group();
  const { box, cap } = buildInfantryBase(group, mats, { whiteHelmet: true });
  const redCrossMat = new THREE.MeshStandardMaterial({
    color: 0xd9362b,
    emissive: 0x5c0f0a,
    emissiveIntensity: 0.3,
    roughness: 0.38,
  });
  // White armored trauma backpack + glowing cyan bio-canister + red medical cross
  box(0.38, 0.4, 0.22, mats.whiteTrim, 0, 1.0, -0.25);
  box(0.18, 0.26, 0.08, mats.cyanGlow, 0, 1.04, -0.37);
  box(0.16, 0.05, 0.04, redCrossMat, 0, 1.48, 0.08);
  box(0.05, 0.16, 0.04, redCrossMat, 0, 1.48, 0.08);
  // Shoulder cross trim
  box(0.12, 0.04, 0.04, redCrossMat, 0.34, 1.15, 0.12);
  box(0.04, 0.12, 0.04, redCrossMat, 0.34, 1.15, 0.12);
  // Arms holding compact med-emitter carbine
  cap(0.08, 0.19, mats.whiteTrim, 0.28, 0.93, 0.11, -0.85);
  cap(0.075, 0.19, mats.blueArmorDark, 0.2, 0.89, 0.29, -1.35, 0.35);
  cap(0.08, 0.19, mats.whiteTrim, -0.27, 0.93, 0.15, -1.0, -0.35);
  cap(0.075, 0.19, mats.blueArmorDark, -0.09, 0.89, 0.33, -1.35, -0.55);
  box(0.1, 0.14, 0.44, mats.whiteTrim, 0.1, 0.91, 0.4);
  box(0.06, 0.07, 0.24, mats.cyanGlow, 0.1, 0.93, 0.64);
  return group;
}

export function buildPbrRpgSoldier(mats) {
  const group = new THREE.Group();
  const { box, cyl, cap } = buildInfantryBase(group, mats);
  // Heavy ammo pack on back
  box(0.38, 0.38, 0.22, mats.tanArmor, 0, 0.98, -0.24);
  // Arms raised bracing shoulder-mounted rocket launcher
  cap(0.08, 0.2, mats.gunmetal, 0.32, 1.04, 0.14, -1.25);
  cap(0.075, 0.18, mats.blueArmorDark, 0.26, 1.08, 0.32, -1.45, 0.2);
  cap(0.08, 0.2, mats.gunmetal, -0.26, 0.98, 0.16, -1.1, -0.45);
  cap(0.075, 0.18, mats.blueArmorDark, -0.04, 1.04, 0.34, -1.4, -0.6);
  // Heavy shoulder-mounted anti-armor rocket tube (+Z front)
  cyl(0.115, 0.115, 1.18, 12, mats.tanArmor, 0.28, 1.24, 0.12, Math.PI / 2);
  cyl(0.14, 0.11, 0.18, 12, mats.gunmetal, 0.28, 1.24, -0.52, Math.PI / 2);
  cyl(0.13, 0.13, 0.14, 12, mats.steelMid, 0.28, 1.24, 0.68, Math.PI / 2);
  // Warhead tip poking out front
  cyl(0.03, 0.1, 0.2, 10, mats.blueArmor, 0.28, 1.24, 0.82, Math.PI / 2);
  box(0.07, 0.14, 0.18, mats.gunmetal, 0.16, 1.32, 0.32);
  return group;
}

export function buildPbrGrenadier(mats) {
  const group = new THREE.Group();
  const { box, cyl, cap } = buildInfantryBase(group, mats);
  // Heavy demolition blast collar & chest grenade bandolier
  cyl(0.32, 0.34, 0.14, 12, mats.steelMid, 0, 1.18, 0);
  for (const gx of [-0.14, 0, 0.14]) {
    cyl(0.055, 0.055, 0.12, 8, mats.tanArmor, gx, 0.98, 0.25);
  }
  box(0.36, 0.36, 0.22, mats.steelMid, 0, 0.98, -0.24);
  // Arms bracing chunky rotary drum grenade launcher
  cap(0.085, 0.19, mats.gunmetal, 0.29, 0.92, 0.11, -0.85);
  cap(0.08, 0.19, mats.blueArmorDark, 0.22, 0.88, 0.29, -1.35, 0.35);
  cap(0.085, 0.19, mats.gunmetal, -0.28, 0.92, 0.15, -1.0, -0.35);
  cap(0.08, 0.19, mats.blueArmorDark, -0.08, 0.88, 0.33, -1.35, -0.55);
  // Rotary drum grenade launcher
  box(0.11, 0.15, 0.46, mats.gunmetal, 0.12, 0.9, 0.42);
  cyl(0.145, 0.145, 0.2, 12, mats.tanArmor, 0.12, 0.88, 0.46, Math.PI / 2);
  cyl(0.065, 0.065, 0.36, 10, mats.steelLight, 0.12, 0.94, 0.72, Math.PI / 2);
  return group;
}

export function buildPbrShieldedSentinel(mats) {
  const group = new THREE.Group();
  const { add, box, cyl, cap } = buildInfantryBase(group, mats);
  box(0.34, 0.34, 0.18, mats.steelMid, 0, 0.98, -0.22);
  // Left arm braced behind heavy ballistic shield; right arm firing carbine
  cap(0.085, 0.19, mats.gunmetal, 0.29, 0.94, 0.12, -0.95);
  cap(0.08, 0.19, mats.blueArmorDark, 0.28, 0.9, 0.32, -1.45, 0.1);
  cap(0.085, 0.19, mats.gunmetal, -0.29, 0.94, 0.16, -1.1, -0.15);
  cap(0.08, 0.19, mats.blueArmorDark, -0.24, 0.92, 0.36, -1.4, -0.2);

  // Tall beveled armored ballistic riot shield in front-left (+Z)
  const shieldGeo = extrudedPolygon(
    [
      [-0.36, -0.58],
      [0.36, -0.58],
      [0.42, -0.36],
      [0.42, 0.42],
      [0.28, 0.62],
      [-0.28, 0.62],
      [-0.42, 0.42],
      [-0.42, -0.36],
    ],
    0.1,
    0.025,
  );
  const shield = new THREE.Mesh(shieldGeo, mats.blueArmor);
  shield.rotation.x = Math.PI / 2;
  add(shield, -0.16, 0.82, 0.5, Math.PI / 2, 0, 0);
  // Steel shield edge trim & glowing cyan armored viewport slit
  box(0.76, 0.08, 0.13, mats.steelLight, -0.16, 1.32, 0.52);
  box(0.76, 0.08, 0.13, mats.steelMid, -0.16, 0.34, 0.52);
  box(0.46, 0.12, 0.14, mats.cyanGlow, -0.16, 1.12, 0.53);
  // Pulse carbine braced around right edge of shield
  box(0.09, 0.13, 0.46, mats.gunmetal, 0.34, 0.92, 0.48);
  cyl(0.032, 0.035, 0.4, 10, mats.steelLight, 0.34, 0.94, 0.8, Math.PI / 2);
  return group;
}

/* ============================================================================
 * 2. GROUND VEHICLES & ECONOMY (3)
 * ==========================================================================*/

export function buildPbrHeavyHarvester(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Massive dual-wide 6-wheel heavy mining treads
  for (const sx of [-0.88, 0.88]) {
    box(0.46, 0.42, 2.48, mats.rubberDark, sx, 0.23, -0.02);
    box(0.46, 0.28, 0.36, mats.rubberDark, sx, 0.3, 1.24, 0.5);
    box(0.46, 0.28, 0.36, mats.rubberDark, sx, 0.3, -1.28, -0.5);
    for (let wz = -0.96; wz <= 0.96; wz += 0.38) {
      cyl(0.17, 0.17, 0.49, 12, mats.steelMid, sx, 0.19, wz, 0, 0, Math.PI / 2);
    }
    box(0.54, 0.16, 2.74, mats.steelLight, sx, 0.52, -0.02);
    box(0.12, 0.26, 2.1, mats.tanArmor, sx + Math.sign(sx) * 0.25, 0.42, -0.04);
  }
  // Wide armored chassis
  const hullGeo = extrudedPolygon(
    [
      [-0.84, -1.36],
      [0.84, -1.36],
      [0.94, -1.06],
      [0.94, 1.08],
      [0.74, 1.38],
      [-0.74, 1.38],
      [-0.94, 1.08],
      [-0.94, -1.06],
    ],
    0.42,
    0.05,
  );
  add(new THREE.Mesh(hullGeo, mats.steelMid), 0, 0.32, -0.02);
  // Dual-bay reinforced mineral hopper overflowing with emerald crystals
  box(1.56, 0.54, 1.46, mats.steelLight, 0, 0.9, -0.34);
  box(1.32, 0.42, 1.22, mats.gunmetal, 0, 0.98, -0.34);
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x7ef538,
    emissive: 0x2ea814,
    emissiveIntensity: 0.8,
    roughness: 0.16,
    metalness: 0.22,
    flatShading: true,
  });
  for (let i = 0; i < 8; i++) {
    const cx = ((i % 4) - 1.5) * 0.32;
    const cz = -0.62 + Math.floor(i / 4) * 0.52;
    const g = new THREE.OctahedronGeometry(0.28, 0);
    g.scale(0.9, 1.45, 0.85);
    add(
      new THREE.Mesh(g, crystalMat),
      cx,
      1.24,
      cz,
      (i % 3) * 0.2,
      i * 0.7,
      0.15,
    );
  }
  // Armored forward command cab
  const cabGeo = extrudedPolygon(
    [
      [-0.68, -0.44],
      [0.68, -0.44],
      [0.76, 0.16],
      [0.58, 0.52],
      [-0.58, 0.52],
      [-0.76, 0.16],
    ],
    0.56,
    0.05,
  );
  add(new THREE.Mesh(cabGeo, mats.blueArmor), 0, 0.72, 0.84);
  box(1.06, 0.16, 0.62, mats.blueArmorDark, 0, 1.3, 0.76);
  box(0.86, 0.16, 0.1, mats.visorGold, 0, 1.06, 1.38, -0.25);
  // Heavy front mining dozer scoop (+Z)
  box(1.66, 0.34, 0.28, mats.tanArmor, 0, 0.38, 1.58, 0.32);
  cyl(0.18, 0.18, 1.28, 12, mats.gunmetal, 0, 0.28, 1.72, 0, 0, Math.PI / 2);
  // Twin vertical industrial exhaust stacks
  for (const ex of [-0.66, 0.66]) {
    cyl(0.075, 0.085, 0.9, 10, mats.steelMid, ex, 1.12, -1.24);
  }
  return group;
}

export function buildPbrArtillery(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Long tracked SPG chassis
  for (const sx of [-0.72, 0.72]) {
    box(0.36, 0.36, 2.36, mats.rubberDark, sx, 0.21, 0);
    for (let wz = -0.92; wz <= 0.92; wz += 0.37) {
      cyl(0.15, 0.15, 0.39, 12, mats.steelMid, sx, 0.17, wz, 0, 0, Math.PI / 2);
    }
    box(0.44, 0.13, 2.6, mats.steelLight, sx, 0.45, 0);
  }
  const hullGeo = extrudedPolygon(
    [
      [-0.68, -1.26],
      [0.68, -1.26],
      [0.74, -0.98],
      [0.74, 1.02],
      [0.58, 1.28],
      [-0.58, 1.28],
      [-0.74, 1.02],
      [-0.74, -0.98],
    ],
    0.38,
    0.04,
  );
  add(new THREE.Mesh(hullGeo, mats.steelMid), 0, 0.32, 0);
  // Forward engine louver deck & driver hatch
  box(0.94, 0.12, 0.68, mats.gunmetal, 0, 0.74, 0.68);
  // Rear hydraulic recoil spades bracing the ground
  for (const spx of [-0.52, 0.52]) {
    box(0.28, 0.34, 0.16, mats.tanArmor, spx, 0.22, -1.36, 0.45);
  }
  // Rear-mounted armored howitzer turret
  const turGeo = extrudedPolygon(
    [
      [-0.62, -0.68],
      [0.62, -0.68],
      [0.68, -0.3],
      [0.54, 0.52],
      [-0.54, 0.52],
      [-0.68, -0.3],
    ],
    0.58,
    0.05,
  );
  add(new THREE.Mesh(turGeo, mats.blueArmor), 0, 0.7, -0.36);
  box(0.92, 0.12, 0.72, mats.blueArmorDark, 0, 1.3, -0.44);
  // Elevated long-range 155mm rifled howitzer cannon (+Z front, pitched up 16°)
  const gun = new THREE.Group();
  gun.position.set(0, 1.06, 0.14);
  gun.rotation.x = -0.28;
  const gAdd = (m, y, z) => {
    m.position.set(0, y, z);
    m.rotation.x = Math.PI / 2;
    m.castShadow = true;
    gun.add(m);
  };
  gAdd(
    new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, 0.36), mats.steelMid),
    0,
    0.12,
  );
  gAdd(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.14, 0.75, 12),
      mats.steelLight,
    ),
    0,
    0.58,
  );
  gAdd(
    new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.1, 1.35, 12),
      mats.gunmetal,
    ),
    0,
    1.48,
  );
  gAdd(
    new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.18), mats.steelLight),
    0,
    2.18,
  );
  group.add(gun);
  return group;
}

export function buildPbrBulldozer(mats) {
  const group = new THREE.Group();
  const { box, cyl } = makeHelpers(group);
  // Heavy rugged tractor treads
  for (const sx of [-0.66, 0.66]) {
    box(0.4, 0.38, 1.82, mats.rubberDark, sx, 0.21, -0.14);
    for (let wz = -0.82; wz <= 0.54; wz += 0.34) {
      cyl(0.15, 0.15, 0.43, 12, mats.steelMid, sx, 0.18, wz, 0, 0, Math.PI / 2);
    }
    box(0.44, 0.12, 1.92, mats.tanArmor, sx, 0.44, -0.14);
  }
  // Heavy armored engine hood + radiator grille
  box(0.92, 0.54, 1.12, mats.tanArmor, 0, 0.64, 0.18);
  box(0.76, 0.44, 0.12, mats.gunmetal, 0, 0.64, 0.76);
  // Rear armored ROPS operator cab with faction roof
  box(1.04, 0.66, 0.88, mats.blueArmor, 0, 0.94, -0.58);
  box(0.92, 0.24, 0.74, mats.visorGold, 0, 1.04, -0.56);
  box(1.12, 0.12, 0.96, mats.blueArmorDark, 0, 1.32, -0.58);
  // Twin hydraulic push arms + wide curved steel military dozer blade (+Z)
  for (const ax of [-0.74, 0.74]) {
    box(0.14, 0.16, 1.24, mats.steelMid, ax, 0.32, 0.68);
  }
  box(1.94, 0.68, 0.18, mats.tanArmor, 0, 0.44, 1.32, -0.18);
  box(1.96, 0.14, 0.22, mats.steelLight, 0, 0.12, 1.4, -0.35);
  for (const rx of [-0.68, 0, 0.68]) {
    box(0.12, 0.58, 0.16, mats.steelMid, rx, 0.44, 1.22, -0.18);
  }
  // Exhaust stack
  cyl(0.055, 0.065, 0.62, 10, mats.gunmetal, 0.36, 1.16, 0.38);
  return group;
}

export function buildPbrPontoonBridgelayer(mats) {
  const group = new THREE.Group();
  const { box, cyl } = makeHelpers(group);
  // Heavy tracked engineering chassis
  for (const sx of [-0.72, 0.72]) {
    box(0.38, 0.36, 2.18, mats.rubberDark, sx, 0.2, 0);
    for (let wz = -0.92; wz <= 0.92; wz += 0.36) {
      cyl(0.14, 0.14, 0.41, 12, mats.steelMid, sx, 0.18, wz, 0, 0, Math.PI / 2);
    }
    box(0.42, 0.12, 2.24, mats.oliveHull, sx, 0.42, 0);
  }
  // Armored lower hull + front team-colored cab
  box(1.16, 0.48, 2.04, mats.oliveHull, 0, 0.56, -0.02);
  box(1.06, 0.44, 0.74, mats.blueArmor, 0, 0.96, 0.58);
  box(0.92, 0.2, 0.12, mats.visorGold, 0, 1.02, 0.96);
  // Hydraulic deployment boom + folded modular pontoon sections
  for (const bx of [-0.52, 0.52]) {
    box(0.14, 0.22, 1.56, mats.steelMid, bx, 0.9, -0.34);
  }
  // Lower + upper folded pontoon deck sections with side pontoons
  box(1.24, 0.26, 1.52, mats.tanArmor, 0, 1.1, -0.32);
  box(1.18, 0.22, 1.46, mats.oliveHull, 0, 1.36, -0.3);
  for (const px of [-0.56, 0.56]) {
    box(0.16, 0.14, 1.44, mats.blueArmorDark, px, 1.24, -0.3);
  }
  // Rear hydraulic launch hinge
  cyl(0.1, 0.1, 1.18, 10, mats.gunmetal, 0, 0.86, -1.04, 0, 0, Math.PI / 2);
  return group;
}

/* ============================================================================
 * 3. AIR & NAVAL (4)
 * ==========================================================================*/

export function buildPbrAttackHelicopter(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Sleek tapered gunship fuselage (+Z nose)
  const fuseGeo = extrudedPolygon(
    [
      [-0.42, -0.85],
      [0.42, -0.85],
      [0.48, 0.25],
      [0.24, 1.18],
      [-0.24, 1.18],
      [-0.48, 0.25],
    ],
    0.52,
    0.06,
  );
  add(new THREE.Mesh(fuseGeo, mats.blueArmor), 0, 0.28, 0.08);
  // Stepped twin-seat armored glass canopy
  box(0.44, 0.28, 0.88, mats.visorGold, 0, 0.68, 0.52, 0.22);
  // Twin side turbine pods
  for (const tx of [-0.46, 0.46]) {
    cyl(0.16, 0.18, 0.92, 12, mats.steelMid, tx, 0.66, -0.12, Math.PI / 2);
  }
  // Stub missile wings + twin rocket pods & ATGMs
  for (const wx of [-0.94, 0.94]) {
    box(
      0.86,
      0.09,
      0.42,
      mats.blueArmorDark,
      wx,
      0.46,
      0.06,
      0,
      0,
      Math.sign(wx) * -0.1,
    );
    cyl(
      0.12,
      0.12,
      0.56,
      10,
      mats.gunmetal,
      wx * 0.92,
      0.34,
      0.12,
      Math.PI / 2,
    );
    cyl(
      0.055,
      0.055,
      0.58,
      8,
      mats.tanArmor,
      wx * 1.24,
      0.36,
      0.14,
      Math.PI / 2,
    );
  }
  // Chin-mounted 30mm chain gun
  cyl(0.04, 0.05, 0.58, 8, mats.gunmetal, 0, 0.2, 1.22, Math.PI / 2);
  // Rotor mast hub (Phaser HelicopterRotors draws the live spinning rotor blades!)
  cyl(0.11, 0.14, 0.28, 12, mats.gunmetal, 0, 0.92, 0.04);
  // Swept tail boom + vertical fin + shrouded tail rotor
  box(0.2, 0.24, 1.56, mats.blueArmor, 0, 0.54, -1.48);
  box(0.1, 0.68, 0.38, mats.blueArmorDark, 0, 0.82, -2.14, -0.22);
  box(0.82, 0.07, 0.22, mats.steelMid, 0, 0.54, -1.96);
  // Landing skids
  for (const lx of [-0.44, 0.44]) {
    cyl(0.035, 0.035, 1.28, 8, mats.gunmetal, lx, 0.06, 0.18, Math.PI / 2);
  }
  return group;
}

export function buildPbrAntiTankDrone(mats, phase = 0) {
  const group = new THREE.Group();
  const { box, cyl } = makeHelpers(group);
  // Armored hexagonal VTOL core
  cyl(0.46, 0.42, 0.24, 6, mats.blueArmor, 0, 0.36, 0);
  cyl(0.32, 0.36, 0.14, 6, mats.steelLight, 0, 0.5, 0);
  // 4 armored shrouded ducted fan pods with two-phase spinning rotors (#910)
  const bladeYaw = phase % 2 === 1 ? Math.PI / 4 : 0;
  for (const [dx, dz] of [
    [-0.58, 0.52],
    [0.58, 0.52],
    [-0.58, -0.52],
    [0.58, -0.52],
  ]) {
    box(
      0.55,
      0.07,
      0.12,
      mats.steelMid,
      dx * 0.5,
      0.36,
      dz * 0.5,
      0,
      Math.atan2(dx, dz),
    );
    cyl(0.28, 0.28, 0.14, 14, mats.gunmetal, dx, 0.38, dz);
    cyl(0.21, 0.21, 0.16, 12, mats.steelLight, dx, 0.39, dz);
    box(0.44, 0.025, 0.06, mats.gunmetal, dx, 0.48, dz, 0, bladeYaw);
    box(
      0.44,
      0.025,
      0.06,
      mats.gunmetal,
      dx,
      0.48,
      dz,
      0,
      bladeYaw + Math.PI / 2,
    );
  }
  // Underbelly twin ATGM launcher pod + forward optical sensor
  box(0.38, 0.22, 0.62, mats.tanArmor, 0, 0.18, 0.12);
  cyl(0.09, 0.09, 0.16, 10, mats.cyanGlow, 0, 0.32, 0.48, Math.PI / 2);
  return group;
}

export function buildPbrStrikeDrone(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Swept delta-wing tactical loitering strike UAV (+Z nose)
  const wingGeo = extrudedPolygon(
    [
      [0, 0.92],
      [0.22, 0.36],
      [1.06, -0.34],
      [1.02, -0.58],
      [0.24, -0.44],
      [0, -0.78],
      [-0.24, -0.44],
      [-1.02, -0.58],
      [-1.06, -0.34],
      [-0.22, 0.36],
    ],
    0.1,
    0.025,
  );
  add(new THREE.Mesh(wingGeo, mats.steelLight), 0, 0.26, 0);
  // Central armored fuselage spine + faction markings + seeker nose
  box(0.28, 0.2, 1.38, mats.blueArmor, 0, 0.34, 0.06);
  cyl(0.05, 0.14, 0.32, 10, mats.visorGold, 0, 0.32, 0.86, Math.PI / 2);
  // Twin V-tail fins
  for (const fx of [-0.26, 0.26]) {
    box(
      0.06,
      0.34,
      0.34,
      mats.blueArmorDark,
      fx,
      0.48,
      -0.52,
      0,
      0,
      Math.sign(fx) * -0.42,
    );
  }
  return group;
}

export function buildPbrGunboat(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Sharp V-bow armored patrol hull (+Z bow)
  const hullGeo = extrudedPolygon(
    [
      [-0.58, -1.28],
      [0.58, -1.28],
      [0.68, -0.35],
      [0.54, 0.72],
      [0, 1.48],
      [-0.54, 0.72],
      [-0.68, -0.35],
    ],
    0.42,
    0.04,
  );
  add(new THREE.Mesh(hullGeo, mats.steelMid), 0, 0.05, 0);
  // Armored deck trim
  const deckGeo = extrudedPolygon(
    [
      [-0.5, -1.18],
      [0.5, -1.18],
      [0.58, -0.3],
      [0.44, 0.65],
      [0, 1.32],
      [-0.44, 0.65],
      [-0.58, -0.3],
    ],
    0.08,
    0.02,
  );
  add(new THREE.Mesh(deckGeo, mats.steelLight), 0, 0.45, 0);
  // Armored bridge superstructure + visor + radar mast
  box(0.84, 0.48, 0.92, mats.blueArmor, 0, 0.74, -0.26);
  box(0.72, 0.16, 0.1, mats.visorGold, 0, 0.84, 0.22, -0.2);
  box(0.76, 0.1, 0.78, mats.blueArmorDark, 0, 1.02, -0.28);
  cyl(0.04, 0.06, 0.54, 8, mats.gunmetal, 0, 1.28, -0.38);
  box(0.42, 0.08, 0.08, mats.whiteTrim, 0, 1.5, -0.38);
  // Forward deck naval autocannon turret
  cyl(0.28, 0.32, 0.26, 10, mats.blueArmor, 0, 0.62, 0.68);
  cyl(0.045, 0.055, 0.68, 8, mats.gunmetal, 0, 0.66, 1.06, Math.PI / 2);
  return group;
}

/* ============================================================================
 * 4. STRUCTURES & DEFENSES (4)
 * ==========================================================================*/

export function buildPbrTurret(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Grounded octagonal armored concrete bunker plinth
  const baseGeo = extrudedPolygon(
    [
      [-1.08, -0.52],
      [-0.52, -1.08],
      [0.52, -1.08],
      [1.08, -0.52],
      [1.08, 0.52],
      [0.52, 1.08],
      [-0.52, 1.08],
      [-1.08, 0.52],
    ],
    0.42,
    0.05,
  );
  add(new THREE.Mesh(baseGeo, mats.concrete), 0, 0.02, 0);
  // Sloped steel corner armor plates
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    box(
      0.56,
      0.34,
      0.22,
      mats.steelMid,
      Math.cos(a) * 0.88,
      0.24,
      Math.sin(a) * 0.88,
      0,
      -a,
    );
  }
  // Central armored turret ring & faction cupola with twin 3D autocannon barrels (+Z forward)
  cyl(0.76, 0.84, 0.28, 16, mats.steelLight, 0, 0.54, 0);
  cyl(0.62, 0.7, 0.38, 16, mats.blueArmor, 0, 0.84, 0);
  cyl(0.46, 0.5, 0.14, 16, mats.blueArmorDark, 0, 1.08, 0);
  // Twin armored autocannon mantlet & barrels (baked in 16 headings for #414 silhouette picking)
  box(0.56, 0.28, 0.42, mats.steelMid, 0, 0.8, 0.52);
  for (const bx of [-0.14, 0.14]) {
    cyl(0.075, 0.088, 1.12, 10, mats.steelLight, bx, 0.8, 1.05, Math.PI / 2);
    cyl(0.095, 0.095, 0.2, 10, mats.gunmetal, bx, 0.8, 1.56, Math.PI / 2);
  }
  // Tactical ammo/sensor trim
  box(0.28, 0.16, 0.18, mats.tanArmor, 0.52, 0.84, 0.24);
  box(0.22, 0.12, 0.12, mats.cyanGlow, 0, 1.02, 0.46);
  return group;
}

export function buildPbrSniperTower(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Heavy reinforced concrete footing
  box(1.68, 0.26, 1.68, mats.concrete, 0, 0.13, 0);
  box(1.42, 0.14, 1.42, mats.steelMid, 0, 0.3, 0);
  // 4 steel support stanchions + diagonal cross-bracing
  for (const [lx, lz] of [
    [-0.52, -0.52],
    [0.52, -0.52],
    [-0.52, 0.52],
    [0.52, 0.52],
  ]) {
    cyl(0.08, 0.11, 1.56, 8, mats.steelMid, lx, 1.06, lz);
  }
  // Cross braces
  box(1.06, 0.08, 0.08, mats.gunmetal, 0, 0.88, 0.52, 0, 0, 0.52);
  box(1.06, 0.08, 0.08, mats.gunmetal, 0, 0.88, 0.52, 0, 0, -0.52);
  box(0.08, 0.08, 1.06, mats.gunmetal, 0.52, 0.88, 0, 0.52, 0, 0);
  box(0.08, 0.08, 1.06, mats.gunmetal, -0.52, 0.88, 0, -0.52, 0, 0);
  // Elevated armored sniper watchtower deck & faction parapet (drawBarrel aims live from top!)
  box(1.42, 0.18, 1.42, mats.steelLight, 0, 1.84, 0);
  const nestGeo = extrudedPolygon(
    [
      [-0.64, -0.64],
      [0.64, -0.64],
      [0.64, 0.64],
      [-0.64, 0.64],
    ],
    0.56,
    0.04,
  );
  add(new THREE.Mesh(nestGeo, mats.blueArmor), 0, 1.94, 0);
  box(0.92, 0.18, 0.92, mats.gunmetal, 0, 2.52, 0);
  // Roof canopy pillars + armored sunshade + long-range optics mast
  box(1.24, 0.1, 1.24, mats.blueArmorDark, 0, 2.74, 0);
  cyl(0.03, 0.045, 0.72, 8, mats.gunmetal, 0.42, 3.04, -0.36);
  box(0.24, 0.12, 0.12, mats.visorGold, 0, 2.34, 0.66);
  return group;
}

export function buildPbrPort(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Heavy weathered concrete harbor quay platform
  const quayGeo = extrudedPolygon(
    [
      [-1.78, -1.24],
      [1.78, -1.24],
      [1.92, -1.04],
      [1.92, 1.04],
      [1.78, 1.24],
      [-1.78, 1.24],
      [-1.92, 1.04],
      [-1.92, -1.04],
    ],
    0.34,
    0.05,
  );
  add(new THREE.Mesh(quayGeo, mats.concrete), 0, 0.02, 0);
  // Yellow dock edge safety markings & mooring bollards
  for (let bx = -1.35; bx <= 1.35; bx += 0.9) {
    cyl(0.09, 0.11, 0.24, 10, mats.gunmetal, bx, 0.46, 1.04);
    box(0.42, 0.03, 0.12, mats.tanArmor, bx, 0.37, 0.86);
  }
  // Faction harbor control house & radar dome (left-rear)
  box(1.38, 0.96, 1.06, mats.steelMid, -0.84, 0.82, -0.34);
  box(1.44, 0.22, 1.12, mats.blueArmor, -0.84, 1.38, -0.34);
  box(0.86, 0.22, 0.1, mats.visorGold, -0.84, 1.08, 0.2);
  cyl(0.28, 0.34, 0.24, 14, mats.steelLight, -1.04, 1.62, -0.44);
  cyl(0.03, 0.045, 0.78, 8, mats.gunmetal, -0.44, 1.84, -0.52);
  // Heavy industrial steel gantry crane (right side)
  for (const cx of [0.38, 1.48]) {
    box(0.18, 2.05, 0.18, mats.tanArmor, cx, 1.36, -0.42);
    box(0.18, 2.05, 0.18, mats.tanArmor, cx, 1.36, 0.56);
  }
  box(1.38, 0.24, 1.42, mats.tanArmor, 0.93, 2.42, 0.08);
  box(0.38, 0.22, 0.38, mats.blueArmor, 0.93, 2.62, 0.08);
  // Supply crates on quay
  box(0.46, 0.32, 0.38, mats.tanArmor, -0.26, 0.5, 0.52);
  box(0.38, 0.26, 0.34, mats.steelLight, 0.22, 0.47, 0.58);
  return group;
}

export function buildPbrTunnelEntrance(mats) {
  const group = new THREE.Group();
  const { add, box } = makeHelpers(group);
  // Sloped reinforced concrete subterranean bunker portal
  const baseGeo = extrudedPolygon(
    [
      [-1.18, -0.96],
      [1.18, -0.96],
      [1.32, -0.72],
      [1.32, 0.88],
      [1.08, 1.12],
      [-1.08, 1.12],
      [-1.32, 0.88],
      [-1.32, -0.72],
    ],
    0.22,
    0.04,
  );
  add(new THREE.Mesh(baseGeo, mats.concrete), 0, 0.02, 0);
  // Thick concrete blast arch & sloped hood
  box(1.96, 1.06, 1.32, mats.concrete, 0, 0.68, -0.18);
  box(1.88, 0.26, 1.24, mats.blueArmor, 0, 1.28, -0.18);
  // Recessed dark armored blast doorway (+Z front)
  box(1.24, 0.82, 0.24, mats.rubberDark, 0, 0.56, 0.48);
  box(1.38, 0.16, 0.34, mats.steelMid, 0, 1.04, 0.52);
  // Yellow-tan blast door warning jambs + cyan entrance beacon
  for (const jx of [-0.74, 0.74]) {
    box(0.24, 0.92, 0.36, mats.tanArmor, jx, 0.58, 0.54);
  }
  box(0.36, 0.09, 0.09, mats.cyanGlow, 0, 1.18, 0.56);
  // Rear industrial ventilation cowl
  box(0.76, 0.28, 0.48, mats.steelMid, 0, 1.48, -0.44);
  return group;
}

export function buildPbrIronDome(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Octagonal reinforced concrete anti-air battery pad
  const padGeo = extrudedPolygon(
    [
      [-1.12, -0.88],
      [1.12, -0.88],
      [1.36, -0.58],
      [1.36, 0.58],
      [1.12, 0.88],
      [-1.12, 0.88],
      [-1.36, 0.58],
      [-1.36, -0.58],
    ],
    0.26,
    0.04,
  );
  add(new THREE.Mesh(padGeo, mats.concrete), 0, 0.02, 0);
  // Front faction trim stripe & yellow hazard ticks on pad
  box(1.36, 0.08, 0.08, mats.blueArmor, 0, 0.16, 0.9);
  for (let i = -2; i <= 2; i++) {
    box(0.16, 0.03, 0.08, mats.tanArmor, i * 0.28, 0.29, 0.64);
  }

  // Rear-right C2 radar control cabin (+X, -Z) with glowing cyan window
  box(0.84, 0.58, 0.68, mats.steelMid, 0.66, 0.56, -0.22);
  box(0.88, 0.12, 0.72, mats.steelLight, 0.66, 0.88, -0.22);
  box(0.32, 0.16, 0.08, mats.cyanGlow, 0.72, 0.62, 0.14);

  // Tall braced radar mast rising to gimbal block at (+0.78, 1.62, -0.22)
  cyl(0.055, 0.07, 0.82, 10, mats.steelLight, 0.78, 1.28, -0.22);
  cyl(0.03, 0.03, 0.48, 8, mats.gunmetal, 0.64, 1.12, -0.22, 0, 0, -0.35);
  cyl(0.03, 0.03, 0.48, 8, mats.gunmetal, 0.92, 1.12, -0.22, 0, 0, 0.35);
  box(0.24, 0.16, 0.22, mats.gunmetal, 0.78, 1.68, -0.22);

  // Squat armored turntable drum on front-left (-X, +Z)
  cyl(0.62, 0.68, 0.28, 16, mats.gunmetal, -0.34, 0.42, 0.12);
  cyl(0.56, 0.56, 0.08, 16, mats.steelMid, -0.34, 0.58, 0.12);
  cyl(0.34, 0.34, 0.06, 14, mats.blueArmor, -0.34, 0.63, 0.12);

  // Hydraulic elevation pistons propping up the 4-tube Tamir missile launcher
  cyl(0.05, 0.05, 0.64, 10, mats.steelLight, -0.1, 0.82, 0.12, 0, 0, 0.28);

  // Tilted 4-tube Tamir interceptor missile launcher rack aimed up-right (+X, +Y)
  const launcher = new THREE.Group();
  launcher.position.set(-0.32, 0.96, 0.12);
  launcher.rotation.z = -0.72;
  const rackFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 1.14, 0.78),
    mats.gunmetal,
  );
  rackFrame.castShadow = true;
  rackFrame.receiveShadow = true;
  launcher.add(rackFrame);

  for (let i = 0; i < 4; i++) {
    const tz = -0.27 + i * 0.18;
    const tube = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 1.12, 0.14),
      mats.steelLight,
    );
    tube.position.set(0.38, 0.04, tz);
    tube.castShadow = true;
    launcher.add(tube);

    const mouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.08, 0.145),
      mats.rubberDark,
    );
    mouth.position.set(0.38, 0.58, tz);
    launcher.add(mouth);

    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.2, 10),
      mats.blueArmor,
    );
    nose.position.set(0.38, 0.67, tz);
    launcher.add(nose);
  }
  // Darker structural straps across tubes
  for (const bandY of [-0.24, 0.18]) {
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 0.06, 0.82),
      mats.rubberDark,
    );
    band.position.set(0.04, bandY, 0);
    launcher.add(band);
  }
  group.add(launcher);
  return group;
}

export function buildPbrRefinery(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  // Octagonal concrete loading apron for Harvester crystal deliveries
  const apronGeo = extrudedPolygon(
    [
      [-1.18, -0.92],
      [1.18, -0.92],
      [1.42, -0.58],
      [1.42, 0.62],
      [1.14, 0.96],
      [-1.14, 0.96],
      [-1.42, 0.62],
      [-1.42, -0.58],
    ],
    0.24,
    0.04,
  );
  add(new THREE.Mesh(apronGeo, mats.concrete), 0, 0.02, 0);

  // Recessed front Harvester unloading bay & yellow safety bollards (+Z)
  box(0.86, 0.12, 0.56, mats.gunmetal, -0.28, 0.24, 0.52);
  for (const bx of [-0.68, 0.12]) {
    box(0.12, 0.28, 0.12, mats.tanArmor, bx, 0.38, 0.78);
  }

  // Main refinery processing hall with faction header band
  box(1.16, 0.74, 0.88, mats.steelMid, -0.24, 0.62, 0.04);
  box(1.2, 0.14, 0.92, mats.blueArmor, -0.24, 1.02, 0.04);
  box(0.56, 0.48, 0.12, mats.rubberDark, -0.28, 0.52, 0.46);

  // Twin cylindrical mineral distillation silos above the hall
  for (const sx of [-0.52, 0.04]) {
    cyl(0.24, 0.24, 0.68, 16, mats.steelMid, sx, 1.38, -0.12);
    cyl(0.25, 0.25, 0.08, 16, mats.steelLight, sx, 1.72, -0.12);
    cyl(0.25, 0.25, 0.08, 16, mats.blueArmorDark, sx, 1.18, -0.12);
  }

  // Open armored crystal crusher hopper on the right overflowing with glowing emerald crystals
  box(0.76, 0.56, 0.76, mats.gunmetal, 0.74, 0.54, 0.18);
  box(0.82, 0.12, 0.82, mats.steelLight, 0.74, 0.82, 0.18);
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x86f83e,
    emissive: 0x32b016,
    emissiveIntensity: 0.85,
    roughness: 0.16,
    metalness: 0.22,
    flatShading: true,
  });
  for (const [cx, cy, cz, r, h, rx, rz] of [
    [0.74, 1.04, 0.18, 0.18, 0.52, 0.1, -0.08],
    [0.58, 0.96, 0.24, 0.14, 0.42, -0.18, 0.22],
    [0.88, 0.98, 0.12, 0.15, 0.44, 0.16, -0.24],
    [0.72, 0.94, 0.32, 0.13, 0.36, 0.25, 0.12],
  ]) {
    add(
      new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), crystalMat),
      cx,
      cy,
      cz,
      rx,
      0.4,
      rz,
    );
  }
  return group;
}

/**
 * Repair Depot (#747): a 3×3 vehicle-repair hangar, big enough for the
 * Artillery. `state` 0 is the empty depot, its roll-up door raised on a bay
 * lit by amber work lights; state 1 is repairing, the door down and the
 * amber warning lamps and roof beacon on. Front (+Z) faces the camera.
 */
export function buildPbrRepairDepot(mats, state = 0) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  const repairing = state === 1;
  const lamp = repairing ? mats.bayGlow : mats.steelLight;

  // Heavy concrete pad with chamfered corners: the 3×3 footprint.
  const padGeo = extrudedPolygon(
    [
      [-1.62, -1.74],
      [1.62, -1.74],
      [1.76, -1.6],
      [1.76, 1.6],
      [1.62, 1.74],
      [-1.62, 1.74],
      [-1.76, 1.6],
      [-1.76, -1.6],
    ],
    0.18,
    0.04,
  );
  add(new THREE.Mesh(padGeo, mats.concrete), 0, 0.02, 0);
  // Hazard-striped apron edge and painted guide lines into the bay.
  for (let i = 0; i < 13; i++)
    box(
      0.24,
      0.02,
      0.12,
      i % 2 === 0 ? mats.tanArmor : mats.rubberDark,
      -1.44 + i * 0.24,
      0.21,
      1.6,
    );
  for (const gx of [-0.82, 0.82])
    box(0.05, 0.015, 0.62, mats.whiteTrim, gx, 0.21, 1.24);

  // Main hall: steel walls on a dark plinth, with corrugation ribs.
  box(2.72, 0.16, 2.52, mats.gunmetal, 0, 0.28, -0.3);
  box(2.6, 1.3, 2.4, mats.steelMid, 0, 0.85, -0.3);
  for (let z = -1.3; z <= 0.8; z += 0.42)
    box(2.66, 1.24, 0.06, mats.steelLight, 0, 0.86, z);

  // Arched corrugated roof with team-colour ribs and a front fascia band.
  const arch = (radius, length, mat, z) => {
    const geo = new THREE.CylinderGeometry(
      radius,
      radius,
      length,
      28,
      1,
      false,
      Math.PI / 2,
      Math.PI,
    );
    geo.rotateX(Math.PI / 2);
    const mesh = add(new THREE.Mesh(geo, mat), 0, 1.5, z);
    mesh.scale.y = 0.5;
    return mesh;
  };
  arch(1.32, 2.42, mats.steelLight, -0.3);
  for (const z of [-1.36, -0.82, -0.28, 0.26])
    arch(1.36, 0.08, mats.blueArmor, z);
  arch(1.38, 0.16, mats.blueArmor, 0.86);
  // Skylight panels along the ridge: cool daylight when empty, the amber
  // glow of the work inside while it repairs, so the state reads from above.
  for (const z of [-1.1, -0.55, 0])
    box(0.5, 0.04, 0.38, repairing ? mats.bayGlow : mats.cyanGlow, 0, 2.16, z);

  // The vehicle bay: a roll-up door wide enough for the Artillery.
  if (repairing) {
    box(1.9, 1.12, 0.05, mats.steelMid, 0, 0.76, 0.93);
    for (let y = 0.28; y <= 1.3; y += 0.12)
      box(1.9, 0.025, 0.07, mats.gunmetal, 0, y, 0.95);
  } else {
    box(1.9, 1.12, 0.04, mats.rubberDark, 0, 0.76, 0.915);
    // Amber work lights across the bay ceiling and down its walls.
    box(1.7, 0.09, 0.06, mats.bayGlow, 0, 1.24, 0.93);
    for (const wx of [-0.84, 0.84])
      box(0.08, 0.72, 0.06, mats.bayGlow, wx, 0.76, 0.93);
    // A lift platform on the bay floor.
    box(1.0, 0.03, 0.06, mats.tanArmor, 0, 0.23, 0.93);
    // The door, rolled up under the header.
    cyl(0.1, 0.1, 1.96, 12, mats.gunmetal, 0, 1.38, 0.98, 0, 0, Math.PI / 2);
  }
  // Heavy hazard-striped jambs and a header beam.
  for (const jx of [-1.07, 1.07]) {
    box(0.24, 1.36, 0.3, mats.tanArmor, jx, 0.88, 1.0);
    for (let i = 0; i < 5; i++)
      box(
        0.25,
        0.07,
        0.02,
        mats.rubberDark,
        jx,
        0.34 + i * 0.25,
        1.156,
        0,
        0,
        jx < 0 ? 0.5 : -0.5,
      );
  }
  box(2.5, 0.26, 0.32, mats.steelMid, 0, 1.56, 1.0);
  // Warning lamps by the door and light bars beside the sign, lit while a
  // vehicle is inside.
  for (const lx of [-1.07, 1.07])
    cyl(0.11, 0.11, 0.14, 14, lamp, lx, 1.42, 1.2, Math.PI / 2, 0, 0);
  for (const bx of [-0.68, 0.68]) box(0.46, 0.07, 0.04, lamp, bx, 1.5, 1.18);
  // Team sign with a gold wrench emblem above the door.
  box(0.74, 0.34, 0.06, mats.blueArmor, 0, 1.6, 1.17);
  box(0.4, 0.06, 0.03, mats.visorGold, 0, 1.6, 1.21, 0, 0, 0.55);
  add(
    new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.024, 6, 14, Math.PI * 1.5),
      mats.visorGold,
    ),
    0.17,
    1.72,
    1.21,
    0,
    0,
    -0.2,
  );
  add(
    new THREE.Mesh(
      new THREE.TorusGeometry(0.06, 0.02, 6, 14, Math.PI * 1.5),
      mats.visorGold,
    ),
    -0.17,
    1.48,
    1.21,
    0,
    0,
    2.9,
  );

  // Gantry crane reaching over the apron, with a hoist and team hook.
  for (const px of [-1.2, 1.2])
    box(0.12, 1.9, 0.12, mats.tanArmor, px, 1.15, 1.55);
  box(2.56, 0.14, 0.14, mats.tanArmor, 0, 2.1, 1.55);
  for (const rx of [-0.55, 0.55])
    box(0.1, 0.1, 0.9, mats.tanArmor, rx, 2.1, 1.12);
  box(0.3, 0.16, 0.22, mats.steelMid, 0.32, 1.98, 1.55);
  cyl(0.012, 0.012, 0.4, 6, mats.gunmetal, 0.32, 1.72, 1.55);
  box(0.12, 0.08, 0.08, mats.blueArmor, 0.32, 1.5, 1.55);

  // Workshop annex on the left: lit windows, a door, vents and an antenna.
  box(0.42, 0.95, 1.5, mats.steelMid, -1.51, 0.675, -0.45);
  box(0.48, 0.08, 1.56, mats.blueArmorDark, -1.51, 1.19, -0.45);
  for (const wz of [-0.95, -0.5, -0.05])
    box(0.02, 0.18, 0.3, mats.cyanGlow, -1.725, 0.86, wz);
  box(0.02, 0.5, 0.22, mats.gunmetal, -1.725, 0.46, 0.22);
  for (const vz of [-0.95, -0.62])
    cyl(0.06, 0.06, 0.22, 10, mats.gunmetal, -1.55, 1.32, vz);
  cyl(0.015, 0.02, 0.75, 6, mats.gunmetal, -1.45, 1.6, -1.05);

  // Spare-parts tanks and crates on the right.
  for (const tz of [-0.95, -0.45]) {
    cyl(
      0.16,
      0.16,
      0.42,
      14,
      mats.steelLight,
      1.52,
      0.4,
      tz,
      Math.PI / 2,
      0,
      0,
    );
    box(0.36, 0.08, 0.08, mats.gunmetal, 1.52, 0.24, tz);
  }
  box(0.3, 0.24, 0.3, mats.tanArmor, 1.48, 0.32, 0.5);
  box(0.22, 0.18, 0.22, mats.steelLight, 1.5, 0.53, 0.46);

  // Floodlight poles at the back corners.
  for (const fx of [-1.55, 1.55]) {
    cyl(0.03, 0.04, 1.7, 8, mats.gunmetal, fx, 1.05, -1.52);
    box(0.24, 0.1, 0.14, mats.steelLight, fx, 1.92, -1.46, -0.4, 0, 0);
    box(0.2, 0.06, 0.02, mats.whiteTrim, fx, 1.9, -1.39, -0.4, 0, 0);
  }
  // Roof beacon, turning amber while it repairs.
  cyl(0.09, 0.11, 0.12, 12, lamp, 0.62, 1.99, 0.62);
  return group;
}

/** Open Attack Jeep with team armor finish and rear machine-gun mount. */
export function buildPbrAttackJeep(mats) {
  const jeep = buildTroopTransport();
  jeep.traverse((node) => {
    if (!node.isMesh) return;
    if (node.material?.name?.endsWith("_Paint")) node.material = mats.blueArmor;
    node.castShadow = true;
    node.receiveShadow = true;
  });
  const { box, cyl } = makeHelpers(jeep);
  cyl(0.045, 0.045, 0.2, 12, mats.steelMid, 0, 0.39, -0.23);
  box(0.07, 0.07, 0.38, mats.steelMid, 0, 0.51, -0.02);
  return jeep;
}

/** Armored 4x4 AA Flak Truck with twin elevated autocannon barrels. */
export function buildPbrFlakTruck(mats) {
  const group = new THREE.Group();
  const { box, cyl } = makeHelpers(group);
  box(1.1, 0.34, 1.9, mats.blueArmor, 0, 0.42, 0);
  box(1.02, 0.46, 0.7, mats.blueArmor, 0, 0.78, 0.56);
  box(0.86, 0.22, 0.08, mats.visorGold, 0, 0.84, 0.9);
  for (const wx of [-0.56, 0.56]) {
    for (const wz of [-0.58, 0.54]) {
      cyl(
        0.26,
        0.26,
        0.18,
        14,
        mats.rubberDark,
        wx,
        0.26,
        wz,
        0,
        0,
        Math.PI / 2,
      );
    }
  }
  cyl(0.36, 0.44, 0.32, 12, mats.gunmetal, 0, 0.74, -0.34);
  for (const bx of [-0.14, 0.14]) {
    cyl(
      0.055,
      0.065,
      1.05,
      10,
      mats.steelLight,
      bx,
      1.08,
      -0.02,
      Math.PI / 3.1,
    );
  }
  return group;
}

/** Reinforced concrete & steel defensive wall barrier with team stripe. */
export function buildPbrWall(mats) {
  const group = new THREE.Group();
  const { box } = makeHelpers(group);
  box(1.6, 0.28, 0.76, mats.gunmetal, 0, 0.14, 0);
  box(1.48, 0.72, 0.52, mats.concrete, 0, 0.58, 0);
  box(1.52, 0.18, 0.56, mats.blueArmor, 0, 0.72, 0);
  for (const px of [-0.52, 0, 0.52]) {
    box(0.34, 0.22, 0.56, mats.gunmetal, px, 1.04, 0);
  }
  return group;
}

/** Weather-control Storm Beacon pylon with glowing coils and orb. */
export function buildPbrStormBeacon(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  box(1.3, 0.28, 1.3, mats.gunmetal, 0, 0.14, 0);
  cyl(0.36, 0.52, 0.9, 10, mats.blueArmor, 0, 0.7, 0);
  cyl(0.12, 0.18, 1.2, 10, mats.steelLight, 0, 1.55, 0);
  for (const ry of [1.28, 1.58, 1.88]) {
    add(
      new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 18), mats.cyanGlow),
      0,
      ry,
      0,
      Math.PI / 2,
    );
  }
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 14), mats.cyanGlow),
    0,
    2.24,
    0,
  );
  return group;
}

/** Hooded infiltrator with team scarf and visible loot sack. */
export function buildPbrThief(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  const coat = new THREE.MeshStandardMaterial({
    color: 0x58656b,
    roughness: 0.88,
    metalness: 0.08,
  });
  const hood = new THREE.MeshStandardMaterial({
    color: 0x354149,
    roughness: 0.95,
  });
  const sack = new THREE.MeshStandardMaterial({
    color: 0xd0ab65,
    roughness: 0.92,
  });
  box(0.72, 0.86, 0.38, coat, 0, 0.99, 0);
  box(0.46, 0.52, 0.06, mats.blueArmor, 0, 1.03, 0.23);
  for (const side of [-1, 1]) {
    cyl(0.12, 0.13, 0.7, 10, hood, side * 0.19, 0.36, 0, side * 0.16);
    cyl(0.1, 0.12, 0.72, 10, coat, side * 0.45, 1.08, 0.03, 0, 0, side * 0.28);
  }
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), hood),
    0,
    1.67,
    0.01,
  );
  box(0.45, 0.15, 0.08, mats.blueArmor, 0, 1.59, 0.27);
  box(0.56, 0.12, 0.4, mats.blueArmor, 0, 1.37, 0);
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), sack),
    0.43,
    0.92,
    0.28,
  );
  cyl(0.11, 0.16, 0.18, 10, sack, 0.43, 1.25, 0.28);
  box(0.36, 0.06, 0.05, mats.visorGold, 0.43, 0.94, 0.63);
  group.scale.setScalar(0.78);
  return group;
}

/** Cryo Trooper: armored infantry with a cryo projector (#939). */
export function buildPbrCryoTrooper(mats) {
  const group = new THREE.Group();
  const { add, box, cyl } = makeHelpers(group);
  const ice = new THREE.MeshStandardMaterial({
    color: 0x70e3ff,
    roughness: 0.28,
    metalness: 0.55,
    emissive: 0x1a6a88,
    emissiveIntensity: 0.35,
  });
  const plate = new THREE.MeshStandardMaterial({
    color: 0x26475d,
    roughness: 0.55,
    metalness: 0.4,
  });
  box(0.78, 0.92, 0.42, mats.blueArmor, 0, 1.02, 0);
  box(0.62, 0.58, 0.18, plate, 0, 1.08, 0.28);
  for (const side of [-1, 1]) {
    cyl(0.13, 0.14, 0.72, 10, plate, side * 0.2, 0.38, 0, side * 0.12);
    cyl(
      0.11,
      0.13,
      0.7,
      10,
      mats.blueArmor,
      side * 0.48,
      1.12,
      0.04,
      0,
      0,
      side * 0.22,
    );
  }
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), mats.blueArmor),
    0,
    1.72,
    0.02,
  );
  box(0.5, 0.18, 0.12, ice, 0, 1.64, 0.28);
  box(0.22, 0.28, 0.9, plate, 0.42, 1.05, 0.55);
  box(0.16, 0.16, 0.55, ice, 0.42, 1.05, 1.05);
  box(0.28, 0.2, 0.12, ice, 0.42, 1.05, 1.35);
  group.scale.setScalar(0.78);
  return group;
}

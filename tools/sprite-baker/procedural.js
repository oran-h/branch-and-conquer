// Models built in code instead of loaded from models/: no outside file, no
// license to record. Each builder returns a THREE.Group whose front is +Z and
// whose materials have names, so sheets.js can paint them per team like the
// glTF models.
import * as THREE from "three";

function material(name, color, options = {}) {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.15,
    ...options,
  });
  m.name = name;
  return m;
}

/** A flat plate from a 2D outline (x right, z forward), `thickness` tall. */
function plate(points, thickness, mat, bevel = 0.006) {
  const shape = new THREE.Shape(
    points.map(([x, z]) => new THREE.Vector2(x, -z)),
  );
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geometry.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geometry, mat);
}

/**
 * A one-way strike drone: a delta-wing loitering munition. A team-painted
 * delta wing with dark panel lines and wingtip fins, a slim fuselage with a
 * striped warhead in the nose, and a pusher propeller at the tail. Front is
 * +Z; about 1 unit across the wings.
 */
export function buildDrone() {
  const paint = material("Drone_Paint", 0x4a7d9a, { roughness: 0.42 });
  const dark = material("Drone_Dark", 0x2a3135, { roughness: 0.65 });
  const trim = material("Drone_Trim", 0x3b4549, { roughness: 0.55 });
  const metal = material("Drone_Metal", 0xa7b0b4, {
    roughness: 0.3,
    metalness: 0.8,
  });
  const warhead = material("Drone_Warhead", 0x5f5d36, { roughness: 0.48 });
  const hazard = material("Drone_Hazard", 0xf2c230, { roughness: 0.42 });
  const glass = material("Drone_Glass", 0x111a1f, {
    roughness: 0.06,
    metalness: 0.5,
  });
  const red = material("Drone_Red", 0xff4a2a, {
    emissive: 0xff2a10,
    emissiveIntensity: 1.1,
  });
  const green = material("Drone_Green", 0x3dff7a, {
    emissive: 0x18e05a,
    emissiveIntensity: 1.1,
  });
  const blur = material("Drone_Blur", 0xdfe6e8, {
    transparent: true,
    opacity: 0.32,
    roughness: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const drone = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    drone.add(mesh);
    return mesh;
  };
  const along = (geometry) => {
    // Cylinders and cones are built along Y; turn them along the body (Z).
    geometry.rotateX(Math.PI / 2);
    return geometry;
  };

  // Delta wing: a swept triangle with a notched trailing edge.
  const span = 0.5,
    nose = 0.2,
    back = -0.34,
    notch = -0.22;
  add(
    plate(
      [
        [0, nose],
        [span, back],
        [span * 0.78, back],
        [0.07, notch],
        [-0.07, notch],
        [-span * 0.78, back],
        [-span, back],
      ],
      0.035,
      paint,
    ),
    0,
    0.1,
    0,
  );
  // Dark leading-edge trim and two panel lines on each side.
  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(0.018, 0.04, Math.hypot(span, nose - back) * 0.96),
      trim,
    );
    // Along the edge from the wingtip forward to the nose.
    edge.rotation.y = -side * Math.atan2(span, nose - back);
    add(edge, (side * span) / 2, 0.11, (nose + back) / 2);
    for (const k of [0.38, 0.66]) {
      const line = new THREE.Mesh(
        new THREE.BoxGeometry(0.008, 0.004, 0.22 * (1 - k * 0.6)),
        dark,
      );
      line.rotation.y = -side * Math.atan2(span, nose - back);
      add(line, side * span * k, 0.138, back + 0.12 + (1 - k) * 0.1);
    }
    // Wingtip fin standing up at the back corner.
    const fin = plate(
      [
        [0, 0],
        [0.11, 0],
        [0.07, 0.11],
        [0.01, 0.11],
      ],
      0.016,
      dark,
      0.004,
    );
    fin.rotation.set(0, side > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI / 2);
    add(fin, side * span * 0.94, 0.11, back + 0.02);
    // Navigation light at each wingtip: red left, green right.
    add(
      new THREE.Mesh(
        new THREE.SphereGeometry(0.016, 12, 8),
        side < 0 ? red : green,
      ),
      side * span * 0.98,
      0.13,
      back + 0.01,
    );
  }

  // Fuselage: a slim body along the centreline with a raised spine.
  add(
    new THREE.Mesh(
      along(new THREE.CylinderGeometry(0.058, 0.05, 0.5, 24)),
      dark,
    ),
    0,
    0.13,
    -0.07,
  );
  add(
    new THREE.Mesh(
      along(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 16)),
      paint,
    ),
    0,
    0.175,
    -0.08,
  );
  // Sensor window on top, just behind the warhead.
  const window = new THREE.Mesh(new THREE.SphereGeometry(0.035, 20, 12), glass);
  window.scale.set(1, 0.6, 1.6);
  add(window, 0, 0.175, 0.15);

  // Warhead in the nose: striped body and a pointed metal tip.
  add(
    new THREE.Mesh(
      along(new THREE.CylinderGeometry(0.06, 0.058, 0.16, 24)),
      warhead,
    ),
    0,
    0.13,
    0.26,
  );
  for (const z of [0.215, 0.295])
    add(
      new THREE.Mesh(
        along(new THREE.CylinderGeometry(0.062, 0.062, 0.028, 24)),
        hazard,
      ),
      0,
      0.13,
      z,
    );
  add(
    new THREE.Mesh(along(new THREE.ConeGeometry(0.06, 0.12, 24)), metal),
    0,
    0.13,
    0.4,
  );

  // Pusher propeller at the tail: hub, two blades and a faint blur disc.
  const tail = -0.33;
  add(
    new THREE.Mesh(along(new THREE.ConeGeometry(0.045, 0.07, 20)), metal),
    0,
    0.13,
    tail - 0.02,
  ).rotation.x = -Math.PI / 2;
  for (const turn of [0.4, 0.4 + Math.PI]) {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.17, 0.012),
      trim,
    );
    blade.geometry.translate(0, 0.085, 0);
    blade.rotation.z = turn;
    add(blade, 0, 0.13, tail - 0.04);
  }
  add(
    new THREE.Mesh(new THREE.CircleGeometry(0.17, 40), blur),
    0,
    0.13,
    tail - 0.045,
  );
  return drone;
}

function buildArtillery() {
  const paint = material("Unit_Paint", 0x3b82c4, { roughness: 0.45 });
  const armor = material("Unit_Armor", 0x3c463e, { roughness: 0.6 });
  const dark = material("Unit_Dark", 0x1f2421, { roughness: 0.75 });
  const steel = material("Unit_Steel", 0x9aa4aa, {
    roughness: 0.35,
    metalness: 0.7,
  });
  const g = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // Tracks
  for (const sx of [-0.36, 0.36]) {
    add(
      new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 1.15), dark),
      sx,
      0.11,
      0,
    );
    for (const wz of [-0.42, -0.14, 0.14, 0.42]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 0.22, 16),
        steel,
      );
      wheel.rotation.z = Math.PI / 2;
      add(wheel, sx, 0.1, wz);
    }
  }
  // Hull & rear casemate
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 1.05), armor),
    0,
    0.24,
    0,
  );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.42), paint),
    0,
    0.36,
    0.22,
  );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.32, 0.52), paint),
    0,
    0.48,
    -0.18,
  );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.38), armor),
    0,
    0.66,
    -0.18,
  );
  // Elevated long howitzer barrel
  const barrelGroup = new THREE.Group();
  barrelGroup.position.set(0, 0.52, -0.02);
  barrelGroup.rotation.x = -0.48;
  const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.36), armor);
  cradle.position.z = 0.14;
  barrelGroup.add(cradle);
  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.068, 1.05, 20),
    steel,
  );
  tube.rotation.x = Math.PI / 2;
  tube.position.z = 0.58;
  barrelGroup.add(tube);
  const brake = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.16), dark);
  brake.position.z = 1.12;
  barrelGroup.add(brake);
  g.add(barrelGroup);
  return g;
}

function buildAircraft() {
  const paint = material("Unit_Paint", 0x3b82c4, { roughness: 0.38 });
  const body = material("Unit_Armor", 0x5c676d, {
    roughness: 0.45,
    metalness: 0.35,
  });
  const dark = material("Unit_Dark", 0x22282d, { roughness: 0.6 });
  const glass = material("Unit_Glass", 0x162b38, {
    roughness: 0.08,
    metalness: 0.7,
  });
  const g = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // Fuselage + nose cone
  const fuse = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.14, 0.92, 20),
    body,
  );
  fuse.rotation.x = Math.PI / 2;
  add(fuse, 0, 0.24, -0.02);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.36, 20), paint);
  nose.rotation.x = Math.PI / 2;
  add(nose, 0, 0.24, 0.62);
  // Cockpit canopy
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), glass);
  canopy.scale.set(0.85, 0.72, 2.1);
  add(canopy, 0, 0.33, 0.26);
  // Swept main wings
  add(
    plate(
      [
        [0, 0.22],
        [0.72, -0.22],
        [0.72, -0.36],
        [0.14, -0.26],
        [-0.14, -0.26],
        [-0.72, -0.36],
        [-0.72, -0.22],
      ],
      0.045,
      paint,
    ),
    0,
    0.22,
    0,
  );
  // Twin vertical tail fins & exhaust nozzles
  for (const sx of [-0.14, 0.14]) {
    const fin = plate(
      [
        [0, 0],
        [0.24, 0],
        [0.14, 0.24],
        [0.02, 0.24],
      ],
      0.024,
      paint,
      0.004,
    );
    fin.rotation.set(0, sx > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI / 2);
    add(fin, sx, 0.28, -0.44);
    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.075, 0.14, 16),
      dark,
    );
    nozzle.rotation.x = Math.PI / 2;
    add(nozzle, sx * 0.65, 0.23, -0.52);
  }
  // Underwing missiles
  for (const sx of [-0.38, 0.38]) {
    const missile = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.34, 12),
      dark,
    );
    missile.rotation.x = Math.PI / 2;
    add(missile, sx, 0.16, -0.05);
  }
  return g;
}

function buildTurret() {
  const paint = material("Unit_Paint", 0x3b82c4, { roughness: 0.45 });
  const concrete = material("Unit_Concrete", 0x5c635c, { roughness: 0.82 });
  const dark = material("Unit_Dark", 0x222826, { roughness: 0.65 });
  const steel = material("Unit_Steel", 0x9aa4aa, {
    roughness: 0.32,
    metalness: 0.72,
  });
  const g = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // Octagonal bunker base
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 0.28, 8), concrete),
    0,
    0.14,
    0,
  );
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.12, 16), dark),
    0,
    0.32,
    0,
  );
  // Armored turret head
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.3, 0.56), paint),
    0,
    0.52,
    -0.02,
  );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), dark),
    0,
    0.69,
    -0.02,
  );
  // Twin autocannon barrels
  for (const sx of [-0.11, 0.11]) {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.044, 0.68, 16),
      steel,
    );
    barrel.rotation.x = Math.PI / 2;
    add(barrel, sx, 0.52, 0.48);
  }
  return g;
}

function buildSniperTower() {
  const paint = material("Unit_Paint", 0x3b82c4, { roughness: 0.45 });
  const concrete = material("Unit_Concrete", 0x565e56, { roughness: 0.8 });
  const dark = material("Unit_Dark", 0x222725, { roughness: 0.65 });
  const steel = material("Unit_Steel", 0xa2acb2, {
    roughness: 0.3,
    metalness: 0.78,
  });
  const g = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  // Concrete plinth + 4 steel support legs
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.76), concrete),
    0,
    0.07,
    0,
  );
  for (const sx of [-0.26, 0.26]) {
    for (const sz of [-0.26, 0.26]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.74, 0.07), dark);
      leg.rotation.z = sx * 0.22;
      leg.rotation.x = -sz * 0.22;
      add(leg, sx * 0.88, 0.48, sz * 0.88);
    }
  }
  // Elevated armored nest
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.62), dark),
    0,
    0.86,
    0,
  );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.24, 0.56), paint),
    0,
    1.02,
    0,
  );
  add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.6), dark), 0, 1.16, 0);
  // Long sniper rail barrel + scope
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.038, 0.96, 16),
    steel,
  );
  barrel.rotation.x = Math.PI / 2;
  add(barrel, 0, 1.04, 0.6);
  const scope = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.28, 12),
    dark,
  );
  scope.rotation.x = Math.PI / 2;
  add(scope, 0, 1.12, 0.34);
  return g;
}

/** Deterministic PRNG for reproducible 3D foliage and granite geometry. */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

let cachedBoughTex = null;
function getPineBoughTexture() {
  if (cachedBoughTex) return cachedBoughTex;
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
  cachedBoughTex = tex;
  return tex;
}

/**
 * Multi-tier botanical conifer pine built from alpha-cutout needle-bough cards
 * matching the approved Visual Vertical Slice v5 foliage standard.
 */
function buildConifer(seed, height, baseRadius) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const boughTex = getPineBoughTexture();

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a1c,
    roughness: 0.95,
  });
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.075, height * 0.88, 7),
    barkMat,
  );
  trunk.position.y = height * 0.44;
  group.add(trunk);

  const boughGeo = new THREE.PlaneGeometry(1, 1);
  boughGeo.translate(0, 0.46, 0);

  const hueShift = (rng() - 0.5) * 0.03;
  const tiers = 9;
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1);
    const y = height * (0.14 + t * 0.8);
    const tierR =
      baseRadius * Math.pow(1 - t * 0.84, 0.88) * (0.88 + rng() * 0.24);
    const count = Math.max(4, Math.round(8 - t * 3.5));
    const phase = rng() * Math.PI * 2;
    const tone = new THREE.Color().setHSL(
      0.24 + hueShift + (rng() - 0.5) * 0.015,
      0.35 + t * 0.08,
      0.3 + t * 0.16,
    );
    const mat = new THREE.MeshStandardMaterial({
      map: boughTex,
      color: tone,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.92,
    });

    for (let b = 0; b < count; b++) {
      const ang = phase + (b / count) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const card = new THREE.Mesh(boughGeo, mat);
      const len = tierR * (0.95 + rng() * 0.32);
      card.scale.set(len * 0.88, len * 1.05, 1);
      card.position.set(
        Math.sin(ang) * 0.03,
        y + (rng() - 0.5) * 0.03,
        Math.cos(ang) * 0.03,
      );
      card.rotation.order = "YXZ";
      card.rotation.y = ang;
      card.rotation.x = 1.12 - t * 0.48 + (rng() - 0.5) * 0.18;
      card.rotation.z = (rng() - 0.5) * 0.22;
      group.add(card);
    }
  }

  const topMat = new THREE.MeshStandardMaterial({
    map: boughTex,
    color: 0x678340,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.9,
  });
  for (let i = 0; i < 3; i++) {
    const spire = new THREE.Mesh(boughGeo, topMat);
    spire.scale.set(baseRadius * 0.44, height * 0.26, 1);
    spire.position.y = height * 0.82;
    spire.rotation.y = (i * Math.PI) / 3;
    group.add(spire);
  }

  group.rotation.z = (rng() - 0.5) * 0.05;
  group.rotation.x = (rng() - 0.5) * 0.04;
  return group;
}

/** Low woodland scrub bush built from alpha-card foliage tufts. */
function buildScrub(seed) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const boughTex = getPineBoughTexture();
  const boughGeo = new THREE.PlaneGeometry(1, 1);
  boughGeo.translate(0, 0.46, 0);
  const mat = new THREE.MeshStandardMaterial({
    map: boughTex,
    color: 0x4b632d,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.94,
  });
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2 + rng() * 0.5;
    const card = new THREE.Mesh(boughGeo, mat);
    const sc = 0.28 + rng() * 0.18;
    card.scale.set(sc * 1.1, sc, 1);
    card.position.set(Math.cos(ang) * 0.08, 0.04, Math.sin(ang) * 0.08);
    card.rotation.order = "YXZ";
    card.rotation.y = ang;
    card.rotation.x = 0.72 + rng() * 0.45;
    group.add(card);
  }
  return group;
}

let cachedGraniteMaps = null;
function getGraniteTextures() {
  if (cachedGraniteMaps) return cachedGraniteMaps;
  const size = 256;
  const rng = makeRng(5531);

  const albCanvas = document.createElement("canvas");
  albCanvas.width = size;
  albCanvas.height = size;
  const ac = albCanvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bc = bumpCanvas.getContext("2d");

  ac.fillStyle = "#5c5d56";
  ac.fillRect(0, 0, size, size);
  bc.fillStyle = "#808080";
  bc.fillRect(0, 0, size, size);

  // Layered fractured granite mineral grain & horizontal strata streaks
  for (let i = 0; i < 2400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 3 + rng() * 20;
    const h = 1.5 + rng() * 5;
    const lum = Math.floor(54 + rng() * 88);
    const warm = Math.floor((rng() - 0.5) * 12);
    ac.fillStyle = `rgb(${lum + warm},${lum + warm - 1},${lum - 5})`;
    ac.fillRect(x, y, w, h);
    const bv = Math.floor(65 + rng() * 125);
    bc.fillStyle = `rgb(${bv},${bv},${bv})`;
    bc.fillRect(x, y, w, h);
  }
  // Crisp dark geological fractures & cleavage cracks
  for (let i = 0; i < 42; i++) {
    const lw = 1.2 + rng() * 2.2;
    const sx = rng() * size;
    const sy = rng() * size;
    const ex = sx + (rng() - 0.5) * 110;
    const ey = sy + (rng() - 0.5) * 42;
    ac.strokeStyle = "rgba(26, 28, 25, 0.78)";
    ac.lineWidth = lw;
    ac.beginPath();
    ac.moveTo(sx, sy);
    ac.lineTo(ex, ey);
    ac.stroke();

    bc.strokeStyle = "#181818";
    bc.lineWidth = lw + 0.6;
    bc.beginPath();
    bc.moveTo(sx, sy);
    bc.lineTo(ex, ey);
    bc.stroke();
  }
  // Subtle mineral lichen & sunlit granite crystal flecks
  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ac.fillStyle =
      rng() < 0.35 ? "rgba(86, 102, 54, 0.42)" : "rgba(176, 174, 162, 0.36)";
    ac.fillRect(x, y, 2 + rng() * 5, 1.5 + rng() * 3);
  }

  const map = new THREE.CanvasTexture(albCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);

  cachedGraniteMaps = { map, bumpMap };
  return cachedGraniteMaps;
}

/**
 * Angular fractured grey-granite geological formation with stepped strata,
 * cleavage facets, and subtle olive-moss on upper shelves (matches v5).
 */
function buildGraniteRock(seed, width, height, depth) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const { map, bumpMap } = getGraniteTextures();
  const mat = new THREE.MeshStandardMaterial({
    color: 0xd4d4cc,
    map,
    bumpMap,
    bumpScale: 0.085,
    roughness: 0.94,
    metalness: 0.04,
    vertexColors: true,
  });

  const planes = Array.from({ length: 7 }, () => {
    const theta = rng() * Math.PI * 2;
    const phi = 0.25 + rng() * 1.15;
    return {
      nx: Math.sin(phi) * Math.cos(theta),
      ny: Math.cos(phi),
      nz: Math.sin(phi) * Math.sin(theta),
      dist: 0.52 + rng() * 0.34,
    };
  });

  const buildSlab = (sx, sy, sz, ox, oy, oz, rotY, subSeed) => {
    const srng = makeRng(subSeed);
    const geo = new THREE.SphereGeometry(1, 32, 24);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      for (const p of planes) {
        const d = x * p.nx + y * p.ny + z * p.nz;
        if (d > p.dist) {
          const excess = (d - p.dist) * 0.72;
          x -= p.nx * excess;
          y -= p.ny * excess;
          z -= p.nz * excess;
        }
      }
      const strata = Math.sin(y * 9.5 + x * 2.1 + subSeed) * 0.055;
      const ridge = Math.abs(Math.sin(x * 5.2 + z * 4.7 + subSeed)) * 0.09;
      x *= sx * (0.94 + ridge + strata);
      y *= sy * (0.92 + Math.abs(strata));
      z *= sz * (0.94 + ridge - strata * 0.5);
      if (y < -sy * 0.35) y = -sy * 0.35 + (y + sy * 0.35) * 0.25;
      pos.setXYZ(i, x, y, z);

      const upness = Math.max(0, y / Math.max(0.15, sy));
      const moss =
        upness > 0.45 ? (upness - 0.45) * 0.52 * (0.6 + srng() * 0.4) : 0;
      const lit = 1.05 + upness * 0.26 + (ridge - 0.04) * 1.1;
      colors[i * 3] = lit * (1.0 - moss * 0.3);
      colors[i * 3 + 1] = lit * (1.01 + moss * 0.08);
      colors[i * 3 + 2] = lit * (0.96 - moss * 0.4);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(ox, oy, oz);
    mesh.rotation.set((srng() - 0.5) * 0.14, rotY, (srng() - 0.5) * 0.14);
    group.add(mesh);
  };

  buildSlab(
    width * 0.52,
    height * 0.55,
    depth * 0.5,
    0,
    height * 0.12,
    0,
    rng() * Math.PI,
    seed + 11,
  );
  buildSlab(
    width * 0.34,
    height * 0.38,
    depth * 0.36,
    width * 0.34 * (rng() > 0.5 ? 1 : -1),
    height * 0.02,
    depth * 0.22,
    rng() * Math.PI,
    seed + 37,
  );
  buildSlab(
    width * 0.26,
    height * 0.28,
    depth * 0.28,
    -width * 0.3,
    -height * 0.04,
    -depth * 0.22,
    rng() * Math.PI,
    seed + 71,
  );
  return group;
}

/**
 * A recon quadcopter (#370): a rounded team-painted shell over a dark
 * chassis, four carbon arms in an X with metal motor pods, two-blade rotors
 * over faint blur discs, an orange-striped front pair of arms so the heading
 * reads at a glance, a stabilised camera gimbal with a large lens under the
 * nose, a GPS puck and antenna on top, landing skids, and navigation lights
 * (red left, green right, white tail strobe). Front is +Z; about 1 unit
 * across the rotors.
 */
export function buildRecon() {
  const paint = material("Recon_Paint", 0x4a7d9a, { roughness: 0.38 });
  const shell = material("Recon_Shell", 0xd9dee0, { roughness: 0.35 });
  const carbon = material("Recon_Carbon", 0x23282b, { roughness: 0.5 });
  const dark = material("Recon_Dark", 0x31383b, { roughness: 0.6 });
  const metal = material("Recon_Metal", 0xb3bbbf, {
    roughness: 0.28,
    metalness: 0.85,
  });
  const accent = material("Recon_Accent", 0xf08a24, { roughness: 0.4 });
  const glass = material("Recon_Glass", 0x0d1418, {
    roughness: 0.04,
    metalness: 0.6,
  });
  const lensRing = material("Recon_Lens", 0x6fd3ff, {
    emissive: 0x2aa8e0,
    emissiveIntensity: 0.9,
  });
  const red = material("Recon_Red", 0xff4a2a, {
    emissive: 0xff2a10,
    emissiveIntensity: 1.2,
  });
  const green = material("Recon_Green", 0x3dff7a, {
    emissive: 0x18e05a,
    emissiveIntensity: 1.2,
  });
  const white = material("Recon_White", 0xffffff, {
    emissive: 0xffffff,
    emissiveIntensity: 0.9,
  });
  const blur = material("Recon_Blur", 0xe4ebee, {
    transparent: true,
    opacity: 0.28,
    roughness: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const drone = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    drone.add(mesh);
    return mesh;
  };
  const body = 0.16;

  // Chassis: a dark flattened core with a rounded, team-painted top shell
  // and a light nose cap.
  const core = add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.07, 32), dark),
    0,
    body,
    0,
  );
  core.scale.set(1, 1, 1.35);
  const top = add(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      paint,
    ),
    0,
    body + 0.03,
    -0.01,
  );
  top.scale.set(1, 0.55, 1.35);
  const nose = add(
    new THREE.Mesh(new THREE.SphereGeometry(0.075, 24, 12), shell),
    0,
    body + 0.025,
    0.15,
  );
  nose.scale.set(1.15, 0.6, 0.8);
  // A seam line and two vents across the shell.
  for (const z of [-0.06, 0.03])
    add(
      new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.006, 0.012), dark),
      0,
      body + 0.095,
      z,
    );

  // Arms in an X, each with a motor pod, rotor and blur disc.
  const reach = 0.36;
  for (const [sx, sz] of [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ]) {
    const angle = Math.atan2(sx, sz);
    const length = Math.hypot(reach, reach);
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.045, 0.03, length),
      carbon,
    );
    arm.rotation.y = angle;
    add(arm, (sx * reach) / 2, body + 0.01, (sz * reach) / 2);
    if (sz > 0) {
      // Orange stripe on the front arms: the heading at a glance.
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.048, 0.006, length * 0.35),
        accent,
      );
      stripe.rotation.y = angle;
      add(stripe, sx * reach * 0.62, body + 0.028, sz * reach * 0.62);
    }
    const x = sx * reach,
      z = sz * reach;
    // Motor pod and bell.
    add(
      new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.06, 24), dark),
      x,
      body + 0.02,
      z,
    );
    add(
      new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.03, 24), metal),
      x,
      body + 0.065,
      z,
    );
    // Two-blade rotor, turned differently on each corner, and a blur disc.
    for (const turn of [0, Math.PI]) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.006, 0.03),
        carbon,
      );
      blade.geometry.translate(0.1, 0, 0);
      blade.rotation.y = turn + (sx * sz > 0 ? 0.5 : -0.5);
      add(blade, x, body + 0.085, z);
    }
    add(
      new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 12), metal),
      x,
      body + 0.09,
      z,
    );
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 48), blur);
    disc.rotation.x = -Math.PI / 2;
    add(disc, x, body + 0.083, z);
    // Navigation lights under the front motors, a strobe at the back.
    if (sz > 0)
      add(
        new THREE.Mesh(
          new THREE.SphereGeometry(0.016, 12, 8),
          sx < 0 ? red : green,
        ),
        x,
        body - 0.02,
        z + 0.035,
      );
  }
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 8), white),
    0,
    body + 0.04,
    -0.2,
  );

  // Camera gimbal under the nose: yoke, ball housing, lens and glowing ring.
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.03), dark),
    0,
    body - 0.05,
    0.11,
  );
  const ball = add(
    new THREE.Mesh(new THREE.SphereGeometry(0.06, 28, 18), shell),
    0,
    body - 0.085,
    0.13,
  );
  ball.scale.set(1, 0.95, 1);
  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.034, 0.03, 28),
    glass,
  );
  lens.rotation.x = Math.PI / 2;
  add(lens, 0, body - 0.09, 0.185);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.036, 0.007, 10, 28),
    lensRing,
  );
  add(ring, 0, body - 0.09, 0.2);

  // GPS puck and a short antenna on top.
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 24), shell),
    0,
    body + 0.105,
    -0.07,
  );
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.08, 8), dark),
    0.05,
    body + 0.12,
    -0.12,
  );

  // Landing skids: two rails on short struts.
  for (const side of [-1, 1]) {
    add(
      new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.3), carbon),
      side * 0.11,
      0.02,
      0,
    );
    for (const z of [-0.09, 0.09])
      add(
        new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.13, 0.012), carbon),
        side * 0.1,
        0.085,
        z,
      );
  }
  return drone;
}

/**
 * The Bulldozer (#412): a tracked dozer with a wide curved front blade on
 * push arms, a team-painted body and cab with dark windows and a roll cage,
 * an exhaust stack, hazard stripes on the blade and a ripper at the back.
 * Front is +Z; about 1 unit long including the blade.
 */
export function buildBulldozer() {
  const paint = material("Dozer_Paint", 0x4a7d9a, { roughness: 0.5 });
  const yellow = material("Dozer_Yellow", 0xe8b21f, { roughness: 0.45 });
  const dark = material("Dozer_Dark", 0x262b2d, { roughness: 0.7 });
  const track = material("Dozer_Track", 0x3a3f41, { roughness: 0.85 });
  const metal = material("Dozer_Metal", 0xa9b1b5, {
    roughness: 0.35,
    metalness: 0.8,
  });
  const glass = material("Dozer_Glass", 0x1c2f38, {
    roughness: 0.08,
    metalness: 0.5,
  });

  const dozer = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    dozer.add(mesh);
    return mesh;
  };

  // Tracks with road wheels and sprockets.
  for (const side of [-1, 1]) {
    add(
      new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.6), track),
      side * 0.2,
      0.06,
      -0.05,
    );
    for (const z of [-0.29, -0.15, -0.01, 0.13, 0.22]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 0.14, 16),
        metal,
      );
      wheel.rotation.z = Math.PI / 2;
      add(wheel, side * 0.2, 0.05, z);
    }
    for (let z = -0.33; z <= 0.24; z += 0.045)
      add(
        new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.012, 0.02), dark),
        side * 0.2,
        0.125,
        z,
      );
  }
  // Body, engine hood and grille.
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.5), paint),
    0,
    0.17,
    -0.05,
  );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.24), paint),
    0,
    0.26,
    0.07,
  );
  for (let x = -0.08; x <= 0.08; x += 0.04)
    add(
      new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.01), dark),
      x,
      0.25,
      0.195,
    );
  // Exhaust stack.
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 12), dark),
    0.08,
    0.36,
    0.12,
  );
  // Cab with windows and a roll cage.
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.17, 0.2), paint),
    0,
    0.31,
    -0.17,
  );
  for (const [w, d, x, z] of [
    [0.22, 0.01, 0, -0.065],
    [0.22, 0.01, 0, -0.275],
    [0.01, 0.16, -0.131, -0.17],
    [0.01, 0.16, 0.131, -0.17],
  ])
    add(new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), glass), x, 0.33, z);
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.025, 0.22), dark),
    0,
    0.405,
    -0.17,
  );
  // Push arms and the curved blade with hazard stripes.
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 0.035, 0.24),
      yellow,
    );
    arm.rotation.x = 0.25;
    add(arm, side * 0.2, 0.12, 0.27);
  }
  const blade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.4, 0.62, 32, 1, true, -0.35, 0.7),
    yellow,
  );
  blade.material.side = THREE.DoubleSide;
  blade.rotation.z = Math.PI / 2;
  blade.scale.set(1, 1, 1);
  add(blade, 0, 0.13, 0.02);
  for (let x = -0.24; x <= 0.24; x += 0.12)
    add(
      new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.012), dark),
      x,
      0.2,
      0.4,
    );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.018, 0.04), metal),
    0,
    0.01,
    0.395,
  );
  // Ripper at the back.
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.04, 0.05), dark),
    0,
    0.14,
    -0.33,
  );
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.14, 0.03), metal),
    0,
    0.08,
    -0.36,
  );
  return dozer;
}

/**
 * The UAV (#589): a long-endurance strike drone in the MALE class. A turned
 * fuselage with a bulged satellite-dish hump over the nose, team-painted along
 * its back, dark panel rings, long tapered wings with upturned winglets and
 * team-painted tips, a V-tail over a small ventral fin, a three-blade pusher
 * propeller, a gimballed sensor turret under the chin and four small missiles
 * on pylons under the wings (its munitions). Front is +Z; about 1 unit across
 * the wings.
 */
export function buildUav() {
  const paint = material("Uav_Paint", 0x4a7d9a, { roughness: 0.4 });
  const hull = material("Uav_Hull", 0xc9cfd1, { roughness: 0.42 });
  const dark = material("Uav_Dark", 0x2b3336, { roughness: 0.6 });
  const trim = material("Uav_Trim", 0x6f7a7e, { roughness: 0.5 });
  const metal = material("Uav_Metal", 0xa9b2b6, {
    roughness: 0.28,
    metalness: 0.85,
  });
  const glass = material("Uav_Glass", 0x0d1418, {
    roughness: 0.05,
    metalness: 0.6,
  });
  const lens = material("Uav_Lens", 0x6fd3ff, {
    emissive: 0x2aa8e0,
    emissiveIntensity: 0.9,
  });
  const warhead = material("Uav_Warhead", 0x5f5d36, { roughness: 0.48 });
  const red = material("Uav_Red", 0xff4a2a, {
    emissive: 0xff2a10,
    emissiveIntensity: 1.1,
  });
  const green = material("Uav_Green", 0x3dff7a, {
    emissive: 0x18e05a,
    emissiveIntensity: 1.1,
  });

  const uav = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    uav.add(mesh);
    return mesh;
  };
  const height = 0.13;

  // Fuselage: a turned profile along Z, slim at the tail and full under the
  // nose hump. Lathe turns around Y, so it is laid along Z afterwards.
  const profile = [
    [0, -0.34],
    [0.018, -0.33],
    [0.03, -0.27],
    [0.042, -0.12],
    [0.05, 0.02],
    [0.056, 0.15],
    [0.052, 0.24],
    [0.04, 0.3],
    [0.02, 0.34],
    [0, 0.35],
  ].map(([r, z]) => new THREE.Vector2(r, z));
  const bodyGeometry = new THREE.LatheGeometry(profile, 28);
  bodyGeometry.rotateX(Math.PI / 2);
  add(new THREE.Mesh(bodyGeometry, hull), 0, height, 0).scale.set(1, 0.9, -1);
  // Team paint along the back: a flattened strip from nose to tail.
  const spine = add(
    new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.46, 6, 16), paint),
    0,
    height + 0.035,
    -0.01,
  );
  spine.rotation.x = Math.PI / 2;
  spine.scale.set(1.4, 0.55, 1);
  // Satellite-dish hump over the nose, and dark panel rings round the body.
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 16), hull),
    0,
    height + 0.03,
    0.2,
  ).scale.set(1, 0.75, 1.5);
  for (const z of [-0.2, -0.06, 0.1])
    add(
      new THREE.Mesh(
        new THREE.TorusGeometry(0.047 + z * 0.02, 0.0035, 6, 28),
        dark,
      ),
      0,
      height,
      z,
    );

  // Long tapered wings, a little behind the middle, with team-painted tips
  // and upturned winglets.
  for (const side of [-1, 1]) {
    const wing = plate(
      [
        [side * 0.04, 0.05],
        [side * 0.46, 0.0],
        [side * 0.47, -0.035],
        [side * 0.04, -0.07],
      ],
      0.014,
      hull,
      0.004,
    );
    add(wing, 0, height + 0.02, 0);
    const tip = plate(
      [
        [side * 0.4, 0.008],
        [side * 0.47, 0.0],
        [side * 0.475, -0.035],
        [side * 0.4, -0.04],
      ],
      0.016,
      paint,
      0.004,
    );
    add(tip, 0, height + 0.019, 0);
    const winglet = add(
      new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.05, 0.035), trim),
      side * 0.475,
      height + 0.045,
      -0.018,
    );
    winglet.rotation.z = -side * 0.2;
    // Two missiles on pylons under each wing.
    for (const offset of [0.16, 0.25]) {
      const x = side * offset;
      add(
        new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.02, 0.05), trim),
        x,
        height + 0.005,
        -0.01,
      );
      const tube = add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.008, 0.1, 10),
          metal,
        ),
        x,
        height - 0.012,
        -0.01,
      );
      tube.rotation.x = Math.PI / 2;
      const nose = add(
        new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.022, 10), warhead),
        x,
        height - 0.012,
        0.051,
      );
      nose.rotation.x = Math.PI / 2;
      for (const fin of [0, 1]) {
        const f = add(
          new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.002, 0.014), dark),
          x,
          height - 0.012,
          -0.055,
        );
        f.rotation.z = fin * (Math.PI / 2);
      }
    }
  }
  // Navigation lights on the wing tips.
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), red),
    -0.47,
    height + 0.03,
    -0.015,
  );
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), green),
    0.47,
    height + 0.03,
    -0.015,
  );

  // V-tail over a small ventral fin.
  for (const side of [-1, 1]) {
    const fin = plate(
      [
        [0, -0.22],
        [side * 0.16, -0.27],
        [side * 0.165, -0.31],
        [0, -0.3],
      ],
      0.01,
      hull,
      0.003,
    );
    fin.rotation.z = side * 0.75;
    add(fin, 0, height + 0.02, 0);
  }
  add(
    new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.05, 0.06), trim),
    0,
    height - 0.045,
    -0.27,
  );

  // Pusher propeller: a spinner and three blades behind the tail.
  const spinner = add(
    new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.045, 14), metal),
    0,
    height,
    -0.365,
  );
  spinner.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 3; i++) {
    const blade = add(
      new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.014, 0.01), dark),
      0,
      height,
      -0.355,
    );
    blade.rotation.z = (i * Math.PI * 2) / 3;
  }

  // Gimballed sensor turret under the chin, with a glowing lens forward.
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.02, 12), trim),
    0,
    height - 0.045,
    0.21,
  );
  add(
    new THREE.Mesh(new THREE.SphereGeometry(0.03, 18, 14), dark),
    0,
    height - 0.07,
    0.21,
  );
  add(
    new THREE.Mesh(new THREE.CircleGeometry(0.013, 16), lens),
    0,
    height - 0.07,
    0.241,
  );
  add(
    new THREE.Mesh(new THREE.CircleGeometry(0.008, 12), glass),
    0.015,
    height - 0.062,
    0.237,
  );
  return uav;
}

/**
 * The Troop Transport (#392): an open-topped military jeep. A team-painted
 * body and hood with a dark chassis, four wheels with a spare on the back, a
 * windshield and a roll bar behind the cab, and an open bed with two benches
 * for the four Sentinels. Front is +Z; about 1 unit long.
 */
export function buildTroopTransport() {
  const paint = material("Jeep_Paint", 0x4a7d9a, { roughness: 0.45 });
  const olive = material("Jeep_Olive", 0x5f6b45, { roughness: 0.7 });
  const dark = material("Jeep_Dark", 0x232a2c, { roughness: 0.75 });
  const rubber = material("Jeep_Rubber", 0x14181a, { roughness: 0.9 });
  const steel = material("Jeep_Steel", 0x8d979a, {
    roughness: 0.4,
    metalness: 0.5,
  });
  const glass = material("Jeep_Glass", 0x8fc4d6, {
    roughness: 0.08,
    metalness: 0.2,
    transparent: true,
    opacity: 0.7,
  });
  const jeep = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    jeep.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z) =>
    add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);

  // Chassis and floor.
  box(0.4, 0.04, 0.86, dark, 0, 0.09, 0);
  // Hood and front fenders in team paint, with a dark grille.
  box(0.34, 0.1, 0.3, paint, 0, 0.17, 0.28);
  box(0.4, 0.035, 0.22, paint, 0, 0.23, 0.3);
  box(0.3, 0.07, 0.015, dark, 0, 0.17, 0.44);
  // Cab sides and the open bed's side walls, olive.
  for (const side of [-1, 1]) {
    box(0.025, 0.1, 0.62, olive, side * 0.2, 0.18, -0.12);
    box(0.025, 0.13, 0.17, olive, side * 0.2, 0.195, 0.1);
  }
  box(0.4, 0.1, 0.025, olive, 0, 0.18, -0.43);
  // Windshield, tilted back, with a dark frame.
  const shield = box(0.34, 0.1, 0.012, glass, 0, 0.3, 0.14);
  shield.rotation.x = -0.35;
  box(0.36, 0.014, 0.02, dark, 0, 0.35, 0.125);
  // Two benches for four Sentinels, facing in.
  for (const z of [-0.05, -0.28])
    for (const side of [-1, 1])
      box(0.07, 0.06, 0.18, dark, side * 0.13, 0.15, z);
  // Roll bar behind the cab.
  for (const side of [-1, 1])
    box(0.014, 0.17, 0.014, steel, side * 0.17, 0.27, 0.0);
  box(0.36, 0.014, 0.014, steel, 0, 0.355, 0.0);
  // Team stripe across the hood.
  box(0.1, 0.004, 0.3, olive, 0, 0.2515, 0.3);
  // Wheels and a spare on the tailgate.
  for (const side of [-1, 1])
    for (const z of [0.28, -0.27]) {
      const wheel = add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.075, 0.075, 0.06, 22),
          rubber,
        ),
        side * 0.235,
        0.075,
        z,
      );
      wheel.rotation.z = Math.PI / 2;
      const hub = add(
        new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, 0.064, 14),
          steel,
        ),
        side * 0.236,
        0.075,
        z,
      );
      hub.rotation.z = Math.PI / 2;
    }
  const spare = add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 20), rubber),
    0,
    0.2,
    -0.47,
  );
  spare.rotation.x = Math.PI / 2;
  // Headlights.
  for (const side of [-1, 1])
    add(
      new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), steel),
      side * 0.12,
      0.2,
      0.445,
    );
  return jeep;
}

/**
 * The Observation Tower (#351): a tall, slim lattice watchtower on a
 * concrete pad, an enclosed lookout cabin with dark windows and a lens on a
 * mount, under a pitched roof in team paint. No guns.
 */
export function buildObservationTower() {
  const paint = material("Watch_Paint", 0x4a7d9a, { roughness: 0.5 });
  const steel = material("Watch_Steel", 0x6b7478, {
    roughness: 0.45,
    metalness: 0.5,
  });
  const dark = material("Watch_Dark", 0x2b3235, { roughness: 0.7 });
  const concrete = material("Watch_Concrete", 0x8d8a80, { roughness: 0.9 });
  const glass = material("Watch_Glass", 0x1b2628, {
    roughness: 0.1,
    metalness: 0.3,
  });
  const lens = material("Watch_Lens", 0xbfe7ff, {
    roughness: 0.05,
    emissive: 0x2a5d7a,
  });
  const tower = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    tower.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z) =>
    add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);
  box(0.62, 0.05, 0.62, concrete, 0, 0.025, 0);
  // Four splayed legs and three rings of braces.
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const leg = box(0.035, 1.0, 0.035, steel, sx * 0.17, 0.52, sz * 0.17);
    leg.rotation.z = sx * -0.09;
    leg.rotation.x = sz * 0.09;
  }
  for (const [y, half] of [
    [0.25, 0.21],
    [0.55, 0.17],
    [0.85, 0.13],
  ])
    for (const side of [-1, 1]) {
      box(half * 2, 0.02, 0.02, dark, 0, y, side * half);
      box(0.02, 0.02, half * 2, dark, side * half, y, 0);
    }
  // Lookout cabin with a window band and a lens facing out.
  box(0.36, 0.2, 0.36, steel, 0, 1.12, 0);
  box(0.37, 0.07, 0.37, glass, 0, 1.15, 0);
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.08, 14), lens),
    0,
    1.15,
    0.2,
  ).rotation.x = Math.PI / 2;
  // Pitched roof in team paint.
  const roof = add(
    new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.18, 4), paint),
    0,
    1.31,
    0,
  );
  roof.rotation.y = Math.PI / 4;
  return tower;
}
/**
 * The Crystal Extractor (#350): a squat drilling rig on a team-painted base
 * plate, a steel housing, a lattice derrick with its drill bit down, and a
 * hopper heaped with green crystals. About one tile wide.
 */
export function buildCrystalExtractor() {
  const paint = material("Extractor_Paint", 0x4a7d9a, { roughness: 0.5 });
  const steel = material("Extractor_Steel", 0x7d878b, {
    roughness: 0.45,
    metalness: 0.5,
  });
  const dark = material("Extractor_Dark", 0x2b3235, { roughness: 0.7 });
  const brass = material("Extractor_Brass", 0xc9a13b, {
    roughness: 0.35,
    metalness: 0.7,
  });
  const crystal = material("Extractor_Crystal", 0x6fe3a1, {
    roughness: 0.15,
    emissive: 0x1f7a4a,
  });
  const rig = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    rig.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z) =>
    add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);
  // Base plate in team paint, with a dark skirt.
  box(0.9, 0.06, 0.9, dark, 0, 0.03, 0);
  box(0.84, 0.04, 0.84, paint, 0, 0.08, 0);
  // Housing and its roof.
  box(0.46, 0.26, 0.4, steel, -0.1, 0.23, -0.08);
  box(0.5, 0.04, 0.44, dark, -0.1, 0.38, -0.08);
  // Lattice derrick: four legs and two rings, over the drill.
  for (const [x, z] of [
    [0.12, 0.12],
    [0.32, 0.12],
    [0.12, 0.32],
    [0.32, 0.32],
  ]) {
    const leg = box(0.025, 0.62, 0.025, dark, x, 0.4, z);
    leg.rotation.x = (z - 0.22) * -0.4;
    leg.rotation.z = (x - 0.22) * 0.4;
  }
  for (const y of [0.35, 0.6]) box(0.22, 0.02, 0.22, dark, 0.22, y, 0.22);
  // Drill string and bit.
  box(0.03, 0.6, 0.03, steel, 0.22, 0.4, 0.22);
  add(
    new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 10), brass),
    0.22,
    0.12,
    0.22,
  ).rotation.x = Math.PI;
  // Crystal hopper beside the housing.
  box(0.22, 0.12, 0.2, steel, -0.24, 0.16, 0.26);
  for (const [x, z, h] of [
    [-0.28, 0.24, 0.12],
    [-0.2, 0.3, 0.1],
    [-0.24, 0.2, 0.08],
  ])
    add(
      new THREE.Mesh(new THREE.OctahedronGeometry(h * 0.6), crystal),
      x,
      0.26,
      z,
    );
  return rig;
}

/**
 * The Attack Dog (#423): a lean shepherd-like dog in mid-stride, brown with
 * a darker saddle, and a harness in team paint. Built facing +Z like the
 * other units, about a third of a tile long.
 */
export function buildAttackDog() {
  const paint = material("Dog_Paint", 0x4a7d9a, { roughness: 0.5 });
  const coat = material("Dog_Coat", 0x8a6a46, { roughness: 0.85 });
  const saddle = material("Dog_Saddle", 0x3b2c20, { roughness: 0.85 });
  const nose = material("Dog_Nose", 0x141414, { roughness: 0.4 });
  const dog = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    dog.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z) =>
    add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);
  // Body: chest higher than the hips, with a dark saddle on the back.
  const body = box(0.13, 0.11, 0.36, coat, 0, 0.2, 0);
  body.rotation.x = -0.08;
  box(0.135, 0.03, 0.22, saddle, 0, 0.26, -0.03);
  // Harness in team paint around the chest.
  box(0.145, 0.12, 0.05, paint, 0, 0.205, 0.09);
  box(0.03, 0.02, 0.2, paint, 0, 0.27, 0.0);
  // Neck and head, held high, with a long snout and upright ears.
  const neck = box(0.08, 0.12, 0.08, coat, 0, 0.29, 0.17);
  neck.rotation.x = 0.5;
  box(0.1, 0.09, 0.11, coat, 0, 0.36, 0.22);
  box(0.06, 0.05, 0.1, coat, 0, 0.34, 0.31);
  box(0.03, 0.025, 0.02, nose, 0, 0.355, 0.36);
  for (const side of [-1, 1]) {
    const ear = add(
      new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.07, 6), saddle),
      side * 0.035,
      0.43,
      0.2,
    );
    ear.rotation.z = side * -0.2;
  }
  // Legs in mid-stride.
  for (const [x, z, swing] of [
    [-0.045, 0.12, 0.35],
    [0.045, 0.12, -0.25],
    [-0.045, -0.13, -0.3],
    [0.045, -0.13, 0.3],
  ]) {
    const leg = box(0.035, 0.17, 0.04, coat, x, 0.09, z);
    leg.rotation.x = swing;
  }
  // Tail, raised behind.
  const tail = box(0.025, 0.025, 0.14, saddle, 0, 0.27, -0.22);
  tail.rotation.x = 0.6;
  return dog;
}

/**
 * The Engineer (#142): an unarmed figure in a team-painted work vest and
 * hard hat, a tool bag on its back and a wrench in hand, walking. Built
 * facing +Z like the other units, a little shorter than a Sentinel.
 */
export function buildEngineer() {
  const paint = material("Engineer_Paint", 0x4a7d9a, { roughness: 0.55 });
  const cloth = material("Engineer_Cloth", 0x5b5a4c, { roughness: 0.85 });
  const skin = material("Engineer_Skin", 0xc8946c, { roughness: 0.7 });
  const hat = material("Engineer_Hat", 0xe0b532, { roughness: 0.4 });
  const leather = material("Engineer_Leather", 0x4a3424, { roughness: 0.8 });
  const steel = material("Engineer_Steel", 0x9aa3a8, {
    roughness: 0.35,
    metalness: 0.7,
  });
  const man = new THREE.Group();
  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z);
    man.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z) =>
    add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z);
  // Legs in mid-stride, boots below.
  for (const [x, swing] of [
    [-0.045, 0.3],
    [0.045, -0.3],
  ]) {
    const leg = box(0.06, 0.24, 0.07, cloth, x, 0.14, 0);
    leg.rotation.x = swing;
    box(0.065, 0.04, 0.1, leather, x, 0.025, Math.sin(swing) * 0.07);
  }
  // Torso in a team-painted vest with a pale reflective band.
  box(0.16, 0.2, 0.1, cloth, 0, 0.36, 0);
  box(0.168, 0.15, 0.108, paint, 0, 0.375, 0);
  box(0.17, 0.025, 0.11, material("Engineer_Band", 0xd8d8c8, {}), 0, 0.38, 0);
  // Tool bag on the back.
  box(0.12, 0.13, 0.06, leather, 0, 0.37, -0.085);
  // Arms: one swinging, one holding a wrench forward.
  const left = box(0.045, 0.19, 0.05, cloth, -0.105, 0.35, 0.01);
  left.rotation.x = -0.35;
  const right = box(0.045, 0.19, 0.05, cloth, 0.105, 0.36, 0.05);
  right.rotation.x = 0.7;
  const wrench = box(0.025, 0.025, 0.15, steel, 0.105, 0.3, 0.15);
  wrench.rotation.x = 0.2;
  box(0.05, 0.03, 0.03, steel, 0.105, 0.31, 0.225);
  // Head under a yellow hard hat with a brim.
  add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), skin), 0, 0.51, 0);
  add(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.058, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      hat,
    ),
    0,
    0.53,
    0,
  );
  add(
    new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 16), hat),
    0,
    0.53,
    0.01,
  );
  return man;
}

export const PROCEDURAL = {
  drone: buildDrone,
  artillery: buildArtillery,
  aircraft: buildAircraft,
  recon: buildRecon,
  bulldozer: buildBulldozer,
  turret: buildTurret,
  "sniper-tower": buildSniperTower,
  uav: buildUav,
  "troop-transport": buildTroopTransport,
  "observation-tower": buildObservationTower,
  "crystal-extractor": buildCrystalExtractor,
  "attack-dog": buildAttackDog,
  engineer: buildEngineer,
  "pine-0": () => buildConifer(101, 1.38, 0.52),
  "pine-1": () => buildConifer(207, 1.24, 0.55),
  "pine-2": () => buildConifer(313, 1.48, 0.48),
  "pine-3": () => buildConifer(419, 1.14, 0.53),
  "scrub-0": () => buildScrub(521),
  "scrub-1": () => buildScrub(631),
  "granite-0": () => buildGraniteRock(701, 1.0, 0.52, 0.78),
  "granite-1": () => buildGraniteRock(719, 0.94, 0.48, 0.84),
  "granite-2": () => buildGraniteRock(733, 1.06, 0.56, 0.76),
  "granite-3": () => buildGraniteRock(751, 0.88, 0.44, 0.74),
  "granite-4": () => buildGraniteRock(769, 1.02, 0.5, 0.86),
  "granite-5": () => buildGraniteRock(787, 0.92, 0.46, 0.72),
};

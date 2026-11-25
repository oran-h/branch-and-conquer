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

export const PROCEDURAL = {
  drone: buildDrone,
  recon: buildRecon,
  bulldozer: buildBulldozer,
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

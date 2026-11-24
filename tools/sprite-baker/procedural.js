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
};

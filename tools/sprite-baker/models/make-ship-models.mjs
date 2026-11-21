// Writes the two original models for the Port and the Gunboat:
//   node tools/sprite-baker/models/make-ship-models.mjs
// They are made of simple solids (prisms, boxes, cylinders) with named
// materials, so the baker can paint `Hull_Paint` / `Roof_Paint` in a team's
// color. The output is deterministic: the same script gives the same bytes.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

const MATERIALS = {
  Hull_Paint: [0.18, 0.5, 0.86],
  Roof_Paint: [0.18, 0.5, 0.86],
  Steel: [0.46, 0.5, 0.54],
  Dark_Steel: [0.2, 0.22, 0.25],
  Deck: [0.5, 0.4, 0.3],
  Foam: [0.82, 0.92, 0.96],
  Concrete: [0.62, 0.6, 0.56],
  Brick: [0.62, 0.55, 0.46],
  Crate: [0.68, 0.5, 0.26],
  Warning: [0.92, 0.72, 0.18],
  Glass: [0.35, 0.55, 0.65],
};

class Builder {
  parts = new Map(); // material -> { pos, nor, idx }

  /** A convex solid: `ring` is a polygon in the XZ plane, from y0 to y1. */
  prism(material, ring, y0, y1, { smooth = false, scaleTop = 1 } = {}) {
    const top = ring.map(([x, z]) => [x * scaleTop, y1, z * scaleTop]);
    const bottom = ring.map(([x, z]) => [x, y0, z]);
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const part = this.part(material);
    const n = ring.length;
    // Side quads.
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const quad = [bottom[i], bottom[j], top[j], top[i]];
      const mid = [
        (ring[i][0] + ring[j][0]) / 2 - cx,
        (ring[i][1] + ring[j][1]) / 2 - cz,
      ];
      let normal = faceNormal(quad[0], quad[1], quad[2]);
      if (normal[0] * mid[0] + normal[2] * mid[1] < 0) quad.reverse();
      normal = faceNormal(quad[0], quad[1], quad[2]);
      const normals = smooth
        ? quad.map((p) => norm([p[0] - cx, 0, p[2] - cz]))
        : quad.map(() => normal);
      emit(part, quad, normals);
    }
    for (const [face, up] of [
      [top, 1],
      [bottom, -1],
    ]) {
      for (let i = 1; i < n - 1; i++) {
        let tri = [face[0], face[i], face[i + 1]];
        if (faceNormal(...tri)[1] * up < 0) tri = [tri[0], tri[2], tri[1]];
        emit(
          part,
          tri,
          tri.map(() => [0, up, 0]),
        );
      }
    }
  }

  box(material, [cx, cy, cz], [sx, sy, sz]) {
    this.prism(
      material,
      [
        [cx - sx / 2, cz - sz / 2],
        [cx + sx / 2, cz - sz / 2],
        [cx + sx / 2, cz + sz / 2],
        [cx - sx / 2, cz + sz / 2],
      ],
      cy - sy / 2,
      cy + sy / 2,
    );
  }

  cylinder(material, [cx, cz], radius, y0, y1, sides = 14) {
    const ring = Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * Math.PI * 2;
      return [cx + Math.cos(a) * radius, cz + Math.sin(a) * radius];
    });
    this.prism(material, ring, y0, y1, { smooth: true });
  }

  /** A solid along Z: `profile` is a polygon in XY, from z0 to z1. */
  beam(material, profile, z0, z1) {
    const part = this.part(material);
    const n = profile.length;
    const cx = profile.reduce((s, p) => s + p[0], 0) / n;
    const cy = profile.reduce((s, p) => s + p[1], 0) / n;
    const near = profile.map(([x, y]) => [x, y, z0]);
    const far = profile.map(([x, y]) => [x, y, z1]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      let quad = [near[i], near[j], far[j], far[i]];
      const mid = [
        (profile[i][0] + profile[j][0]) / 2 - cx,
        (profile[i][1] + profile[j][1]) / 2 - cy,
      ];
      const f = faceNormal(quad[0], quad[1], quad[2]);
      if (f[0] * mid[0] + f[1] * mid[1] < 0) quad = quad.reverse();
      const normal = faceNormal(quad[0], quad[1], quad[2]);
      emit(
        part,
        quad,
        quad.map(() => normal),
      );
    }
    for (const [face, dir] of [
      [near, -1],
      [far, 1],
    ]) {
      for (let i = 1; i < n - 1; i++) {
        let tri = [face[0], face[i], face[i + 1]];
        if (faceNormal(...tri)[2] * dir < 0) tri = [tri[0], tri[2], tri[1]];
        emit(
          part,
          tri,
          tri.map(() => [0, 0, dir]),
        );
      }
    }
  }

  part(material) {
    if (!this.parts.has(material))
      this.parts.set(material, { pos: [], nor: [], idx: [] });
    return this.parts.get(material);
  }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (v) => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const faceNormal = (a, b, c) => norm(cross(sub(b, a), sub(c, a)));

/** Adds a convex polygon (as a fan) with the given vertex normals. */
function emit(part, points, normals) {
  const base = part.pos.length / 3;
  points.forEach((p, i) => {
    part.pos.push(...p);
    part.nor.push(...normals[i]);
  });
  for (let i = 1; i < points.length - 1; i++)
    part.idx.push(base, base + i, base + i + 1);
}

/** Packs the builder into a binary glTF. */
function glb(builder) {
  const names = [...builder.parts.keys()];
  const chunks = [];
  const bufferViews = [],
    accessors = [],
    primitives = [],
    materials = [];
  let offset = 0;
  const push = (bytes, target) => {
    const pad = (4 - (bytes.byteLength % 4)) % 4;
    chunks.push(
      new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    if (pad) chunks.push(new Uint8Array(pad));
    bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: bytes.byteLength,
      target,
    });
    offset += bytes.byteLength + pad;
    return bufferViews.length - 1;
  };
  for (const name of names) {
    const part = builder.parts.get(name);
    const pos = new Float32Array(part.pos),
      nor = new Float32Array(part.nor),
      idx = new Uint32Array(part.idx);
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i + k]);
        max[k] = Math.max(max[k], pos[i + k]);
      }
    const a = accessors.length;
    accessors.push(
      {
        bufferView: push(pos, 34962),
        componentType: 5126,
        count: pos.length / 3,
        type: "VEC3",
        min,
        max,
      },
      {
        bufferView: push(nor, 34962),
        componentType: 5126,
        count: nor.length / 3,
        type: "VEC3",
      },
      {
        bufferView: push(idx, 34963),
        componentType: 5125,
        count: idx.length,
        type: "SCALAR",
      },
    );
    const [r, g, b] = MATERIALS[name];
    materials.push({
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [r, g, b, 1],
        metallicFactor: 0,
        roughnessFactor: 0.85,
      },
    });
    primitives.push({
      attributes: { POSITION: a, NORMAL: a + 1 },
      indices: a + 2,
      material: materials.length - 1,
    });
  }
  const json = {
    asset: { version: "2.0", generator: "make-ship-models.mjs" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "Model", mesh: 0 }],
    meshes: [{ name: "Model", primitives }],
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  let text = JSON.stringify(json);
  text += " ".repeat((4 - (text.length % 4)) % 4);
  const jsonBytes = new TextEncoder().encode(text);
  const total = 12 + 8 + jsonBytes.length + 8 + offset;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  let p = 20 + jsonBytes.length;
  view.setUint32(p, offset, true);
  view.setUint32(p + 4, 0x004e4942, true);
  p += 8;
  for (const chunk of chunks) {
    out.set(chunk, p);
    p += chunk.length;
  }
  return out;
}

/** A hull outline, bow towards +Z: half-widths along the length. */
function hullRing(length, beam, bowShare = 0.3, sternRound = 0.1) {
  const l = length / 2,
    w = beam / 2,
    bow = l - length * bowShare;
  return [
    [0, l],
    [w * 0.55, l - length * bowShare * 0.45],
    [w, bow],
    [w, -l + length * sternRound],
    [w * 0.82, -l],
    [-w * 0.82, -l],
    [-w, -l + length * sternRound],
    [-w, bow],
    [-w * 0.55, l - length * bowShare * 0.45],
  ];
}

// ---- Gunboat: a patrol gunboat, bow towards +Z, 3.0 long ----
function gunboat() {
  const b = new Builder();
  // Foam around the waterline, then the dark lower hull, then the painted hull.
  b.prism("Foam", hullRing(3.15, 1.2, 0.34, 0.12), 0, 0.03);
  b.prism("Dark_Steel", hullRing(3.0, 0.98, 0.32, 0.1), 0.03, 0.2);
  b.prism("Hull_Paint", hullRing(3.0, 1.06, 0.32, 0.1), 0.2, 0.46);
  // Deck, forecastle and stern deck.
  b.prism("Deck", hullRing(2.84, 0.9, 0.3, 0.09), 0.46, 0.5);
  // Bridge house with windows and roof.
  b.box("Steel", [0, 0.72, -0.35], [0.7, 0.44, 0.9]);
  b.box("Glass", [0, 0.78, 0.12], [0.58, 0.16, 0.06]);
  b.box("Hull_Paint", [0, 0.98, -0.38], [0.78, 0.07, 0.98]);
  b.box("Dark_Steel", [0, 1.1, -0.45], [0.34, 0.16, 0.34]);
  // Mast and radar.
  b.cylinder("Dark_Steel", [0, -0.5], 0.035, 1.1, 1.75, 8);
  b.box("Steel", [0, 1.7, -0.5], [0.5, 0.05, 0.08]);
  // Main gun turret on the foredeck, barrel along +Z.
  b.cylinder("Steel", [0, 0.92], 0.3, 0.5, 0.74, 16);
  b.cylinder("Hull_Paint", [0, 0.92], 0.24, 0.74, 0.82, 16);
  b.beam(
    "Dark_Steel",
    [
      [-0.045, 0.7],
      [0.045, 0.7],
      [0.045, 0.78],
      [-0.045, 0.78],
    ],
    1.05,
    1.95,
  );
  b.beam(
    "Dark_Steel",
    [
      [-0.07, 0.68],
      [0.07, 0.68],
      [0.07, 0.8],
      [-0.07, 0.8],
    ],
    1.05,
    1.3,
  );
  // A small gun on the stern, and rails.
  b.cylinder("Steel", [0, -1.2], 0.17, 0.5, 0.64, 12);
  b.beam(
    "Dark_Steel",
    [
      [-0.03, 0.58],
      [0.03, 0.58],
      [0.03, 0.64],
      [-0.03, 0.64],
    ],
    -1.2,
    -0.7,
  );
  for (const side of [-1, 1])
    b.box("Steel", [side * 0.43, 0.56, 0.1], [0.04, 0.1, 2.0]);
  // A warning stripe on the bridge house.
  b.box("Warning", [0, 0.5, -0.35], [0.74, 0.04, 0.94]);
  return glb(b);
}

// ---- Port: a quay with a warehouse and a crane, 3.0 across ----
function port() {
  const b = new Builder();
  const slab = (c, s) => b.box("Concrete", c, s);
  slab([0, 0.06, 0], [3.0, 0.12, 3.0]);
  slab([0, 0.14, 0.0], [2.8, 0.05, 2.8]);
  // The water side is +Z: a quay edge strip with bollards.
  b.box("Dark_Steel", [0, 0.2, 1.38], [2.8, 0.1, 0.1]);
  for (const x of [-1.0, 0, 1.0])
    b.cylinder("Dark_Steel", [x, 1.15], 0.07, 0.17, 0.32, 8);
  // Warehouse (team roof).
  b.box("Brick", [-0.55, 0.62, -0.7], [1.5, 0.9, 1.1]);
  b.beam(
    "Roof_Paint",
    [
      [-1.4, 1.07],
      [0.3, 1.07],
      [-0.55, 1.5],
    ],
    -1.35,
    -0.05,
  );
  b.box("Steel", [-0.55, 0.45, -0.1], [0.62, 0.55, 0.06]);
  b.box("Warning", [-0.55, 0.15, -0.14], [0.66, 0.06, 0.04]);
  // Crane: a tower at the corner with a jib reaching over the water.
  b.box("Dark_Steel", [0.95, 0.16, 0.5], [0.8, 0.08, 0.8]);
  b.box("Steel", [0.95, 0.85, 0.5], [0.16, 1.4, 0.16]);
  b.box("Warning", [0.95, 1.52, 0.5], [0.3, 0.2, 0.3]);
  b.box("Steel", [0.95, 1.6, 0.95], [0.1, 0.1, 1.1]);
  b.box("Dark_Steel", [0.95, 1.3, 1.45], [0.04, 0.5, 0.04]);
  b.box("Warning", [0.95, 1.03, 1.45], [0.16, 0.12, 0.16]);
  // Crates and a container stack.
  b.box("Crate", [0.45, 0.28, -0.85], [0.42, 0.32, 0.42]);
  b.box("Crate", [0.95, 0.28, -0.9], [0.4, 0.32, 0.4]);
  b.box("Crate", [0.7, 0.58, -0.88], [0.4, 0.28, 0.4]);
  b.box("Roof_Paint", [-0.35, 0.28, 0.6], [0.9, 0.32, 0.38]);
  b.box("Steel", [-0.35, 0.28, 0.6], [0.92, 0.02, 0.4]);
  return glb(b);
}

await writeFile(path.join(here, "gunboat.glb"), gunboat());
await writeFile(path.join(here, "port.glb"), port());
console.log("wrote gunboat.glb and port.glb");

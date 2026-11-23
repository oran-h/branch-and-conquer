// Builds simple original models (prisms, boxes, cylinders, lofts) as binary
// glTF for the sprite baker. Each part is grouped by a named material, so a
// sheet can paint one material in a team's color. The output is deterministic:
// the same calls give the same bytes. First written for the Gunboat and Port
// (#312); the Attack Helicopter (#328) uses it through
// make-helicopter-model.mjs.

export class Builder {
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

  /**
   * A solid along Z through cross-sections: each `section` is { z, ring }, a
   * convex polygon in XY with the same number of points in every section,
   * listed in order of increasing z. The ends are capped.
   */
  loft(material, sections) {
    const part = this.part(material);
    const rings = sections.map(({ z, ring }) =>
      ring.map(([x, y]) => [x, y, z]),
    );
    const n = rings[0].length;
    for (let s = 0; s < rings.length - 1; s++) {
      const a = rings[s],
        b = rings[s + 1];
      const centre = [0, 1].map((k) => a.reduce((sum, p) => sum + p[k], 0) / n);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        let quad = [a[i], a[j], b[j], b[i]];
        const mid = [
          (a[i][0] + a[j][0]) / 2 - centre[0],
          (a[i][1] + a[j][1]) / 2 - centre[1],
        ];
        let normal = faceNormal(quad[0], quad[1], quad[2]);
        if (normal[0] * mid[0] + normal[1] * mid[1] < 0) quad = quad.reverse();
        normal = faceNormal(quad[0], quad[1], quad[2]);
        emit(
          part,
          quad,
          quad.map(() => normal),
        );
      }
    }
    for (const [face, dir] of [
      [rings[0], -1],
      [rings[rings.length - 1], 1],
    ])
      for (let i = 1; i < n - 1; i++) {
        let tri = [face[0], face[i], face[i + 1]];
        if (faceNormal(...tri)[2] * dir < 0) tri = [tri[0], tri[2], tri[1]];
        emit(
          part,
          tri,
          tri.map(() => faceNormal(...tri)),
        );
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

/**
 * Packs the builder into a binary glTF, as one node named "Model". Each entry
 * of `extra` (name -> another Builder) becomes a further node of that name, so
 * a sheet can hide it with `hide` while it still counts in the bake's fit.
 */
export function glb(builder, palette, generator, extra = {}) {
  const chunks = [];
  const bufferViews = [],
    accessors = [],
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
  const meshes = [];
  for (const [mesh, source] of [["Model", builder], ...Object.entries(extra)]) {
    const primitives = [];
    meshes.push({ name: mesh, primitives });
    for (const [name, part] of source.parts) {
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
      const [r, g, b] = palette[name];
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
  }
  const json = {
    asset: { version: "2.0", generator },
    scene: 0,
    scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map(({ name }, i) => ({ name, mesh: i })),
    meshes,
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

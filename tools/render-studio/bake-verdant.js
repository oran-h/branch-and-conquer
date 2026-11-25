import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  buildGraniteFormation,
  createGraniteRockMaterial,
} from "./assets-3d.js";
import { fbm } from "./terrain.js";

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function loadTex(loader, url, isColor = true, repeat = 1) {
  const tex = loader.load(url);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Generates a subtle procedural water ripple normal map for PBR river reflections. */
function createWaterNormalMap() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext("2d");
  const img = c.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const dx =
        Math.cos(u * 4 + Math.sin(v * 3) * 0.8) * 0.45 +
        Math.cos(u * 9 - v * 6) * 0.25;
      const dy =
        Math.sin(v * 5 + Math.cos(u * 4) * 0.7) * 0.45 +
        Math.sin(v * 11 + u * 5) * 0.25;
      const o = (y * size + x) * 4;
      d[o] = Math.round((dx * 0.35 + 0.5) * 255);
      d[o + 1] = Math.round((dy * 0.35 + 0.5) * 255);
      d[o + 2] = 240;
      d[o + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 10);
  return tex;
}

/** Distance from (x, z) to a quadratic Bezier road segment in tile coordinates. */
function distToQuad(x, z, p0, p1, p2) {
  let minD = 1e9;
  const steps = 72;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const bx = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
    const bz = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
    const d = Math.hypot(x - bx, z - bz);
    if (d < minD) minD = d;
  }
  return minD;
}

function distToSeg(x, z, p0, p1) {
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(
    0,
    Math.min(1, ((x - p0[0]) * dx + (z - p0[1]) * dz) / len2),
  );
  return Math.hypot(x - (p0[0] + t * dx), z - (p0[1] + t * dz));
}

/** Exact Verdant Divide convoy road network in tile coordinates (x: 0..72, z: 0..48). */
function roadInfo(x, z) {
  // Roads sweep cleanly into the HQ front/east vehicle bay aprons rather than colliding behind the pads
  const main = Math.min(
    distToQuad(x, z, [9.8, 38.2], [18.5, 31.5], [27.5, 24.5]),
    distToSeg(x, z, [27.5, 24.5], [35.5, 23.5]),
    distToSeg(x, z, [35.5, 23.5], [43.5, 23.0]),
    distToQuad(x, z, [43.5, 23.0], [52.5, 16.5], [62.2, 9.8]),
  );
  const north = Math.min(
    distToQuad(x, z, [9.5, 36.8], [13.2, 26.8], [11.0, 17.0]),
    distToQuad(x, z, [11.0, 17.0], [9.5, 11.0], [15.0, 9.5]),
    distToSeg(x, z, [15.0, 9.5], [25.5, 8.0]),
    distToQuad(x, z, [25.5, 8.0], [41.0, 6.0], [62.5, 10.6]),
  );
  const south = Math.min(
    distToQuad(x, z, [62.5, 11.2], [58.0, 20.5], [60.0, 31.0]),
    distToQuad(x, z, [60.0, 31.0], [62.0, 37.0], [56.0, 38.5]),
    distToSeg(x, z, [56.0, 38.5], [46.5, 40.0]),
    distToQuad(x, z, [46.5, 40.0], [30.0, 41.2], [9.8, 38.6]),
  );
  const spurs = Math.min(
    distToQuad(x, z, [19.5, 28.2], [20.8, 24.2], [20.5, 21.3]),
    distToQuad(x, z, [52.5, 19.8], [51.2, 23.8], [51.5, 26.7]),
    distToQuad(x, z, [33.5, 23.8], [34.8, 22.4], [34.5, 20.5]),
    distToQuad(x, z, [38.5, 24.2], [37.2, 25.6], [37.5, 27.5]),
    distToQuad(x, z, [19.2, 38.8], [21.4, 36.2], [25.2, 36.3]),
    distToQuad(x, z, [25.6, 36.6], [26.2, 38.6], [30.5, 41.0]),
    distToQuad(x, z, [52.8, 9.2], [50.6, 11.8], [46.8, 11.7]),
    distToQuad(x, z, [46.4, 11.4], [45.8, 9.4], [41.5, 7.0]),
    distToQuad(x, z, [8.5, 39.2], [6.8, 42.5], [6.5, 45.0]),
    distToQuad(x, z, [63.5, 8.8], [65.2, 5.5], [65.5, 3.0]),
  );
  // Normalize to road half-width scale with organic width variation (wider at junctions, narrower on trails)
  const wVar = 0.86 + fbm(x * 0.28, z * 0.28, 313, 2) * 0.32;
  const dMain = main / (1.18 * wVar);
  const dFlank = Math.min(north, south) / (0.88 * wVar);
  const dSpur = spurs / (0.66 * wVar);
  return Math.min(dMain, dFlank, dSpur);
}

/**
 * Finds connected rectangular bridge components (terrain === 3) and builds
 * genuine 3D PBR military concrete-and-steel bridges with support piers,
 * armored side parapets, hazard end posts, weathered roadway tire wear, and
 * sloped embankment abutments connecting cleanly into the riverbanks.
 */
function buildPbrBridges(loader, map, W, H, heightAt) {
  const group = new THREE.Group();
  const tileAt = (x, y) =>
    x < 0 || y < 0 || x >= W || y >= H ? -1 : map.terrain[y * W + x];

  const load = (file, isColor, rx = 2, ry = 2) => {
    const t = loader.load(`/assets/concrete_floor_worn_001/${file}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 8;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x93978e,
    map: load("albedo.jpg", true, 2.5, 2.5),
    normalMap: load("normal.jpg", false, 2.5, 2.5),
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: load("roughness.jpg", false, 2.5, 2.5),
    roughness: 0.86,
    metalness: 0.1,
  });
  const pierMat = new THREE.MeshStandardMaterial({
    color: 0x5c605a,
    roughness: 0.92,
    metalness: 0.12,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x454c52,
    roughness: 0.56,
    metalness: 0.55,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xcab97e,
    roughness: 0.72,
    metalness: 0.08,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x2a2f33,
    roughness: 0.5,
    metalness: 0.68,
  });

  const seen = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const start = y * W + x;
      if (seen[start] || tileAt(x, y) !== 3) continue;
      let minX = x,
        maxX = x,
        minY = y,
        maxY = y;
      const q = [start];
      seen[start] = 1;
      for (let i = 0; i < q.length; i++) {
        const cur = q[i];
        const cx = cur % W;
        const cy = Math.floor(cur / W);
        minX = Math.min(minX, cx);
        maxX = Math.max(maxX, cx);
        minY = Math.min(minY, cy);
        maxY = Math.max(maxY, cy);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (!seen[ni] && tileAt(nx, ny) === 3) {
            seen[ni] = 1;
            q.push(ni);
          }
        }
      }

      const spanW = maxX - minX + 1;
      const spanH = maxY - minY + 1;
      // Determine bridge travel direction (which axis meets land vs water)
      const midX = Math.floor((minX + maxX) / 2);
      const midY = Math.floor((minY + maxY) / 2);
      const landW =
        tileAt(minX - 1, midY) !== 2 && tileAt(minX - 1, midY) !== 3;
      const landE =
        tileAt(maxX + 1, midY) !== 2 && tileAt(maxX + 1, midY) !== 3;
      const landN =
        tileAt(midX, minY - 1) !== 2 && tileAt(midX, minY - 1) !== 3;
      const landS =
        tileAt(midX, maxY + 1) !== 2 && tileAt(midX, maxY + 1) !== 3;
      const horiz =
        landW || landE
          ? !(landN || landS) || spanW > spanH
          : !(landN || landS) && spanW > spanH;
      const cx = (minX + maxX + 1) / 2;
      const cz = (minY + maxY + 1) / 2;
      // Flush with terrain roads (top surface at y = +0.04 — zero floating/elevated look!)
      const deckY = -0.05;

      // 1. Grounded weathered reinforced-concrete bridge deck (flush with road embankments)
      const deckLen = horiz ? spanW + 0.56 : spanW - 0.12;
      const deckDep = horiz ? spanH - 0.12 : spanH + 0.56;
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(deckLen, 0.18, deckDep),
        deckMat,
      );
      deck.position.set(cx, deckY, cz);
      deck.castShadow = true;
      deck.receiveShadow = true;
      group.add(deck);

      // 2. Underside steel girder beams & submerged concrete piers (tucked cleanly beneath deck)
      const beamCount = horiz ? Math.max(2, spanH) : Math.max(2, spanW);
      for (let b = 0; b < beamCount; b++) {
        const frac = (b + 0.5) / beamCount - 0.5;
        const beam = new THREE.Mesh(
          new THREE.BoxGeometry(
            horiz ? deckLen - 0.24 : 0.14,
            0.16,
            horiz ? 0.14 : deckDep - 0.24,
          ),
          darkMetal,
        );
        beam.position.set(
          cx + (horiz ? 0 : frac * (spanW - 0.55)),
          deckY - 0.16,
          cz + (horiz ? frac * (spanH - 0.55) : 0),
        );
        beam.castShadow = true;
        group.add(beam);
      }

      const spanTiles = horiz ? spanW : spanH;
      const pierPositions =
        spanTiles >= 4
          ? [-spanTiles * 0.36, 0, spanTiles * 0.36]
          : [-spanTiles * 0.32, spanTiles * 0.32];
      for (const pOff of pierPositions) {
        const pier = new THREE.Mesh(
          new THREE.BoxGeometry(
            horiz ? 0.34 : spanW - 0.44,
            1.1,
            horiz ? spanH - 0.44 : 0.34,
          ),
          pierMat,
        );
        pier.position.set(
          cx + (horiz ? pOff : 0),
          deckY - 0.64,
          cz + (horiz ? 0 : pOff),
        );
        pier.castShadow = true;
        pier.receiveShadow = true;
        group.add(pier);
      }

      // 3. Flush earthen-concrete approach aprons transitioning smoothly into riverbank roads
      for (const side of [-1, 1]) {
        const abut = new THREE.Mesh(
          new THREE.BoxGeometry(
            horiz ? 0.68 : spanW + 0.04,
            0.12,
            horiz ? spanH + 0.04 : 0.68,
          ),
          deckMat,
        );
        const ax = cx + (horiz ? side * (spanW / 2 + 0.36) : 0);
        const az = cz + (horiz ? 0 : side * (spanH / 2 + 0.36));
        const gy = heightAt(ax, az);
        abut.position.set(ax, Math.min(deckY + 0.01, gy - 0.01), az);
        abut.rotation.z = horiz ? -side * 0.08 : 0;
        abut.rotation.x = horiz ? 0 : side * 0.08;
        abut.receiveShadow = true;
        group.add(abut);
      }

      // 4. Low-profile weathered concrete curbs, slim steel rails & yellow end bollards
      const curbMat = new THREE.MeshStandardMaterial({
        color: 0x7c8078,
        roughness: 0.84,
        metalness: 0.14,
      });
      for (const side of [-1, 1]) {
        const curb = new THREE.Mesh(
          new THREE.BoxGeometry(
            horiz ? deckLen : 0.16,
            0.12,
            horiz ? 0.16 : deckDep,
          ),
          curbMat,
        );
        curb.position.set(
          cx + (horiz ? 0 : side * (spanW / 2 - 0.12)),
          deckY + 0.13,
          cz + (horiz ? side * (spanH / 2 - 0.12) : 0),
        );
        curb.castShadow = true;
        curb.receiveShadow = true;
        group.add(curb);

        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(
            horiz ? deckLen : 0.055,
            0.055,
            horiz ? 0.055 : deckDep,
          ),
          railMat,
        );
        rail.position.set(curb.position.x, deckY + 0.22, curb.position.z);
        rail.castShadow = true;
        group.add(rail);

        const postCount = Math.max(3, Math.round(spanTiles * 1.3));
        for (let p = 0; p <= postCount; p++) {
          const t = p / postCount - 0.5;
          const post = new THREE.Mesh(
            new THREE.BoxGeometry(0.11, 0.18, 0.11),
            p === 0 || p === postCount ? stripeMat : railMat,
          );
          post.position.set(
            cx + (horiz ? t * (deckLen - 0.16) : side * (spanW / 2 - 0.12)),
            deckY + 0.16,
            cz + (horiz ? side * (spanH / 2 - 0.12) : t * (deckDep - 0.16)),
          );
          post.castShadow = true;
          group.add(post);
        }
      }

      // Roadway centerline dashes flush on the concrete deck
      const dashes = Math.max(2, Math.floor(spanTiles * 1.5));
      for (let d = 0; d < dashes; d++) {
        const t = (d + 0.5) / dashes - 0.5;
        const dash = new THREE.Mesh(
          new THREE.BoxGeometry(
            horiz ? 0.42 : 0.08,
            0.015,
            horiz ? 0.08 : 0.42,
          ),
          stripeMat,
        );
        dash.position.set(
          cx + (horiz ? t * (spanW - 0.3) : 0),
          deckY + 0.095,
          cz + (horiz ? 0 : t * (spanH - 0.3)),
        );
        group.add(dash);
      }
    }
  }
  return group;
}

/**
 * Compact, weathered octagonal concrete HQ pad sized tightly to the armored
 * HQ footprint (~3.9x3.2 tiles) with recessed bay threshold & yellow safety
 * stripes, flush with the terrain so surrounding dirt/grass blends naturally.
 */
function buildTightHqApron(loader, cx, cz) {
  const group = new THREE.Group();
  const load = (file, isColor) => {
    const t = loader.load(`/assets/concrete_floor_worn_001/${file}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.2, 1.8);
    t.anisotropy = 8;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x7b807c,
    map: load("albedo.jpg", true),
    normalMap: load("normal.jpg", false),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: load("roughness.jpg", false),
    roughness: 0.9,
    metalness: 0.08,
  });
  const shape = new THREE.Shape([
    new THREE.Vector2(-1.85, -1.45),
    new THREE.Vector2(1.95, -1.45),
    new THREE.Vector2(2.28, -1.05),
    new THREE.Vector2(2.28, 1.2),
    new THREE.Vector2(1.85, 1.62),
    new THREE.Vector2(-1.72, 1.62),
    new THREE.Vector2(-2.12, 1.18),
    new THREE.Vector2(-2.12, -1.08),
  ]);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  const pad = new THREE.Mesh(geo, padMat);
  pad.position.set(cx, 0.01, cz);
  pad.receiveShadow = true;
  pad.castShadow = false;
  group.add(pad);

  // Weathered yellow vehicle-bay safety dashes along east & south bay exits
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xb89c4a,
    roughness: 0.72,
    metalness: 0.1,
  });
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.02, 0.28),
      stripeMat,
    );
    s.position.set(cx + 1.88, 0.105, cz - 0.55 + i * 0.45);
    s.receiveShadow = true;
    group.add(s);
  }
  // Subtle glowing blue bay threshold bar matching reference HQ
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x62cbff,
    emissive: 0x2ca2eb,
    emissiveIntensity: 1.2,
    roughness: 0.25,
  });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.02, 0.09), glowMat);
  bar.position.set(cx + 0.18, 0.105, cz + 1.38);
  group.add(bar);

  return group;
}

/** Smoothly blurred grid field (tile coordinates 0..W, 0..H) with bilinear sampling. */
function makeBlurredField(width, height, predicate, passes = 3) {
  let cur = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) cur[y * width + x] = predicate(x, y);

  const next = new Float32Array(width * height);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let wSum = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = Math.max(0, Math.min(width - 1, x + dx));
            const ny = Math.max(0, Math.min(height - 1, y + dy));
            const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
            sum += cur[ny * width + nx] * w;
            wSum += w;
          }
        }
        next[y * width + x] = sum / wSum;
      }
    }
    cur.set(next);
  }
  return (tx, tz) => {
    const gx = Math.max(0, Math.min(width - 1.001, tx - 0.5));
    const gz = Math.max(0, Math.min(height - 1.001, tz - 0.5));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const a = cur[iz * width + ix];
    const b = cur[iz * width + ix + 1];
    const c = cur[(iz + 1) * width + ix];
    const d = cur[(iz + 1) * width + ix + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
}

async function run() {
  const map = await (await fetch("/verdant-map.json")).json();
  const W = map.width; // 72
  const H = map.height; // 48

  const outW = 2880;
  const outH = 1920;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(outW, outH, false);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x283222);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;

  // Exact Vertical Slice v5 warm NW directional sun casting 4096px soft shadows SE
  const sun = new THREE.DirectionalLight(0xffeed0, 3.15);
  sun.position.set(-22, 42, -18);
  sun.target.position.set(W / 2, 0, H / 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 160;
  sun.shadow.camera.left = -50;
  sun.shadow.camera.right = 50;
  sun.shadow.camera.top = 42;
  sun.shadow.camera.bottom = -42;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  scene.add(new THREE.HemisphereLight(0x94b8db, 0x3b4429, 0.78));

  // True 42° Oblique 2.5D Orthographic Camera (Military RTS Projection):
  // - Ground plane (y=0) maps 1:1 to exact Phaser [0..72] x [0..48] (40px/tile, zero click drift!)
  // - Elevated hills (+y), sunken rivers (-y), cliffs, and aprons project at a real 42° 3/4 pitch,
  //   revealing dramatic vertical granite cliff faces, oblique water reflections, and 3D depth!
  const pitch = (42 * Math.PI) / 180;
  const sinP = Math.sin(pitch);
  const cosP = Math.cos(pitch);
  const camDist = 60;
  const camera = new THREE.OrthographicCamera(
    -W / 2,
    W / 2,
    (H / 2) * sinP,
    -(H / 2) * sinP,
    0.1,
    180,
  );
  camera.position.set(W / 2, sinP * camDist, H / 2 + cosP * camDist);
  camera.lookAt(W / 2, 0, H / 2);
  camera.updateMatrixWorld(true);

  let resolveAssets;
  const assetsLoaded = new Promise((r) => {
    resolveAssets = r;
  });
  const manager = new THREE.LoadingManager(() => resolveAssets());
  const loader = new THREE.TextureLoader(manager);

  const tileAt = (x, y) =>
    x < 0 || y < 0 || x >= W || y >= H ? 0 : map.terrain[y * W + x];
  const elevAt = (x, y) =>
    x < 0 || y < 0 || x >= W || y >= H ? 0 : (map.elevation?.[y * W + x] ?? 0);

  // Smooth continuous fields from exact simulation map arrays
  const highField = makeBlurredField(
    W,
    H,
    (x, y) => (elevAt(x, y) > 0 ? 1 : 0),
    2,
  );
  const lowField = makeBlurredField(
    W,
    H,
    (x, y) => (elevAt(x, y) < 0 ? 1 : 0),
    2,
  );
  const waterField = makeBlurredField(
    W,
    H,
    (x, y) => (tileAt(x, y) === 2 || tileAt(x, y) === 3 ? 1 : 0),
    2,
  );
  const forestField = makeBlurredField(
    W,
    H,
    (x, y) => (tileAt(x, y) === 4 || tileAt(x, y) === 6 ? 1 : 0),
    3,
  );
  const rockField = makeBlurredField(
    W,
    H,
    (x, y) => (tileAt(x, y) === 1 ? 1 : 0),
    2,
  );
  // Single-pass blur preserves strong 100% readable Mud Slow Terrain core while allowing organic edges
  const mudField = makeBlurredField(
    W,
    H,
    (x, y) => (tileAt(x, y) === 7 ? 1 : 0),
    1,
  );
  const rampField = makeBlurredField(
    W,
    H,
    (x, y) => (tileAt(x, y) === 5 ? 1 : 0),
    2,
  );

  function heightAt(x, z) {
    let h = (fbm(x * 0.14, z * 0.14, 11, 3) - 0.5) * 0.22;

    // Flatten around Blue & Red HQ aprons
    const hqFlat = Math.max(
      smoothstep(4.2, 2.2, Math.hypot(x - 8.5, z - 37.9)),
      smoothstep(4.2, 2.2, Math.hypot(x - 63.5, z - 10.9)),
    );
    h *= 1 - hqFlat;

    // Anisotropic domain warp breaks circular/symmetric plateau silhouettes into natural geological ridges
    const wx = x + (fbm(x * 0.42, z * 0.42, 29, 3) - 0.5) * 1.45;
    const wz = z + (fbm(x * 0.42 + 19.3, z * 0.42 + 7.1, 41, 3) - 0.5) * 1.45;

    // Elevated plateaus (+1): natural asymmetric stepped escarpments + carved ramp grades
    const hi = highField(wx, wz);
    const rampW = smoothstep(0.08, 0.55, rampField(x, z));
    if (hi > 0.02) {
      const ridgeNoise = (fbm(x * 0.72, z * 0.72, 37, 3) - 0.5) * 0.28;
      // Ramp tiles grade smoothly instead of stepping steeply so roads climb naturally
      const m = smoothstep(0.06, 0.84, hi + ridgeNoise * (1 - rampW * 0.7));
      const rawSteps = m * 2.4;
      const strata =
        (Math.floor(rawSteps) + smoothstep(0.16, 0.84, rawSteps % 1)) / 2.4;
      const blendedProfile =
        m * (0.45 + rampW * 0.45) + strata * (0.55 - rampW * 0.45);
      const crag =
        (fbm(x * 1.35, z * 1.35, 53, 2) - 0.5) *
        0.16 *
        m *
        (1 - m) *
        4 *
        (1 - rampW);
      h += blendedProfile * 1.38 + crag;
    }

    // Sunken wadis (-1): asymmetric stepped dry canyon basins
    const lo = lowField(wx, wz);
    if (lo > 0.02) {
      const warp = (fbm(x * 0.58, z * 0.58, 73, 3) - 0.5) * 0.22;
      const m = smoothstep(0.12, 0.82, lo + warp);
      h -= m * 1.05;
    }

    // Smoothly carved 3D riverbeds with gradual shallow-to-deep channel cross-section
    const wf = waterField(x, z);
    if (wf > 0.03) {
      const bankWarp = (fbm(x * 0.65, z * 0.65, 97, 2) - 0.5) * 0.22;
      const depth = smoothstep(0.16, 0.86, wf + bankWarp);
      h -= depth * 1.42;
    }

    // Flush military dirt roads (ultra-subtle tire wear only — zero trench walls!)
    const rd = roadInfo(x, z);
    if (rd < 1.15 && wf < 0.22) {
      const rut =
        Math.exp(-Math.pow((rd - 0.36) / 0.26, 2)) * 0.01 * (1 - hqFlat);
      h -= rut;
    }
    return h;
  }

  // High-density 3D terrain mesh covering exact [0..72] x [0..48]
  const segX = 432;
  const segZ = 288;
  const geo = new THREE.PlaneGeometry(W, H, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(W / 2, 0, H / 2);

  const pos = geo.attributes.position;
  // R = road/mud weight, G = granite cliff/rock weight, B = forest/wet darkening
  const splat = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = heightAt(x, z);
    pos.setY(i, y);

    const wf = waterField(x, z);
    const rd = roadInfo(x, z);
    const edgeNoise = (fbm(x * 1.15, z * 1.15, 131, 3) - 0.5) * 0.36;
    // Soft feathered military dirt track with twin wheel ruts & subtle grassy center
    let roadW = smoothstep(1.16, 0.36, rd + edgeNoise);
    const wheelBoost = Math.exp(-Math.pow((rd - 0.36) / 0.2, 2)) * 0.28;
    const medianCut =
      smoothstep(0.26, 0.03, rd) *
      (0.32 + fbm(x * 0.95, z * 0.95, 197, 2) * 0.42);
    roadW = Math.min(1, Math.max(0, roadW + wheelBoost - medianCut * 0.58));

    // Grounded dirt/gravel wear collar around both HQ aprons so pads blend organically into grass
    const apronWear =
      Math.max(
        smoothstep(
          3.55,
          1.95,
          Math.hypot((x - 8.5) * 0.88, z - 37.9) + edgeNoise * 0.7,
        ),
        smoothstep(
          3.55,
          1.95,
          Math.hypot((x - 63.5) * 0.88, z - 10.9) + edgeNoise * 0.7,
        ),
      ) * 0.68;

    // Wet muddy riverbanks & unmistakable organic Mud Slow Terrain zones (asymmetric edges, strong readable bog core!)
    const mudWarpX = x + (fbm(x * 0.78, z * 0.78, 251, 2) - 0.5) * 0.72;
    const mudWarpZ =
      z + (fbm(x * 0.78 + 11.4, z * 0.78 + 5.7, 263, 2) - 0.5) * 0.72;
    const bankMud = smoothstep(0.04, 0.52, wf + edgeNoise * 0.22);
    const explicitMud = smoothstep(
      0.1,
      0.46,
      mudField(mudWarpX, mudWarpZ) +
        (fbm(x * 1.35, z * 1.35, 277, 2) - 0.5) * 0.22,
    );
    const dirtW = Math.min(1, Math.max(roadW, apronWear, bankMud, explicitMud));

    // Slope-driven fractured granite cliff faces (suppressed cleanly on dirt ramps!) + scree apron
    const dx = heightAt(x + 0.14, z) - heightAt(x - 0.14, z);
    const dz = heightAt(x, z + 0.14) - heightAt(x, z - 0.14);
    const slope = Math.hypot(dx, dz) / 0.28;
    const rockNoise = fbm(x * 0.9, z * 0.9, 211, 3);
    const rampMask = smoothstep(0.12, 0.55, rampField(x, z));
    const cliffRock =
      wf > 0.28
        ? 0
        : smoothstep(0.3, 0.76, slope + (rockNoise - 0.5) * 0.24) *
          (1 - rampMask * 0.82);
    const screeRock = smoothstep(0.24, 0.78, rockField(x, z)) * 0.52;
    const rockW = Math.min(1, Math.max(cliffRock, screeRock));

    // Forest floor darkening + wet-mud/riverbank wetness (drives low-roughness glossy puddles in shader!)
    const forestDark = smoothstep(0.12, 0.68, forestField(x, z)) * 0.52;
    const wetMask = Math.max(bankMud * 0.78, explicitMud * 0.96);
    const darkW = Math.min(1, Math.max(forestDark, wetMask));

    splat[i * 3] = dirtW;
    splat[i * 3 + 1] = rockW;
    splat[i * 3 + 2] = darkW;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(splat, 3));
  geo.computeVertexNormals();

  // Exact Vertical Slice v5 2K PBR maps
  const grassAlbedo = loadTex(loader, "/assets/grass_ground/albedo.jpg", true);
  const grassNormal = loadTex(loader, "/assets/grass_ground/normal.jpg", false);
  const grassRough = loadTex(
    loader,
    "/assets/grass_ground/roughness.jpg",
    false,
  );

  const sparseAlbedo = loadTex(loader, "/assets/sparse_grass/albedo.jpg", true);
  const sparseNormal = loadTex(
    loader,
    "/assets/sparse_grass/normal.jpg",
    false,
  );
  const sparseRough = loadTex(
    loader,
    "/assets/sparse_grass/roughness.jpg",
    false,
  );

  const roadAlbedo = loadTex(loader, "/assets/brown_mud_02/albedo.jpg", true);
  const roadNormal = loadTex(loader, "/assets/brown_mud_02/normal.jpg", false);
  const roadRough = loadTex(
    loader,
    "/assets/brown_mud_02/roughness.jpg",
    false,
  );

  const rockAlbedo = loadTex(loader, "/assets/dark_rock_02/albedo.jpg", true);
  const rockNormal = loadTex(loader, "/assets/dark_rock_02/normal.jpg", false);
  const rockRough = loadTex(
    loader,
    "/assets/dark_rock_02/roughness.jpg",
    false,
  );

  const mat = new THREE.MeshStandardMaterial({
    map: grassAlbedo,
    normalMap: grassNormal,
    normalScale: new THREE.Vector2(2.15, 2.15),
    roughnessMap: grassRough,
    roughness: 0.94,
    metalness: 0.02,
    vertexColors: true,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSparseAlbedo = { value: sparseAlbedo };
    shader.uniforms.uSparseNormal = { value: sparseNormal };
    shader.uniforms.uSparseRough = { value: sparseRough };
    shader.uniforms.uRoadAlbedo = { value: roadAlbedo };
    shader.uniforms.uRoadNormal = { value: roadNormal };
    shader.uniforms.uRoadRough = { value: roadRough };
    shader.uniforms.uRockAlbedo = { value: rockAlbedo };
    shader.uniforms.uRockNormal = { value: rockNormal };
    shader.uniforms.uRockRough = { value: rockRough };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vSplat;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSplat = color;
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uSparseAlbedo;
        uniform sampler2D uSparseNormal;
        uniform sampler2D uSparseRough;
        uniform sampler2D uRoadAlbedo;
        uniform sampler2D uRoadNormal;
        uniform sampler2D uRoadRough;
        uniform sampler2D uRockAlbedo;
        uniform sampler2D uRockNormal;
        uniform sampler2D uRockRough;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying vec3 vSplat;

        vec4 sampleNoTile(sampler2D tex, vec2 p, float scale) {
          vec2 uv1 = p * scale;
          vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * (p * scale * 0.47) + vec2(3.7, 1.9);
          float blend = 0.5 + 0.5 * sin(p.x * 0.23 + sin(p.y * 0.19) * 1.5);
          return mix(texture2D(tex, uv1), texture2D(tex, uv2), blend * 0.5);
        }

        // True Triplanar sampling for vertical granite cliff walls (eliminates vertical UV stretching!)
        vec4 sampleTriplanar(sampler2D tex, vec3 wp, vec3 wn, float scale) {
          vec3 w = pow(abs(wn), vec3(4.0));
          w /= max(0.0001, w.x + w.y + w.z);
          vec4 tx = texture2D(tex, wp.zy * vec2(scale, scale * 1.35));
          vec4 ty = sampleNoTile(tex, wp.xz, scale);
          vec4 tz = texture2D(tex, wp.xy * vec2(scale, scale * 1.35));
          return tx * w.x + ty * w.y + tz * w.z;
        }

        float sparseMask(vec2 wp, vec3 splat) {
          float w1 = 0.5 + 0.5 * sin(wp.x * 0.27 + cos(wp.y * 0.23) * 2.1);
          float w2 = 0.5 + 0.5 * cos(wp.x * 0.58 - wp.y * 0.49 + sin(wp.x * 0.21));
          float w3 = 0.5 + 0.5 * sin((wp.x + wp.y) * 0.95 + cos(wp.x * 0.6));
          float naturalPatch = smoothstep(0.38, 0.82, w1 * 0.52 + w2 * 0.32 + w3 * 0.16);
          float nearRoadOrRock = clamp(splat.r * 1.5 + splat.g * 1.35, 0.0, 1.0);
          return clamp(max(naturalPatch * 0.82, nearRoadOrRock * 0.85), 0.0, 1.0);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `
        vec2 wp = vWorldPos.xz;
        vec3 wn = normalize(vWorldNormal);
        float sMask = sparseMask(wp, vSplat);
        vec3 lushRaw = pow(clamp(sampleNoTile(map, wp, 0.58).rgb, 0.0, 1.0), vec3(1.12));
        vec3 sparseRaw = pow(clamp(sampleNoTile(uSparseAlbedo, wp, 0.52).rgb, 0.0, 1.0), vec3(1.10));
        vec3 lushCol = lushRaw * vec3(0.56, 0.96, 0.36);
        vec3 sparseCol = sparseRaw * vec3(0.76, 0.90, 0.44);
        vec3 grassCol = mix(lushCol, sparseCol, sMask * 0.82);

        // 3-layer natural meadow tonal depth (sunlit golden-olive crests, deep lush hollows, fine clover specks)
        float macroTone = 0.5 + 0.5 * sin(wp.x * 0.15 + cos(wp.y * 0.18) * 1.8);
        float mesoTone = 0.5 + 0.5 * sin(wp.x * 0.62 - wp.y * 0.54 + sin(wp.y * 0.31) * 1.5);
        float microSpeck = 0.5 + 0.5 * sin(wp.x * 2.3 + wp.y * 1.9 + sin(wp.x * 1.1) * 2.0);
        grassCol *= mix(vec3(0.78, 0.90, 0.72), vec3(1.16, 1.12, 0.84), macroTone * 0.58 + mesoTone * 0.30 + microSpeck * 0.12);

        // Biome-aware dirt road & organic wet mud (warm dusty ochre on dry meadow, rich damp earth + glossy puddles in mud!)
        vec3 dryRoad = sampleNoTile(uRoadAlbedo, wp, 0.46).rgb * vec3(1.42, 1.32, 1.08);
        vec3 wetMud = sampleNoTile(uRoadAlbedo, wp, 0.52).rgb * vec3(0.68, 0.58, 0.44);
        float puddleNoise = 0.5 + 0.5 * sin(wp.x * 1.45 + cos(wp.y * 1.65) * 1.8) * cos(wp.y * 1.25 - wp.x * 0.95);
        float mudWetness = smoothstep(0.45, 0.88, vSplat.b) * vSplat.r;
        float puddleMask = smoothstep(0.66, 0.86, puddleNoise) * mudWetness;
        vec3 roadCol = mix(dryRoad, wetMud, mudWetness * 0.88);
        roadCol = mix(roadCol, vec3(0.24, 0.32, 0.35), puddleMask * 0.58);

        // Triplanar fractured grey-granite cliffs with horizontal strata & subtle olive-moss shelves
        vec3 rockTri = sampleTriplanar(uRockAlbedo, vWorldPos, wn, 0.42).rgb;
        float strataBand = 0.88 + 0.24 * sin(vWorldPos.y * 12.0 + vWorldPos.x * 0.9 + sin(vWorldPos.z * 0.8));
        vec3 rockCol = rockTri * vec3(1.52, 1.50, 1.44) * strataBand;
        float ledgeMoss = smoothstep(0.56, 0.88, wn.y) * smoothstep(0.22, 0.78, mesoTone);
        rockCol = mix(rockCol, grassCol * 0.86, ledgeMoss * 0.52);

        vec3 blended = mix(grassCol, roadCol, vSplat.r);
        blended = mix(blended, rockCol, vSplat.g);
        // Subtle forest floor & damp bank shade
        blended *= mix(vec3(1.0), vec3(0.62, 0.66, 0.54), vSplat.b * (1.0 - vSplat.r * 0.6));
        diffuseColor.rgb *= blended;
        `,
      )
      .replace("#include <color_fragment>", "")
      .replace(
        "#include <roughnessmap_fragment>",
        `
        float roughnessFactor = roughness;
        float sMaskR = sparseMask(vWorldPos.xz, vSplat);
        float gR = mix(
          sampleNoTile(roughnessMap, vWorldPos.xz, 0.58).g,
          sampleNoTile(uSparseRough, vWorldPos.xz, 0.52).g,
          sMaskR * 0.82
        );
        float rR = sampleNoTile(uRoadRough, vWorldPos.xz, 0.46).g;
        // Glossy wet mud & standing-water puddles catch sunlight naturally
        float pNoiseR = 0.5 + 0.5 * sin(vWorldPos.x * 1.45 + cos(vWorldPos.z * 1.65) * 1.8) * cos(vWorldPos.z * 1.25 - vWorldPos.x * 0.95);
        float wetR = smoothstep(0.45, 0.88, vSplat.b) * vSplat.r;
        rR = mix(rR, mix(0.38, 0.12, smoothstep(0.66, 0.86, pNoiseR)), wetR);
        float kR = sampleTriplanar(uRockRough, vWorldPos, normalize(vWorldNormal), 0.42).g;
        roughnessFactor *= mix(mix(gR, rR, vSplat.r), kR, vSplat.g);
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
        float sMaskN = sparseMask(vWorldPos.xz, vSplat);
        vec3 gN = mix(
          sampleNoTile(normalMap, vWorldPos.xz, 0.58).xyz * 2.0 - 1.0,
          sampleNoTile(uSparseNormal, vWorldPos.xz, 0.52).xyz * 2.0 - 1.0,
          sMaskN * 0.82
        );
        vec3 rN = sampleNoTile(uRoadNormal, vWorldPos.xz, 0.46).xyz * 2.0 - 1.0;
        vec3 kN = sampleTriplanar(uRockNormal, vWorldPos, normalize(vWorldNormal), 0.42).xyz * 2.0 - 1.0;
        // Separate per-material normal strength: gentle on flush dirt roads, rich on grass, crisp on granite cliffs
        gN.xy *= 1.45;
        rN.xy *= 0.58;
        kN.xy *= 2.15;
        vec3 mapN = normalize(mix(mix(gN, rN, vSplat.r), kN, vSplat.g));
        vec3 q0 = dFdx( - vViewPosition );
        vec3 q1 = dFdy( - vViewPosition );
        vec2 st0 = dFdx( vWorldPos.xz );
        vec2 st1 = dFdy( vWorldPos.xz );
        vec3 N = normalize( normal );
        vec3 q1perp = cross( q1, N );
        vec3 q0perp = cross( N, q0 );
        vec3 T = q1perp * st0.x + q0perp * st1.x;
        vec3 B = q1perp * st0.y + q0perp * st1.y;
        float det = max( dot( T, T ), dot( B, B ) );
        float nScale = ( det == 0.0 ) ? 0.0 : faceDirection * inversesqrt( det );
        normal = normalize( T * ( mapN.x * nScale ) + B * ( mapN.y * nScale ) + N * mapN.z );
        `,
      );
  };

  const terrainMesh = new THREE.Mesh(geo, mat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = true;
  scene.add(terrainMesh);

  // Depth-Aware PBR River Surface with translucent shallows, deep blue-teal channel,
  // directional flow currents, and soft shoreline meniscus (zero flat painted polygon look!)
  const waterNormal = createWaterNormalMap();
  const waterGeo = new THREE.PlaneGeometry(W, H, segX / 2, segZ / 2);
  waterGeo.rotateX(-Math.PI / 2);
  waterGeo.translate(W / 2, 0, H / 2);
  const wPos = waterGeo.attributes.position;
  const wDepth = new Float32Array(wPos.count);
  const waterLevel = -0.44;
  for (let i = 0; i < wPos.count; i++) {
    const wx = wPos.getX(i);
    const wz = wPos.getZ(i);
    const isRiver = waterField(wx, wz) > 0.1;
    wPos.setY(i, isRiver ? waterLevel : -2.2);
    wDepth[i] = isRiver ? Math.max(0, waterLevel - heightAt(wx, wz)) : 0;
  }
  waterGeo.setAttribute("aDepth", new THREE.BufferAttribute(wDepth, 1));
  waterGeo.computeVertexNormals();
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.16, 0.16),
    roughness: 0.22,
    metalness: 0.22,
    transparent: true,
    opacity: 0.9,
  });
  waterMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float aDepth;
        varying float vDepth;
        varying vec3 vWaterPos;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vDepth = aDepth;
        vWaterPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying float vDepth;
        varying vec3 vWaterPos;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float dNorm = clamp(vDepth / 1.05, 0.0, 1.0);
        // Shallow amber-teal banks -> deep rich military river blue-teal in mid-channel
        vec3 shallowCol = vec3(0.18, 0.37, 0.36);
        vec3 midCol = vec3(0.09, 0.27, 0.35);
        vec3 deepCol = vec3(0.05, 0.16, 0.24);
        vec3 waterCol = mix(shallowCol, midCol, smoothstep(0.0, 0.48, dNorm));
        waterCol = mix(waterCol, deepCol, smoothstep(0.42, 1.0, dNorm));
        // Subtle diagonal flow currents & delicate shoreline foam meniscus
        float flow1 = sin(vWaterPos.x * 1.4 - vWaterPos.z * 0.95 + sin(vWaterPos.z * 0.45) * 2.2);
        float flow2 = sin(vWaterPos.x * 2.8 - vWaterPos.z * 2.1 + cos(vWaterPos.x * 0.6) * 1.8);
        float currentStreak = smoothstep(0.55, 0.96, flow1 * 0.6 + flow2 * 0.4) * (0.35 + dNorm * 0.65);
        waterCol += vec3(0.07, 0.11, 0.12) * currentStreak;
        float foam = smoothstep(0.22, 0.02, vDepth) * (0.45 + 0.55 * smoothstep(-0.2, 0.7, flow2));
        waterCol = mix(waterCol, vec3(0.52, 0.64, 0.62), foam * 0.45);
        diffuseColor.rgb = waterCol;
        diffuseColor.a = smoothstep(0.0, 0.16, vDepth) * 0.92;`,
      );
  };
  const waterPlane = new THREE.Mesh(waterGeo, waterMat);
  waterPlane.receiveShadow = true;
  scene.add(waterPlane);

  // Embedded low-profile fractured granite escarpment buttresses fused into cliff slopes
  // (buried deeper into the slope so they merge into bedrock instead of looking glued on!)
  const cliffRockMat = createGraniteRockMaterial(loader);
  let cliffSeed = 801;
  for (let ty = 1; ty < H - 1; ty++) {
    for (let tx = 1; tx < W - 1; tx++) {
      const e = elevAt(tx, ty);
      if (e <= 0) continue;
      if (tileAt(tx, ty) === 5) continue;
      const southDrop = elevAt(tx, ty + 1) < e && tileAt(tx, ty + 1) !== 5;
      const eastDrop = elevAt(tx + 1, ty) < e && tileAt(tx + 1, ty) !== 5;
      const westDrop = elevAt(tx - 1, ty) < e && tileAt(tx - 1, ty) !== 5;
      if (!southDrop && !eastDrop && !westDrop) continue;
      if ((tx * 7 + ty * 13) % 2 === 0) continue;
      const ox = tx + 0.5 + (eastDrop ? 0.16 : westDrop ? -0.16 : 0);
      const oz = ty + 0.5 + (southDrop ? 0.22 : 0);
      if (
        roadInfo(ox, oz) < 1.35 ||
        waterField(ox, oz) > 0.12 ||
        rampField(ox, oz) > 0.2
      )
        continue;
      const crag = buildGraniteFormation(
        cliffSeed++,
        cliffRockMat,
        1.75 + ((tx * 17 + ty * 5) % 5) * 0.16,
        0.72 + ((tx * 11 + ty * 19) % 4) * 0.1,
        1.35 + ((tx * 13 + ty * 7) % 4) * 0.14,
        "medium",
      );
      crag.position.set(ox, heightAt(ox, oz) - 0.52, oz);
      crag.rotation.y = ((tx * 29 + ty * 43) % 628) / 100;
      scene.add(crag);
    }
  }

  // Genuine 3D PBR Military Bridges with piers, parapets, abutments & real water shadows!
  scene.add(buildPbrBridges(loader, map, W, H, heightAt));

  // Compact, tightly centered weathered concrete HQ aprons (Blue & Red)
  scene.add(buildTightHqApron(loader, 8.5, 37.9));
  scene.add(buildTightHqApron(loader, 63.5, 10.9));

  await assetsLoaded;
  await new Promise((r) => setTimeout(r, 350));
  renderer.render(scene, camera);
  window.__BAKE_READY__ = true;
}

run().catch((err) => console.error(err));

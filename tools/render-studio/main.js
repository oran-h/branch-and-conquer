import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  buildConcreteApron,
  buildPbrTerrain,
  roadDistance,
  terrainHeight,
} from "./terrain.js";
import {
  buildBotanicalPine,
  buildGraniteFormation,
  buildPbrHeadquarters,
  buildPbrSentinel,
  buildPbrTank,
  createGraniteRockMaterial,
  createPineBoughTexture,
} from "./assets-3d.js";
import { createMilitaryMaterials } from "./materials.js";
import { SpatialRegistry } from "./placement.js";

async function run() {
  const width = window.innerWidth || 1600;
  const height = window.innerHeight || 900;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(width, height);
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

  // Locked Unified Sun Rig (identical to v3 for direct 1:1 comparison)
  const sun = new THREE.DirectionalLight(0xffeed0, 3.15);
  sun.position.set(-18, 22, -14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 70;
  const sBound = 20;
  sun.shadow.camera.left = -sBound;
  sun.shadow.camera.right = sBound;
  sun.shadow.camera.top = sBound;
  sun.shadow.camera.bottom = -sBound;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  const hemi = new THREE.HemisphereLight(0x94b8db, 0x3b4429, 0.78);
  scene.add(hemi);

  // Exact same 3/4 Isometric RTS camera as v3 (1600x900, 39° pitch, -12° yaw, frustum 8.4)
  const aspect = width / height;
  const frustum = 8.4;
  const camera = new THREE.OrthographicCamera(
    -frustum * aspect,
    frustum * aspect,
    frustum,
    -frustum,
    0.1,
    120,
  );
  const pitch = (39 * Math.PI) / 180;
  const yaw = (-12 * Math.PI) / 180;
  const dist = 36;
  const lookTarget = new THREE.Vector3(-1.2, 0.4, 0.8);
  camera.position.set(
    lookTarget.x + Math.sin(yaw) * Math.cos(pitch) * dist,
    lookTarget.y + Math.sin(pitch) * dist,
    lookTarget.z + Math.cos(yaw) * Math.cos(pitch) * dist,
  );
  camera.lookAt(lookTarget);

  let resolveAssets;
  const assetsLoaded = new Promise((r) => {
    resolveAssets = r;
  });
  const manager = new THREE.LoadingManager(() => resolveAssets());
  const texLoader = new THREE.TextureLoader(manager);
  const mats = createMilitaryMaterials(texLoader);
  const registry = new SpatialRegistry();

  // 1. 3D PBR Terrain + Road + Terraced Granite Cliff Ridge
  scene.add(buildPbrTerrain(texLoader));

  // 2. Embedded Weathered Concrete HQ Apron + Redesigned Armored Blue HQ
  const hqX = -7.2;
  const hqZ = 0.8;
  scene.add(buildConcreteApron(texLoader, hqX, hqZ));
  registry.add(hqX, hqZ, 3.6, "hq");

  const hq = buildPbrHeadquarters(mats);
  hq.position.set(hqX - 0.1, terrainHeight(hqX, hqZ) + 0.14, hqZ - 0.1);
  hq.rotation.y = 0.16;
  scene.add(hq);

  // 3. Redesigned Main Battle Tank advancing along the convoy road
  const tank = buildPbrTank(mats);
  tank.scale.setScalar(1.04);
  const tx = 0.85;
  const tz = 2.3;
  tank.position.set(tx, terrainHeight(tx, tz) - 0.01, tz);
  tank.rotation.y = 1.48;
  scene.add(tank);
  registry.add(tx, tz, 1.55, "unit");

  // 4. 3 Redesigned Tactical Sentinels (unified PBR armor, heroic readable scale!)
  const squadCoords = [
    [-2.75, 0.3, 1.42],
    [-1.85, 1.25, 1.32],
    [-1.05, 0.35, 1.5],
  ];
  for (const [sx, sz, facing] of squadCoords) {
    const sentinel = buildPbrSentinel(mats);
    sentinel.position.set(sx, terrainHeight(sx, sz), sz);
    sentinel.rotation.y = facing;
    scene.add(sentinel);
    registry.add(sx, sz, 0.62, "unit");
  }

  // 5. Fractured Grey-Granite Rock Formations & Terraced Cliff Crags (2K dark_rock_02 PBR)
  // Solid angular geological granite slabs matching the cliff stone and target reference!
  const graniteMat = createGraniteRockMaterial(texLoader);

  // [seed, x, z, width, height, depth, yaw]
  const rockFormations = [
    // Foreground terraced granite cliff escarpment — layered angular rock shelves
    [201, 1.2, 7.6, 2.25, 1.05, 1.65, 0.35],
    [202, 3.3, 6.7, 1.85, 0.92, 1.45, 1.25],
    [203, 5.1, 5.8, 2.4, 1.18, 1.75, 2.1],
    [204, 7.1, 4.7, 1.95, 0.96, 1.48, 0.75],
    [205, 9.0, 3.6, 2.25, 1.08, 1.65, 1.85],
    [206, 10.9, 2.6, 1.75, 0.88, 1.38, 0.4],
    // Lower stepped granite shelves on the foreground cliff face
    [207, 4.4, 8.3, 2.3, 1.05, 1.7, 2.65],
    [208, 6.9, 7.3, 2.15, 0.98, 1.6, 1.05],
    [209, 9.8, 5.8, 2.35, 1.1, 1.72, 1.6],
    // Upper-center natural fractured granite knoll (stepped outcrop + flanking stone)
    [210, -0.45, -7.8, 2.1, 0.95, 1.55, 0.55],
    [211, 1.05, -7.35, 1.35, 0.65, 1.08, 2.25],
    [212, -1.55, -7.15, 1.05, 0.52, 0.88, 1.15],
  ];

  rockFormations.forEach(([seed, rx, rz, rw, rh, rd, yawRot]) => {
    const radius = Math.max(rw, rd) * 0.42;
    if (roadDistance(rx, rz) < 1.95) return;
    if (
      !registry.canPlace(rx, rz, radius, { rock: 0.74, hq: 1.12, unit: 1.25 })
    )
      return;

    const formation = buildGraniteFormation(seed, graniteMat, rw, rh, rd);
    formation.rotation.y = yawRot;
    const b = new THREE.Box3().setFromObject(formation);
    // Embed bottom partially into earth so granite emerges naturally from the slope
    formation.position.set(rx, terrainHeight(rx, rz) - b.min.y - rh * 0.24, rz);
    scene.add(formation);
    registry.add(rx, rz, radius, "rock");
  });

  // 6. Botanical Conifer Pine Groves placed strictly via SpatialRegistry (ZERO rock intersections!)
  const boughTex = createPineBoughTexture();
  const candidatePines = [
    // Left flank forest behind & NW of HQ
    [-12.8, -5.2, 3.6, 1.2],
    [-11.0, -4.5, 3.2, 1.1],
    [-13.4, -3.0, 3.5, 1.18],
    [-11.6, -2.5, 3.8, 1.24],
    [-9.8, -3.3, 2.9, 1.02],
    [-12.9, -0.9, 3.3, 1.12],
    [-11.1, -0.5, 3.5, 1.16],
    [-13.7, 1.0, 3.2, 1.12],
    [-11.9, 1.5, 2.8, 0.98],
    [-10.2, -5.5, 2.8, 0.98],
    [-8.9, -4.4, 2.6, 0.92],
    // Lower-left forest below HQ
    [-11.8, 5.1, 3.5, 1.18],
    [-10.0, 5.8, 3.8, 1.24],
    [-8.2, 6.2, 3.2, 1.1],
    [-12.6, 7.1, 3.4, 1.16],
    [-10.6, 7.7, 3.1, 1.08],
    [-8.8, 8.0, 3.6, 1.22],
    [-6.9, 7.4, 2.8, 0.96],
    // Foreground ridge conifers — cleanly tucked on grassy shelves with zero rock overlap!
    [5.6, 7.8, 3.5, 1.12],
    [8.2, 5.2, 3.7, 1.16],
    [9.4, 8.0, 3.4, 1.12],
    [12.2, 4.4, 3.2, 1.06],
    [2.8, 8.8, 3.3, 1.08],
    [6.6, 9.2, 3.5, 1.14],
    [11.4, 6.8, 3.4, 1.1],
    // Upper-center pines flanking (NOT penetrating!) the rocky knoll
    [-2.5, -7.6, 3.1, 1.04],
    [2.4, -7.2, 2.7, 0.94],
  ];

  candidatePines.forEach(([px, pz, ph, pr], i) => {
    if (roadDistance(px, pz) < 1.9) return;
    if (
      !registry.canPlace(px, pz, pr * 0.65, {
        rock: 1.15,
        tree: 0.78,
        hq: 1.08,
        unit: 1.25,
      })
    ) {
      return;
    }
    const pine = buildBotanicalPine(1000 + i * 73, boughTex, ph, pr);
    pine.position.set(px, terrainHeight(px, pz) - 0.1, pz);
    scene.add(pine);
    registry.add(px, pz, pr * 0.65, "tree");
  });

  await assetsLoaded;
  await new Promise((r) => setTimeout(r, 250));
  renderer.render(scene, camera);
  window.__STUDIO_READY__ = true;
}

run().catch((err) => {
  console.error(err);
});

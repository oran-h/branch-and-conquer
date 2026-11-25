import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  buildPbrHarvester,
  buildPbrHeadquarters,
  buildPbrSentinel,
  buildPbrTank,
} from "./assets-3d.js";
import { createMilitaryMaterials } from "./materials.js";

/**
 * Matches tools/sprite-baker/bake.js direction convention:
 * frame i faces screen angle i * 22.5° clockwise from +X (right).
 * Model front is +Z, so yaw = PI/2 - screenAngle (verified: angle=0 -> +X, angle=PI/2 -> +Z down screen).
 */
function yawForScreenAngle(angle) {
  return Math.PI / 2 - angle;
}

async function bakeGrid({
  frameSize,
  frustum,
  lookY,
  columns,
  rows,
  buildCell,
}) {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(frameSize, frameSize, false);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.44;

  const sun = new THREE.DirectionalLight(0xffeed0, 3.15);
  sun.position.set(-10, 14, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 45;
  sun.shadow.camera.left = -5;
  sun.shadow.camera.right = 5;
  sun.shadow.camera.top = 5;
  sun.shadow.camera.bottom = -5;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  scene.add(new THREE.HemisphereLight(0x94b8db, 0x3b4429, 0.78));

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.ShadowMaterial({ opacity: 0.38 }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  // Unified 42° 2.5D Oblique Orthographic pitch matching bake-verdant.js & Vertical Slice v5
  const pitch = (42 * Math.PI) / 180;
  const dist = 18;
  const camera = new THREE.OrthographicCamera(
    -frustum,
    frustum,
    frustum,
    -frustum,
    0.1,
    60,
  );
  camera.position.set(
    0,
    lookY + Math.sin(pitch) * dist,
    Math.cos(pitch) * dist,
  );
  camera.lookAt(0, lookY, 0);
  camera.updateMatrixWorld(true);

  const originNdc = new THREE.Vector3(0, 0, 0).project(camera);
  const originY = (1 - originNdc.y) / 2;

  const sheet = document.createElement("canvas");
  sheet.width = frameSize * columns;
  sheet.height = frameSize * rows;
  const sc = sheet.getContext("2d");

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const obj = buildCell(c, r);
      scene.add(obj);
      renderer.render(scene, camera);
      sc.drawImage(renderer.domElement, c * frameSize, r * frameSize);
      scene.remove(obj);
    }
  }

  renderer.dispose();
  return {
    dataUrl: sheet.toDataURL("image/png"),
    originY,
    frameSize,
    columns,
    rows,
  };
}

async function run() {
  let resolveAssets;
  const assetsLoaded = new Promise((r) => {
    resolveAssets = r;
  });
  const manager = new THREE.LoadingManager(() => resolveAssets());
  const loader = new THREE.TextureLoader(manager);

  const teamMats = [
    createMilitaryMaterials(loader, 0),
    createMilitaryMaterials(loader, 1),
  ];
  await assetsLoaded;
  await new Promise((r) => setTimeout(r, 250));

  const results = {};

  for (const team of [0, 1]) {
    const mats = teamMats[team];

    // 1. Armored PBR Headquarters (368x368 single frame, unified ~34.6 px/unit at displaySize=218)
    results[`headquarters-${team}.png`] = await bakeGrid({
      frameSize: 368,
      frustum: 3.15,
      lookY: 1.2,
      columns: 1,
      rows: 1,
      buildCell: () => {
        const hq = buildPbrHeadquarters(mats);
        hq.rotation.y = 0.14;
        return hq;
      },
    });

    // 2. Main Battle Tank (160x160 x 16 headings, unified ~34.5 px/unit at displaySize=152)
    results[`tank-${team}.png`] = await bakeGrid({
      frameSize: 160,
      frustum: 2.2,
      lookY: 0.42,
      columns: 16,
      rows: 1,
      buildCell: (col) => {
        const tank = buildPbrTank(mats);
        tank.rotation.y = yawForScreenAngle((col * Math.PI * 2) / 16);
        return tank;
      },
    });

    // 3. Industrial Resource Harvester (144x144 x 16 headings, unified ~34.7 px/unit at displaySize=132)
    results[`harvester-${team}.png`] = await bakeGrid({
      frameSize: 144,
      frustum: 1.9,
      lookY: 0.45,
      columns: 16,
      rows: 1,
      buildCell: (col) => {
        const harv = buildPbrHarvester(mats);
        harv.rotation.y = yawForScreenAngle((col * Math.PI * 2) / 16);
        return harv;
      },
    });

    // 4. Tactical Powered-Armor Sentinel (96x96 x 16 headings x 9 rows, heroic ~37.5 px/unit at displaySize=84)
    results[`soldier-${team}.png`] = await bakeGrid({
      frameSize: 96,
      frustum: 1.12,
      lookY: 0.74,
      columns: 16,
      rows: 9,
      buildCell: (col, row) => {
        const sentinel = buildPbrSentinel(mats, {
          showRing: false,
          stridePhase: row === 0 ? null : (row - 1) / 8,
        });
        sentinel.rotation.y = yawForScreenAngle((col * Math.PI * 2) / 16);
        return sentinel;
      },
    });
  }

  window.__UNITS_RESULT__ = results;
}

run().catch((err) => console.error(err));

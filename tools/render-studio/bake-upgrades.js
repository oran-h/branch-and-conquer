import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { loadTacticalSoldier } from "./soldier-rig.js";

function yawForScreenAngle(angle) {
  return Math.PI / 2 - angle;
}

async function bakeGrid({
  frameSize,
  frustum,
  lookY,
  columns,
  rows = 1,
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

function fitAndOutlinePortrait(
  srcCanvas,
  dstCtx,
  cellX,
  frameSize,
  crops = {},
) {
  const { cropTop = 0, cropBottom = 0 } = crops;
  const sw = srcCanvas.width;
  const sh = srcCanvas.height;
  const sCtx = srcCanvas.getContext("2d");
  const { data } = sCtx.getImageData(0, 0, sw, sh);
  let minX = sw,
    minY = sh,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (data[(y * sw + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return;
  const rawH = maxY - minY;
  if (cropTop > 0) minY = Math.round(minY + rawH * cropTop);
  if (cropBottom > 0) maxY = Math.round(maxY - rawH * cropBottom);
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const pad = 4;
  const avail = frameSize - pad * 2;
  const scale = Math.min(avail / bw, avail / bh);
  const dw = Math.round(bw * scale);
  const dh = Math.round(bh * scale);
  const dx = cellX + Math.round((frameSize - dw) / 2);
  const dy = Math.round((frameSize - dh) / 2);

  const sil = document.createElement("canvas");
  sil.width = bw;
  sil.height = bh;
  const silCtx = sil.getContext("2d");
  silCtx.drawImage(srcCanvas, minX, minY, bw, bh, 0, 0, bw, bh);
  silCtx.globalCompositeOperation = "source-in";
  silCtx.fillStyle = "rgba(12, 18, 22, 0.92)";
  silCtx.fillRect(0, 0, bw, bh);

  for (const [ox, oy] of [
    [-1.5, 0],
    [1.5, 0],
    [0, -1.5],
    [0, 1.5],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    dstCtx.drawImage(sil, 0, 0, bw, bh, dx + ox, dy + oy, dw, dh);
  }
  dstCtx.drawImage(srcCanvas, minX, minY, bw, bh, dx, dy, dw, dh);
}

async function bakeUpgradedPortraits(team) {
  const frameSize = 128;
  const superSize = 256;
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(superSize, superSize, false);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.65;

  const key = new THREE.DirectionalLight(0xfff4de, 3.6);
  key.position.set(-8, 13, 11);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xd2e6ff, 1.5);
  fill.position.set(10, 8, 6);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0x9ac8ff, 1.4);
  rim.position.set(6, 10, -10);
  scene.add(rim);
  scene.add(new THREE.HemisphereLight(0xb8d4f0, 0x3d4735, 1.0));

  const specs = [
    { key: "soldier", yaw: 0.42, pitch: 20, cropBottom: 0.28 },
    { key: "shielded-sentinel", yaw: 0.48, pitch: 20, cropBottom: 0.26 },
  ];

  const scratch = document.createElement("canvas");
  scratch.width = superSize;
  scratch.height = superSize;
  const scratchCtx = scratch.getContext("2d");

  const sheet = document.createElement("canvas");
  sheet.width = frameSize * specs.length;
  sheet.height = frameSize;
  const sc = sheet.getContext("2d");
  const dist = 18;

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const obj = (
      await loadTacticalSoldier(s.key, team, {
        targetHeight: 1.54,
        portraitMode: true,
        upgraded: true,
      })
    ).pivot;
    obj.rotation.y = s.yaw;
    scene.add(obj);
    obj.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.56;
    const pitch = (s.pitch * Math.PI) / 180;
    const camera = new THREE.OrthographicCamera(
      -radius,
      radius,
      radius,
      -radius,
      0.1,
      60,
    );
    camera.position.set(
      center.x,
      center.y + Math.sin(pitch) * dist,
      center.z + Math.cos(pitch) * dist,
    );
    camera.lookAt(center);
    camera.updateMatrixWorld(true);

    renderer.render(scene, camera);
    scratchCtx.clearRect(0, 0, superSize, superSize);
    scratchCtx.drawImage(renderer.domElement, 0, 0);
    sc.save();
    sc.beginPath();
    sc.rect(i * frameSize, 0, frameSize, frameSize);
    sc.clip();
    fitAndOutlinePortrait(scratch, sc, i * frameSize, frameSize, {
      cropBottom: s.cropBottom,
    });
    sc.restore();
    scene.remove(obj);
  }

  renderer.dispose();
  return {
    dataUrl: sheet.toDataURL("image/png"),
    originY: 0,
    frameSize,
    columns: specs.length,
    rows: 1,
  };
}

async function run() {
  const soldierPoses = [
    { clip: "Idle_Shoot", time: 0 },
    ...Array.from({ length: 8 }, (_, phase) => ({
      clip: "Run_Gun",
      time: phase / 8,
    })),
  ];

  // Exact same frameSize, frustum, lookY, columns, rows as base sheets in bake-roster.js
  // so originY and animation alignment stay 100% identical on live texture swap.
  const specs = [
    {
      kind: "soldier",
      outKey: "soldier-upgraded",
      frameSize: 96,
      frustum: 1.18,
      lookY: 0.74,
      columns: 16,
      rows: 9,
      poses: soldierPoses,
    },
    {
      kind: "shielded-sentinel",
      outKey: "shielded-sentinel-upgraded",
      frameSize: 96,
      frustum: 1.24,
      lookY: 0.74,
      columns: 16,
      rows: 1,
    },
  ];

  const results = {};
  for (const team of [0, 1]) {
    for (const s of specs) {
      const rig = await loadTacticalSoldier(s.kind, team, {
        targetHeight: 1.54,
        upgraded: true,
      });
      results[`${s.outKey}-${team}.png`] = await bakeGrid({
        frameSize: s.frameSize,
        frustum: s.frustum,
        lookY: s.lookY,
        columns: s.columns,
        rows: s.rows,
        buildCell: (col, row) => {
          if (s.poses) rig.setPose(s.poses[row]);
          const angle = (col * Math.PI * 2) / 16;
          rig.pivot.rotation.y = yawForScreenAngle(angle);
          return rig.pivot;
        },
      });
    }
    results[`portraits-upgraded-${team}.png`] =
      await bakeUpgradedPortraits(team);
  }

  window.__UPGRADES_RESULT__ = results;
}

run().catch((err) => console.error(err));

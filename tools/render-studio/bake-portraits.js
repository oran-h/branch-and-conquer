import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  buildPbrHarvester,
  buildPbrHeadquarters,
  buildPbrTank,
} from "./assets-3d.js";
import { createMilitaryMaterials } from "./materials.js";
import {
  buildPbrAntiTankDrone,
  buildPbrArtillery,
  buildPbrAttackHelicopter,
  buildPbrAttackJeep,
  buildPbrBulldozer,
  buildPbrCryoTrooper,
  buildPbrFlakTruck,
  buildPbrGunboat,
  buildPbrHeavyHarvester,
  buildPbrIronDome,
  buildPbrPontoonBridgelayer,
  buildPbrPort,
  buildPbrRefinery,
  buildPbrRepairDepot,
  buildPbrSniperTower,
  buildPbrStormBeacon,
  buildPbrStrikeDrone,
  buildPbrThief,
  buildPbrTunnelEntrance,
  buildPbrTurret,
  buildPbrWall,
} from "./roster-3d.js";
import {
  buildAttackDog,
  buildCrystalExtractor,
  buildEngineer,
  buildObservationTower,
  buildTroopTransport,
} from "../sprite-baker/procedural.js";
import { loadTacticalSoldier } from "./soldier-rig.js";
import { buildJetSki, buildWarship, navalMaterials } from "./naval-3d.js";

/** Adds 3D main & tail rotor blades to Attack Helicopter for its UI portrait. */
function withHelicopterRotors(heli, mats) {
  const rotor = new THREE.Group();
  rotor.position.set(0, 1.06, 0.04);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.025, 0.11),
      mats.gunmetal,
    );
    blade.rotation.y = (i * Math.PI) / 2 + 0.38;
    rotor.add(blade);
  }
  heli.add(rotor);
  return heli;
}

/** Adds twin 3D autocannon barrels to Turret for its UI portrait (matches #444). */
function withTurretBarrels(turret, mats) {
  for (const bx of [-0.14, 0.14]) {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.075, 0.95, 10),
      mats.steelLight,
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(bx, 0.88, 0.88);
    turret.add(barrel);
  }
  return turret;
}

/** Adds long high-caliber sniper barrel to Sniper Tower for its UI portrait (matches #444). */
function withSniperBarrel(tower, mats) {
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.07, 1.35, 10),
    mats.steelLight,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 2.28, 1.05);
  tower.add(barrel);
  return tower;
}

/** Adds 3D radar dish to Iron Dome mast for its UI portrait. */
function withIronDomeDish(dome, mats) {
  const dish = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.22, 0.08, 16),
    mats.steelLight,
  );
  dish.rotation.x = Math.PI / 2.4;
  dish.rotation.z = -0.35;
  dish.position.set(0.78, 1.88, -0.2);
  dome.add(dish);
  return dome;
}

/** Applies team PBR armor finish to procedural `_Paint` materials. */
function withTeamPaint(obj, mats) {
  obj.traverse((node) => {
    if (!node.isMesh) return;
    if (node.material?.name?.endsWith("_Paint")) node.material = mats.blueArmor;
  });
  return obj;
}

/**
 * Exact PORTRAIT_KINDS order from PR #444 (+ tunnel-entrance, iron-dome, refinery).
 * Infantry use the rigged `soldier.gltf` body, hands & weapons combined with
 * our tactical military visor/goggles, respirator mask, and class headgear!
 */
const PORTRAIT_BUILDERS = [
  {
    key: "headquarters",
    build: (m) => buildPbrHeadquarters(m),
    yaw: 0.55,
    pitch: 26,
    cropTop: 0.08,
  },
  {
    key: "soldier",
    infantry: true,
    yaw: 0.42,
    pitch: 20,
    cropBottom: 0.28,
  },
  {
    key: "artillery",
    build: (m) => buildPbrArtillery(m),
    yaw: 0.88,
    pitch: 28,
    cropTop: 0.1,
    cropRight: 0.12,
  },
  {
    key: "tank",
    build: (m) => buildPbrTank(m),
    yaw: 0.88,
    pitch: 28,
    cropTop: 0.18,
    cropRight: 0.1,
  },
  {
    key: "anti-tank-drone",
    build: (m) => buildPbrAntiTankDrone(m),
    yaw: 0.72,
    pitch: 40,
  },
  {
    key: "shielded-sentinel",
    infantry: true,
    yaw: 0.48,
    pitch: 20,
    cropBottom: 0.26,
  },
  {
    key: "aircraft",
    build: (m) => withHelicopterRotors(buildPbrAttackHelicopter(m), m),
    yaw: 0.88,
    pitch: 34,
    cropLeft: 0.16,
    cropRight: 0.06,
  },
  {
    key: "harvester",
    build: (m) => buildPbrHarvester(m),
    yaw: 0.82,
    pitch: 28,
    cropTop: 0.08,
  },
  {
    key: "heavy-harvester",
    build: (m) => buildPbrHeavyHarvester(m),
    yaw: 0.82,
    pitch: 28,
    cropTop: 0.06,
  },
  {
    key: "turret",
    build: (m) => withTurretBarrels(buildPbrTurret(m), m),
    yaw: 0.75,
    pitch: 30,
  },
  {
    key: "sniper-tower",
    build: (m) => withSniperBarrel(buildPbrSniperTower(m), m),
    yaw: 0.62,
    pitch: 22,
    cropTop: 0.12,
    cropBottom: 0.34,
  },
  {
    key: "medic",
    infantry: true,
    yaw: 0.42,
    pitch: 20,
    cropBottom: 0.28,
  },
  {
    key: "bulldozer",
    build: (m) => buildPbrBulldozer(m),
    yaw: 0.78,
    pitch: 28,
  },
  {
    key: "rpg-soldier",
    infantry: true,
    yaw: 0.45,
    pitch: 20,
    cropBottom: 0.28,
  },
  {
    key: "grenadier",
    infantry: true,
    yaw: -0.32,
    pitch: 20,
    cropBottom: 0.28,
  },
  {
    key: "flame-trooper",
    infantry: true,
    yaw: 0.48,
    pitch: 18,
    cropBottom: 0.22,
    cropLeft: 0.04,
    cropRight: 0.08,
  },
  {
    key: "cryo-trooper",
    build: (m) => buildPbrCryoTrooper(m),
    yaw: 0.5,
    pitch: 20,
    cropBottom: 0.12,
  },
  {
    key: "port",
    build: (m) => buildPbrPort(m),
    yaw: 0.68,
    pitch: 28,
    cropTop: 0.08,
  },
  {
    key: "gunboat",
    build: (m) => buildPbrGunboat(m),
    yaw: 0.84,
    pitch: 28,
    cropTop: 0.12,
  },
  {
    key: "tunnel-entrance",
    build: (m) => buildPbrTunnelEntrance(m),
    yaw: 0.62,
    pitch: 28,
  },
  {
    key: "iron-dome",
    build: (m) => withIronDomeDish(buildPbrIronDome(m), m),
    yaw: 0.62,
    pitch: 28,
  },
  {
    key: "refinery",
    build: (m) => buildPbrRefinery(m),
    yaw: 0.65,
    pitch: 28,
  },
  {
    key: "machine-gunner",
    infantry: true,
    // Its gun is held low at the hip, so less of the bottom is cropped.
    yaw: 0.55,
    pitch: 14,
    cropBottom: 0.06,
  },
  {
    key: "scout",
    infantry: true,
    yaw: 0.5,
    pitch: 20,
    cropBottom: 0.24,
  },
  {
    key: "attack-dog",
    build: (m) => withTeamPaint(buildAttackDog(), m),
    yaw: 0.72,
    pitch: 22,
  },
  {
    key: "flak-truck",
    build: (m) => buildPbrFlakTruck(m),
    yaw: 0.76,
    pitch: 26,
  },
  {
    key: "uav",
    build: (m) => buildPbrStrikeDrone(m),
    yaw: 0.72,
    pitch: 26,
  },
  {
    key: "troop-transport",
    build: (m) => withTeamPaint(buildTroopTransport(), m),
    yaw: 0.74,
    pitch: 26,
  },
  {
    key: "wall",
    build: (m) => buildPbrWall(m),
    yaw: 0.55,
    pitch: 26,
  },
  {
    key: "storm-beacon",
    build: (m) => buildPbrStormBeacon(m),
    yaw: 0.58,
    pitch: 24,
  },
  {
    key: "observation-tower",
    build: (m) => withTeamPaint(buildObservationTower(), m),
    yaw: 0.62,
    pitch: 26,
  },
  {
    key: "crystal-extractor",
    build: (m) => withTeamPaint(buildCrystalExtractor(), m),
    yaw: 0.62,
    pitch: 26,
  },
  {
    key: "engineer",
    build: (m) => withTeamPaint(buildEngineer(), m),
    yaw: 0.52,
    pitch: 20,
  },
  {
    key: "attack-jeep",
    build: (m) => buildPbrAttackJeep(m),
    yaw: 0.74,
    pitch: 26,
  },
  {
    key: "jet-ski",
    build: (_m, team) => buildJetSki(navalMaterials(team)),
    yaw: 0.72,
    pitch: 30,
  },
  {
    key: "warship",
    build: (_m, team) => buildWarship(navalMaterials(team)),
    yaw: 0.82,
    pitch: 28,
  },
  {
    key: "thief",
    build: (m) => buildPbrThief(m),
    yaw: 0.58,
    pitch: 20,
    cropBottom: 0.16,
  },
  {
    key: "pontoon-bridgelayer",
    build: (m) => buildPbrPontoonBridgelayer(m),
    yaw: 0.78,
    pitch: 28,
  },
  {
    key: "repair-depot",
    build: (m) => buildPbrRepairDepot(m, 0),
    yaw: 0.56,
    pitch: 26,
    cropTop: 0.06,
  },
];

/**
 * Crops the non-transparent pixels from a 256x256 supersampled render, adds a
 * crisp 1.5px dark tactical contour so the silhouette pops against dark UI
 * cards (matching PR #444), and scales it to fill 94% of the 128x128 cell!
 */
function fitAndOutlinePortrait(
  srcCanvas,
  dstCtx,
  cellX,
  frameSize,
  crops = {},
) {
  const { cropTop = 0, cropBottom = 0, cropLeft = 0, cropRight = 0 } = crops;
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

  const rawW = maxX - minX;
  const rawH = maxY - minY;
  if (cropTop > 0) minY = Math.round(minY + rawH * cropTop);
  if (cropBottom > 0) maxY = Math.round(maxY - rawH * cropBottom);
  if (cropLeft > 0) minX = Math.round(minX + rawW * cropLeft);
  if (cropRight > 0) maxX = Math.round(maxX - rawW * cropRight);

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const pad = 4; // Fill 94% of the 128x128 portrait frame!
  const avail = frameSize - pad * 2;
  const scale = Math.min(avail / bw, avail / bh);
  const dw = Math.round(bw * scale);
  const dh = Math.round(bh * scale);
  const dx = cellX + Math.round((frameSize - dw) / 2);
  const dy = Math.round((frameSize - dh) / 2);

  // Build silhouetted dark tactical rim stamp so portrait pops on dark UI cards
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

async function run() {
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

  // Bright, high-clarity studio portrait lighting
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

  const pitchDefault = 26;
  const dist = 18;
  const results = {};

  const scratch = document.createElement("canvas");
  scratch.width = superSize;
  scratch.height = superSize;
  const scratchCtx = scratch.getContext("2d");

  for (const team of [0, 1]) {
    const mats = teamMats[team];
    const sheet = document.createElement("canvas");
    sheet.width = frameSize * PORTRAIT_BUILDERS.length;
    sheet.height = frameSize;
    const sc = sheet.getContext("2d");

    for (let i = 0; i < PORTRAIT_BUILDERS.length; i++) {
      const {
        key,
        infantry,
        build,
        yaw,
        pitch: pitchDeg = pitchDefault,
        cropTop = 0,
        cropBottom = 0,
        cropLeft = 0,
        cropRight = 0,
      } = PORTRAIT_BUILDERS[i];
      const pitch = (pitchDeg * Math.PI) / 180;
      const obj = infantry
        ? (
            await loadTacticalSoldier(key, team, {
              targetHeight: 1.54,
              portraitMode: true,
            })
          ).pivot
        : build(mats, team);
      obj.rotation.y = yaw;
      scene.add(obj);
      obj.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const radius = Math.max(size.x, size.y, size.z) * 0.56;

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
        cropTop,
        cropBottom,
        cropLeft,
        cropRight,
      });
      sc.restore();
      scene.remove(obj);
    }

    results[`portraits-${team}.png`] = {
      dataUrl: sheet.toDataURL("image/png"),
      frameSize,
      count: PORTRAIT_BUILDERS.length,
    };
  }

  renderer.dispose();
  window.__PORTRAITS_RESULT__ = results;
}

run().catch((err) => console.error(err));

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createMilitaryMaterials } from "./materials.js";
import {
  buildPbrAntiTankDrone,
  buildPbrArtillery,
  buildPbrAttackHelicopter,
  buildPbrAttackJeep,
  buildPbrBulldozer,
  buildPbrCryoTrooper,
  buildPbrFlakTruck,
  buildPbrPontoonBridgelayer,
  buildPbrGunboat,
  buildPbrHeavyHarvester,
  buildPbrIronDome,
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
import { loadTacticalSoldier } from "./soldier-rig.js";
import { buildJetSki, buildWarship, navalMaterials } from "./naval-3d.js";

function yawForScreenAngle(angle) {
  return Math.PI / 2 - angle;
}

async function bakeGrid({
  frameSize,
  frustum,
  lookY,
  columns,
  rows = 1,
  castGroundShadow = true,
  shadowOpacity = 0.38,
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

  if (castGroundShadow) {
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      new THREE.ShadowMaterial({ opacity: shadowOpacity }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);
  }

  // Unified 42° Oblique Orthographic pitch matching PR #458 terrain, HQ, Tank, Harvester, Sentinel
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
  // Where a model's "Muzzle" marker lands in each heading of the first row,
  // as 0..1 fractions of the frame, so shots start at the drawn barrel.
  const muzzles = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const obj = buildCell(c, r);
      scene.add(obj);
      const tip = r === 0 ? obj.getObjectByName("Muzzle") : undefined;
      if (tip) {
        obj.updateMatrixWorld(true);
        const at = tip.getWorldPosition(new THREE.Vector3()).project(camera);
        muzzles.push([
          Math.round(((at.x + 1) / 2) * 1000) / 1000,
          Math.round(((1 - at.y) / 2) * 1000) / 1000,
        ]);
      }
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
    ...(muzzles.length ? { muzzles } : {}),
  };
}

async function run() {
  const only = new URLSearchParams(window.location.search).get("only");
  const filterSet = only ? new Set(only.split(",")) : null;
  const navalOnly =
    filterSet &&
    [...filterSet].every((kind) => kind === "jet-ski" || kind === "warship");
  let resolveAssets;
  const assetsLoaded = new Promise((r) => {
    resolveAssets = r;
  });
  const manager = new THREE.LoadingManager(() => resolveAssets());
  const loader = new THREE.TextureLoader(manager);

  const teamMats = navalOnly
    ? [navalMaterials(0), navalMaterials(1)]
    : [createMilitaryMaterials(loader, 0), createMilitaryMaterials(loader, 1)];
  if (!navalOnly) await assetsLoaded;
  await new Promise((r) => setTimeout(r, 250));

  const soldierPoses = [
    { clip: "Idle_Shoot", time: 0 },
    ...Array.from({ length: 8 }, (_, phase) => ({
      clip: "Run_Gun",
      time: phase / 8,
    })),
  ];

  const infantrySpecs = [
    {
      key: "soldier",
      frameSize: 96,
      frustum: 1.18,
      lookY: 0.74,
      columns: 16,
      rows: 9,
      poses: soldierPoses,
    },
    {
      key: "medic",
      frameSize: 96,
      frustum: 1.18,
      lookY: 0.74,
      columns: 16,
    },
    {
      key: "rpg-soldier",
      frameSize: 96,
      frustum: 1.26,
      lookY: 0.74,
      columns: 16,
    },
    {
      key: "grenadier",
      frameSize: 96,
      frustum: 1.22,
      lookY: 0.74,
      columns: 16,
    },
    {
      key: "shielded-sentinel",
      frameSize: 96,
      frustum: 1.24,
      lookY: 0.74,
      columns: 16,
    },
    // The flamethrower wand (#749) reaches a little past a rifle.
    {
      key: "flame-trooper",
      frameSize: 96,
      frustum: 1.34,
      lookY: 0.74,
      columns: 16,
    },
    // Held low at the hip, the rotary gun reaches past the others' rifles.
    {
      key: "machine-gunner",
      frameSize: 96,
      frustum: 1.36,
      lookY: 0.7,
      columns: 16,
      poses: [{ clip: "Walk_Shoot", time: 0.25 }],
    },
    {
      key: "scout",
      frameSize: 96,
      frustum: 1.18,
      lookY: 0.74,
      columns: 16,
    },
  ];

  const specs = [
    {
      key: "jet-ski",
      build: buildJetSki,
      frameSize: 112,
      frustum: 1.62,
      lookY: 0.48,
      columns: 16,
      castGroundShadow: false,
    },
    {
      key: "warship",
      build: buildWarship,
      frameSize: 192,
      frustum: 2.78,
      lookY: 0.66,
      columns: 16,
      castGroundShadow: false,
    },
    // Ground Vehicles & Economy (16 headings, unified ~34.5 px/unit)
    {
      key: "heavy-harvester",
      build: buildPbrHeavyHarvester,
      frameSize: 160,
      frustum: 2.3,
      lookY: 0.54,
      columns: 16,
    },
    {
      key: "artillery",
      build: buildPbrArtillery,
      frameSize: 160,
      frustum: 2.4,
      lookY: 0.56,
      columns: 16,
    },
    {
      key: "bulldozer",
      build: buildPbrBulldozer,
      frameSize: 144,
      frustum: 2.02,
      lookY: 0.48,
      columns: 16,
    },
    {
      key: "pontoon-bridgelayer",
      build: buildPbrPontoonBridgelayer,
      frameSize: 144,
      frustum: 2.18,
      lookY: 0.52,
      columns: 16,
    },

    // Air & Naval (16 headings; flyers omit ground shadow so live ground shadows handle altitude!)
    {
      key: "attack-helicopter",
      build: buildPbrAttackHelicopter,
      frameSize: 144,
      frustum: 2.38,
      lookY: 0.44,
      columns: 16,
      castGroundShadow: false,
    },
    {
      key: "anti-tank-drone",
      build: (mats, _col, row) => buildPbrAntiTankDrone(mats, row),
      frameSize: 96,
      frustum: 1.24,
      lookY: 0.34,
      columns: 16,
      rows: 2,
      castGroundShadow: false,
    },
    {
      key: "cryo-trooper",
      build: buildPbrCryoTrooper,
      frameSize: 96,
      frustum: 1.28,
      lookY: 0.74,
      columns: 16,
    },
    {
      key: "thief",
      build: buildPbrThief,
      frameSize: 96,
      frustum: 1.18,
      lookY: 0.74,
      columns: 16,
    },
    {
      key: "attack-jeep",
      build: buildPbrAttackJeep,
      frameSize: 96,
      frustum: 0.95,
      lookY: 0.24,
      columns: 16,
    },
    {
      key: "flak-truck",
      build: buildPbrFlakTruck,
      frameSize: 128,
      frustum: 1.72,
      lookY: 0.56,
      columns: 16,
    },
    {
      key: "drone",
      build: buildPbrStrikeDrone,
      frameSize: 96,
      frustum: 1.28,
      lookY: 0.34,
      columns: 16,
      castGroundShadow: false,
    },
    {
      key: "gunboat",
      build: buildPbrGunboat,
      frameSize: 144,
      frustum: 2.08,
      lookY: 0.45,
      columns: 16,
      shadowOpacity: 0.24,
    },

    // Structures & Defenses (unified ~34.5 px/unit; turret baked in 16 headings with 3D gun)
    {
      key: "turret",
      build: buildPbrTurret,
      frameSize: 112,
      frustum: 1.85,
      lookY: 0.45,
      columns: 16,
    },
    {
      key: "sniper-tower",
      build: buildPbrSniperTower,
      frameSize: 192,
      frustum: 2.0,
      lookY: 1.15,
      columns: 1,
    },
    {
      key: "iron-dome",
      build: buildPbrIronDome,
      frameSize: 160,
      frustum: 1.82,
      lookY: 0.56,
      columns: 1,
    },
    {
      key: "refinery",
      build: buildPbrRefinery,
      frameSize: 160,
      frustum: 1.82,
      lookY: 0.52,
      columns: 1,
    },
    {
      key: "port",
      build: buildPbrPort,
      frameSize: 288,
      frustum: 2.85,
      lookY: 0.98,
      columns: 1,
    },
    {
      key: "tunnel-entrance",
      build: buildPbrTunnelEntrance,
      frameSize: 160,
      frustum: 1.85,
      lookY: 0.58,
      columns: 1,
    },
    // Repair Depot (#747): a 3×3 hangar, scaled like the headquarters; one
    // column per state (0 empty, door open; 1 repairing, door down).
    {
      key: "repair-depot",
      build: buildPbrRepairDepot,
      frameSize: 352,
      frustum: 3.05,
      lookY: 1.0,
      columns: 2,
      states: true,
    },
    {
      key: "wall",
      build: buildPbrWall,
      frameSize: 96,
      frustum: 1.28,
      lookY: 0.48,
      columns: 1,
    },
    {
      key: "storm-beacon",
      build: buildPbrStormBeacon,
      frameSize: 160,
      frustum: 1.85,
      lookY: 0.96,
      columns: 1,
    },
  ];

  const results = {};
  for (const team of [0, 1]) {
    const mats = teamMats[team];
    for (const inf of infantrySpecs) {
      if (filterSet && !filterSet.has(inf.key)) continue;
      const rig = await loadTacticalSoldier(inf.key, team, {
        targetHeight: 1.54,
      });
      results[`${inf.key}-${team}.png`] = await bakeGrid({
        frameSize: inf.frameSize,
        frustum: inf.frustum,
        lookY: inf.lookY,
        columns: inf.columns,
        rows: inf.rows ?? 1,
        buildCell: (col, row) => {
          if (inf.poses) {
            rig.setPose(inf.poses[row]);
          }
          const angle = (col * Math.PI * 2) / 16;
          rig.pivot.rotation.y = yawForScreenAngle(angle);
          return rig.pivot;
        },
      });
    }
    for (const s of specs) {
      if (filterSet && !filterSet.has(s.key)) continue;
      results[`${s.key}-${team}.png`] = await bakeGrid({
        frameSize: s.frameSize,
        frustum: s.frustum,
        lookY: s.lookY,
        columns: s.columns,
        rows: s.rows ?? 1,
        castGroundShadow: s.castGroundShadow ?? true,
        shadowOpacity: s.shadowOpacity ?? 0.38,
        buildCell: (col, row) => {
          const obj = s.build(
            s.key === "jet-ski" || s.key === "warship"
              ? navalMaterials(team)
              : mats,
            col,
            row,
          );
          // A `states` sheet shows one state per column at a fixed yaw.
          if (s.columns > 1 && !s.states) {
            obj.rotation.y = yawForScreenAngle((col * Math.PI * 2) / s.columns);
          } else {
            obj.rotation.y = 0.14;
          }
          return obj;
        },
      });
    }
  }

  window.__ROSTER_RESULT__ = results;
}

run().catch((err) => console.error(err));

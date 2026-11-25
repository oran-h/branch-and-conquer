import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  gripLauncher,
  mountGrenadeBelt,
  mountKnitCap,
} from "../sprite-baker/grenadier-kit.js";
import { PROPS } from "../sprite-baker/props.js";

const SOLDIER_URL = new URL(
  "../sprite-baker/models/soldier.gltf",
  import.meta.url,
).href;

const SOLDIER_WEAPONS = [
  "GrenadeLauncher",
  "Knife_1",
  "Knife_2",
  "Pistol",
  "Revolver",
  "Revolver_Small",
  "RocketLauncher",
  "ShortCannon",
  "Shotgun",
  "Shovel",
  "SMG",
  "Sniper",
  "Sniper_2",
];

const TEAM_PALETTE = [
  {
    main: "#2b72bf",
    dark: "#1b497d",
    visor: "#f6b426",
    visorEmissive: "#b86b08",
    cyan: "#5ce6ff",
    cyanEmissive: "#1499cc",
  },
  {
    main: "#cc3e2b",
    dark: "#852216",
    visor: "#f6b426",
    visorEmissive: "#b86b08",
    cyan: "#ff9e5e",
    cyanEmissive: "#cc4e14",
  },
];

function findPart(model, baseName) {
  let found = null;
  model.traverse((node) => {
    if (!found && !node.isBone && node.name.replace(/_\d+$/, "") === baseName) {
      found = node;
    }
  });
  return found;
}

function findBone(model, boneName) {
  let found = null;
  model.traverse((node) => {
    if (!found && node.isBone && node.name === boneName) {
      found = node;
    }
  });
  return found;
}

/**
 * Mounts a sculpted tactical military visor/goggles, ballistic lower-face
 * respirator mask, and class-specific headgear accessories in `Head`'s local
 * coordinate space (y ~ 2.9..3.9, radius ~ 0.58, +Z forward), completely
 * replacing the cartoon face & eyes while moving with the skeletal animation.
 */
function mountTacticalHeadgear(model, kind, team) {
  const headPart = findPart(model, "Head");
  if (!headPart) return;
  const pal = TEAM_PALETTE[team];

  const group = new THREE.Group();
  group.name = "TacticalVisorKit";

  const darkMaskMat = new THREE.MeshStandardMaterial({
    color: "#1b2226",
    roughness: 0.62,
    metalness: 0.28,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: "#2a333a",
    roughness: 0.42,
    metalness: 0.55,
  });
  const isCyanVisor = kind === "shielded-sentinel" || kind === "medic";
  const visorMat = new THREE.MeshStandardMaterial({
    color: isCyanVisor ? pal.cyan : pal.visor,
    emissive: isCyanVisor ? pal.cyanEmissive : pal.visorEmissive,
    emissiveIntensity: 0.75,
    roughness: 0.14,
    metalness: 0.45,
  });
  const teamMat = new THREE.MeshStandardMaterial({
    color: kind === "medic" ? "#edf2f0" : pal.main,
    roughness: 0.36,
    metalness: 0.25,
  });

  // 1. Contoured lower-face ballistic balaclava & respirator mask (covers cartoon mouth/cheeks/skin)
  const maskWrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.44, 0.42, 24, 1, false, -1.35, 2.7),
    darkMaskMat,
  );
  maskWrap.position.set(0, 3.04, 0.05);
  group.add(maskWrap);

  // Sculpted front respirator filter snout & cheek canisters
  const respirator = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.24, 0.28),
    frameMat,
  );
  respirator.position.set(0, 3.0, 0.47);
  respirator.rotation.x = 0.22;
  group.add(respirator);

  for (const sx of [-0.22, 0.22]) {
    const canister = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.16, 12),
      darkMaskMat,
    );
    canister.position.set(sx, 2.98, 0.44);
    canister.rotation.set(Math.PI / 2, sx * 0.4, 0);
    group.add(canister);
  }

  // 2. Wide wrap-around panoramic tactical combat goggles / visor across the eyes
  const goggleFrame = new THREE.Mesh(
    new THREE.CylinderGeometry(0.605, 0.595, 0.27, 24, 1, false, -1.15, 2.3),
    frameMat,
  );
  goggleFrame.position.set(0, 3.27, 0.07);
  group.add(goggleFrame);

  const goggleLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.61, 0.19, 24, 1, false, -1.04, 2.08),
    visorMat,
  );
  goggleLens.position.set(0, 3.27, 0.08);
  group.add(goggleLens);

  // Goggle strap wrapping around the back of the head
  const strap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.595, 0.595, 0.12, 24),
    darkMaskMat,
  );
  strap.position.set(0, 3.28, 0.02);
  group.add(strap);

  // Side tactical comms headsets / ear guards
  for (const sx of [-0.57, 0.57]) {
    const earCup = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.26, 0.24),
      frameMat,
    );
    earCup.position.set(sx, 3.26, 0.02);
    group.add(earCup);
  }

  // 3. Class-specific helmet brow / crest details
  if (kind === "soldier" || kind === "shielded-sentinel") {
    // Front armored helmet brow rim & NVG mount shroud
    const brow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.64, 0.64, 0.14, 24, 1, false, -1.15, 2.3),
      teamMat,
    );
    brow.position.set(0, 3.46, 0.06);
    group.add(brow);

    const nvgMount = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.14, 0.12),
      frameMat,
    );
    nvgMount.position.set(0, 3.55, 0.58);
    group.add(nvgMount);
  } else if (kind === "medic") {
    // White medic brow plate + bold raised 3D red medical cross emblem on forehead
    const redCrossMat = new THREE.MeshStandardMaterial({
      color: "#e02b20",
      emissive: "#6b0d08",
      emissiveIntensity: 0.35,
      roughness: 0.35,
    });
    const badge = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.28, 0.1),
      teamMat,
    );
    badge.position.set(0, 3.55, 0.65);
    badge.rotation.x = -0.14;
    group.add(badge);

    const crossH = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.08, 0.12),
      redCrossMat,
    );
    crossH.position.set(0, 3.55, 0.665);
    crossH.rotation.x = -0.14;
    group.add(crossH);

    const crossV = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.24, 0.12),
      redCrossMat,
    );
    crossV.position.set(0, 3.55, 0.665);
    crossV.rotation.x = -0.14;
    group.add(crossV);
  } else if (kind === "grenadier") {
    // High armored blast gorget / neck collar for demolition specialist
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.64, 0.24, 20),
      frameMat,
    );
    collar.position.set(0, 2.84, 0.04);
    group.add(collar);
  }

  group.position.copy(headPart.position);
  group.quaternion.copy(headPart.quaternion);
  group.scale.copy(headPart.scale);
  headPart.parent.add(group);
}

/**
 * Heavy ballistic riot shield with glowing cyan energy trim, armored viewport,
 * and faction front plate, angled on the Shielded Sentinel's left arm so his
 * helmet, visor, chest, and rifle are always clearly visible.
 */
function buildTacticalRiotShield(team, openAngle = false) {
  const pal = TEAM_PALETTE[team];
  const plateMat = new THREE.MeshStandardMaterial({
    color: pal.main,
    roughness: 0.34,
    metalness: 0.32,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: "#1b232a",
    roughness: 0.42,
    metalness: 0.58,
  });
  const energyTrim = new THREE.MeshStandardMaterial({
    color: pal.cyan,
    emissive: pal.cyanEmissive,
    emissiveIntensity: 1.1,
    roughness: 0.15,
    metalness: 0.3,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: "#0e202e",
    roughness: 0.1,
    metalness: 0.72,
  });

  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.76, 0.07), frameMat));

  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(0.57, 0.79, 0.03),
    energyTrim,
  );
  rim.position.z = 0.015;
  group.add(rim);

  const front = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.64, 0.04),
    plateMat,
  );
  front.position.z = 0.032;
  group.add(front);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.11, 0.045), glass);
  visor.position.set(0, 0.19, 0.04);
  group.add(visor);

  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.042, 0.045),
    energyTrim,
  );
  bar.position.set(0, 0.04, 0.044);
  group.add(bar);

  if (openAngle) {
    group.dataset = { openAngle: true };
  }
  return group;
}

/**
 * Loads and configures a rigged `soldier.gltf` instance for `kind` ("soldier",
 * "shielded-sentinel", "medic", "rpg-soldier", "grenadier") and `team` (0 | 1)
 * with tactical visor/goggles, class gear, PBR materials, and a `setPose(pose)`
 * controller for `Idle_Shoot` and `Run_Gun` skeletal animations.
 */
export async function loadTacticalSoldier(
  kind,
  team,
  { targetHeight = 1.54, portraitMode = false } = {},
) {
  const gltf = await new GLTFLoader().loadAsync(SOLDIER_URL);
  const model = gltf.scene;
  const pal = TEAM_PALETTE[team];

  // 1. Mount class-specific headgear & chest equipment before collecting materials
  if (kind === "grenadier") {
    mountKnitCap(model);
    mountGrenadeBelt(model);
  }
  mountTacticalHeadgear(model, kind, team);

  // Medic armored white trauma backpack with red cross on Torso bone
  if (kind === "medic") {
    const torso = findBone(model, "Torso");
    if (torso) {
      const pack = new THREE.Group();
      const whiteMat = new THREE.MeshStandardMaterial({
        color: "#eef3f1",
        roughness: 0.38,
        metalness: 0.15,
      });
      const redMat = new THREE.MeshStandardMaterial({
        color: "#e02b20",
        emissive: "#5e0c08",
        emissiveIntensity: 0.3,
        roughness: 0.38,
      });
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.38, 0.2),
        whiteMat,
      );
      box.position.set(0, 0.12, -0.24);
      pack.add(box);
      const ch = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.055, 0.22),
        redMat,
      );
      ch.position.set(0, 0.14, -0.24);
      pack.add(ch);
      const cv = new THREE.Mesh(
        new THREE.BoxGeometry(0.055, 0.18, 0.22),
        redMat,
      );
      cv.position.set(0, 0.14, -0.24);
      pack.add(cv);
      torso.add(pack);
    }
  }

  // 2. Hide unused weapons
  const hideList =
    kind === "medic"
      ? ["AK", ...SOLDIER_WEAPONS.filter((n) => n !== "Pistol")]
      : kind === "rpg-soldier"
        ? ["AK", ...SOLDIER_WEAPONS]
        : kind === "grenadier"
          ? ["AK", ...SOLDIER_WEAPONS.filter((n) => n !== "GrenadeLauncher")]
          : SOLDIER_WEAPONS;

  model.traverse((node) => {
    if (hideList.includes(node.name)) node.visible = false;
  });

  // 3. Replace RPG Soldier's RocketLauncher with 3D RPG-7 & Head with Bandana
  const swaps =
    kind === "rpg-soldier"
      ? [
          { node: "RocketLauncher", with: "rpg7", offset: [-3.1, 1.9, 0.8] },
          { node: "Head", with: "bandana" },
        ]
      : [];

  for (const swap of swaps) {
    const targetNode = findPart(model, swap.node);
    const buildProp = PROPS[swap.with];
    if (targetNode && buildProp) {
      const shape = buildProp();
      const [dx, dy, dz] = swap.offset ?? [0, 0, 0];
      shape.position.x += dx;
      shape.position.y += dy;
      shape.position.z += dz;
      const prop = new THREE.Group().add(shape);
      prop.position.copy(targetNode.position);
      prop.quaternion.copy(targetNode.quaternion);
      prop.scale.copy(targetNode.scale);
      targetNode.parent.add(prop);
      targetNode.visible = false;
    }
  }

  // 4. Upgrade materials to unified military PBR finish & faction palette
  model.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
    for (const mat of [node.material].flat()) {
      if (!mat) continue;
      if (mat.name === "Character_Main") {
        mat.color.set(kind === "medic" ? "#eef3f1" : pal.main);
        mat.roughness = 0.42;
        mat.metalness = 0.22;
      } else if (mat.name === "Pants") {
        if (kind === "medic") {
          mat.color.set(pal.main);
          mat.roughness = 0.48;
        } else if (kind === "grenadier") {
          mat.color.set("#424b2d");
          mat.roughness = 0.68;
        } else if (kind === "shielded-sentinel") {
          mat.color.set("#25303a");
          mat.roughness = 0.58;
        } else {
          mat.color.set("#2b333a");
          mat.roughness = 0.62;
        }
      } else if (mat.name === "Skin") {
        // Dark tactical gloves & neck balaclava so zero cartoon skin shows
        mat.color.set("#232a30");
        mat.roughness = 0.65;
        mat.metalness = 0.15;
      } else if (mat.name === "Black") {
        mat.color.set("#181e22");
        mat.roughness = 0.45;
        mat.metalness = 0.48;
      }
    }
  });

  // 5. Set initial pose & compute foot-anchored scale
  const mixer = new THREE.AnimationMixer(model);
  function setPose(pose) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, pose.clip);
    if (!clip) throw new Error(`no animation named ${pose.clip}`);
    mixer.stopAllAction();
    mixer.clipAction(clip).reset().play();
    mixer.setTime(pose.time * clip.duration);
    model.updateMatrixWorld(true);
    if (kind === "grenadier") gripLauncher(model);
  }

  setPose({ clip: "Idle_Shoot", time: 0 });

  const box = new THREE.Box3().setFromObject(model, true);
  const size = box.getSize(new THREE.Vector3());
  const pivot = new THREE.Group().add(model);
  model.position.y = -box.min.y;
  const s = targetHeight / size.y;
  pivot.scale.setScalar(s);
  if (kind === "grenadier") {
    pivot.scale.x *= 1.15;
    pivot.scale.z *= 1.15;
  }

  // 6. Attach Riot Shield on left arm for Shielded Sentinel
  if (kind === "shielded-sentinel") {
    const shield = buildTacticalRiotShield(team, portraitMode);
    shield.scale.setScalar(size.y * 0.78);
    if (portraitMode) {
      // Held on left arm beside his torso so helmet, visor & rifle are 100% visible
      shield.position.set(-0.34 * size.y, 0.44 * size.y, 0.22 * size.y);
      shield.rotation.y = -0.36;
    } else {
      shield.position.set(-0.34 * size.y, 0.44 * size.y, 0.22 * size.y);
      shield.rotation.y = -0.35;
    }
    shield.traverse((node) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    pivot.add(shield);
  }

  return { pivot, setPose };
}

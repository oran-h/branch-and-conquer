import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  gripLauncher,
  mountGrenadeBelt,
  mountKnitCap,
} from "../sprite-baker/grenadier-kit.js";
import {
  holdGunLow,
  mountBandolier,
  mountBoonieHat,
  mountMachineGun,
} from "../sprite-baker/gunner-kit.js";
import { mountFlameWand, mountFuelTanks } from "../sprite-baker/flame-kit.js";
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
function mountTacticalHeadgear(model, kind, team, upgraded = false) {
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
  const goldMat = new THREE.MeshStandardMaterial({
    color: "#e6b84c",
    roughness: 0.28,
    metalness: 0.72,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: "#b7c4ce",
    roughness: 0.3,
    metalness: 0.68,
  });
  const isCyanVisor = kind === "shielded-sentinel" || kind === "medic";
  const visorMat = new THREE.MeshStandardMaterial({
    color: isCyanVisor ? pal.cyan : pal.visor,
    emissive: isCyanVisor ? pal.cyanEmissive : pal.visorEmissive,
    emissiveIntensity: upgraded ? 1.05 : 0.75,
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
      upgraded ? titaniumMat : teamMat,
    );
    brow.position.set(0, 3.46, 0.06);
    group.add(brow);

    const nvgMount = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.14, 0.12),
      upgraded ? goldMat : frameMat,
    );
    nvgMount.position.set(0, 3.55, 0.58);
    group.add(nvgMount);

    if (upgraded) {
      // Sculpted armored central helmet crest ridge + veteran gold stripe
      const crestBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.22, 0.88),
        frameMat,
      );
      crestBase.position.set(0, 3.92, 0.0);
      group.add(crestBase);

      const crestFin = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.94),
        goldMat,
      );
      crestFin.position.set(0, 4.04, 0.02);
      group.add(crestFin);

      // Right-temple tactical target-acquisition rangefinder module
      const rfStem = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.18, 0.28),
        titaniumMat,
      );
      rfStem.position.set(-0.66, 3.44, 0.12);
      group.add(rfStem);

      const rfLens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.085, 0.18, 12),
        visorMat,
      );
      rfLens.rotation.x = Math.PI / 2;
      rfLens.position.set(-0.68, 3.44, 0.28);
      group.add(rfLens);
    }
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
 * Heavy Twin-Rail Pulse Rifle for Weapons +3 upgraded Sentinels.
 * Built in the `AK` node's local coordinate system (+X muzzle forward, +Y up),
 * replacing the standard rifle with a visibly longer, bulkier twin-rail weapon
 * featuring an elevated tactical optic scope, recessed energy accelerator rails,
 * under-barrel capacitor drum, and wide titanium/gold muzzle compensator.
 */
function buildUpgradedPulseRifle(team) {
  const pal = TEAM_PALETTE[team];
  const gunmetal = new THREE.MeshStandardMaterial({
    color: "#202830",
    roughness: 0.38,
    metalness: 0.65,
  });
  const titanium = new THREE.MeshStandardMaterial({
    color: "#bcc8d2",
    roughness: 0.26,
    metalness: 0.74,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: "#ebb946",
    roughness: 0.26,
    metalness: 0.72,
  });
  const teamArmor = new THREE.MeshStandardMaterial({
    color: pal.main,
    roughness: 0.36,
    metalness: 0.32,
  });
  const coilGlow = new THREE.MeshStandardMaterial({
    color: "#ffd966",
    emissive: "#d98218",
    emissiveIntensity: 1.35,
    roughness: 0.18,
    metalness: 0.25,
  });

  const group = new THREE.Group();
  group.name = "UpgradedPulseRifle";

  const addBox = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };

  // Heavy armored buttstock & cheek rest (-X)
  addBox(1.85, 0.88, 0.42, -1.65, -0.08, 0, gunmetal);
  addBox(0.32, 0.96, 0.46, -2.52, -0.1, 0, titanium);
  addBox(1.2, 0.26, 0.46, -1.5, 0.42, 0, teamArmor);

  // Bulky central receiver & pistol grip
  addBox(2.85, 1.02, 0.62, 0.45, 0.08, 0, gunmetal);
  addBox(2.2, 0.42, 0.68, 0.55, 0.28, 0, teamArmor);
  addBox(0.42, 0.95, 0.34, -0.45, -0.78, 0, gunmetal).rotation.z = 0.22;

  // Extended high-capacity energy capacitor magazine underneath
  addBox(0.95, 1.15, 0.52, 0.85, -0.82, 0, titanium);
  addBox(0.75, 0.28, 0.56, 0.85, -1.18, 0, gold);

  // Foregrip & bulky under-barrel stabilizer shroud
  addBox(1.85, 0.56, 0.64, 2.3, -0.24, 0, gunmetal);
  addBox(1.3, 0.22, 0.68, 2.25, -0.46, 0, titanium);

  // Twin parallel magnetic accelerator rails extending well past standard barrel (+X)
  addBox(2.75, 0.32, 0.56, 3.15, 0.48, 0, titanium);
  addBox(2.75, 0.3, 0.56, 3.15, -0.12, 0, titanium);

  // Recessed glowing gold-amber pulse accelerator core between the twin rails
  addBox(2.5, 0.28, 0.38, 3.05, 0.18, 0, coilGlow);

  // Rail reinforcement collars along the barrel
  for (const rx of [2.3, 3.3, 4.15]) {
    addBox(0.3, 0.98, 0.66, rx, 0.18, 0, gunmetal);
    addBox(0.12, 1.02, 0.68, rx, 0.18, 0, gold);
  }

  // Wide flared titanium & gold muzzle brake / compensator at tip (+X = 4.65)
  addBox(0.62, 1.04, 0.72, 4.65, 0.18, 0, titanium);
  addBox(0.24, 1.12, 0.76, 4.88, 0.18, 0, gold);

  // High-profile top tactical optic scope & mount rail (unmistakable silhouette bump)
  addBox(1.8, 0.22, 0.34, 0.65, 0.7, 0, gunmetal);
  const scopeBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.3, 1.85, 14),
    gunmetal,
  );
  scopeBody.rotation.z = -Math.PI / 2;
  scopeBody.position.set(0.7, 1.12, 0);
  group.add(scopeBody);

  const scopeRingFront = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.38, 0.32, 14),
    gold,
  );
  scopeRingFront.rotation.z = -Math.PI / 2;
  scopeRingFront.position.set(1.52, 1.12, 0);
  group.add(scopeRingFront);

  const scopeLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.26, 0.1, 12),
    coilGlow,
  );
  scopeLens.rotation.z = -Math.PI / 2;
  scopeLens.position.set(1.66, 1.12, 0);
  group.add(scopeLens);

  return group;
}

/**
 * Mounts sculpted veteran shoulder pauldrons, armored chest plate, and a
 * dual-capacitor dorsal power pack with vertical comms antenna onto `Torso`
 * so the upgraded Sentinel reads as heavy veteran infantry even when idle
 * at 60% zoom from any angle.
 */
function mountVeteranArmorKit(model, team) {
  const torso = findBone(model, "Torso");
  if (!torso) return;
  const pal = TEAM_PALETTE[team];

  const armorMat = new THREE.MeshStandardMaterial({
    color: pal.main,
    roughness: 0.34,
    metalness: 0.34,
  });
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: "#bcc8d2",
    roughness: 0.28,
    metalness: 0.7,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: "#1e262e",
    roughness: 0.42,
    metalness: 0.58,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: "#ebb946",
    roughness: 0.26,
    metalness: 0.72,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: "#ffd966",
    emissive: "#d98218",
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });

  const kit = new THREE.Group();
  kit.name = "VeteranArmorKit";

  // 1. Broad angled armored shoulder pauldrons (left & right) with gold chevron band
  for (const sx of [-1, 1]) {
    const pauldron = new THREE.Group();
    pauldron.position.set(sx * 0.44, 0.34, 0.02);
    pauldron.rotation.z = -sx * 0.26;

    const mainPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.24, 0.4),
      armorMat,
    );
    pauldron.add(mainPlate);

    const upperLip = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.08, 0.44),
      titaniumMat,
    );
    upperLip.position.set(sx * 0.02, 0.12, 0);
    pauldron.add(upperLip);

    const goldStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.35, 0.07, 0.14),
      goldMat,
    );
    goldStripe.position.set(sx * 0.01, 0.03, 0.16);
    pauldron.add(goldStripe);

    kit.add(pauldron);
  }

  // 2. Heavy armored chest rig plate & gold sternum clasp
  const chestPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.34, 0.14),
    gunmetalMat,
  );
  chestPlate.position.set(0, 0.2, 0.22);
  kit.add(chestPlate);

  const clasp = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.12, 0.16),
    goldMat,
  );
  clasp.position.set(0, 0.24, 0.24);
  kit.add(clasp);

  // 3. Dual-capacitor dorsal power pack on back + vertical targeting antenna
  const packBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.46, 0.24),
    gunmetalMat,
  );
  packBody.position.set(0, 0.2, -0.28);
  kit.add(packBody);

  const packHood = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.12, 0.28),
    titaniumMat,
  );
  packHood.position.set(0, 0.44, -0.28);
  kit.add(packHood);

  for (const cx of [-0.14, 0.14]) {
    const cell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.36, 12),
      titaniumMat,
    );
    cell.position.set(cx, 0.22, -0.4);
    kit.add(cell);

    const cellGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.14, 12),
      coreMat,
    );
    cellGlow.position.set(cx, 0.28, -0.42);
    kit.add(cellGlow);
  }

  // Sleek military blade comms fin on left side of dorsal pack (no cartoon ball!)
  const fin = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.52, 0.12),
    gunmetalMat,
  );
  fin.position.set(0.24, 0.68, -0.3);
  fin.rotation.x = -0.18;
  kit.add(fin);

  const finTrim = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.14, 0.13),
    titaniumMat,
  );
  finTrim.position.set(0.24, 0.88, -0.34);
  finTrim.rotation.x = -0.18;
  kit.add(finTrim);

  torso.add(kit);
}

/**
 * Heavy ballistic riot shield with glowing cyan energy trim, armored viewport,
 * and faction front plate, angled on the Shielded Sentinel's left arm so his
 * helmet, visor, chest, and rifle are always clearly visible.
 * When `upgraded` is true, upgrades to a wider Heavy Reinforced Aegis Shield
 * with beveled upper armor wings, titanium/gold hood, dual energy rails, and
 * cross-braced steel bash bars.
 */
function buildTacticalRiotShield(team, openAngle = false, upgraded = false) {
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
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: "#bcc8d2",
    roughness: 0.28,
    metalness: 0.72,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: "#ebb946",
    roughness: 0.26,
    metalness: 0.74,
  });
  const energyTrim = new THREE.MeshStandardMaterial({
    color: pal.cyan,
    emissive: pal.cyanEmissive,
    emissiveIntensity: upgraded ? 1.45 : 1.1,
    roughness: 0.15,
    metalness: 0.3,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: "#0e202e",
    roughness: 0.1,
    metalness: 0.72,
  });

  const group = new THREE.Group();
  const w = upgraded ? 0.66 : 0.54;
  const h = upgraded ? 0.84 : 0.76;

  group.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), frameMat));

  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.04, h + 0.04, 0.032),
    energyTrim,
  );
  rim.position.z = 0.015;
  group.add(rim);

  const front = new THREE.Mesh(
    new THREE.BoxGeometry(w - 0.1, h - 0.12, 0.045),
    plateMat,
  );
  front.position.z = 0.034;
  group.add(front);

  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(upgraded ? 0.42 : 0.34, 0.11, 0.05),
    glass,
  );
  visor.position.set(0, 0.21, 0.042);
  group.add(visor);

  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(upgraded ? 0.4 : 0.3, 0.045, 0.05),
    energyTrim,
  );
  bar.position.set(0, 0.05, 0.046);
  group.add(bar);

  if (upgraded) {
    // Wide beveled titanium upper armor wings
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.48, 0.075),
        titaniumMat,
      );
      wing.position.set(sx * 0.36, 0.12, 0.01);
      wing.rotation.y = -sx * 0.28;
      group.add(wing);

      // Vertical glowing emitter strip on wing
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.42, 0.04),
        energyTrim,
      );
      rail.position.set(sx * 0.34, 0.12, 0.042);
      group.add(rail);
    }

    // Heavy gold-titanium armored top brow hood & bottom ramming skirt
    const topHood = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.11, 0.12),
      goldMat,
    );
    topHood.position.set(0, 0.44, 0.02);
    group.add(topHood);

    const bottomSkirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.1, 0.1),
      titaniumMat,
    );
    bottomSkirt.position.set(0, -0.42, 0.02);
    group.add(bottomSkirt);

    // Double heavy horizontal steel bash bars + gold center emblem on lower face
    for (const by of [-0.12, -0.24]) {
      const bashBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.055, 0.055),
        titaniumMat,
      );
      bashBar.position.set(0, by, 0.055);
      group.add(bashBar);
    }
    const emblem = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.18, 0.06),
      goldMat,
    );
    emblem.position.set(0, -0.18, 0.06);
    group.add(emblem);
  }

  if (openAngle) {
    group.dataset = { openAngle: true };
  }
  return group;
}

/**
 * Loads and configures a rigged `soldier.gltf` instance for `kind` ("soldier",
 * "shielded-sentinel", "medic", "rpg-soldier", "grenadier", "machine-gunner")
 * and `team` (0 | 1)
 * with tactical visor/goggles, class gear, PBR materials, and a `setPose(pose)`
 * controller for `Idle_Shoot` and `Run_Gun` skeletal animations.
 */
export async function loadTacticalSoldier(
  kind,
  team,
  { targetHeight = 1.54, portraitMode = false, upgraded = false } = {},
) {
  const gltf = await new GLTFLoader().loadAsync(SOLDIER_URL);
  const model = gltf.scene;
  const pal = TEAM_PALETTE[team];

  // 1. Mount class-specific headgear & chest equipment before collecting materials
  if (kind === "grenadier") {
    mountKnitCap(model);
    mountGrenadeBelt(model);
  }
  // The Machine Gunner (#253) keeps its own look: a boonie hat and
  // sunglasses instead of the tactical helmet, an ammunition belt and the
  // rotary gun in place of the rifle.
  if (kind === "machine-gunner") {
    mountMachineGun(model);
    mountBoonieHat(model);
    mountBandolier(model);
  } else if (kind === "scout") {
    mountBoonieHat(model);
  } else mountTacticalHeadgear(model, kind, team, upgraded);
  // The Flame Trooper (#718, #749): twin fuel tanks on the back and a
  // flamethrower wand in place of the rifle.
  if (kind === "flame-trooper") {
    mountFlameWand(model);
    mountFuelTanks(model);
  }
  if (upgraded && (kind === "soldier" || kind === "shielded-sentinel")) {
    mountVeteranArmorKit(model, team);
  }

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
      : kind === "scout"
        ? ["AK", ...SOLDIER_WEAPONS.filter((n) => n !== "SMG")]
        : kind === "rpg-soldier"
          ? ["AK", ...SOLDIER_WEAPONS]
          : kind === "grenadier"
            ? ["AK", ...SOLDIER_WEAPONS.filter((n) => n !== "GrenadeLauncher")]
            : kind === "machine-gunner"
              ? ["AK", ...SOLDIER_WEAPONS]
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

  // 3b. Replace standard AK with Heavy Twin-Rail Pulse Rifle when upgraded
  if (upgraded && (kind === "soldier" || kind === "shielded-sentinel")) {
    const akNode = findPart(model, "AK");
    if (akNode && akNode.parent) {
      const pulseRifle = buildUpgradedPulseRifle(team);
      const prop = new THREE.Group().add(pulseRifle);
      prop.position.copy(akNode.position);
      prop.quaternion.copy(akNode.quaternion);
      prop.scale.copy(akNode.scale);
      akNode.parent.add(prop);
      akNode.visible = false;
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
        } else if (kind === "flame-trooper") {
          mat.color.set("#4a4b3c");
          mat.roughness = 0.7;
        } else if (kind === "grenadier" || kind === "machine-gunner") {
          mat.color.set("#424b2d");
          mat.roughness = 0.68;
        } else if (kind === "scout") {
          mat.color.set("#3c4c38");
          mat.roughness = 0.64;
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
      } else if (mat.name === "Grey" && kind === "machine-gunner") {
        // Its helmet and rifle are hidden, so this only paints the shoulder
        // pads, olive like the fatigues.
        mat.color.set("#424b2d");
        mat.roughness = 0.68;
      } else if (mat.name === "Black") {
        mat.color.set("#181e22");
        mat.roughness = 0.45;
        mat.metalness = 0.48;
      }
    }
  });

  // 5. Set initial pose & compute foot-anchored scale
  // Note: compute scale from the base skeleton body (without the tall comms
  // antenna) so upgraded Sentinels keep the EXACT same stature and foot anchor
  // as base Sentinels during live texture swap!
  const mixer = new THREE.AnimationMixer(model);
  function setPose(pose) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, pose.clip);
    if (!clip) throw new Error(`no animation named ${pose.clip}`);
    mixer.stopAllAction();
    mixer.clipAction(clip).reset().play();
    mixer.setTime(pose.time * clip.duration);
    model.updateMatrixWorld(true);
    if (kind === "grenadier") gripLauncher(model);
    if (kind === "machine-gunner") holdGunLow(model);
  }

  setPose({ clip: "Idle_Shoot", time: 0 });

  const vetKit = model.getObjectByName("VeteranArmorKit");
  if (vetKit) vetKit.visible = false;
  const box = new THREE.Box3().setFromObject(model, true);
  if (vetKit) vetKit.visible = true;
  const size = box.getSize(new THREE.Vector3());
  const pivot = new THREE.Group().add(model);
  model.position.y = -box.min.y;
  const s = targetHeight / size.y;
  pivot.scale.setScalar(s);
  if (kind === "grenadier") {
    pivot.scale.x *= 1.15;
    pivot.scale.z *= 1.15;
  }
  // A burly gunner: broader than the other infantry.
  if (kind === "machine-gunner") {
    pivot.scale.x *= 1.2;
    pivot.scale.z *= 1.2;
  }

  // 6. Attach Riot Shield on left arm for Shielded Sentinel
  if (kind === "shielded-sentinel") {
    const shield = buildTacticalRiotShield(team, portraitMode, upgraded);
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

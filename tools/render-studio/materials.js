import * as THREE from "three";

/**
 * Generates a subtle riveted/paneled metallic bump map so armor plates on the
 * HQ, Tank, and Sentinels share crisp industrial surface micro-detail.
 */
function createArmorPanelBump() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext("2d");
  c.fillStyle = "#808080";
  c.fillRect(0, 0, size, size);

  // Subtle brushed metal streaks
  for (let i = 0; i < 600; i++) {
    const y = (i * 47) % size;
    c.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.035)";
    c.fillRect(0, y, size, 1);
  }
  // Panel seam lines
  c.strokeStyle = "#484848";
  c.lineWidth = 2;
  c.strokeRect(4, 4, size - 8, size - 8);
  c.beginPath();
  c.moveTo(0, size / 2);
  c.lineTo(size, size / 2);
  c.moveTo(size / 2, 0);
  c.lineTo(size / 2, size);
  c.stroke();

  // Corner rivets
  c.fillStyle = "#b8b8b8";
  for (const x of [14, size / 2 - 10, size / 2 + 10, size - 14]) {
    for (const y of [14, size / 2 - 10, size / 2 + 10, size - 14]) {
      c.beginPath();
      c.arc(x, y, 2.2, 0, Math.PI * 2);
      c.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/**
 * Creates the faction "B" emblem plaque texture for the Blue Headquarters.
 */
export function createFactionEmblemTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext("2d");

  c.fillStyle = "#265a96";
  c.fillRect(0, 0, size, size);

  // Subtle weathered steel edge frame
  c.strokeStyle = "#cfd8e3";
  c.lineWidth = 10;
  c.strokeRect(18, 18, size - 36, size - 36);

  // Bold tactical "B" stencil emblem
  c.fillStyle = "#eef3f8";
  c.font = "900 154px sans-serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("B", size * 0.5, size * 0.54);

  // Subtle grime speckles
  for (let i = 0; i < 240; i++) {
    const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * size;
    const y = (Math.cos(i * 53.3) * 0.5 + 0.5) * size;
    c.fillStyle =
      i % 2 === 0 ? "rgba(20,28,36,0.16)" : "rgba(220,225,215,0.08)";
    c.fillRect(x, y, 3, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Shared PBR material library used by HQ, Tank, and Sentinels so all faction
 * units and buildings look engineered from the exact same alloys & paint.
 */
export function createMilitaryMaterials(loader, team = 0) {
  const wearAlbedo = loader.load("/assets/concrete_floor_worn_001/albedo.jpg");
  wearAlbedo.wrapS = wearAlbedo.wrapT = THREE.RepeatWrapping;
  wearAlbedo.repeat.set(2, 2);
  wearAlbedo.colorSpace = THREE.SRGBColorSpace;

  const wearNormal = loader.load("/assets/concrete_floor_worn_001/normal.jpg");
  wearNormal.wrapS = wearNormal.wrapT = THREE.RepeatWrapping;
  wearNormal.repeat.set(2, 2);

  const wearRough = loader.load(
    "/assets/concrete_floor_worn_001/roughness.jpg",
  );
  wearRough.wrapS = wearRough.wrapT = THREE.RepeatWrapping;
  wearRough.repeat.set(2, 2);

  const panelBump = createArmorPanelBump();
  const isRed = team === 1;

  return {
    concrete: new THREE.MeshStandardMaterial({
      color: 0x9ca19b,
      map: wearAlbedo,
      normalMap: wearNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: wearRough,
      roughness: 0.8,
      metalness: 0.12,
    }),
    blueArmor: new THREE.MeshStandardMaterial({
      color: isRed ? 0xb5392c : 0x2c68ad,
      bumpMap: panelBump,
      bumpScale: 0.025,
      roughnessMap: wearRough,
      roughness: 0.44,
      metalness: 0.46,
    }),
    blueArmorDark: new THREE.MeshStandardMaterial({
      color: isRed ? 0x7d231a : 0x1e4a7d,
      bumpMap: panelBump,
      bumpScale: 0.02,
      roughnessMap: wearRough,
      roughness: 0.5,
      metalness: 0.42,
    }),
    steelLight: new THREE.MeshStandardMaterial({
      color: 0x869099,
      bumpMap: panelBump,
      bumpScale: 0.022,
      roughnessMap: wearRough,
      roughness: 0.46,
      metalness: 0.62,
    }),
    steelMid: new THREE.MeshStandardMaterial({
      color: 0x525c66,
      bumpMap: panelBump,
      bumpScale: 0.02,
      roughnessMap: wearRough,
      roughness: 0.48,
      metalness: 0.68,
    }),
    gunmetal: new THREE.MeshStandardMaterial({
      color: 0x2d3339,
      roughnessMap: wearRough,
      roughness: 0.42,
      metalness: 0.76,
    }),
    rubberDark: new THREE.MeshStandardMaterial({
      color: 0x202428,
      roughness: 0.88,
      metalness: 0.12,
    }),
    tanArmor: new THREE.MeshStandardMaterial({
      color: 0xb08e52,
      normalMap: wearNormal,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: wearRough,
      roughness: 0.58,
      metalness: 0.28,
    }),
    oliveHull: new THREE.MeshStandardMaterial({
      color: 0x626b4a,
      bumpMap: panelBump,
      bumpScale: 0.02,
      roughnessMap: wearRough,
      roughness: 0.56,
      metalness: 0.38,
    }),
    whiteTrim: new THREE.MeshStandardMaterial({
      color: 0xd8dfe6,
      roughness: 0.5,
      metalness: 0.24,
    }),
    visorGold: new THREE.MeshStandardMaterial({
      color: 0xebb134,
      emissive: 0x996510,
      emissiveIntensity: 0.45,
      roughness: 0.18,
      metalness: 0.82,
    }),
    bayGlow: new THREE.MeshStandardMaterial({
      color: 0xffc96b,
      emissive: 0xffa336,
      emissiveIntensity: 1.7,
      roughness: 0.28,
    }),
    cyanGlow: new THREE.MeshStandardMaterial({
      color: 0x5cc4ff,
      emissive: 0x2c9be8,
      emissiveIntensity: 1.4,
      roughness: 0.25,
    }),
  };
}

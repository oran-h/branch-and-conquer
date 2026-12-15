import * as THREE from "three";
import { renderSheet } from "./render-sheet.js";
import {
  buildBotanicalPine,
  buildGraniteFormation,
  buildPbrCrystalCluster,
  createGraniteRockMaterial,
  createPineBoughTexture,
} from "./assets-3d.js";

async function run() {
  let resolveAssets;
  const assetsLoaded = new Promise((r) => {
    resolveAssets = r;
  });
  const manager = new THREE.LoadingManager(() => resolveAssets());
  const loader = new THREE.TextureLoader(manager);

  const graniteMat = createGraniteRockMaterial(loader);
  await assetsLoaded;
  await new Promise((r) => setTimeout(r, 200));

  // 1. Bake 12 hierarchical fractured grey-granite formations (256x256 per frame, 42°):
  //    Frames 0..3: Hero terraced ridge outcrops
  //    Frames 4..7: Medium asymmetric fractured crags
  //    Frames 8..11: Compact angular boulders / edge talus
  const rockSpecs = [
    // Hero ridge shelves
    [201, 2.75, 1.22, 1.92, 0.25, "hero"],
    [217, 2.55, 1.16, 2.1, 1.35, "hero"],
    [233, 2.88, 1.28, 1.85, 2.2, "hero"],
    [249, 2.62, 1.12, 2.02, 0.9, "hero"],
    // Medium fractured crags
    [301, 2.05, 0.95, 1.55, 0.55, "medium"],
    [319, 1.88, 0.88, 1.62, 1.75, "medium"],
    [337, 2.12, 1.02, 1.48, 2.65, "medium"],
    [355, 1.92, 0.84, 1.5, 3.4, "medium"],
    // Small embedded boulders / edge talus
    [401, 1.35, 0.62, 1.12, 0.4, "boulder"],
    [419, 1.18, 0.54, 1.02, 1.6, "boulder"],
    [437, 1.42, 0.68, 1.18, 2.45, "boulder"],
    [455, 1.12, 0.5, 0.95, 3.1, "boulder"],
  ];
  const rockItems = rockSpecs.map(([seed, w, h, d, yaw, tier]) => {
    const g = buildGraniteFormation(seed, graniteMat, w, h, d, tier);
    g.rotation.y = yaw;
    const b = new THREE.Box3().setFromObject(g);
    g.position.y = -b.min.y - h * 0.18;
    return g;
  });
  const graniteSheet = await renderSheet({
    frameSize: 256,
    frustum: 2.35,
    lookY: 0.34,
    shadowOpacity: 0.34,
    items: rockItems,
  });

  // 2. Bake 8 botanical alpha-card conifer pines at 256x256 (exact Vertical Slice v5 needle clarity & scale!)
  const boughTex = createPineBoughTexture();
  const pineSpecs = [
    [101, 3.85, 1.28, 0.25], // tall old-growth
    [207, 3.45, 1.22, 1.4], // full mature
    [313, 3.65, 1.06, 2.5], // slim alpine spire
    [419, 3.12, 1.32, 3.9], // broad mature
    [509, 2.82, 1.12, 0.85], // mid-young conifer
    [607, 2.48, 1.02, 2.05], // young woodland pine
    [701, 1.85, 0.92, 1.1], // edge sapling A
    [809, 1.58, 0.84, 2.8], // edge sapling B
  ];
  const pineItems = pineSpecs.map(([seed, h, r, yaw]) => {
    const p = buildBotanicalPine(seed, boughTex, h, r);
    p.rotation.y = yaw;
    return p;
  });
  const pineSheet = await renderSheet({
    frameSize: 256,
    frustum: 2.5,
    lookY: 1.44,
    shadowOpacity: 0.3,
    items: pineItems,
  });

  // 3. Bake 8 high-detail PBR faceted mineral crystal clusters (4 active + 4 depleted, 160x160, 42° pitch)
  const crystalItems = [
    buildPbrCrystalCluster(901, graniteMat, { depleted: false }),
    buildPbrCrystalCluster(917, graniteMat, { depleted: false }),
    buildPbrCrystalCluster(933, graniteMat, { depleted: false }),
    buildPbrCrystalCluster(949, graniteMat, { depleted: false }),
    buildPbrCrystalCluster(901, graniteMat, { depleted: true }),
    buildPbrCrystalCluster(917, graniteMat, { depleted: true }),
    buildPbrCrystalCluster(933, graniteMat, { depleted: true }),
    buildPbrCrystalCluster(949, graniteMat, { depleted: true }),
  ];
  const crystalSheet = await renderSheet({
    frameSize: 160,
    frustum: 1.32,
    lookY: 0.48,
    shadowOpacity: 0.36,
    items: crystalItems,
  });

  window.__PROPS_RESULT__ = { graniteSheet, pineSheet, crystalSheet };
}

run().catch((err) => console.error(err));

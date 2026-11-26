import * as THREE from "three";

function hash2(ix, iy, seed = 1) {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise2(x, y, seed = 1) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, seed = 1, octaves = 4) {
  let val = 0;
  let amp = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2(px, py, seed + i * 71);
    const nx = (px * 0.8 - py * 0.6) * 2.03;
    const ny = (px * 0.6 + py * 0.8) * 2.03;
    px = nx;
    py = ny;
    amp *= 0.5;
  }
  return val;
}

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance from point (x, z) to a quadratic Bezier road centerline. */
function distToQuad(x, z, p0, p1, p2) {
  let minD = 1e9;
  const steps = 28;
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

/** Distance to the two-branch convoy road network in the Vertical Slice. */
export function roadDistance(x, z) {
  // Main convoy road sweeping from Blue HQ apron (-6, 1.2) across center to right (16, -2.5)
  const main = distToQuad(x, z, [-6.5, 1.8], [3.5, 2.8], [17, -2.8]);
  // North supply road running from HQ (-6, 1.2) up toward north flank (-2.5, -14)
  const north = distToQuad(x, z, [-6.8, 0.2], [-4.5, -6.5], [-2.2, -14.5]);
  // West exit spur behind HQ
  const west = distToQuad(x, z, [-9.5, 2.8], [-12.5, 4.2], [-17, 6.2]);
  return Math.min(main, north, west);
}

/** Continuous 3D terrain elevation (world units) for the Vertical Slice. */
export function terrainHeight(x, z) {
  // Gentle natural meadow undulation
  let h = (fbm(x * 0.08, z * 0.08, 11, 3) - 0.5) * 0.45;

  // Flatten around Blue HQ pad (-7.2, 0.8) so concrete apron sits cleanly embedded
  const hqDist = Math.hypot((x + 7.2) * 0.85, (z - 0.8) * 1.0);
  const hqFlat = smoothstep(5.8, 3.2, hqDist);
  h *= 1 - hqFlat;

  // Lower-right fractured terraced granite cliff escarpment (sharp rock shelves & fissures)
  const ridgeLine = z - (7.4 - (x - 4.6) * 0.56);
  const ridgeNoise = (fbm(x * 0.36, z * 0.36, 37, 4) - 0.5) * 2.0;
  const ridgeMask =
    smoothstep(-1.1, 2.3, ridgeLine + ridgeNoise) *
    smoothstep(-1.2, 2.8, x + ridgeNoise * 0.4);
  const rawSteps = ridgeMask * 3.4;
  const strataStep =
    (Math.floor(rawSteps) + smoothstep(0.18, 0.82, rawSteps % 1)) / 3.4;
  const cragDetail = (fbm(x * 0.85, z * 0.85, 53, 3) - 0.5) * 0.58;
  const cliffTerrace = ridgeMask * (0.45 + strataStep * 1.75 + cragDetail);
  h += cliffTerrace;

  // Upper-center layered rocky knoll
  const knollD = Math.hypot((x + 0.4) * 0.85, (z + 7.9) * 1.1);
  const knollN = (fbm(x * 0.45, z * 0.45, 89, 3) - 0.5) * 1.05;
  const knollMask = smoothstep(3.0, 0.85, knollD + knollN);
  h += knollMask * (1.12 + (fbm(x * 0.9, z * 0.9, 107, 2) - 0.5) * 0.32);

  // Subtle recessed wheel ruts along the convoy road
  const rd = roadDistance(x, z);
  const rutProfile =
    Math.exp(-Math.pow((rd - 0.62) / 0.28, 2)) * 0.085 * (1 - hqFlat);
  h -= rutProfile;

  return h;
}

function loadTex(loader, url, isColor = true, repeat = 1) {
  const tex = loader.load(url);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 8;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds the 3D displaced PBR terrain mesh with real multi-material splatting
 * (Leafy Grass + Brown Mud/Gravel Convoy Road + Cliff Side Rock) and zero
 * repeating tile grid artifacts.
 */
export function buildPbrTerrain(loader) {
  const sizeX = 56;
  const sizeZ = 44;
  const segX = 280;
  const segZ = 220;

  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const splatColors = new Float32Array(pos.count * 3); // R=road, G=cliffRock, B=forestFloor/dryBias

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);

    // Road splat weight with organic noisy edge breakup + broken grass median
    const rd = roadDistance(x, z);
    const edgeNoise = (fbm(x * 0.85, z * 0.85, 131, 3) - 0.5) * 0.55;
    let roadW = smoothstep(1.65, 0.95, rd + edgeNoise);
    // Raised grassy median strip down the middle of the convoy track
    const medianNoise = fbm(x * 0.65, z * 0.65, 197, 2);
    const medianCut = smoothstep(0.42, 0.08, rd) * (0.35 + medianNoise * 0.55);
    roadW = Math.max(0, roadW - medianCut * 0.68);
    // Keep road clear of high cliff face
    roadW *= smoothstep(1.3, 0.4, y);

    // Cliff rock weight driven strictly by steep slope faces (so upper terraces keep grassy pockets!)
    const dx = terrainHeight(x + 0.18, z) - terrainHeight(x - 0.18, z);
    const dz = terrainHeight(x, z + 0.18) - terrainHeight(x, z - 0.18);
    const slope = Math.hypot(dx, dz) / 0.36;
    const rockNoise = fbm(x * 0.65, z * 0.65, 211, 3);
    const rockW = Math.min(
      1,
      Math.max(
        smoothstep(0.32, 0.78, slope + (rockNoise - 0.5) * 0.22),
        smoothstep(1.65, 2.35, y) * smoothstep(0.38, 0.72, rockNoise),
      ),
    );

    // Forest floor darkening under left & bottom-right pine groves
    const leftForest = smoothstep(
      6.5,
      2.2,
      Math.hypot((x + 13.0) * 0.85, (z + 2.5) * 0.62),
    );
    const lowerLeftForest = smoothstep(
      5.5,
      1.8,
      Math.hypot((x + 11.5) * 0.9, (z - 7.5) * 0.9),
    );
    const forestDark = Math.min(1, leftForest + lowerLeftForest);

    splatColors[i * 3] = roadW;
    splatColors[i * 3 + 1] = rockW;
    splatColors[i * 3 + 2] = forestDark;
  }

  geo.setAttribute("color", new THREE.BufferAttribute(splatColors, 3));
  geo.computeVertexNormals();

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
        varying vec3 vSplat;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSplat = color;
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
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
        varying vec3 vSplat;

        // Dual-scale rotated lookup eliminates repeating tile grid artifacts
        vec4 sampleNoTile(sampler2D tex, vec2 p, float scale) {
          vec2 uv1 = p * scale;
          vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * (p * scale * 0.47) + vec2(3.7, 1.9);
          float blend = 0.5 + 0.5 * sin(p.x * 0.23 + sin(p.y * 0.19) * 1.5);
          return mix(texture2D(tex, uv1), texture2D(tex, uv2), blend * 0.5);
        }

        // Organic sparse-grass patch mask (dense lush meadow vs earthy verge/patches)
        float sparseMask(vec2 wp, vec3 splat) {
          float w1 = 0.5 + 0.5 * sin(wp.x * 0.24 + cos(wp.y * 0.21) * 1.9);
          float w2 = 0.5 + 0.5 * cos(wp.x * 0.43 - wp.y * 0.35 + sin(wp.x * 0.17));
          float naturalPatch = smoothstep(0.42, 0.82, w1 * 0.62 + w2 * 0.38);
          float nearRoadOrRock = clamp(splat.r * 1.6 + splat.g * 1.4, 0.0, 1.0);
          return clamp(max(naturalPatch * 0.72, nearRoadOrRock * 0.85), 0.0, 1.0);
        }`,
      )
      .replace(
        "#include <map_fragment>",
        `
        vec2 wp = vWorldPos.xz;
        float sMask = sparseMask(wp, vSplat);
        // Crisp 2K lush meadow grass blended with natural earthy sparse grass (reference rich green!)
        vec3 lushRaw = pow(clamp(sampleNoTile(map, wp, 0.68).rgb, 0.0, 1.0), vec3(1.16));
        vec3 sparseRaw = pow(clamp(sampleNoTile(uSparseAlbedo, wp, 0.62).rgb, 0.0, 1.0), vec3(1.14));
        vec3 lushCol = lushRaw * vec3(0.52, 0.92, 0.34);
        vec3 sparseCol = sparseRaw * vec3(0.68, 0.86, 0.40);
        vec3 grassCol = mix(lushCol, sparseCol, sMask * 0.78);
        // Natural sunlit golden-olive crests vs deeper cool-green meadow troughs
        float sunWave = 0.5 + 0.5 * sin(wp.x * 0.14 + cos(wp.y * 0.17) * 1.5);
        grassCol *= mix(vec3(0.76, 0.88, 0.72), vec3(1.14, 1.08, 0.82), sunWave);
        // Deep conifer needle floor under forests
        grassCol *= mix(vec3(1.0), vec3(0.40, 0.48, 0.34), vSplat.b * 0.86);

        vec3 roadCol = sampleNoTile(uRoadAlbedo, wp, 0.48).rgb * vec3(1.18, 1.08, 0.88);
        // Fractured grey-granite cliff rock with crisp contrast
        vec3 rockCol = sampleNoTile(uRockAlbedo, wp, 0.38).rgb * vec3(1.32, 1.30, 1.24);

        vec3 blended = mix(grassCol, roadCol, vSplat.r);
        blended = mix(blended, rockCol, vSplat.g);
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
          sampleNoTile(roughnessMap, vWorldPos.xz, 0.38).g,
          sampleNoTile(uSparseRough, vWorldPos.xz, 0.36).g,
          sMaskR
        );
        float rR = sampleNoTile(uRoadRough, vWorldPos.xz, 0.42).g;
        float kR = sampleNoTile(uRockRough, vWorldPos.xz, 0.32).g;
        roughnessFactor *= mix(mix(gR, rR, vSplat.r), kR, vSplat.g);
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
        float sMaskN = sparseMask(vWorldPos.xz, vSplat);
        vec3 gN = mix(
          sampleNoTile(normalMap, vWorldPos.xz, 0.68).xyz * 2.0 - 1.0,
          sampleNoTile(uSparseNormal, vWorldPos.xz, 0.62).xyz * 2.0 - 1.0,
          sMaskN * 0.78
        );
        vec3 rN = sampleNoTile(uRoadNormal, vWorldPos.xz, 0.48).xyz * 2.0 - 1.0;
        vec3 kN = sampleNoTile(uRockNormal, vWorldPos.xz, 0.38).xyz * 2.0 - 1.0;
        vec3 mapN = normalize(mix(mix(gN, rN, vSplat.r), kN, vSplat.g));
        mapN.xy *= normalScale;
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

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds the embedded 3D weathered concrete HQ foundation pad (octagonal slab
 * with expansion seams, hazard stripes, glowing blue bay bar, and feathered
 * gravel collar sitting flush in the 3D terrain).
 */
export function buildConcreteApron(loader, cx, cz) {
  const group = new THREE.Group();
  const baseY = terrainHeight(cx, cz);

  const albedo = loadTex(
    loader,
    "/assets/concrete_floor_worn_001/albedo.jpg",
    true,
    3,
  );
  const normal = loadTex(
    loader,
    "/assets/concrete_floor_worn_001/normal.jpg",
    false,
    3,
  );
  const rough = loadTex(
    loader,
    "/assets/concrete_floor_worn_001/roughness.jpg",
    false,
    3,
  );

  // Chamfered octagon foundation slab extruded slightly above the ground
  const hw = 3.25;
  const hh = 2.75;
  const ch = 0.85;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + ch, -hh);
  shape.lineTo(hw - ch, -hh);
  shape.lineTo(hw, -hh + ch);
  shape.lineTo(hw, hh - ch);
  shape.lineTo(hw - ch, hh);
  shape.lineTo(-hw + ch, hh);
  shape.lineTo(-hw, hh - ch);
  shape.lineTo(-hw, -hh + ch);
  shape.closePath();

  const slabGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  slabGeo.rotateX(-Math.PI / 2);
  // Normalize UVs to world scale so concrete texture tiles cleanly
  const uv = slabGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 0.25, uv.getY(i) * 0.25);
  }

  const slabMat = new THREE.MeshStandardMaterial({
    color: 0xb8bab2,
    map: albedo,
    normalMap: normal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: rough,
    roughness: 0.88,
    metalness: 0.06,
  });
  const slab = new THREE.Mesh(slabGeo, slabMat);
  slab.position.set(cx, baseY - 0.03, cz);
  slab.receiveShadow = true;
  slab.castShadow = true;
  group.add(slab);

  // Subtle recessed expansion seam strips on top of the concrete pad
  const seamMat = new THREE.MeshStandardMaterial({
    color: 0x353732,
    roughness: 0.95,
  });
  for (const sx of [-1.6, 0, 1.6]) {
    const seam = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 0.015, hh * 1.85),
      seamMat,
    );
    seam.position.set(cx + sx, baseY + 0.16, cz);
    seam.receiveShadow = true;
    group.add(seam);
  }
  for (const sz of [-1.25, 1.25]) {
    const seam = new THREE.Mesh(
      new THREE.BoxGeometry(hw * 1.85, 0.015, 0.035),
      seamMat,
    );
    seam.position.set(cx, baseY + 0.16, cz + sz);
    seam.receiveShadow = true;
    group.add(seam);
  }

  // Worn yellow-ochre hazard markings along vehicle bay perimeter
  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xc89d3a,
    roughness: 0.78,
    metalness: 0.08,
  });
  for (let i = -3; i <= 3; i++) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.018, 0.26),
      hazardMat,
    );
    stripe.position.set(cx + hw - 0.32, baseY + 0.162, cz + i * 0.44);
    stripe.receiveShadow = true;
    group.add(stripe);
  }

  // Subtle glowing blue tactical bay guidance strip (matching reference HQ apron)
  const bayBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 0.02, 0.11),
    new THREE.MeshStandardMaterial({
      color: 0x4fb8ff,
      emissive: 0x2d95e8,
      emissiveIntensity: 1.3,
      roughness: 0.3,
    }),
  );
  bayBar.position.set(cx + 0.2, baseY + 0.165, cz + hh - 0.28);
  group.add(bayBar);

  return group;
}

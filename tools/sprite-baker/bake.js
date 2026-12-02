// Renders glTF and GLB models into sprite sheets. Runs in a browser page driven by
// run.mjs; nothing here ships with the game. What to render is in sheets.js.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  composite,
  createImage,
  downsample,
  ellipse,
  featheredEllipse,
  outlined,
  paste,
  recolor,
} from "./pixels.js";
import { SHEETS, TEAMS, modelFile } from "./sheets.js";
import { buildArmyHeadquarters } from "./compound.js";
import { PROCEDURAL } from "./procedural.js";
import { PROPS } from "./props.js";
import { addDrill } from "./drill.js";
import {
  gripLauncher,
  mountGrenadeBelt,
  mountKnitCap,
} from "./grenadier-kit.js";

const SUPERSAMPLE = 4;
/** Camera tilt above the ground. */
const PITCH = (55 * Math.PI) / 180;

/** Models built in code from simple shapes instead of loaded from models/. */
const BUILDS = { "army-headquarters": buildArmyHeadquarters };

async function loadModel(frame) {
  // A model built in code (compound.js or procedural.js) has no file and no
  // animations.
  const gltf = frame.build
    ? { scene: BUILDS[frame.build](), animations: [] }
    : frame.procedural
      ? { scene: PROCEDURAL[frame.procedural](), animations: [] }
      : await new GLTFLoader().loadAsync(`/models/${modelFile(frame.model)}`);
  let model = gltf.scene;
  if (frame.mesh) {
    const mesh = model.getObjectByName(frame.mesh);
    if (!mesh) throw new Error(`missing mesh ${frame.mesh} in ${frame.model}`);
    model = new THREE.Group().add(mesh);
  }
  // Parts added in code are mounted before the materials are collected.
  if (frame.knitCap) mountKnitCap(model);
  if (frame.grenadeBelt) mountGrenadeBelt(model);
  const materials = new Set();
  model.traverse((node) => {
    if (frame.hide?.includes(node.name)) node.visible = false;
    if (node.isMesh)
      for (const material of [node.material].flat()) materials.add(material);
  });
  // Props take hidden parts' places (a part, not the bone of the same name):
  // same parent bone and transform. Their
  // materials join the model's, so team painting by name applies to them.
  for (const swap of [frame.replace ?? []].flat()) {
    let node;
    model.traverse((object) => {
      if (
        !node &&
        !object.isBone &&
        object.name.replace(/_\d+$/, "") === swap.node
      )
        node = object;
    });
    const build = PROPS[swap.with];
    if (!node || !build)
      throw new Error(`cannot replace ${swap.node} with ${swap.with}`);
    const shape = build();
    const [dx, dy, dz] = swap.offset ?? [0, 0, 0];
    shape.position.x += dx;
    shape.position.y += dy;
    shape.position.z += dz;
    const prop = new THREE.Group().add(shape);
    prop.position.copy(node.position);
    prop.quaternion.copy(node.quaternion);
    prop.scale.copy(node.scale);
    node.parent.add(prop);
    node.visible = false;
    prop.traverse((object) => {
      if (object.isMesh)
        for (const material of [object.material].flat())
          materials.add(material);
    });
  }
  const mixer = new THREE.AnimationMixer(model);
  function setPose(pose) {
    const clip = THREE.AnimationClip.findByName(gltf.animations, pose.clip);
    if (!clip) throw new Error(`no animation named ${pose.clip}`);
    mixer.stopAllAction();
    mixer.clipAction(clip).reset().play();
    mixer.setTime(pose.time * clip.duration);
    model.updateMatrixWorld(true);
    if (frame.twoHanded) gripLauncher(model);
  }
  // Fit every frame against the same standing pose and foot anchor.
  if (frame.pose) setPose(frame.pose);
  // Extra parts are sized from the bare model, then included in the fit.
  if (frame.drill) {
    addDrill(model, new THREE.Box3().setFromObject(model, true));
    model.traverse((node) => {
      if (node.isMesh)
        for (const material of [node.material].flat()) materials.add(material);
    });
  }
  const box = new THREE.Box3().setFromObject(model, true);
  const size = box.getSize(new THREE.Vector3());
  const pivot = new THREE.Group().add(model);
  if (frame.fit === "height") {
    // The model is authored standing on its origin, so it is not re-centered:
    // the bounding box would shift the body away from an outstretched weapon.
    model.position.y = -box.min.y;
    pivot.scale.setScalar(frame.size / size.y);
    // A broader build: widen the figure across its shoulders and depth.
    if (frame.bulk) {
      pivot.scale.x *= frame.bulk;
      pivot.scale.z *= frame.bulk;
    }
  } else {
    const center = box.getCenter(new THREE.Vector3());
    model.position.set(-center.x, -box.min.y, -center.z);
    pivot.scale.setScalar(frame.size / Math.max(size.x, size.z));
  }
  if (frame.shield) {
    const shield = PROPS.riotShield();
    shield.scale.setScalar(size.y * 0.72);
    shield.position.set(-0.38 * size.y, 0.44 * size.y, 0.24 * size.y);
    shield.rotation.y = -0.3;
    pivot.add(shield);
    shield.traverse((node) => {
      if (node.isMesh)
        for (const material of [node.material].flat()) materials.add(material);
    });
  }
  if (frame.bandolier) {
    const gear = PROPS.grenadierGear();
    gear.scale.setScalar(size.y * 0.85);
    gear.position.set(0, 0.54 * size.y, 0.1 * size.y);
    pivot.add(gear);
    gear.traverse((node) => {
      if (node.isMesh)
        for (const material of [node.material].flat()) materials.add(material);
    });
  }
  if (!frame.attach) return { pivot, materials: [...materials], setPose };
  // Extra props turn with the model but keep their own scale.
  const rig = new THREE.Group().add(pivot);
  for (const prop of frame.attach) {
    const { scene: object } = await new GLTFLoader().loadAsync(
      `/models/${modelFile(prop.model)}`,
    );
    object.traverse((node) => {
      if (node.isMesh)
        for (const material of [node.material].flat()) materials.add(material);
    });
    const bounds = new THREE.Box3().setFromObject(object, true);
    const center = bounds.getCenter(new THREE.Vector3());
    object.position.set(-center.x, -center.y, -center.z);
    const holder = new THREE.Group().add(object);
    holder.scale.setScalar(prop.size / bounds.getSize(new THREE.Vector3()).y);
    holder.position.fromArray(prop.position);
    holder.rotation.fromArray(prop.rotation ?? [0, 0, 0]);
    rig.add(holder);
  }
  return { pivot: rig, materials: [...materials], setPose };
}

function createStage(sheet) {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    // Edges are smoothed by rendering large and averaging (see capture), not
    // by the graphics driver.
    antialias: false,
    preserveDrawingBuffer: true,
  });
  const pixels = sheet.frame * SUPERSAMPLE;
  renderer.setSize(pixels, pixels, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;
  // Key light from the top-left, like the hand-drawn sprites.
  const key = new THREE.DirectionalLight(0xfff4e0, 2.6);
  key.position.set(-1.2, 2.4, 1.4);
  scene.add(key);
  if (sheet.rimLight) {
    const rim = new THREE.DirectionalLight(0xaad8ff, 1.25);
    rim.position.set(1.8, 1.4, -1.6);
    scene.add(rim);
  }
  const pitch = sheet.pitch ?? PITCH;
  const half = sheet.half;
  const camera = new THREE.OrthographicCamera(
    -half,
    half,
    half,
    -half,
    0.1,
    20,
  );
  camera.position.set(
    0,
    sheet.lookAt + Math.sin(pitch) * 5,
    Math.cos(pitch) * 5,
  );
  camera.lookAt(0, sheet.lookAt, 0);
  camera.updateMatrixWorld(true);
  return { renderer, scene, camera };
}

/** Model yaw whose projected forward direction equals the game's facing angle. */
function yawForFacing(facing, forward = 0) {
  const ground = Math.atan2(
    Math.sin(facing) / Math.sin(PITCH),
    Math.cos(facing),
  );
  return Math.PI / 2 - ground + forward;
}

/** Renders the scene and returns it as a frame-sized straight-alpha image. */
function capture(renderer, scene, camera, size) {
  renderer.render(scene, camera);
  const gl = renderer.getContext(),
    wide = size * SUPERSAMPLE,
    pixels = new Uint8Array(wide * wide * 4);
  gl.readPixels(0, 0, wide, wide, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return downsample(pixels, size, SUPERSAMPLE);
}

const toBase64 = (bytes) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

/**
 * Renders one sheet and returns one image per team (or a single image) as
 * straight RGBA bytes. Everything after the WebGL render is plain arithmetic
 * (pixels.js), not the 2D canvas, so the result does not depend on the
 * platform's canvas scaling or antialiasing.
 */
window.bake = async (name) => {
  const sheet = SHEETS[name];
  const size = sheet.frame;
  const columns = sheet.columns ?? sheet.frames.length;
  const width = columns * size;
  const height = Math.ceil(sheet.frames.length / columns) * size;
  const { renderer, scene, camera } = createStage(sheet);

  // Where the model origin lands inside a frame, as 0..1 fractions.
  const ground = new THREE.Vector3(0, 0, 0).project(camera);
  const origin = { x: (ground.x + 1) / 2, y: (1 - ground.y) / 2 };
  const x = origin.x * size,
    y = origin.y * size,
    squash = Math.sin(PITCH) * 0.62;

  const loaded = new Map();
  const images = [];
  for (const team of sheet.teams ? TEAMS : [null]) {
    const image = createImage(width, height);
    for (const [i, frame] of sheet.frames.entries()) {
      const key =
        frame.key ??
        (frame.model === "anti-tank-drone" && frame.pose
          ? `${frame.model}/${frame.pose.clip}/${frame.pose.time}`
          : (frame.build ?? frame.mesh ?? frame.model ?? frame.procedural));
      if (!loaded.has(key)) loaded.set(key, await loadModel(frame));
      const { pivot, materials, setPose } = loaded.get(key);
      if (frame.pose) setPose(frame.pose);
      if (
        frame.half !== undefined ||
        frame.lookAt !== undefined ||
        frame.pitch !== undefined
      ) {
        const half = frame.half ?? sheet.half;
        const lookAt = frame.lookAt ?? sheet.lookAt;
        const pitch = frame.pitch ?? sheet.pitch ?? PITCH;
        camera.left = -half;
        camera.right = half;
        camera.top = half;
        camera.bottom = -half;
        camera.position.set(
          0,
          lookAt + Math.sin(pitch) * 5,
          Math.cos(pitch) * 5,
        );
        camera.lookAt(0, lookAt, 0);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
      }
      const paint = frame.paint ?? sheet.paint;
      const colors = frame.colors ?? sheet.colors;
      const tint = frame.tint ?? sheet.tint;
      if (team)
        for (const material of materials) {
          material.userData.base ??= material.color.clone();
          if ([paint].flat().includes(material.name))
            material.color.set(team.paint);
          else if (colors?.[material.name])
            material.color.set(colors[material.name]);
          else if (tint)
            material.color
              .copy(material.userData.base)
              .lerp(new THREE.Color(team.paint), tint);
        }
      pivot.rotation.y = frame.yaw ?? yawForFacing(frame.facing, frame.forward);
      scene.add(pivot);
      const figure = capture(renderer, scene, camera, size);
      scene.remove(pivot);
      if (frame.recolor) recolor(figure, frame.recolor);
      // Soft contact shadow, then the team ring, then the outlined model.
      const cell = createImage(size);
      if (sheet.shadow)
        (sheet.featherShadow ? featheredEllipse : ellipse)(
          cell,
          x + 3,
          y + 2,
          sheet.shadow,
          sheet.shadow * squash,
          sheet.featherShadow ? "#09100e88" : "#09100e55",
        );
      if (team && sheet.ring)
        ellipse(cell, x, y, sheet.ring, sheet.ring * squash, team.ring, 3);
      composite(
        cell,
        sheet.outline === false ? figure : outlined(figure, "#0b1513"),
      );
      paste(image, cell, (i % columns) * size, Math.floor(i / columns) * size);
    }
    images.push(toBase64(image.data));
  }

  const gl = renderer.getContext(),
    info = gl.getExtension("WEBGL_debug_renderer_info");
  const result = {
    origin,
    frame: size,
    frames: sheet.frames.length,
    width,
    height,
    triangles: renderer.info.render.triangles,
    renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown",
    images,
  };
  renderer.dispose();
  return result;
};

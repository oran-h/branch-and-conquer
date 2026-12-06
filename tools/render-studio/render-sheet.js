import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Renders a row of 3D PBR frames onto a transparent spritesheet with REAL
 * directional SE cast shadows via THREE.ShadowMaterial — 100% matching the
 * unified 42° Oblique RTS camera pitch, warm NW sun, and 2K PBR materials.
 */
export async function renderSheet({
  frameSize,
  frustum,
  lookY,
  shadowOpacity = 0.34,
  items,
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

  // Exact unified warm NW sun casting balanced SE directional shadows
  const sun = new THREE.DirectionalLight(0xffeed0, 3.15);
  sun.position.set(-10, 14, -8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 45;
  sun.shadow.camera.left = -4.5;
  sun.shadow.camera.right = 4.5;
  sun.shadow.camera.top = 4.5;
  sun.shadow.camera.bottom = -4.5;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  scene.add(new THREE.HemisphereLight(0x94b8db, 0x3b4429, 0.8));

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.ShadowMaterial({ opacity: shadowOpacity }),
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.receiveShadow = true;
  scene.add(shadowPlane);

  // Unified 42° Oblique Orthographic pitch matching terrain and units
  const pitch = (42 * Math.PI) / 180;
  const dist = 16;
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
  sheet.width = frameSize * items.length;
  sheet.height = frameSize;
  const sc = sheet.getContext("2d");

  for (let i = 0; i < items.length; i++) {
    const obj = items[i];
    scene.add(obj);
    renderer.render(scene, camera);
    sc.drawImage(renderer.domElement, i * frameSize, 0);
    scene.remove(obj);
  }

  renderer.dispose();
  return {
    dataUrl: sheet.toDataURL("image/png"),
    originY,
    frameSize,
    count: items.length,
  };
}

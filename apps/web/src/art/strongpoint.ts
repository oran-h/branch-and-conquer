import type Phaser from "phaser";
import { GARRISON } from "@bac/content";
import strongpointUrl from "./units3d/strongpoint.png";

export const STRONGPOINT_TEXTURE = "garrison-strongpoint";
export const STRONGPOINT_FRAME = 384;
export const STRONGPOINT_ORIGIN_Y = 0.5711521641414525;
export const strongpointFrame = (health: number): number =>
  health <= 0 ? 2 : health <= GARRISON.health / 2 ? 1 : 0;

export function preloadStrongpoint(scene: Phaser.Scene): void {
  scene.load.spritesheet(STRONGPOINT_TEXTURE, strongpointUrl, {
    frameWidth: STRONGPOINT_FRAME,
    frameHeight: STRONGPOINT_FRAME,
  });
}

let portraitImage: HTMLImageElement | undefined;
/** Use a decoded PNG for the portrait, avoiding GPU canvas readback every frame. */
export function drawStrongpointPortrait(
  canvas: HTMLCanvasElement,
  health: number,
): void {
  portraitImage ??= Object.assign(new Image(), { src: strongpointUrl });
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!portraitImage.complete || !portraitImage.naturalWidth) return;
  ctx.drawImage(
    portraitImage,
    strongpointFrame(health) * STRONGPOINT_FRAME,
    0,
    STRONGPOINT_FRAME,
    STRONGPOINT_FRAME,
    0,
    0,
    canvas.width,
    canvas.height,
  );
}

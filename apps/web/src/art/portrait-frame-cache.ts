import type { PortraitRegion } from "./units3d";

/** Keep immutable sheet crops in CPU memory instead of recopying whole sheets. */
export class PortraitFrameCache {
  private readonly images = new WeakMap<
    object,
    Map<string, HTMLCanvasElement>
  >();

  constructor(
    private readonly createCanvas: () => HTMLCanvasElement = () =>
      document.createElement("canvas"),
  ) {}

  get(frame: PortraitRegion): HTMLCanvasElement {
    const { image, x, y, width, height } = frame;
    // A procedural canvas can change its pixels in place. Never freeze it.
    const immutable = "naturalWidth" in image;
    const key = `${immutable ? image.currentSrc || image.src : ""}:${x}:${y}:${width}:${height}`;
    let crops = this.images.get(image);
    const existing = immutable && crops?.get(key);
    if (existing) return existing;
    const crop = this.createCanvas();
    crop.width = width;
    crop.height = height;
    crop
      .getContext("2d", { willReadFrequently: true })!
      .drawImage(image, x, y, width, height, 0, 0, width, height);
    if (immutable) {
      if (!crops) this.images.set(image, (crops = new Map()));
      crops.set(key, crop);
    }
    return crop;
  }
}

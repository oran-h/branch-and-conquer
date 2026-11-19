import { describe, expect, it, vi } from "vitest";
import { PortraitFrameCache } from "../../apps/web/src/art/portrait-frame-cache";
import type { PortraitRegion } from "../../apps/web/src/art/units3d";

function setup() {
  const draws = vi.fn();
  const contexts = vi.fn(() => ({ drawImage: draws }));
  const create = vi.fn(
    () =>
      ({
        width: 0,
        height: 0,
        getContext: contexts,
      }) as unknown as HTMLCanvasElement,
  );
  return { cache: new PortraitFrameCache(create), create, contexts, draws };
}
function region(
  image = { naturalWidth: 1536, src: "blue.png", currentSrc: "" },
) {
  return {
    image,
    x: 384,
    y: 0,
    width: 96,
    height: 96,
  } as unknown as PortraitRegion;
}

describe("CPU portrait crops", () => {
  it("copies an immutable large sheet only once across production and selection uses", () => {
    const { cache, create, contexts, draws } = setup();
    const frame = region();
    const production = cache.get(frame);
    const selection = cache.get({ ...frame });
    expect(selection).toBe(production);
    expect([selection.width, selection.height]).toEqual([96, 96]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(contexts).toHaveBeenCalledWith("2d", { willReadFrequently: true });
    expect(draws).toHaveBeenCalledExactlyOnceWith(
      frame.image,
      384,
      0,
      96,
      96,
      0,
      0,
      96,
      96,
    );
  });
  it("keeps different teams and crop rectangles distinct", () => {
    const { cache, draws } = setup();
    const blue = region();
    const red = region({ naturalWidth: 1536, src: "red.png", currentSrc: "" });
    expect(cache.get(blue)).not.toBe(cache.get(red));
    expect(cache.get({ ...blue, x: 480 })).not.toBe(cache.get(blue));
    expect(draws).toHaveBeenCalledTimes(3);
  });
  it("refreshes when an image source changes", () => {
    const { cache, draws } = setup();
    const frame = region();
    const first = cache.get(frame);
    (frame.image as HTMLImageElement).src = "replacement.png";
    expect(cache.get(frame)).not.toBe(first);
    expect(draws).toHaveBeenCalledTimes(2);
  });
  it("never caches a canvas whose contents may change in place", () => {
    const { cache, draws } = setup();
    const frame = {
      ...region(),
      image: { width: 1536, height: 96 } as HTMLCanvasElement,
    };
    expect(cache.get(frame)).not.toBe(cache.get(frame));
    expect(draws).toHaveBeenCalledTimes(2);
  });
});

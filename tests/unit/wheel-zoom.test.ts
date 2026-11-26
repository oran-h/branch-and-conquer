import { describe, expect, it } from "vitest";
import {
  NOTCH_PIXELS,
  PINCH_PIXELS,
  wheelZoomFactor,
} from "../../apps/web/src/input/wheel-zoom";

const pixels = (deltaY: number, ctrlKey = false) =>
  wheelZoomFactor({ deltaY, deltaMode: 0, ctrlKey });

describe("wheel zoom factor (#606)", () => {
  it("keeps one full step per mouse-wheel notch, as before", () => {
    expect(pixels(-NOTCH_PIXELS)).toBeCloseTo(1.1, 10);
    expect(pixels(NOTCH_PIXELS)).toBeCloseTo(0.9, 10);
    // Larger deltas (fast wheels, Playwright's 200) are still one step.
    expect(pixels(-200)).toBeCloseTo(1.1, 10);
    expect(pixels(300)).toBeCloseTo(0.9, 10);
  });

  it("treats line and page deltas as whole notches", () => {
    expect(wheelZoomFactor({ deltaY: -3, deltaMode: 1, ctrlKey: false })).toBe(
      1.1,
    );
    expect(wheelZoomFactor({ deltaY: 1, deltaMode: 2, ctrlKey: false })).toBe(
      0.9,
    );
  });

  it("adds small trackpad deltas up to the zoom of one notch", () => {
    let zoomIn = 1,
      zoomOut = 1;
    for (let i = 0; i < 10; i++) {
      zoomIn *= pixels(-NOTCH_PIXELS / 10);
      zoomOut *= pixels(NOTCH_PIXELS / 10);
    }
    expect(zoomIn).toBeCloseTo(1.1, 10);
    expect(zoomOut).toBeCloseTo(0.9, 10);
    // One small delta is a small change, not a full step.
    expect(pixels(-4)).toBeGreaterThan(1);
    expect(pixels(-4)).toBeLessThan(1.01);
  });

  it("scales a pinch (ctrlKey) against its own, smaller delta", () => {
    expect(pixels(-PINCH_PIXELS, true)).toBeCloseTo(1.1, 10);
    expect(pixels(-PINCH_PIXELS / 2, true)).toBeCloseTo(Math.sqrt(1.1), 10);
    expect(pixels(-100, true)).toBeCloseTo(1.1, 10);
    expect(pixels(PINCH_PIXELS / 2, true)).toBeCloseTo(Math.sqrt(0.9), 10);
  });

  it("does not zoom without a vertical delta", () => {
    expect(pixels(0)).toBe(1);
    expect(pixels(Number.NaN)).toBe(1);
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  applyWheel,
  MAX_WHEEL_PAN,
  MAX_WHEEL_STEP,
  wheelPanPixels,
  wheelZoomFactor,
} from "../../apps/web/src/camera/wheel-zoom";

// Gentler wheel zoom around the center of the view, and a gentle sideways
// move for a sideways scroll (#500).

const PIXEL = 0,
  LINE = 1;
const wheel = (deltaY: number, deltaX = 0, deltaMode = PIXEL) => ({
  deltaX,
  deltaY,
  deltaMode,
});

describe("wheel zoom amount", () => {
  it("zooms out on a downward scroll and in on an upward scroll", () => {
    expect(wheelZoomFactor(wheel(100))).toBeLessThan(1);
    expect(wheelZoomFactor(wheel(-100))).toBeGreaterThan(1);
  });

  it("zooms one mouse-wheel notch by a small step, gentler than the old 10%", () => {
    const out = wheelZoomFactor(wheel(100));
    expect(out).toBeGreaterThan(0.93);
    expect(out).toBeLessThan(0.97);
    const zoomIn = wheelZoomFactor(wheel(-100));
    expect(zoomIn).toBeGreaterThan(1.03);
    expect(zoomIn).toBeLessThan(1.07);
  });

  it("barely moves for the tiny deltas a trackpad sends many of", () => {
    expect(wheelZoomFactor(wheel(3))).toBeGreaterThan(0.995);
    expect(wheelZoomFactor(wheel(-3))).toBeLessThan(1.005);
  });

  it("follows the scroll amount: two half scrolls equal one whole", () => {
    const half = wheelZoomFactor(wheel(50));
    expect(half * half).toBeCloseTo(wheelZoomFactor(wheel(100)), 10);
  });

  it("zooming out and back in by the same scroll returns to the same zoom", () => {
    expect(
      wheelZoomFactor(wheel(120)) * wheelZoomFactor(wheel(-120)),
    ).toBeCloseTo(1, 10);
  });

  it("limits one event to a bounded step, however large its delta", () => {
    expect(wheelZoomFactor(wheel(100000))).toBeCloseTo(1 / MAX_WHEEL_STEP, 10);
    expect(wheelZoomFactor(wheel(-100000))).toBeCloseTo(MAX_WHEEL_STEP, 10);
  });

  it("reads line-based deltas (Firefox) like the matching pixel scroll", () => {
    expect(wheelZoomFactor(wheel(3, 0, LINE))).toBeCloseTo(
      wheelZoomFactor(wheel(48)),
      10,
    );
  });

  it("does not zoom for a sideways scroll, even with a little vertical drift", () => {
    expect(wheelZoomFactor(wheel(0, 80))).toBe(1);
    expect(wheelZoomFactor(wheel(10, -60))).toBe(1);
    expect(wheelZoomFactor(wheel(0))).toBe(1);
  });
});

describe("sideways scroll", () => {
  it("moves the view right for a right scroll and left for a left scroll", () => {
    expect(wheelPanPixels(wheel(0, 40))).toBeGreaterThan(0);
    expect(wheelPanPixels(wheel(0, -40))).toBeLessThan(0);
  });

  it("moves gently: half the scrolled distance, at most a bounded step", () => {
    expect(wheelPanPixels(wheel(0, 40))).toBe(20);
    expect(wheelPanPixels(wheel(3, 10))).toBe(5);
    expect(wheelPanPixels(wheel(0, 5000))).toBe(MAX_WHEEL_PAN);
    expect(wheelPanPixels(wheel(0, -5000))).toBe(-MAX_WHEEL_PAN);
  });

  it("does not move the view for an up-and-down scroll", () => {
    expect(wheelPanPixels(wheel(100))).toBe(0);
    expect(wheelPanPixels(wheel(60, 10))).toBe(0);
  });
});

describe("applying a wheel event to the camera", () => {
  const camera = () => ({ zoomBy: vi.fn(), panByScreenDelta: vi.fn() });

  it("zooms around the center of the view, not the pointer", () => {
    const c = camera();
    applyWheel(c, wheel(100));
    expect(c.zoomBy).toHaveBeenCalledTimes(1);
    expect(c.zoomBy).toHaveBeenCalledWith(wheelZoomFactor(wheel(100)));
    expect(c.panByScreenDelta).not.toHaveBeenCalled();
  });

  it("moves the view sideways for a sideways scroll, without zooming", () => {
    const c = camera();
    applyWheel(c, wheel(5, 90));
    expect(c.panByScreenDelta).toHaveBeenCalledWith(
      -wheelPanPixels(wheel(5, 90)),
      0,
    );
    expect(c.zoomBy).not.toHaveBeenCalled();
  });

  it("zooms a pinch proportionally around the pointer even with sideways drift", () => {
    const c = camera();
    const pointer = { x: 160, y: 120 };
    applyWheel(c, wheel(-5, 12), pointer);
    applyWheel(c, wheel(5, 12), pointer);
    expect(c.zoomBy).toHaveBeenNthCalledWith(1, Math.sqrt(1.1), pointer);
    expect(c.zoomBy).toHaveBeenNthCalledWith(2, Math.sqrt(0.9), pointer);
    expect(c.panByScreenDelta).not.toHaveBeenCalled();
  });

  it("caps large pinches and ignores pinches without a usable vertical delta", () => {
    const c = camera();
    const pointer = { x: 160, y: 120 };
    applyWheel(c, wheel(-100), pointer);
    applyWheel(c, wheel(0, 20), pointer);
    applyWheel(c, wheel(Number.NaN), pointer);
    expect(c.zoomBy).toHaveBeenCalledExactlyOnceWith(1.1, pointer);
    expect(c.panByScreenDelta).not.toHaveBeenCalled();
  });
});

import { expect, test } from "vitest";
import {
  FLAT_MIX,
  spatialMix,
  type AudioListener,
} from "../../apps/web/src/soundscape/spatial";

const listener: AudioListener = {
  x: 400,
  y: 300,
  width: 800,
  height: 600,
};

test("missing listener stays flat", () => {
  expect(spatialMix(0, 0, undefined)).toEqual(FLAT_MIX);
});

test("centre of the view is loudest and centre-panned", () => {
  const mix = spatialMix(400, 300, listener);
  expect(mix.gain).toBeGreaterThan(0.9);
  expect(mix.pan).toBeCloseTo(0, 5);
});

test("distance reduces gain continuously and far reach stays louder", () => {
  const near = spatialMix(400, 300, listener, "normal");
  const mid = spatialMix(900, 300, listener, "normal");
  const far = spatialMix(1400, 300, listener, "normal");
  const farReach = spatialMix(1400, 300, listener, "far");
  expect(near.gain).toBeGreaterThan(mid.gain);
  expect(mid.gain).toBeGreaterThan(far.gain);
  expect(farReach.gain).toBeGreaterThan(far.gain);
  expect(far.gain).toBeGreaterThanOrEqual(0.04);
});

test("horizontal offset pans toward the event", () => {
  const left = spatialMix(100, 300, listener);
  const right = spatialMix(700, 300, listener);
  expect(left.pan).toBeLessThan(0);
  expect(right.pan).toBeGreaterThan(0);
  expect(Math.abs(left.pan)).toBeLessThanOrEqual(1);
  expect(Math.abs(right.pan)).toBeLessThanOrEqual(1);
});

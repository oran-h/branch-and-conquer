import { describe, expect, it, vi } from "vitest";
import {
  droneFlightPose,
  drawDroneShadow,
} from "../../apps/web/src/rendering/drone-flight";
import { DIRECTIONS } from "../../apps/web/src/art/units3d/direction";

describe("the drone's visual flight pose", () => {
  it("draws the soft and contact shadows at the same screen offset from the ground", () => {
    const graphics = { fillStyle: vi.fn(), fillEllipse: vi.fn() };
    drawDroneShadow(graphics, 100, 50);
    expect(graphics.fillEllipse.mock.calls).toEqual([
      [104, 53, 36, 11],
      [104, 53, 26, 7],
    ]);
  });

  it("uses all 16 headings in each rotor phase", () => {
    for (let heading = 0; heading < DIRECTIONS; heading++) {
      const facing = (heading * Math.PI * 2) / DIRECTIONS;
      expect(droneFlightPose(4, facing, 0, 0, 0, false).frame).toBe(heading);
      expect(droneFlightPose(4, facing, 2, 0, 0, false).frame).toBe(
        DIRECTIONS + heading,
      );
    }
  });

  it("holds its pose at the same match time and keeps its body above its footprint", () => {
    const paused = droneFlightPose(5, 1.3, 12, 1, 120, false);
    expect(droneFlightPose(5, 1.3, 12, 1, 120, false)).toEqual(paused);
    const resumed = droneFlightPose(5, 1.3, 14, 1, 120, false);
    expect(resumed.frame).not.toBe(paused.frame);
    expect(resumed.lift).not.toBe(paused.lift);
    expect(Math.min(paused.lift, resumed.lift)).toBeGreaterThan(15);
  });

  it("levels when stopped and bounds the bank in either travel direction", () => {
    expect(droneFlightPose(1, 0, 10, 0, 0, false).bank).toBe(0);
    const left = droneFlightPose(1, Math.PI, 10, 0, -240, false);
    const right = droneFlightPose(1, 0, 10, 0, 240, false);
    expect(left.bank).toBe(-right.bank);
    expect(right.bank).toBeGreaterThan(0);
    expect(droneFlightPose(1, 0, 10, 0, 1000, false).bank).toBe(right.bank);
  });

  it("keeps facing and altitude cues with optional motion switched off", () => {
    const facing = Math.PI / 2;
    const initial = droneFlightPose(8, facing, 0, 0, 0, true);
    expect(initial).toEqual({ frame: 4, lift: 17, bank: 0 });
    expect(droneFlightPose(8, facing, 435, 0.75, 240, true)).toEqual(initial);
    expect(droneFlightPose(8, Math.PI, 435, 0.75, -240, true).frame).toBe(8);
  });
});

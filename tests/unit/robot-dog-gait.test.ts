import { expect, it } from "vitest";
import {
  dogLegPose,
  RobotDogGait,
} from "../../apps/web/src/rendering/robot-dog-gait";

const point = (x: number) => ({ x, y: 0 });

it("cycles through the same trot poses for a distance at different frame rates", () => {
  const sparse = new RobotDogGait();
  const smooth = new RobotDogGait();
  const poses = new Set<number>();
  for (let step = 0; step < 8; step++) {
    const start = point(step * 115);
    const end = point(start.x + 115);
    smooth.frame(start, end, 0.25, false);
    smooth.frame(start, end, 0.75, false);
    const pose = smooth.frame(start, end, 1, false);
    expect(pose).toBe(sparse.frame(start, end, 1, false));
    poses.add(pose);
    expect(smooth.frame(start, end, 1, false)).toBe(pose);
  }
  expect(poses).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8]));
});

it("resumes the same step without accumulating the pause interpolation jump", () => {
  const gait = new RobotDogGait();
  const start = point(0),
    end = point(345);
  const before = gait.frame(start, end, 0.4, false);
  const paused = gait.frame(start, end, 1, false);
  expect(gait.frame(start, end, 1, false)).toBe(paused);
  expect(gait.frame(start, end, 0.4, false)).toBe(before);
  expect(gait.frame(end, point(460), 1, false)).toBe(5);
});

it("rests on a blocked step, while disarming, or when reduced motion is requested", () => {
  const gait = new RobotDogGait();
  expect(gait.frame(point(0), point(230), 1, false)).toBeGreaterThan(0);
  expect(gait.frame(point(230), point(230), 1, false)).toBe(0);
  expect(gait.frame(point(230), point(345), 1, true)).toBe(0);
  expect(gait.frame(point(345), point(460), 1, false)).toBe(2);
});

it("plants one diagonal pair while the other lifts, and stands on all four at rest", () => {
  expect(dogLegPose(0, true)).toEqual({ reach: 0, lift: 0 });
  expect(dogLegPose(0, false)).toEqual({ reach: 0, lift: 0 });
  expect(dogLegPose(3, false).lift).toBeCloseTo(4);
  expect(dogLegPose(3, true).lift).toBe(0);
  expect(dogLegPose(7, true).lift).toBeCloseTo(4);
  expect(dogLegPose(7, false).lift).toBe(0);
  expect(dogLegPose(1, true).reach).toBe(-dogLegPose(1, false).reach);
});

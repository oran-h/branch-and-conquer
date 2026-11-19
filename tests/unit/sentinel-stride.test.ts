import { describe, expect, it } from "vitest";
import {
  capturePositions,
  sentinelFrame,
} from "../../apps/web/src/rendering/sentinel-stride";
import { DIRECTIONS } from "../../apps/web/src/art/units3d/direction";

const soldier = (id: number, x: number, y = 0) => ({
  id,
  kind: "soldier" as const,
  x,
  y,
});

describe("Sentinel stride", () => {
  it("uses all eight run poses in order and keeps the heading in each row", () => {
    const start = soldier(1, 0);
    const end = soldier(1, 1250);
    const frames = Array.from({ length: 8 }, (_, i) =>
      sentinelFrame(Math.PI / 2, start, end, i / 8),
    );
    expect(frames).toEqual([20, 36, 52, 68, 84, 100, 116, 132]);
    expect(sentinelFrame(Math.PI / 2, start, end, 1)).toBe(frames[0]);
  });

  it("advances by ground distance around a corner even without an intermediate draw", () => {
    let positions = capturePositions([soldier(1, 0)], new Map());
    positions = capturePositions([soldier(1, 200)], positions);
    const end = soldier(1, 200, 200);
    const frame = sentinelFrame(Math.PI / 2, positions.get(1), end, 1);
    expect(frame).toBe(3 * DIRECTIONS + 4);
    expect(sentinelFrame(Math.PI / 2, positions.get(1), end, 1)).toBe(frame);
  });

  it("returns to the standing row when blocked or stopped and starts fresh on the next move", () => {
    const last = { x: 130, y: 10, stride: 600 };
    const stopped = soldier(1, 130, 10);
    for (const blend of [0, 0.5, 1])
      expect(sentinelFrame(Math.PI, last, stopped, blend)).toBe(8);
    const next = capturePositions([stopped], new Map([[1, last]]));
    expect(sentinelFrame(0, next.get(1), soldier(1, 140, 10), 1)).toBe(
      DIRECTIONS,
    );
  });

  it("keeps new soldiers idle and drops distance from missing units and non-Sentinels", () => {
    expect(sentinelFrame(0, undefined, soldier(5, 800), 1)).toBe(0);
    const first = capturePositions(
      [soldier(1, 120), soldier(2, 30)],
      new Map(),
    );
    const next = capturePositions(
      [{ id: 2, kind: "tank", x: 500, y: 15 }],
      first,
    );
    expect([...next]).toEqual([[2, { x: 500, y: 15 }]]);
  });
});

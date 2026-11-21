import { describe, expect, it, vi } from "vitest";
import { drawDroneImpact } from "../../apps/web/src/rendering/drone-impact";

function drawing() {
  return {
    lineStyle: vi.fn(),
    strokeCircle: vi.fn(),
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
  };
}

describe("drone contact cues", () => {
  it("draws a central flash and a smaller ring at each reported secondary hit", () => {
    const graphics = drawing();
    drawDroneImpact(graphics, "drone-impact", 18, 20, 0, false);
    drawDroneImpact(graphics, "drone-splash-hit", 42, 55, 0, false);
    expect(graphics.strokeCircle.mock.calls).toEqual([
      [18, 20, 6],
      [42, 55, 3],
    ]);
    expect(graphics.fillCircle.mock.calls).toEqual([[18, 20, 4]]);
  });

  it("retains the hit positions without growing the rings under reduced motion", () => {
    const graphics = drawing();
    drawDroneImpact(graphics, "drone-impact", 8, 4, 5, true);
    drawDroneImpact(graphics, "drone-splash-hit", 10, 6, 5, true);
    expect(graphics.strokeCircle.mock.calls).toEqual([
      [8, 4, 6],
      [10, 6, 3],
    ]);
    expect(graphics.fillCircle).not.toHaveBeenCalled();
  });

  it("expires both kinds of cues by simulation time", () => {
    const graphics = drawing();
    drawDroneImpact(graphics, "drone-impact", 8, 4, 12, false);
    drawDroneImpact(graphics, "drone-splash-hit", 10, 6, 8, true);
    expect(graphics.strokeCircle).not.toHaveBeenCalled();
  });
});

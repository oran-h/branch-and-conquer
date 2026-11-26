import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import {
  drawRocketShot,
  ROCKET_FLIGHT,
  ROCKET_LIFETIME,
} from "../../apps/web/src/rendering/rocket-shot";

function drawing() {
  const g = {
    lineStyle: vi.fn(),
    lineBetween: vi.fn(),
    strokeCircle: vi.fn(),
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
  };
  return { g, graphics: g as unknown as Phaser.GameObjects.Graphics };
}

const from = { x: 0, y: 0 },
  to = { x: 100, y: 0 };

/** Where the missile's dark body is drawn, or null when there is none. */
function body(g: ReturnType<typeof drawing>["g"]) {
  const index = g.lineStyle.mock.calls.findIndex(
    ([width, color]) => width === 5 && color === 0x2f332c,
  );
  if (index < 0) return null;
  const [x0, , x1] = g.lineBetween.mock.calls[index]!;
  return ((x0 as number) + (x1 as number)) / 2;
}

describe("RPG missile", () => {
  it("flies from the launcher to the target over its flight, then bursts", () => {
    const positions: number[] = [0.5, 1.5, 2.5].map((time) => {
      const { g, graphics } = drawing();
      drawRocketShot(graphics, from, to, time, false, 0);
      expect(g.strokeCircle).not.toHaveBeenCalled();
      return body(g)!;
    });
    // It moves steadily toward the target, between the launcher and it.
    const [first, second, third] = positions as [number, number, number];
    expect(first).toBeGreaterThan(from.x);
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
    expect(third).toBeLessThan(to.x);

    // On arrival the missile is gone and the burst is at the target.
    const { g, graphics } = drawing();
    drawRocketShot(graphics, from, to, ROCKET_FLIGHT, false, 0);
    expect(body(g)).toBeNull();
    expect(g.strokeCircle.mock.calls[0]!.slice(0, 2)).toEqual([to.x, to.y]);
  });

  it("is a short flourish, because damage has already landed", () => {
    // 3 ticks at 20 ticks a second.
    expect(ROCKET_FLIGHT).toBeLessThanOrEqual(3);
  });

  it("draws nothing before the shot or after its lifetime", () => {
    for (const time of [-0.5, ROCKET_LIFETIME]) {
      const { g, graphics } = drawing();
      drawRocketShot(graphics, from, to, time, false, 0);
      expect(g.fillCircle).not.toHaveBeenCalled();
      expect(g.lineBetween).not.toHaveBeenCalled();
    }
  });

  it("does not move with reduced motion: a static trail and burst at once", () => {
    const { g, graphics } = drawing();
    drawRocketShot(graphics, from, to, 0.5, true, 0);
    expect(body(g)).toBeNull();
    expect(g.lineBetween.mock.calls).toEqual([[0, 0, 100, 0]]);
    expect(g.fillCircle.mock.calls).toEqual([[100, 0, 9]]);
  });
});

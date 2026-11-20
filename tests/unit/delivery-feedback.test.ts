import { describe, expect, it, vi } from "vitest";

import type { BattleEvent } from "../../packages/shared/src";
import {
  DeliveryEffects,
  receivingDock,
} from "../../apps/web/src/rendering/DeliveryEffects";

const arrival = {
  tick: 10,
  type: "delivered",
  owner: 0,
  entityId: 2,
  amount: 37,
  receiverKind: "headquarters",
  from: { x: 12000, y: 5000 },
  to: { x: 10000, y: 5000 },
} satisfies BattleEvent;

function sceneMock() {
  const addText = vi.fn(() => {
    const text = {
      setOrigin: vi.fn().mockReturnThis(),
      setDepth: vi.fn().mockReturnThis(),
      x: 0,
      y: 0,
      width: 36,
      height: 17,
      setPosition: vi.fn((x: number, y: number) => {
        text.x = x;
        text.y = y;
      }),
      setAlpha: vi.fn().mockReturnThis(),
      destroy: vi.fn(),
    };
    return text;
  });
  const scene = { add: { text: addText } } as unknown as ConstructorParameters<
    typeof DeliveryEffects
  >[0];
  const graphics = {
    fillStyle: vi.fn(),
    fillTriangle: vi.fn(),
    lineStyle: vi.fn(),
    strokeEllipse: vi.fn(),
  };
  return {
    renderer: new DeliveryEffects(scene),
    addText,
    graphics: graphics as unknown as Parameters<DeliveryEffects["render"]>[1],
    shards: graphics.fillTriangle,
  };
}
describe("crystal delivery feedback", () => {
  it("places the intake on the side the truck actually approaches", () => {
    const east = receivingDock(arrival);
    const west = receivingDock({ ...arrival, from: { x: 8000, y: 5000 } });
    expect(east.x).toBeGreaterThan(400);
    expect(west.x).toBeLessThan(400);
    expect(east.x - 400).toBe(400 - west.x);
    expect(east.y).toBe(west.y);
  });

  it("reuses one exact label per delivery across frames, separates concurrent payouts, and clears them on expiry", () => {
    const { renderer, addText, graphics } = sceneMock();
    const state: { tick: number; events: BattleEvent[] } = {
      tick: 11,
      events: [],
    };
    state.events = [
      arrival,
      { ...arrival, from: { x: 12000, y: 5300 }, entityId: 7, amount: 63 },
    ];
    renderer.render(state, graphics, 0);
    renderer.render(state, graphics, 0.5);
    expect(addText.mock.calls).toHaveLength(2);
    const [first, second] = addText.mock.results.map((r) => r.value);
    expect(first.y - second.y).toBe(first.height + 3);
    state.tick += 27;
    renderer.render(state, graphics, 0);
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(second.destroy).toHaveBeenCalledOnce();
  });

  it("keeps a static payout under reduced motion, skips unknown legacy amounts, and cleans up on restart", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    try {
      const { renderer, addText, graphics, shards } = sceneMock();
      const state: { tick: number; events: BattleEvent[] } = {
        tick: 11,
        events: [],
      };
      const legacy = { ...arrival, amount: undefined, entityId: 3 };
      state.events = [legacy, arrival];
      renderer.render(state, graphics, 0);
      expect(shards).not.toHaveBeenCalled();
      expect(addText).toHaveBeenCalledOnce();
      expect(addText).toHaveBeenCalledWith(0, 0, "+37", expect.any(Object));
      renderer.reset();
      expect(addText.mock.results[0]!.value.destroy).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

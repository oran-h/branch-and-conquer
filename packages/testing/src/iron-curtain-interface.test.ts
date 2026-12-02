import { describe, expect, it } from "vitest";
import { IRON_CURTAIN_COOLDOWN_TICKS, tileCenter } from "@bac/content";
import { TICKS_PER_SECOND } from "@bac/shared";
import { ironCurtainTicksLeft, observe, step } from "@bac/simulation";
import { EventFeed } from "../../../apps/web/src/game/event-feed";
import { describeOrder } from "../../../apps/web/src/ui/labels";
import { ironCurtainStatus } from "../../../apps/web/src/ui/iron-curtain-status";
import { ironCurtainTint } from "../../../apps/web/src/rendering/iron-curtain-tint";
import {
  OWNERS,
  curtain,
  emptyCurtainGame,
  other,
  place,
  run,
} from "./iron-curtain-helpers";

// What the interface tells about an Iron Curtain (#810): the button's
// recharge, the protected unit's label and the event feed, to both sides.

describe("the Iron Curtain in the interface (#810)", () => {
  it.each(OWNERS)(
    "shows Shield, then the recharge time rounded up, then Shield again (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      expect(ironCurtainStatus(state, owner)).toBe("Shield");
      curtain(state, owner, 30, 20);
      step(state);
      expect(ironCurtainStatus(state, owner)).toBe("3:00");
      expect(ironCurtainStatus(state, other(owner))).toBe("Shield");
      run(state, IRON_CURTAIN_COOLDOWN_TICKS - 2);
      expect(ironCurtainStatus(state, owner)).toBe("0:01");
      step(state);
      expect(ironCurtainStatus(state, owner)).toBe("Shield");
    },
  );

  it.each(OWNERS)(
    "labels a protected unit with its seconds left, for both sides (owner %i)",
    (owner) => {
      const state = emptyCurtainGame();
      const unit = place(state, "tank", owner, tileCenter(30, 20));
      curtain(state, owner, 30, 20);
      step(state);
      const left = ironCurtainTicksLeft(state, owner);
      expect(left).toBeGreaterThan(0);
      const label = `Iron Curtain · ${Math.ceil(left / TICKS_PER_SECOND)}s · takes no damage`;
      expect(describeOrder(unit, state)).toBe(label);
      state.explored[other(owner)].fill(1);
      const seen = observe(state, other(owner));
      const theirs = seen.entities.find((e) => e.id === unit.id)!;
      expect(theirs.ironCurtain).toBe(true);
      expect(describeOrder(theirs, seen)).toBe(label);
    },
  );

  it("adds a feed line for each side's cast", () => {
    const state = emptyCurtainGame();
    const feed = new EventFeed();
    feed.record(observe(state, 0));
    curtain(state, 0, 30, 20);
    curtain(state, 1, 40, 20);
    step(state);
    feed.record(observe(state, 0));
    expect(feed.history().map((line) => line.text)).toEqual(
      expect.arrayContaining(["Iron Curtain cast", "Enemy Iron Curtain cast"]),
    );
  });

  it("paints protected units a red that pulses, or stays steady with reduced motion", () => {
    const channels = (tint: number) => [
      tint >> 16,
      (tint >> 8) & 0xff,
      tint & 0xff,
    ];
    const pulse = Array.from({ length: 40 }, (_, t) =>
      ironCurtainTint(t, false),
    );
    expect(new Set(pulse).size).toBeGreaterThan(2);
    for (const tint of pulse) {
      const [red, green, blue] = channels(tint);
      expect(red).toBe(0xff);
      expect(green).toBeLessThan(0x60);
      expect(blue).toBeLessThan(0x60);
    }
    const steady = Array.from({ length: 40 }, (_, t) =>
      ironCurtainTint(t, true),
    );
    expect(new Set(steady).size).toBe(1);
  });
});

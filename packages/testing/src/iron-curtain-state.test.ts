import { describe, expect, it } from "vitest";
import { IRON_CURTAIN_COOLDOWN_TICKS } from "@bac/content";
import type { IronCurtain } from "@bac/shared";
import { createGame, restore, serialize } from "@bac/simulation";

// The Iron Curtain's state (#810): one public list holding each side's cast
// and its cooldown, checked when a snapshot is restored.

/** A snapshot of a game at tick 5000 carrying `curtains`. */
function snapshotWith(curtains: unknown[]): string {
  const state = createGame();
  state.tick = 5000;
  state.ironCurtains = curtains as IronCurtain[];
  return serialize(state);
}

describe("the Iron Curtain state (#810)", () => {
  it("starts empty, and an older snapshot without the list restores with none", () => {
    expect(createGame().ironCurtains).toEqual([]);
    const old = JSON.parse(snapshotWith([]));
    delete old.ironCurtains;
    expect(restore(JSON.stringify(old)).ironCurtains).toEqual([]);
  });

  it("restores one cast per side within its cooldown", () => {
    const curtains = [
      { owner: 0, tileX: 10, tileY: 10, startTick: 4990 },
      {
        owner: 1,
        tileX: 20,
        tileY: 12,
        startTick: 5000 - IRON_CURTAIN_COOLDOWN_TICKS,
      },
    ];
    expect(restore(snapshotWith(curtains)).ironCurtains).toEqual(curtains);
  });

  it("rejects casts no game could have made", () => {
    const ok = { owner: 0, tileX: 10, tileY: 10, startTick: 4990 };
    for (const bad of [
      [{ ...ok, owner: 2 }],
      [{ ...ok, tileX: -1 }],
      [{ ...ok, tileY: 10_000 }],
      [{ ...ok, tileX: 1.5 }],
      [{ ...ok, startTick: 5001 }],
      [{ ...ok, startTick: -1 }],
      [{ ...ok, startTick: 5000 - IRON_CURTAIN_COOLDOWN_TICKS - 1 }],
      [ok, { ...ok, tileX: 12 }],
      [null],
    ])
      expect(() => restore(snapshotWith(bad)), JSON.stringify(bad)).toThrow(
        "Invalid iron curtains",
      );
  });
});

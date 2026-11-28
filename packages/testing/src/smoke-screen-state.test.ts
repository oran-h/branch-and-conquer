import { describe, expect, it } from "vitest";
import { SMOKE_SCREEN_COOLDOWN_TICKS } from "@bac/content";
import type { SmokeScreen } from "@bac/shared";
import { createGame, restore, serialize } from "@bac/simulation";

// The Smoke Screen's state (#630): one public list holding each side's cloud
// and its cooldown, checked when a snapshot is restored.

/** A snapshot of a game at tick 1000 carrying `screens`. */
function snapshotWith(screens: unknown[]): string {
  const state = createGame();
  state.tick = 1000;
  state.smokeScreens = screens as SmokeScreen[];
  return serialize(state);
}

describe("the Smoke Screen state (#630)", () => {
  it("starts empty, and an older snapshot without the list restores with none", () => {
    expect(createGame().smokeScreens).toEqual([]);
    const old = JSON.parse(snapshotWith([]));
    delete old.smokeScreens;
    expect(restore(JSON.stringify(old)).smokeScreens).toEqual([]);
  });

  it("restores one screen per side within its cooldown", () => {
    const screens = [
      { owner: 0, tileX: 10, tileY: 10, startTick: 990 },
      {
        owner: 1,
        tileX: 20,
        tileY: 12,
        startTick: 1000 - SMOKE_SCREEN_COOLDOWN_TICKS,
      },
    ];
    expect(restore(snapshotWith(screens)).smokeScreens).toEqual(screens);
  });

  it("rejects screens no game could have made", () => {
    const ok = { owner: 0, tileX: 10, tileY: 10, startTick: 990 };
    for (const bad of [
      [{ ...ok, owner: 2 }],
      [{ ...ok, tileX: -1 }],
      [{ ...ok, tileY: 10_000 }],
      [{ ...ok, tileX: 1.5 }],
      [{ ...ok, startTick: 1001 }],
      [{ ...ok, startTick: 1000 - SMOKE_SCREEN_COOLDOWN_TICKS - 1 }],
      [ok, { ...ok, tileX: 12 }],
      [null],
    ])
      expect(() => restore(snapshotWith(bad)), JSON.stringify(bad)).toThrow(
        "Invalid smoke screens",
      );
  });

  it("rejects a cloud laid before the match began, even early on", () => {
    const state = createGame();
    state.tick = 10;
    state.smokeScreens = [{ owner: 0, tileX: 10, tileY: 10, startTick: -1 }];
    expect(() => restore(serialize(state))).toThrow("Invalid smoke screens");
    state.smokeScreens = [{ owner: 0, tileX: 10, tileY: 10, startTick: 0 }];
    expect(restore(serialize(state)).smokeScreens).toHaveLength(1);
  });
});

import { describe, expect, it, vi } from "vitest";
import { airstrikeDrops } from "@bac/content";
import type { AirstrikeFlight, GameState } from "@bac/shared";
import { createGame } from "@bac/simulation";
import { drawFlights } from "../../../apps/web/src/rendering/airstrikes";

vi.mock("../../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
}));

/** Records the calls the airstrike renderer makes. */
function recorder() {
  const calls: { method: string; args: number[] }[] = [];
  const record =
    (method: string) =>
    (...args: number[]) => {
      calls.push({ method, args });
      return graphics;
    };
  const graphics = {
    save: record("save"),
    restore: record("restore"),
    translateCanvas: record("translateCanvas"),
    scaleCanvas: record("scaleCanvas"),
    fillStyle: record("fillStyle"),
    fillTriangle: record("fillTriangle"),
    fillEllipse: record("fillEllipse"),
    fillRect: record("fillRect"),
  } as unknown as Parameters<typeof drawFlights>[0];
  return { graphics, calls };
}

/** Owner 0's strike aimed at tile 20: missiles released at ages 126, 132, 138. */
const FLIGHT: AirstrikeFlight = {
  owner: 0,
  headquartersId: 1,
  tileX: 20,
  tileY: 10,
  startTick: 0,
};

/** A frame whose drawn age is `age` (the renderer's age is tick - start - 1). */
function frame(flight: AirstrikeFlight, age: number) {
  const state: GameState = { ...createGame(), airstrikes: [flight] };
  state.tick = flight.startTick + age + 1;
  const { graphics, calls } = recorder();
  drawFlights(graphics, state, 0);
  return {
    /** The plane's long fuselage, drawn once per plane. */
    planes: calls.filter(
      (c) => c.method === "fillEllipse" && c.args[2] === 51 && c.args[3] === 12,
    ).length,
    /** The dark body of a falling missile, drawn once per missile. */
    missiles: calls.filter(
      (c) => c.method === "fillEllipse" && c.args[2] === 7 && c.args[3] === 14,
    ).length,
  };
}

describe("drawing an airstrike that an Iron Dome shot down", () => {
  const drops = airstrikeDrops(FLIGHT, 72);

  it("draws the plane and every missile in the air while nothing has shot it", () => {
    expect(drops.map((d) => [d.releaseAge, d.impactAge])).toEqual([
      [126, 136],
      [132, 142],
      [138, 148],
    ]);
    // At age 139 the second and third missiles are falling.
    expect(frame(FLIGHT, 139)).toEqual({ planes: 1, missiles: 2 });
  });

  it("removes the plane from the first frame it was shot down, but not the released missiles", () => {
    // Shot down at age 138: the third missile (released at 138) never was.
    const downed = { ...FLIGHT, downedAge: 138 };
    expect(frame(downed, 139)).toEqual({ planes: 0, missiles: 1 });
    // Missiles that were already falling keep falling.
    expect(frame(downed, 137.5)).toEqual({ planes: 0, missiles: 1 });
    expect(frame(downed, 141)).toEqual({ planes: 0, missiles: 1 });
  });

  it("still draws the plane on the frames before the shot", () => {
    const downed = { ...FLIGHT, downedAge: 138 };
    expect(frame(downed, 136)).toEqual({ planes: 1, missiles: 1 });
  });

  it("draws no missile for a plane shot down before it released one", () => {
    const early = { ...FLIGHT, downedAge: 90 };
    expect(frame(early, 100)).toEqual({ planes: 0, missiles: 0 });
    expect(frame(early, 139)).toEqual({ planes: 0, missiles: 0 });
  });

  it("stops drawing a missile once it has landed", () => {
    const downed = { ...FLIGHT, downedAge: 138 };
    expect(frame(downed, 143)).toEqual({ planes: 0, missiles: 0 });
  });
});

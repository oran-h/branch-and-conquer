import { diagnosticReport } from "../../apps/web/src/diagnostics";
import { beforeEach, expect, test, vi } from "vitest";
import {
  createGame,
  hashState,
  restore,
} from "../../packages/simulation/src/index";
import { formatMatchTime } from "../../apps/web/src/ui/match-summary";
import { MatchLoop } from "../../apps/web/src/game/MatchLoop";
import { view } from "../../apps/web/src/game/session";

vi.mock("../../apps/web/src/build-info", () => ({
  BUILD_INFO: { version: "0.0.0", revision: "test", builtAt: "2026-01-01" },
  REPOSITORY_URL: "https://example.invalid/repo",
}));
vi.mock("../../apps/web/src/game/session", async () => {
  const { createGame } = await import("../../packages/simulation/src/index");
  return {
    view: { state: createGame(), started: false, paused: false, selected: [] },
  };
});
vi.mock("../../apps/web/src/diagnostics", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../apps/web/src/diagnostics")>();
  return { ...actual, recordCommand: vi.fn() };
});

beforeEach(() => {
  vi.stubGlobal("document", { hidden: false });
  view.state = createGame();
  view.started = false;
  view.paused = false;
});
test("start/pause/hidden gates and the frame cap preserve fixed simulation ticks", () => {
  const loop = new MatchLoop();
  loop.advance(1000);
  expect(view.state.tick).toBe(0);
  view.started = true;
  loop.advance(1000);
  expect(view.state.tick).toBe(5);
  view.paused = true;
  loop.advance(1000);
  expect(view.state.tick).toBe(5);
  view.paused = false;
  vi.stubGlobal("document", { hidden: true });
  expect(loop.advance(1000)).toBe(false);
  expect(view.state.tick).toBe(5);
  vi.stubGlobal("document", { hidden: false });
  loop.advance(50);
  expect(view.state.tick).toBe(6);
});
test("real frame advancement and synthetic stepping produce identical serialized state", () => {
  view.started = true;
  const realtime = new MatchLoop();
  for (let frame = 0; frame < 1000; frame++) realtime.advance(16);
  const expected = JSON.stringify(view.state),
    ticks = view.state.tick;
  view.state = createGame();
  view.paused = true;
  new MatchLoop().stepTicks(ticks);
  expect(JSON.stringify(view.state)).toBe(expected);
});
test.each([0, -1, 1.5, 12001, NaN, "10"])(
  "invalid advance %s leaves all state unchanged",
  (count) => {
    view.started = true;
    const before = JSON.stringify(view.state);
    expect(() => new MatchLoop().stepTicks(count as number)).toThrow(
      RangeError,
    );
    expect(JSON.stringify(view.state)).toBe(before);
  },
);
test("stepping observes start, works while paused, and stops at an actual match outcome", () => {
  const loop = new MatchLoop();
  expect(loop.stepTicks(10).advanced).toBe(0);
  view.started = true;
  view.paused = true;
  expect(loop.stepTicks(25)).toMatchObject({
    advanced: 25,
    tick: 25,
    outcome: "playing",
  });
  // Exercise the real terminal-step boundary without an unrelated full match.
  view.state.entities.find(
    (e) => e.kind === "headquarters" && e.owner === 0,
  )!.health = 0;
  const end = loop.stepTicks(12000);
  expect(end.outcome).toBe("red");
  expect(end.advanced).toBe(1);
  expect(loop.stepTicks(10)).toEqual({ ...end, advanced: 0 });
});

test.each([
  ["slow", 0.5, 10],
  ["normal", 1, 20],
  ["fast", 1.5, 30],
] as const)(
  "game speed %s runs %s× as many ticks per real second",
  (_name, speed, ticks) => {
    view.started = true;
    const loop = new MatchLoop();
    for (let frame = 0; frame < 40; frame++) loop.advance(25, speed);
    expect(view.state.tick).toBe(ticks);
  },
);
test("game speed changes only the pace: every speed, even switched mid-match, reaches the same state", () => {
  view.started = true;
  const TICKS = 600;
  new MatchLoop().stepTicks(TICKS);
  const expected = JSON.stringify(view.state);
  const expectedHash = hashState(view.state);
  for (const speeds of [[0.5], [1], [1.5], [1.5, 0.5, 1]]) {
    view.state = createGame();
    const loop = new MatchLoop();
    // A 16 ms frame is under one tick at every speed, so the loop can stop
    // exactly at TICKS.
    for (let frame = 0; view.state.tick < TICKS; frame++)
      loop.advance(16, speeds[Math.floor(frame / 200) % speeds.length]);
    expect(view.state.tick).toBe(TICKS);
    expect(JSON.stringify(view.state)).toBe(expected);
    expect(hashState(view.state)).toBe(expectedHash);
  }
});
test.each([0, -1, NaN, Infinity])(
  "an invalid speed %s falls back to normal speed",
  (speed) => {
    view.started = true;
    new MatchLoop().advance(250, speed);
    expect(view.state.tick).toBe(5);
  },
);
test("pause still stops time at any game speed", () => {
  view.started = true;
  view.paused = true;
  new MatchLoop().advance(250, 1.5);
  expect(view.state.tick).toBe(0);
});

test("fractional frame time carries over between frames at slow and fast speed", () => {
  view.started = true;
  // 30 ms frames: Slow adds 15 ms and Fast 45 ms of game time per frame;
  // a 50 ms tick runs once enough has accumulated, never early or late.
  const slow = new MatchLoop();
  const slowTicks = Array.from({ length: 10 }, () => {
    slow.advance(30, 0.5);
    return view.state.tick;
  });
  expect(slowTicks).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3]);
  view.state = createGame();
  const fast = new MatchLoop();
  const fastTicks = Array.from({ length: 10 }, () => {
    fast.advance(30, 1.5);
    return view.state.tick;
  });
  expect(fastTicks).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
test("the match clock reports game time: one real second at Fast is 1.5 game seconds", () => {
  view.started = true;
  const loop = new MatchLoop();
  for (let frame = 0; frame < 40 * 40; frame++) loop.advance(25, 1.5);
  // 40 real seconds at 1.5x is one minute of game time.
  expect(view.state.tick).toBe(60 * 20);
  expect(formatMatchTime(view.state.tick)).toBe("01:00");
});

test("diagnostic snapshots retain Hard difficulty metadata", () => {
  vi.stubGlobal("navigator", { userAgent: "vitest" });
  view.state = createGame(2026, undefined, "skirmish", "hard");
  const report = diagnosticReport(view.state);
  expect(report.difficulty).toBe("hard");
  expect(report.state.difficulty).toBe("hard");
  expect(restore(JSON.stringify(report.state)).difficulty).toBe("hard");
});

test("advance yields once the per-frame CPU budget expires and finishes remaining ticks next frame", () => {
  view.started = true;
  let fakeNow = 0;
  const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => {
    const current = fakeNow;
    fakeNow += 25;
    return current;
  });
  try {
    const loop = new MatchLoop();
    // 250ms delta = 5 ticks queued; with +25ms per call, 2 ticks exhaust the 40ms budget.
    loop.advance(250, 1, 40);
    expect(view.state.tick).toBeGreaterThanOrEqual(1);
    expect(view.state.tick).toBeLessThan(5);
    // Remaining ticks complete across subsequent frames without skipping any tick.
    for (let i = 0; i < 4 && view.state.tick < 5; i++) loop.advance(0, 1, 40);
    expect(view.state.tick).toBe(5);
  } finally {
    nowSpy.mockRestore();
  }
});

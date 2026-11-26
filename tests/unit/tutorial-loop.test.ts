import { beforeEach, expect, test, vi } from "vitest";
import {
  createTutorialGame,
  Tutorial,
  TUTORIAL_FAST_FORWARD,
} from "../../packages/computer-ai/src/index";
import { headquarters, submitCommand } from "../../packages/simulation/src";
import type { PlayerCommand } from "../../packages/shared/src";
import { MatchLoop } from "../../apps/web/src/game/MatchLoop";
import { view } from "../../apps/web/src/game/session";

vi.mock("../../apps/web/src/game/session", async () => {
  const { createGame } = await import("../../packages/simulation/src/index");
  return {
    view: { state: createGame(), started: false, paused: false, selected: [] },
  };
});
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal("document", { hidden: false });
  view.state = createTutorialGame();
  view.started = true;
  view.paused = false;
});

const order = (command: PlayerCommand) =>
  expect(
    submitCommand(view.state, {
      ...command,
      playerId: 0,
      tick: view.state.tick,
    }),
  ).toEqual({ ok: true });

/** Runs 50 ms frames until the tutorial holds; returns ticks per frame seen. */
function framesUntilHold(loop: MatchLoop, speed = 1) {
  const perFrame = new Set<number>();
  for (let i = 0; i < 2000 && !loop.holding; i++) {
    const before = view.state.tick;
    loop.advance(50, speed);
    perFrame.add(view.state.tick - before);
  }
  return perFrame;
}

test("real time holds for each card and runs training at the tutorial's speed", () => {
  const loop = new MatchLoop();
  loop.reset(new Tutorial(view.state));
  const hq = headquarters(view.state, 0)!;

  // A card holds: real time passes, no tick runs.
  loop.advance(1000);
  expect(view.state.tick).toBe(0);
  expect(loop.holding).toBe(true);

  // Gathering runs at ordinary speed: one tick per 50 ms frame.
  order({
    type: "harvest",
    entityIds: view.state.entities
      .filter((e) => e.owner === 0 && e.kind === "harvester")
      .map((e) => e.id),
    depositId: view.state.map.deposits[0]!.id,
  });
  const gathering = framesUntilHold(loop);
  expect(gathering.has(1)).toBe(true);
  expect(Math.max(...gathering)).toBe(1);
  expect(loop.tutorial!.step).toBe("train");

  // Training runs the same ticks, TUTORIAL_FAST_FORWARD times as fast.
  order({ type: "produce", headquartersId: hq.id, kind: "soldier" });
  const training = framesUntilHold(loop);
  expect(training.has(TUTORIAL_FAST_FORWARD)).toBe(true);
  expect(loop.tutorial!.step).toBe("build");
});

test("a skirmish never holds and never fast-forwards", () => {
  const loop = new MatchLoop();
  loop.reset(null);
  for (let i = 0; i < 20; i++) loop.advance(50);
  expect(view.state.tick).toBe(20);
  expect(loop.holding).toBe(false);
});

test("completion holds both real time and synthetic ticks until acknowledged", () => {
  const loop = new MatchLoop();
  const tutorial = new Tutorial(view.state);
  loop.reset(tutorial);
  Object.assign(tutorial, { index: 6 });
  loop.advance(250);
  expect(view.state.tick).toBe(0);
  expect(loop.stepTicks(10).advanced).toBe(0);
  loop.continueTutorial();
  expect(loop.stepTicks(10).advanced).toBe(10);
  loop.reset(null);
  expect(loop.holding).toBe(false);
});

test.each([
  ["Slow", 0.5, 2],
  ["Normal", 1, 4],
  ["Fast", 1.5, 6],
])(
  "multiplies the %s game speed by the tutorial's fast-forward while training",
  (_name, speed, perFrame) => {
    const loop = new MatchLoop();
    loop.reset(new Tutorial(view.state));
    const hq = headquarters(view.state, 0)!;
    order({
      type: "harvest",
      entityIds: view.state.entities
        .filter((e) => e.owner === 0 && e.kind === "harvester")
        .map((e) => e.id),
      depositId: view.state.map.deposits[0]!.id,
    });
    framesUntilHold(loop, speed);
    order({ type: "produce", headquartersId: hq.id, kind: "soldier" });
    // A 50 ms frame is one ordinary tick; the speeds combine.
    expect(Math.max(...framesUntilHold(loop, speed))).toBe(
      speed * TUTORIAL_FAST_FORWARD,
    );
    expect(perFrame).toBe(speed * TUTORIAL_FAST_FORWARD);
    // A held card still runs nothing at any speed.
    const tick = view.state.tick;
    loop.advance(1000, speed);
    expect(view.state.tick).toBe(tick);
  },
);

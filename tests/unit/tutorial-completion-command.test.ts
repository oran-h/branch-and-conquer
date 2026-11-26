import { expect, test, vi } from "vitest";
import { createTutorialGame, Tutorial } from "../../packages/computer-ai/src";
import { headquarters } from "../../packages/simulation/src";
import { MatchLoop } from "../../apps/web/src/game/MatchLoop";
import { issue, view } from "../../apps/web/src/game/session";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));

test("actual tutorial completion refuses commands until acknowledged without ordinary pause", () => {
  view.state = createTutorialGame();
  view.started = true;
  view.paused = false;
  const tutorial = new Tutorial(view.state);
  const loop = new MatchLoop();
  loop.reset(tutorial);
  // Stage the first five lessons, but complete the final lesson through the real loop.
  Object.assign(tutorial, { index: 5 });
  const hq = headquarters(view.state, 0)!;
  expect(
    issue({ type: "airstrike", headquartersId: hq.id, tileX: 14, tileY: 9 }),
  ).toBe(true);
  expect(loop.stepTicks(2000).advanced).toBeGreaterThan(0);
  expect(tutorial.step).toBeNull();
  expect(view.paused).toBe(false);
  expect(view.tutorialCompletionHold).toBe(true);
  const before = JSON.stringify(view.state);
  const produce = {
    type: "produce" as const,
    headquartersId: hq.id,
    kind: "soldier" as const,
  };
  expect(issue(produce)).toBe(false);
  expect(JSON.stringify(view.state)).toBe(before);
  loop.continueTutorial();
  expect(issue(produce)).toBe(true);
});

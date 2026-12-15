import { beforeEach, describe, expect, test, vi } from "vitest";
import type { PlayerCommand } from "../../packages/shared/src/index";
import { createGame, hashState } from "../../packages/simulation/src/index";
import { issue, togglePause, view } from "../../apps/web/src/game/session";
import type { ReplayPlayback } from "../../apps/web/src/replay/playback";
import { matchRecorder } from "../../apps/web/src/replay/record";

vi.mock("../../apps/web/src/build-info", () => ({
  BUILD_INFO: { version: "0.0.0", revision: "test", builtAt: "2026-01-01" },
  REPOSITORY_URL: "https://example.invalid/repo",
}));
vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));

/** A replay in progress, as far as the session can tell. */
const watching = () => ({ paused: false }) as unknown as ReplayPlayback;

const blueSentinel = () =>
  view.state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!;

beforeEach(() => {
  view.state = createGame();
  view.started = true;
  view.paused = false;
  view.replay = null;
  matchRecorder.begin(view.state);
});

describe("orders while a replay is on screen", () => {
  test("a legal order is accepted without a replay and refused with one", () => {
    const stop: PlayerCommand = {
      type: "stop",
      entityIds: [blueSentinel().id],
    };
    expect(issue(stop)).toBe(true);

    view.replay = watching();
    const before = hashState(view.state);
    expect(issue(stop)).toBe(false);
    expect(hashState(view.state)).toBe(before);
  });

  test("a refused order is not added to the recording", () => {
    const recorded = vi.spyOn(matchRecorder, "add");
    view.replay = watching();
    issue({ type: "stop", entityIds: [blueSentinel().id] });
    expect(recorded).not.toHaveBeenCalled();
    view.replay = null;
    issue({ type: "stop", entityIds: [blueSentinel().id] });
    expect(recorded).toHaveBeenCalledTimes(1);
    recorded.mockRestore();
  });
});

describe("pausing", () => {
  test("pauses and resumes the match when no replay is open", () => {
    togglePause();
    expect(view.paused).toBe(true);
    togglePause();
    expect(view.paused).toBe(false);
  });

  test("pauses the replay, and leaves the match paused, while one is open", () => {
    const replay = watching();
    view.replay = replay;
    view.paused = true;
    togglePause();
    expect(replay.paused).toBe(true);
    expect(view.paused).toBe(true);
    togglePause();
    expect(replay.paused).toBe(false);
    expect(view.paused).toBe(true);
  });
});

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  NavalOpponent,
  SkirmishOpponent,
  SurvivalOpponent,
} from "../../packages/computer-ai/src/index";
import { NAVAL_BATTLEFIELD } from "../../packages/content/src/index";
import type {
  BattlefieldId,
  Difficulty,
  GameCommand,
  GameMode,
} from "../../packages/shared/src/index";
import {
  createGame,
  hashState,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import { MatchLoop } from "../../apps/web/src/game/MatchLoop";
import { view } from "../../apps/web/src/game/session";
import { ReplayPlayback } from "../../apps/web/src/replay/playback";
import {
  MAX_RECORDED_COMMANDS,
  MatchRecorder,
  type ReplayRecord,
} from "../../apps/web/src/replay/record";
import { Replayer } from "../../apps/web/src/replay/replayer";

vi.mock("../../apps/web/src/build-info", () => ({
  BUILD_INFO: { version: "0.0.0", revision: "test", builtAt: "2026-01-01" },
  REPOSITORY_URL: "https://example.invalid/repo",
}));
vi.mock("../../apps/web/src/game/session", async () => {
  const { createGame } = await import("../../packages/simulation/src/index");
  return {
    view: {
      state: createGame(),
      started: false,
      paused: false,
      selected: [],
      replay: null,
    },
  };
});
vi.mock("../../apps/web/src/diagnostics", () => ({ recordCommand: vi.fn() }));

const SEED = 2026;
/** The capture checks itself every 1,200 ticks so a short match has two checks. */
const CHECK_EVERY = 1200;
// Cross the second checkpoint, then stop: another 299 AI ticks add no new
// checkpoint/seek boundary to these replay-engine assertions.
const TICKS = CHECK_EVERY + 1;
/** Ticks whose state (after the previous step) the capture remembers. */
const PROBES = [300, 700, TICKS];

/**
 * Plays both sides with the computer opponent, the way the match loop feeds
 * a recorder, and keeps what a replay needs. A real match ends far too late
 * for a unit test, so the record ends where this capture stops.
 */
function capture(
  seed = SEED,
  battlefield: BattlefieldId = "verdant-divide",
  mode: GameMode = "skirmish",
  difficulty: Difficulty = "normal",
) {
  const state = createGame(seed, battlefield, mode, difficulty);
  const blue = new SkirmishOpponent();
  const red =
    mode === "survival"
      ? new SurvivalOpponent()
      : mode === "naval"
        ? new NavalOpponent()
        : new SkirmishOpponent();
  const commands: ReplayRecord["commands"] = [];
  const checkpoints: ReplayRecord["checkpoints"] = [];
  const probes = new Map<number, string>();
  while (state.tick < TICKS) {
    if (PROBES.includes(state.tick)) probes.set(state.tick, hashState(state));
    for (const command of [
      ...blue.commands(state, 0),
      ...red.commands(state, 1),
    ])
      if (submitCommand(state, command).ok)
        commands.push({ tick: state.tick, command: structuredClone(command) });
    if (state.tick % CHECK_EVERY === 0)
      checkpoints.push([state.tick, hashState(state)]);
    step(state);
  }
  probes.set(TICKS, hashState(state));
  const record: ReplayRecord = {
    formatVersion: 1,
    build: "test",
    seed,
    battlefield,
    mode,
    difficulty,
    commands,
    checkpoints,
    endTick: state.tick,
    outcome: state.outcome,
    endHash: hashState(state),
  };
  return { record, probes };
}

const { record, probes } = capture();

function playToEnd(replayer: Replayer): void {
  while (!replayer.finished) replayer.stepSilently();
}

describe("the match recorder", () => {
  const move = (n: number): GameCommand => ({
    type: "stop",
    playerId: 0,
    tick: n,
    entityIds: [n],
  });

  test("records the start, the accepted commands and the end", () => {
    const recorder = new MatchRecorder();
    const state = createGame(7, "copper-spring", "skirmish", "hard");
    recorder.begin(state, true, "abc1234");
    recorder.checkpoint(state);
    recorder.add(0, move(1));
    state.tick = 40;
    state.outcome = "red";
    recorder.finish(state);
    const finished = recorder.record()!;
    expect(finished).toMatchObject({
      build: "abc1234",
      seed: 7,
      battlefield: "copper-spring",
      mode: "skirmish",
      difficulty: "hard",
      endTick: 40,
      outcome: "red",
    });
    expect(finished.commands).toEqual([{ tick: 0, command: move(1) }]);
    expect(finished.checkpoints.map(([tick]) => tick)).toEqual([0]);
  });

  test.each(["standard", "economy", "armored-defense"] as const)(
    "rebuilds the %s opening at playback start and after rewind",
    (opening) => {
      const recorder = new MatchRecorder();
      const state = createGame(
        SEED,
        "verdant-divide",
        "skirmish",
        "normal",
        opening,
      );
      recorder.begin(state);
      recorder.checkpoint(state);
      const startHash = hashState(state);
      step(state);
      const nextHash = hashState(state);
      recorder.finish({ ...state, tick: 2, outcome: "red" });

      const replayer = new Replayer(recorder.record()!);
      expect(hashState(replayer.state)).toBe(startHash);
      replayer.stepSilently();
      expect(replayer.mismatch).toBeNull();
      expect(hashState(replayer.state)).toBe(nextHash);

      replayer.rewind();
      expect(replayer.tick).toBe(0);
      expect(hashState(replayer.state)).toBe(startHash);
      replayer.stepSilently();
      expect(replayer.mismatch).toBeNull();
      expect(hashState(replayer.state)).toBe(nextHash);
    },
  );

  test("keeps no record before the match ends or without a clean start", () => {
    const recorder = new MatchRecorder();
    const state = createGame();
    recorder.begin(state);
    recorder.finish(state);
    expect(recorder.record()).toBeNull();
    recorder.begin(state, false);
    state.outcome = "blue";
    recorder.finish(state);
    expect(recorder.record()).toBeNull();
    const midMatch = createGame();
    midMatch.tick = 10;
    recorder.begin(midMatch);
    midMatch.outcome = "blue";
    recorder.finish(midMatch);
    expect(recorder.record()).toBeNull();
  });

  test("drops a match that accepts more commands than it will hold", () => {
    const recorder = new MatchRecorder();
    const state = createGame();
    recorder.begin(state);
    for (let i = 0; i <= MAX_RECORDED_COMMANDS; i++) recorder.add(0, move(i));
    state.outcome = "blue";
    recorder.finish(state);
    expect(recorder.record()).toBeNull();
  });

  test("clearing forgets a finished record and a recording in progress", () => {
    const recorder = new MatchRecorder();
    const state = createGame();
    recorder.begin(state);
    state.outcome = "blue";
    recorder.finish(state);
    recorder.clear();
    expect(recorder.record()).toBeNull();
    const next = createGame();
    recorder.begin(next);
    recorder.clear();
    next.outcome = "red";
    recorder.finish(next);
    expect(recorder.record()).toBeNull();
  });

  test("a new match forgets the previous record", () => {
    const recorder = new MatchRecorder();
    const state = createGame();
    recorder.begin(state);
    state.outcome = "blue";
    recorder.finish(state);
    expect(recorder.record()).not.toBeNull();
    recorder.begin(createGame());
    expect(recorder.record()).toBeNull();
  });
});

describe("the replayer", () => {
  test.each([
    ["Copper Spring on hard", 7, "copper-spring", "skirmish", "hard"],
    ["Survival", 11, "verdant-divide", "survival", "normal"],
    ["Naval Warfare", 5, NAVAL_BATTLEFIELD, "naval", "normal"],
  ] as const)(
    "rebuilds %s from the record alone",
    (_name, seed, battlefield, mode, difficulty) => {
      const other = capture(seed, battlefield, mode, difficulty).record;
      expect(other.commands.length).toBeGreaterThan(5);
      const replayer = new Replayer(other);
      playToEnd(replayer);
      expect(replayer.verified).toBe(true);
      expect(hashState(replayer.state)).toBe(other.endHash);
    },
  );

  test("rebuilds the match from the record alone", () => {
    expect(record.commands.length).toBeGreaterThan(20);
    const replayer = new Replayer(record);
    playToEnd(replayer);
    expect(replayer.verified).toBe(true);
    expect(replayer.mismatch).toBeNull();
    expect(replayer.tick).toBe(record.endTick);
    expect(hashState(replayer.state)).toBe(record.endHash);
  });

  test("rewinding replays the same match again", () => {
    const replayer = new Replayer(record);
    playToEnd(replayer);
    replayer.rewind();
    expect(replayer.tick).toBe(0);
    playToEnd(replayer);
    expect(replayer.verified).toBe(true);
  });

  test("stops with a message when an order is missing from the record", () => {
    const edited = structuredClone(record);
    edited.commands.splice(Math.floor(edited.commands.length / 2), 1);
    const replayer = new Replayer(edited);
    playToEnd(replayer);
    expect(replayer.verified).toBe(false);
    expect(replayer.mismatch).toMatch(/record|differently|refused/);
  });

  test("stops with a message when the record is cut short", () => {
    const cut = structuredClone(record);
    cut.commands.length = Math.floor(cut.commands.length * 0.6);
    const replayer = new Replayer(cut);
    playToEnd(replayer);
    expect(replayer.verified).toBe(false);
    expect(replayer.mismatch).not.toBeNull();
  });

  test("stops when an order is refused by the engine", () => {
    const bad = structuredClone(record);
    bad.commands[0]!.command = {
      type: "produce",
      playerId: 0,
      tick: 0,
      headquartersId: 999_999,
      kind: "soldier",
    } as GameCommand;
    const replayer = new Replayer(bad);
    playToEnd(replayer);
    expect(replayer.mismatch).toMatch(/refused/);
    expect(replayer.tick).toBeLessThan(record.endTick);
  });

  test("rejects orders that are out of sequence", () => {
    const bad = structuredClone(record);
    const at = bad.commands.findIndex(
      (c, i) => i > 0 && c.tick > bad.commands[i - 1]!.tick,
    );
    const [earlier, later] = [bad.commands[at - 1]!, bad.commands[at]!];
    bad.commands[at - 1] = later;
    bad.commands[at] = earlier;
    const replayer = new Replayer(bad);
    playToEnd(replayer);
    expect(replayer.mismatch).toMatch(/out of sequence|refused|record/);
  });
});

describe("watching a replay through the match loop", () => {
  let loop: MatchLoop;
  let playback: ReplayPlayback;
  /** Whether a modal dialog such as the Field manual is open. */
  let dialogOpen = false;
  beforeEach(() => {
    dialogOpen = false;
    vi.stubGlobal("document", {
      hidden: false,
      querySelector: () => (dialogOpen ? {} : null),
    });
    view.state = createGame();
    view.started = true;
    loop = new MatchLoop();
    playback = new ReplayPlayback(record, view.state);
    view.replay = playback;
    view.state = playback.state;
    view.paused = true;
  });

  /** Frames of 250 ms until the condition holds or the budget runs out. */
  function run(until: () => boolean, frames = 5000): void {
    for (let i = 0; i < frames && !until(); i++) loop.advance(250);
  }

  test("plays to the end of the match and says it matches", () => {
    run(() => playback.ended);
    expect(playback.ended).toBe(true);
    expect(playback.problem).toBeNull();
    expect(playback.replayer.verified).toBe(true);
    expect(hashState(view.state)).toBe(record.endHash);
  });

  test("runs twice as fast at 2x and not at all while paused", () => {
    loop.advance(250);
    const normal = playback.tick;
    expect(normal).toBe(5);
    playback.speed = 2;
    loop.advance(250);
    expect(playback.tick - normal).toBe(10);
    playback.paused = true;
    loop.advance(250);
    expect(playback.tick).toBe(normal + 10);
  });

  test("seeking forward and back gives the state of the match at that tick", () => {
    playback.seek(700);
    expect(playback.seeking).toBe(true);
    run(() => !playback.seeking);
    expect(playback.tick).toBe(700);
    expect(hashState(view.state)).toBe(probes.get(700));
    playback.seek(300);
    run(() => !playback.seeking);
    expect(playback.tick).toBe(300);
    expect(hashState(view.state)).toBe(probes.get(300));
    expect(view.state).toBe(playback.state);
  });

  test("ten-second skips accumulate pending targets and clamp at both ends", () => {
    playback.paused = true;
    playback.speed = 4;
    playback.skip(10);
    playback.skip(10);
    playback.skip(10);
    expect(playback.seekTarget).toBe(600);
    run(() => !playback.seeking);
    expect(playback.tick).toBe(600);
    playback.skip(-10);
    run(() => !playback.seeking);
    expect(playback.tick).toBe(400);
    expect(playback.paused).toBe(true);
    expect(playback.speed).toBe(4);

    playback.seek(100);
    playback.skip(-10);
    expect(playback.seekTarget).toBe(0);
    run(() => !playback.seeking);
    expect(playback.tick).toBe(0);
    playback.seek(record.endTick - 100);
    playback.skip(10);
    expect(playback.seekTarget).toBe(record.endTick);
    run(() => !playback.seeking);
    expect(playback.replayer.verified).toBe(true);
    expect(hashState(view.state)).toBe(record.endHash);
    playback.skip(-10);
    run(() => !playback.seeking);
    expect(playback.tick).toBe(record.endTick - 200);
    expect(playback.ended).toBe(false);
  });

  test("boundary skips leave the replay view and verified end untouched", () => {
    playback.paused = true;
    const jumped = vi.fn();
    loop.onReplayJump = jumped;
    playback.skip(-10);
    loop.advance(250);
    expect(playback.tick).toBe(0);
    expect(jumped).not.toHaveBeenCalled();

    playback.seek(record.endTick);
    run(() => !playback.seeking);
    expect(playback.replayer.verified).toBe(true);
    jumped.mockClear();
    playback.skip(10);
    loop.advance(250);
    expect(playback.tick).toBe(record.endTick);
    expect(playback.replayer.verified).toBe(true);
    expect(jumped).not.toHaveBeenCalled();
  });

  test("opposite pending skips cancel without resetting the current view", () => {
    playback.paused = true;
    const jumped = vi.fn();
    loop.onReplayJump = jumped;
    playback.skip(10);
    playback.skip(-10);
    loop.advance(250);
    expect(playback.seekTarget).toBeNull();
    expect(playback.tick).toBe(0);
    expect(jumped).not.toHaveBeenCalled();
  });

  test("skipping a playing replay retains playback speed and resumes normally", () => {
    playback.speed = 2;
    playback.skip(10);
    run(() => !playback.seeking);
    expect(playback.tick).toBe(200);
    expect(playback.paused).toBe(false);
    expect(playback.speed).toBe(2);
    loop.advance(250);
    expect(playback.tick).toBe(210);
  });

  test("seeking to the end verifies the whole record", () => {
    playback.seek(record.endTick);
    run(() => !playback.seeking);
    expect(playback.ended).toBe(true);
    expect(playback.problem).toBeNull();
    expect(hashState(view.state)).toBe(probes.get(TICKS));
  });

  test("a record that does not reproduce stops instead of showing another match", () => {
    const edited = structuredClone(record);
    edited.commands.splice(Math.floor(edited.commands.length / 2), 1);
    playback = new ReplayPlayback(edited, createGame());
    view.replay = playback;
    view.state = playback.state;
    run(() => playback.ended);
    expect(playback.problem).not.toBeNull();
    const stoppedAt = playback.tick;
    loop.advance(250);
    expect(playback.tick).toBe(stoppedAt);
  });

  test("holds still while a pausing dialog is open and carries on when it closes", () => {
    loop.advance(250);
    const before = playback.tick;
    expect(before).toBe(5);
    dialogOpen = true;
    for (let i = 0; i < 4; i++) loop.advance(250);
    expect(playback.tick).toBe(before);
    // The player did not pause it; the dialog only held the clock.
    expect(playback.paused).toBe(false);
    dialogOpen = false;
    loop.advance(250);
    expect(playback.tick).toBe(before + 5);
  });

  test("a replay the player paused stays paused after a dialog closes", () => {
    playback.paused = true;
    dialogOpen = true;
    loop.advance(250);
    dialogOpen = false;
    loop.advance(250);
    expect(playback.tick).toBe(0);
    expect(playback.paused).toBe(true);
    playback.paused = false;
    loop.advance(250);
    expect(playback.tick).toBe(5);
  });

  test("a jump waits for an open dialog, then finishes", () => {
    playback.seek(300);
    dialogOpen = true;
    for (let i = 0; i < 3; i++) loop.advance(250);
    expect(playback.tick).toBe(0);
    expect(playback.seeking).toBe(true);
    dialogOpen = false;
    run(() => !playback.seeking);
    expect(playback.tick).toBe(300);
  });

  test("tells the view when it jumps to another state", () => {
    const jumped = vi.fn();
    loop.onReplayJump = jumped;
    playback.seek(200);
    run(() => !playback.seeking);
    expect(jumped).toHaveBeenCalled();
  });
});

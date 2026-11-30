import { beforeAll, describe, expect, test } from "vitest";
import {
  SkirmishOpponent,
  SurvivalOpponent,
} from "../../packages/computer-ai/src/index";
import type {
  BattlefieldId,
  GameCommand,
  GameMode,
} from "../../packages/shared/src/index";
import {
  createGame,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import {
  CHECKPOINT_TICKS,
  MAX_RECORDED_COMMANDS,
  MatchRecorder,
  type ReplayRecord,
} from "../../apps/web/src/replay/record";
import { Replayer } from "../../apps/web/src/replay/replayer";
import {
  MAX_REPLAY_FILE_SIZE,
  MAX_REPLAY_TICKS,
  REPLAY_FILE_EXTENSION,
  canExportReplay,
  parseReplayFile,
  replayFileName,
  serializeReplayFile,
} from "../../apps/web/src/replay/replay-file";
import { MAX_COMMAND_LEAD } from "../../apps/web/src/saved-game";

const BUILD = "0123456789abcdef0123456789abcdef01234567";

/**
 * Plays a whole match with the computer opponent on both sides and records
 * it the way `MatchLoop` does: accepted commands with the tick being
 * processed, a checkpoint before each step, and the finish once it ends.
 * Copper Spring with seed 2026 ends in about 4,200 ticks, and its Survival
 * run passes the 6,000-tick checkpoint, so both stay fast.
 */
function recordMatch(
  battlefield: BattlefieldId,
  mode: GameMode,
  seed = 2026,
): ReplayRecord {
  const state = createGame(seed, battlefield, mode);
  const recorder = new MatchRecorder();
  recorder.begin(state, true, BUILD);
  const blue = new SkirmishOpponent();
  const red = mode === "survival" ? new SurvivalOpponent() : blue;
  while (state.outcome === "playing" && state.tick < 20_000) {
    for (const command of [
      ...blue.commands(state, 0),
      ...red.commands(state, 1),
    ])
      if (submitCommand(state, command).ok) recorder.add(state.tick, command);
    recorder.checkpoint(state);
    step(state);
  }
  recorder.finish(state);
  const record = recorder.record();
  if (!record) throw new Error("The match did not finish.");
  return record;
}

/** Plays a record to its end without drawing, as a seek does. */
function play(record: ReplayRecord): Replayer {
  const replayer = new Replayer(record);
  while (!replayer.finished) replayer.stepSilently();
  return replayer;
}

let skirmish: ReplayRecord;
let survival: ReplayRecord;
beforeAll(() => {
  skirmish = recordMatch("copper-spring", "skirmish");
  survival = recordMatch("copper-spring", "survival");
});

/** A parsed recorded command, loose enough for a test to damage any field. */
type EditableCommand = Record<string, unknown> & { tick: number };
interface EditableEntry {
  [key: string]: unknown;
  tick: number;
  command: EditableCommand;
}
/** A parsed replay record, loose enough for a test to damage any field. */
interface EditableRecord {
  [key: string]: unknown;
  commands: EditableEntry[];
  endTick: number;
}
interface EditableFile {
  [key: string]: unknown;
  record: EditableRecord;
}

/** The file text after an edit to its parsed envelope. */
function edited(edit: (file: EditableFile) => void): string {
  const file = JSON.parse(serializeReplayFile(skirmish)) as EditableFile;
  edit(file);
  return JSON.stringify(file);
}

const refusal = (text: string, build = BUILD) => {
  const result = parseReplayFile(text, build);
  return result.ok ? null : result.reason;
};

describe("replay file round trip (#740)", () => {
  test.each([
    ["Skirmish", () => skirmish],
    ["Survival", () => survival],
  ])(
    "a %s file replays to the recorded end tick, outcome and hash",
    (_, get) => {
      const record = get();
      const result = parseReplayFile(serializeReplayFile(record), BUILD);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.record).toEqual(record);
      const replayer = play(result.record);
      expect(replayer.mismatch).toBeNull();
      expect(replayer.verified).toBe(true);
      expect(replayer.tick).toBe(record.endTick);
      expect(replayer.state.outcome).toBe(record.outcome);
    },
  );

  test("the Survival fixture is checked against a mid-match checkpoint", () => {
    expect(survival.endTick).toBeGreaterThan(CHECKPOINT_TICKS);
    expect(survival.checkpoints.map(([tick]) => tick)).toContain(
      CHECKPOINT_TICKS,
    );
  });

  test("commands recorded on the same tick keep their order", () => {
    const ticks = skirmish.commands.map((entry) => entry.tick);
    const shared = ticks.find((tick, i) => ticks.indexOf(tick) !== i);
    expect(shared).toBeDefined();
    const result = parseReplayFile(serializeReplayFile(skirmish), BUILD);
    if (!result.ok) throw new Error(result.reason);
    expect(
      result.record.commands.filter((entry) => entry.tick === shared),
    ).toEqual(skirmish.commands.filter((entry) => entry.tick === shared));
  });
});

describe("replay file refusals", () => {
  const DAMAGED = "This replay file is damaged or not a replay.";
  const VERSION = "This replay file was made by an unsupported version.";

  test("size, JSON and envelope", () => {
    expect(refusal(" ".repeat(MAX_REPLAY_FILE_SIZE + 1))).toBe(
      "This replay file is too large.",
    );
    expect(refusal("{not json")).toBe(DAMAGED);
    expect(refusal("null")).toBe(DAMAGED);
    expect(refusal("[]")).toBe(DAMAGED);
    expect(refusal(edited((f) => (f.kind = "something-else")))).toBe(DAMAGED);
    expect(refusal(edited((f) => (f.format = 2)))).toBe(VERSION);
    expect(refusal(edited((f) => (f.record.formatVersion = 2)))).toBe(VERSION);
  });

  test("a different, unknown or mismatched build and different rules", () => {
    const build =
      "This replay was recorded by a different version of the game and cannot be played here.";
    const text = serializeReplayFile(skirmish);
    expect(refusal(text, "another-build")).toBe(build);
    expect(
      refusal(
        edited((f) => (f.record.build = "local")),
        "local",
      ),
    ).toBe(build);
    expect(
      refusal(
        edited((f) => (f.record.build = "unknown")),
        "unknown",
      ),
    ).toBe(build);
    expect(refusal(edited((f) => (f.rules = "00000000")))).toBe(
      "This replay was recorded with different game rules and cannot be played here.",
    );
  });

  test("match settings and their combinations", () => {
    const bad: ((record: EditableRecord) => void)[] = [
      (r) => (r.seed = -1),
      (r) => (r.seed = 2 ** 32),
      (r) => (r.seed = 1.5),
      (r) => (r.battlefield = "atlantis"),
      (r) => (r.mode = "laboratory"),
      (r) => (r.difficulty = "impossible"),
      (r) => (r.opening = "rush"),
      // createGame refuses these pairs.
      (r) => (r.mode = "naval"),
      (r) => {
        r.opening = "economy";
        r.mode = "survival";
      },
    ];
    for (const edit of bad)
      expect(refusal(edited((f) => edit(f.record)))).toBe(DAMAGED);
  });

  test("end of the match", () => {
    const bad: ((record: EditableRecord) => void)[] = [
      (r) => (r.endTick = 0),
      (r) => (r.endTick = MAX_REPLAY_TICKS + 1),
      (r) => ((r as Record<string, unknown>).endTick = "4183"),
      (r) => (r.outcome = "playing"),
      (r) => (r.endHash = "XYZ"),
      (r) => (r.endHash = 1234),
    ];
    for (const edit of bad)
      expect(refusal(edited((f) => edit(f.record)))).toBe(DAMAGED);
  });

  test("checkpoints must be well formed, ordered and on checkpoint ticks", () => {
    const end = skirmish.endTick;
    const bad: [number, string][][] = [
      [[1, "00000000"]],
      [
        [0, "00000000"],
        [0, "00000000"],
      ],
      [[0, "not-a-hash"]],
      [[Math.ceil(end / CHECKPOINT_TICKS) * CHECKPOINT_TICKS, "00000000"]],
    ];
    for (const checkpoints of bad)
      expect(refusal(edited((f) => (f.record.checkpoints = checkpoints)))).toBe(
        DAMAGED,
      );
  });

  test("commands: shape, order, player and scheduling window", () => {
    const first = (r: EditableRecord) => r.commands[0]!;
    const bad: ((record: EditableRecord) => void)[] = [
      (r) => ((r as Record<string, unknown>).commands = {}),
      (r) => (first(r).tick = -1),
      (r) => (first(r).tick = r.endTick),
      (r) => r.commands.reverse(),
      (r) => (first(r).command.playerId = 2),
      (r) => (first(r).command.type = "teleport"),
      (r) =>
        (first(r).command = {
          type: "move",
          playerId: 0,
          tick: first(r).tick,
          entityIds: [1],
        }),
      (r) => (first(r).command.tick = first(r).tick - 1),
      (r) => (first(r).command.tick = first(r).tick + MAX_COMMAND_LEAD + 1),
    ];
    for (const edit of bad)
      expect(refusal(edited((f) => edit(f.record)))).toBe(DAMAGED);
  });

  test("the scheduling window's exact edges are accepted", () => {
    for (const lead of [0, MAX_COMMAND_LEAD])
      expect(
        refusal(
          edited((f) => {
            const entry = f.record.commands[0]!;
            entry.command.tick = entry.tick + lead;
          }),
        ),
      ).toBeNull();
  });

  test("more orders than a replay can hold", () => {
    expect(
      refusal(
        edited((f) => {
          const entry = f.record.commands[0]!;
          f.record.commands = Array.from(
            { length: MAX_RECORDED_COMMANDS + 1 },
            () => entry,
          );
        }),
      ),
    ).toBe("This replay holds more orders than a replay can.");
  });
});

describe("replays that pass the parser but not the engine", () => {
  test("an order the engine refuses stops the replay with an error", () => {
    const text = edited((f) => {
      const tick = f.record.commands[0]!.tick;
      const order: GameCommand = {
        type: "move",
        playerId: 0,
        tick,
        entityIds: [999_999],
        destination: { x: 5000, y: 5000 },
      };
      f.record.commands.splice(1, 0, {
        tick,
        command: order as unknown as EditableCommand,
      });
    });
    const result = parseReplayFile(text, BUILD);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const replayer = play(result.record);
    expect(replayer.mismatch).toMatch(/refused/);
    expect(replayer.verified).toBe(false);
  });

  test("an edited order makes the replay stop instead of showing another match", () => {
    // Every move order is shifted by one tile. A single one can be replaced
    // by the opponent's next order before it matters, and an edit that
    // changes nothing can't be detected, so the test must not depend on
    // which order happens to come first in the recorded match.
    const text = edited((f) => {
      const moves = f.record.commands.filter((e) => e.command.type === "move");
      if (!moves.length) throw new Error("The fixture has no move order.");
      for (const entry of moves) {
        const destination = entry.command.destination as { y: number };
        destination.y =
          destination.y >= 2000 ? destination.y - 1000 : destination.y + 1000;
      }
    });
    const result = parseReplayFile(text, BUILD);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const replayer = play(result.record);
    expect(replayer.mismatch).not.toBeNull();
    expect(replayer.verified).toBe(false);
  });
});

describe("exporting", () => {
  test("only a finished recording made by this known build is offered", () => {
    expect(canExportReplay(null, BUILD)).toBe(false);
    expect(canExportReplay(skirmish, BUILD)).toBe(true);
    expect(canExportReplay(skirmish, "another-build")).toBe(false);
    expect(canExportReplay({ ...skirmish, build: "local" }, "local")).toBe(
      false,
    );
    expect(
      canExportReplay({ ...skirmish, endTick: MAX_REPLAY_TICKS + 1 }, BUILD),
    ).toBe(false);
  });

  test("the file name names the mode and battlefield", () => {
    expect(replayFileName(skirmish, new Date(2026, 10, 29, 9, 5))).toBe(
      `branch-and-conquer-skirmish-copper-spring-2026-11-29-0905${REPLAY_FILE_EXTENSION}`,
    );
  });
});

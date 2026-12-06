import { describe, expect, test } from "vitest";
import { createGame } from "@bac/simulation";
import {
  RECORDS_KEY,
  RECORD_LIMIT,
  addRecord,
  bestsSetBy,
  clearRecords,
  loadRecords,
  parseRecords,
  personalBests,
  recordOf,
  rulesetId,
  saveRecords,
  seedBests,
  type MatchRecord,
  type RecordStore,
} from "../../../apps/web/src/records";

const side = (lost = 0) => ({ gathered: 500, produced: 3, lost });
const record = (
  tick: number,
  lost = 0,
  outcome: MatchRecord["outcome"] = "blue",
  ruleset = "rules-a",
): MatchRecord => ({ outcome, tick, ruleset, you: side(lost), red: side(1) });

function memoryStore(): RecordStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

const broken: RecordStore = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("quota");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

describe("stored records are untrusted", () => {
  test.each([null, undefined, "text", 3, {}, { length: 2 }])(
    "%j is not a record list",
    (raw) => expect(parseRecords(raw)).toEqual([]),
  );

  test("invalid entries are skipped and valid ones kept", () => {
    const valid = record(900, 2);
    const invalid = [
      null,
      "x",
      { ...valid, outcome: "playing" },
      { ...valid, tick: -1 },
      { ...valid, tick: 1.5 },
      { ...valid, tick: "900" },
      { ...valid, ruleset: 7 },
      { ...valid, you: { ...valid.you, lost: Number.NaN } },
      { ...valid, red: undefined },
    ];
    expect(parseRecords([...invalid, valid])).toEqual([valid]);
  });

  test("unknown extra fields are not kept", () => {
    expect(parseRecords([{ ...record(5), extra: "<b>" }])).toEqual([record(5)]);
  });
});

test(`only the newest ${RECORD_LIMIT} records are kept`, () => {
  let records: MatchRecord[] = [];
  for (let tick = 1; tick <= RECORD_LIMIT + 5; tick++)
    records = addRecord(records, record(tick));
  expect(records).toHaveLength(RECORD_LIMIT);
  expect(records[0]!.tick).toBe(6);
  expect(records.at(-1)!.tick).toBe(RECORD_LIMIT + 5);
  expect(parseRecords([...records, record(99), record(100)])[0]!.tick).toBe(8);
});

describe("personal bests", () => {
  test("count every match of the ruleset, but rank victories only", () => {
    const bests = personalBests(
      seedBests(
        [
          record(500, 0, "red"),
          record(900, 4),
          record(700, 6),
          record(100, 0, "draw"),
        ],
        false,
      ),
      "rules-a",
    );
    expect(bests.played).toBe(4);
    expect(bests.won).toBe(2);
    expect(bests.fastest!.tick).toBe(700);
    expect(bests.fewestLost!.you.lost).toBe(4);
  });

  test("are separate per ruleset", () => {
    const records = [record(900, 3), record(400, 1, "blue", "rules-b")];
    expect(personalBests(seedBests(records, false), "rules-a")).toMatchObject({
      played: 1,
      fastest: { tick: 900 },
    });
    expect(personalBests(seedBests(records, false), "rules-b")).toMatchObject({
      played: 1,
      fastest: { tick: 400 },
    });
    expect(personalBests(seedBests(records, false), "rules-c")).toEqual({
      played: 0,
      won: 0,
      partial: false,
    });
  });

  test("break ties by the other measure, then keep the earlier match", () => {
    const first = record(800, 5),
      fasterTie = record(800, 2),
      sameAgain = record(800, 2);
    const bests = personalBests(
      seedBests([first, fasterTie, sameAgain], false),
      "rules-a",
    );
    expect(bests.fastest).toBe(fasterTie);
    expect(bests.fewestLost).toBe(fasterTie);
  });

  test("have none without a victory", () => {
    expect(
      personalBests(seedBests([record(300, 0, "red")], false), "rules-a"),
    ).toEqual({
      played: 1,
      won: 0,
      partial: false,
    });
  });
});

describe("the bests a match sets", () => {
  const setBy = (earlier: MatchRecord[], match: MatchRecord) =>
    bestsSetBy(personalBests(seedBests(earlier, false), match.ruleset), match);

  test("a first victory sets both without beating any", () => {
    expect(setBy([], record(900, 3))).toEqual({
      first: ["fastest", "fewestLost"],
      beaten: [],
    });
    expect(
      setBy([record(1200, 5, "blue", "rules-b")], record(900, 3)).first,
    ).toEqual(["fastest", "fewestLost"]);
  });

  test("a defeat or draw sets none", () => {
    for (const outcome of ["red", "draw"] as const)
      expect(setBy([record(900, 3)], record(100, 0, outcome))).toEqual({
        first: [],
        beaten: [],
      });
  });

  test("only a strictly lower time or loss count beats a best", () => {
    const earlier = [record(900, 3)];
    expect(setBy(earlier, record(800, 4)).beaten).toEqual(["fastest"]);
    expect(setBy(earlier, record(1000, 1)).beaten).toEqual(["fewestLost"]);
    expect(setBy(earlier, record(800, 1)).beaten).toEqual([
      "fastest",
      "fewestLost",
    ]);
    // Equal losses but faster: the tie-break ranks it first, yet the loss
    // count did not improve, so only the time is a new best.
    expect(setBy(earlier, record(800, 3)).beaten).toEqual(["fastest"]);
    expect(setBy(earlier, record(900, 3))).toEqual({
      first: [],
      beaten: [],
    });
  });
});

describe("storage", () => {
  test("records survive saving and a fresh load", () => {
    const store = memoryStore();
    const records = [record(900, 2), record(400, 0, "red")];
    expect(saveRecords(records, store)).toBe(true);
    expect(loadRecords(store)).toEqual({ records, available: true });
    expect(clearRecords(store)).toBe(true);
    expect(store.values.has(RECORDS_KEY)).toBe(false);
    expect(loadRecords(store)).toEqual({ records: [], available: true });
  });

  test("corrupt stored text yields no records but storage stays usable", () => {
    const store = memoryStore();
    store.values.set(RECORDS_KEY, "{broken");
    expect(loadRecords(store)).toEqual({ records: [], available: true });
  });

  test("unavailable or refusing storage never throws", () => {
    expect(loadRecords(undefined)).toEqual({ records: [], available: false });
    expect(loadRecords(broken)).toEqual({ records: [], available: false });
    expect(saveRecords([record(1)], broken)).toBe(false);
    expect(saveRecords([record(1)], undefined)).toBe(false);
    expect(clearRecords(broken)).toBe(false);
  });
});

describe("a match's record", () => {
  test("is read from the final state, and none while playing", () => {
    const state = createGame();
    expect(recordOf(state)).toBeUndefined();
    state.outcome = "blue";
    state.tick = 1234;
    state.players[0].lost = 3;
    expect(recordOf(state)).toEqual({
      outcome: "blue",
      tick: 1234,
      ruleset: rulesetId(state.map),
      you: {
        gathered: state.players[0].gathered,
        produced: state.players[0].produced,
        lost: 3,
      },
      red: {
        gathered: state.players[1].gathered,
        produced: state.players[1].produced,
        lost: state.players[1].lost,
      },
    });
    expect(parseRecords([recordOf(state)])).toEqual([recordOf(state)]);
  });

  test("keeps separate bests by map identity, even for maps of the same size", () => {
    const verdant = createGame().map;
    const alpine = createGame(2026, "alpine-spring").map;
    const copper = createGame(2026, "copper-spring").map;
    expect(rulesetId(alpine)).not.toBe(rulesetId(copper));
    expect(rulesetId(alpine)).not.toBe(rulesetId(verdant));
    expect(rulesetId({ ...verdant, id: alpine.id })).not.toBe(
      rulesetId(verdant),
    );
    expect(rulesetId({ ...verdant, id: "verdant-divide" })).toBe(
      rulesetId(verdant),
    );
  });

  test("ruleset identity is stable and depends on the battlefield size", () => {
    const map = createGame().map;
    expect(rulesetId(map)).toBe(rulesetId(createGame().map));
    expect(rulesetId(map)).toMatch(/^[0-9a-f]{8}$/);
    expect(rulesetId({ width: map.width + 1, height: map.height })).not.toBe(
      rulesetId(map),
    );
  });
});

test("Naval Warfare results stay outside skirmish personal bests", () => {
  const state = createGame(1, undefined, "naval");
  state.outcome = "blue";
  expect(recordOf(state)).toBeUndefined();
});

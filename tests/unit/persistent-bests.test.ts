import { describe, expect, test } from "vitest";
import {
  BESTS_KEY,
  RECORDS_KEY,
  RECORD_LIMIT,
  RULESET_LIMIT,
  clearRecords,
  createMatchRecorder,
  loadBests,
  loadRecords,
  personalBests,
  recordMatch,
  type MatchRecord,
  type RecordStore,
} from "../../apps/web/src/records";

// #779: personal bests and "Matches played" outlive the bounded list of the
// newest 20 matches. Each ruleset keeps a small aggregate of its own.

const side = (lost = 0, gathered = 500) => ({ gathered, produced: 3, lost });
const record = (
  tick: number,
  lost = 0,
  outcome: MatchRecord["outcome"] = "blue",
  ruleset = "rules-a",
  gathered = 500,
): MatchRecord => ({
  outcome,
  tick,
  ruleset,
  you: side(lost, gathered),
  red: side(1),
});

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

const bestsIn = (store: RecordStore, ruleset: string) =>
  personalBests(loadBests(store, loadRecords(store).records).bests, ruleset);

describe("a best outlives the newest 20 matches", () => {
  test("after 30 newer mixed-ruleset wins and losses", () => {
    const store = memoryStore();
    const great = record(600, 1);
    recordMatch(store, great);
    for (let i = 0; i < 30; i++) {
      const ruleset = i % 3 === 0 ? "rules-b" : "rules-a";
      recordMatch(store, record(900 + i, 4, i % 2 ? "red" : "blue", ruleset));
    }
    expect(loadRecords(store).records).toHaveLength(RECORD_LIMIT);
    const a = bestsIn(store, "rules-a");
    expect(a.fastest).toEqual(great);
    expect(a.fewestLost).toEqual(great);
    // 1 + the 20 rules-a matches among the 30; every count is kept.
    expect(a).toMatchObject({ played: 21, won: 11, partial: false });
    expect(bestsIn(store, "rules-b")).toMatchObject({
      played: 10,
      won: 5,
      partial: false,
    });
  });

  test("a later match that only equals the best is not a new best", () => {
    const store = memoryStore();
    recordMatch(store, record(600, 1));
    for (let i = 0; i < 25; i++) recordMatch(store, record(700, 2));
    const result = recordMatch(store, record(600, 1));
    expect(result.set).toEqual({ first: [], beaten: [] });
    expect(recordMatch(store, record(599, 1)).set.beaten).toEqual(["fastest"]);
  });
});

describe("tie-breaks are kept", () => {
  test("equal time: fewer losses wins; a full tie keeps the earlier match", () => {
    const store = memoryStore();
    const first = record(800, 5, "blue", "rules-a", 100),
      fasterTie = record(800, 2, "blue", "rules-a", 200),
      sameAgain = record(800, 2, "blue", "rules-a", 300);
    for (const match of [first, fasterTie, sameAgain])
      recordMatch(store, match);
    const bests = bestsIn(store, "rules-a");
    expect(bests.fastest).toEqual(fasterTie);
    expect(bests.fewestLost).toEqual(fasterTie);
  });

  test("equal losses: the faster victory wins", () => {
    const store = memoryStore();
    recordMatch(store, record(900, 2));
    recordMatch(store, record(700, 2));
    expect(bestsIn(store, "rules-a").fewestLost!.tick).toBe(700);
  });
});

describe("rulesets are capped", () => {
  const ruleset = (n: number) => `rules-${n}`;

  test(`only the ${RULESET_LIMIT} most recently played rulesets are kept`, () => {
    const store = memoryStore();
    for (let n = 0; n <= RULESET_LIMIT; n++)
      recordMatch(store, record(500, 0, "blue", ruleset(n)));
    const { bests } = loadBests(store, loadRecords(store).records);
    expect(bests.rulesets).toHaveLength(RULESET_LIMIT);
    expect(bests.rulesets.map((entry) => entry.ruleset)).not.toContain(
      ruleset(0),
    );
    expect(personalBests(bests, ruleset(1))).toMatchObject({
      played: 1,
      partial: false,
    });
  });

  test("playing a ruleset keeps it among the newest", () => {
    const store = memoryStore();
    for (let n = 0; n < RULESET_LIMIT; n++)
      recordMatch(store, record(500, 0, "blue", ruleset(n)));
    recordMatch(store, record(400, 0, "blue", ruleset(0)));
    recordMatch(store, record(500, 0, "blue", ruleset(99)));
    const kept = loadBests(store, loadRecords(store).records).bests.rulesets;
    expect(kept.map((entry) => entry.ruleset)).toContain(ruleset(0));
    expect(kept.map((entry) => entry.ruleset)).not.toContain(ruleset(1));
  });

  test("an evicted ruleset played again is marked as not all-time", () => {
    const store = memoryStore();
    for (let n = 0; n <= RULESET_LIMIT; n++)
      recordMatch(store, record(500, 0, "blue", ruleset(n)));
    const again = recordMatch(store, record(900, 3, "blue", ruleset(0)));
    const bests = bestsIn(store, ruleset(0));
    // The evicted match is still in the recent list, so it is known again.
    expect(bests).toMatchObject({ played: 2, won: 2, partial: true });
    expect(bests.fastest!.tick).toBe(500);
    // Nothing is claimed as a first-ever best for a ruleset with lost history.
    expect(again.set.first).toEqual([]);
  });

  test("storage stays small after many rulesets", () => {
    const store = memoryStore();
    for (let n = 0; n < 200; n++)
      recordMatch(store, record(500 + n, n % 4, "blue", ruleset(n)));
    expect(store.values.get(BESTS_KEY)!.length).toBeLessThan(8000);
    // Long-gone rulesets still never claim all-time totals.
    recordMatch(store, record(500, 0, "blue", ruleset(3)));
    expect(bestsIn(store, ruleset(3)).partial).toBe(true);
  });
});

describe("old or corrupt storage", () => {
  test("old storage seeds exact totals while no match was dropped yet", () => {
    const store = memoryStore();
    const old = [record(900, 2), record(400, 0, "red"), record(700, 3)];
    store.values.set(RECORDS_KEY, JSON.stringify(old));
    expect(bestsIn(store, "rules-a")).toMatchObject({
      played: 3,
      won: 2,
      partial: false,
      fastest: { tick: 700 },
      fewestLost: { tick: 900 },
    });
  });

  test("a full old list may have dropped matches, so totals are partial", () => {
    const store = memoryStore();
    const old = Array.from({ length: RECORD_LIMIT }, (_, i) =>
      record(1000 + i, 2),
    );
    store.values.set(RECORDS_KEY, JSON.stringify(old));
    expect(bestsIn(store, "rules-a")).toMatchObject({
      played: RECORD_LIMIT,
      partial: true,
    });
    // Recording keeps seeded totals and adds to them, still partial.
    recordMatch(store, record(800, 1));
    expect(bestsIn(store, "rules-a")).toMatchObject({
      played: RECORD_LIMIT + 1,
      partial: true,
      fastest: { tick: 800 },
    });
  });

  test.each(["{broken", "null", "[]", '{"version":99,"rulesets":[]}'])(
    "unreadable aggregates %j are rebuilt from known records as partial",
    (text) => {
      const store = memoryStore();
      store.values.set(RECORDS_KEY, JSON.stringify([record(900, 2)]));
      store.values.set(BESTS_KEY, text);
      expect(bestsIn(store, "rules-a")).toMatchObject({
        played: 1,
        partial: true,
      });
    },
  );

  test("invalid aggregate entries are dropped, and their rulesets marked partial", () => {
    const store = memoryStore();
    recordMatch(store, record(900, 2));
    recordMatch(store, record(800, 1, "blue", "rules-b"));
    const stored = JSON.parse(store.values.get(BESTS_KEY)!);
    const valid = stored.rulesets[1];
    stored.rulesets = [
      { ...stored.rulesets[0], won: 5 }, // more wins than matches
      { ...valid, fastest: { ...valid.fastest, ruleset: "rules-c" } },
      { ...valid, played: -1 },
      { ...valid, extra: "<b>" },
    ];
    store.values.set(BESTS_KEY, JSON.stringify(stored));
    const { bests } = loadBests(store, []);
    expect(bests.rulesets).toHaveLength(1);
    expect(bests.rulesets[0]).not.toHaveProperty("extra");
    expect(personalBests(bests, "rules-b").played).toBe(1);
    expect(personalBests(bests, "rules-a").partial).toBe(true);
  });

  test("unavailable storage never throws", () => {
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
    expect(loadBests(broken, []).available).toBe(false);
    expect(loadBests(undefined, []).available).toBe(false);
    expect(recordMatch(broken, record(500)).saved).toBe(false);
  });

  test("a refused aggregate write leaves the recent list unchanged too", () => {
    const store = memoryStore();
    recordMatch(store, record(900, 2));
    const before = new Map(store.values);
    const full: RecordStore = {
      ...store,
      setItem: () => {
        throw new DOMException("quota", "QuotaExceededError");
      },
    };
    expect(recordMatch(full, record(500, 0)).saved).toBe(false);
    expect(store.values).toEqual(before);
  });
});

test("Clear records removes the recent list and the aggregates", () => {
  const store = memoryStore();
  recordMatch(store, record(900, 2));
  expect(store.values.has(BESTS_KEY)).toBe(true);
  expect(clearRecords(store)).toBe(true);
  expect(store.values.size).toBe(0);
  expect(bestsIn(store, "rules-a")).toEqual({
    played: 0,
    won: 0,
    partial: false,
  });
});

describe("each finished match is recorded exactly once", () => {
  test("the result card refreshing the same match records it once", () => {
    const store = memoryStore();
    const recordOnce = createMatchRecorder();
    const match = {};
    expect(recordOnce(match, record(900, 2), store)).toBeDefined();
    for (let frame = 0; frame < 5; frame++)
      expect(recordOnce(match, record(900, 2), store)).toBeUndefined();
    expect(bestsIn(store, "rules-a").played).toBe(1);
    expect(loadRecords(store).records).toHaveLength(1);
  });

  test("a restarted match or Play again is a new match", () => {
    const store = memoryStore();
    const recordOnce = createMatchRecorder();
    const first = {},
      restarted = {},
      playAgain = {};
    recordOnce(first, record(900, 2), store);
    recordOnce(restarted, record(800, 2, "red"), store);
    recordOnce(first, record(900, 2), store);
    recordOnce(playAgain, record(700, 1), store);
    expect(bestsIn(store, "rules-a")).toMatchObject({ played: 3, won: 2 });
  });
});

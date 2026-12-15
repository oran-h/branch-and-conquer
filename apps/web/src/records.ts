/**
 * Personal bests: finished matches remembered in this browser. Records are
 * read from a match's final state and never affect the simulation.
 */
import * as content from "@bac/content";
import type { Battlefield, GameState } from "@bac/shared";

export type Outcome = "blue" | "red" | "draw";

export interface SideRecord {
  gathered: number;
  produced: number;
  lost: number;
}

export interface MatchRecord {
  outcome: Outcome;
  /** Final tick of the match. */
  tick: number;
  /** The rules the match was played under; see `rulesetId`. */
  ruleset: string;
  /** Blue, the human player. */
  you: SideRecord;
  red: SideRecord;
}

export interface PersonalBests {
  played: number;
  won: number;
  /** Fastest victory; fewer losses breaks a tie. */
  fastest?: MatchRecord;
  /** Victory with the fewest units and buildings lost; time breaks a tie. */
  fewestLost?: MatchRecord;
  /**
   * True when earlier matches of this ruleset may have been dropped before
   * they were counted (#779), so these are not all-time totals and bests.
   */
  partial: boolean;
}

/** The kept totals and bests of one ruleset (#779). */
export interface RulesetBests extends PersonalBests {
  ruleset: string;
}

/**
 * Per-ruleset totals and bests, kept apart from the recent-match list so a
 * best outlives it (#779). Only the newest `RULESET_LIMIT` rulesets are kept.
 */
export interface StoredBests {
  /** Least recently played first. */
  rulesets: RulesetBests[];
  /** Rulesets whose entry was dropped by the cap, newest last. */
  evicted: string[];
  /**
   * Some entry was lost beyond what `evicted` remembers, or could not be
   * read, so any ruleset without an entry may have older matches.
   */
  lostHistory: boolean;
}

export const RECORDS_KEY = "bac-records";
/** The oldest records are dropped beyond this many. */
export const RECORD_LIMIT = 20;
/** The per-ruleset totals and bests (#779). */
export const BESTS_KEY = "bac-records-bests";
/** Totals and bests are kept for this many most recently played rulesets. */
export const RULESET_LIMIT = 10;
/** Dropped rulesets remembered so their totals are never shown as all-time. */
const EVICTED_LIMIT = 50;
const BESTS_VERSION = 1;
const MAX_RULESET_CHARS = 200;

const OUTCOMES: readonly Outcome[] = ["blue", "red", "draw"];

/** FNV-1a: a short, stable fingerprint of a string. */
function hashText(text: string, seed = 0x811c9dc5): number {
  let hash = seed;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function fingerprint(text: string, seed?: number): string {
  return hashText(text, seed).toString(16).padStart(8, "0");
}

let contentHash: number | undefined;

function recordContentHash(): number {
  if (contentHash !== undefined) return contentHash;

  // Map metadata is represented separately below. Keep existing records for
  // Verdant Divide when the catalog or art for another map changes.
  const contentText = JSON.stringify(content, (key, value: unknown) => {
    switch (key) {
      case "OPENINGS":
      case "OPENING_BUDGET":
      case "BATTLEFIELDS":
      case "DEFAULT_BATTLEFIELD":
      case "COPPER_MESA":
      case "TERRAIN_ROCK":
      case "TERRAIN_WATER":
      case "RANDOM_MAP_VERSION":
        return undefined;
      case "SUPPLY_SITES":
        return Object.fromEntries(
          Object.entries(content.SUPPLY_SITES).filter(
            ([id]) => id !== "alpine-spring",
          ),
        );
      default:
        return value;
    }
  });
  const hash = hashText(contentText);
  // Same gameplay values before/after the movement and weapon migration.
  // Continue hashing the map suffix from the old seed so existing records
  // stay comparable, including different random-map generator versions.
  contentHash = hash === 0xc8481063 ? 0xa5000172 : hash;
  return contentHash;
}

/**
 * Identifies the rules a match was played under: every unit, building and
 * rule value in the game content, plus the battlefield size and map identity. A balance change
 * or a new map gives a new identity, so its results are not ranked against
 * matches played under other rules.
 */
export function rulesetId(
  map: Pick<Battlefield, "width" | "height" | "id" | "generatorVersion">,
): string {
  const versionSuffix =
    map.id === "random" && map.generatorVersion
      ? `:v${map.generatorVersion}`
      : "";
  const mapKey =
    map.id && map.id !== content.DEFAULT_BATTLEFIELD
      ? `|${map.id}${versionSuffix}`
      : "";
  const alpineSupplySites =
    map.id === "alpine-spring"
      ? `|${JSON.stringify(content.SUPPLY_SITES[map.id])}`
      : "";
  return fingerprint(
    `|${map.width}x${map.height}${mapKey}${alpineSupplySites}`,
    recordContentHash(),
  );
}

const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function parseSide(raw: unknown): SideRecord | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { gathered, produced, lost } = raw as Record<string, unknown>;
  return count(gathered) && count(produced) && count(lost)
    ? { gathered, produced, lost }
    : undefined;
}

/** A valid record from untrusted stored data, or undefined. */
export function parseRecord(raw: unknown): MatchRecord | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Record<string, unknown>;
  const you = parseSide(value.you),
    red = parseSide(value.red);
  if (
    !OUTCOMES.includes(value.outcome as Outcome) ||
    !count(value.tick) ||
    typeof value.ruleset !== "string" ||
    !you ||
    !red
  )
    return undefined;
  return {
    outcome: value.outcome as Outcome,
    tick: value.tick,
    ruleset: value.ruleset,
    you,
    red,
  };
}

/** Valid records from untrusted stored data; invalid entries are skipped. */
export function parseRecords(raw: unknown): MatchRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(parseRecord)
    .filter((record): record is MatchRecord => !!record)
    .slice(-RECORD_LIMIT);
}

/** The record of a finished match, read from its final state. */
export function recordOf(state: GameState): MatchRecord | undefined {
  // Each mode has different victory pacing. Only ordinary skirmishes share records.
  if (
    state.outcome === "playing" ||
    state.mode === "survival" ||
    state.mode === "naval" ||
    state.mode === "laboratory" ||
    state.mode === "sandbox"
  )
    return undefined;
  const side = ({ gathered, produced, lost }: SideRecord) => ({
    gathered,
    produced,
    lost,
  });
  return {
    outcome: state.outcome,
    tick: state.tick,
    ruleset:
      rulesetId(state.map) +
      (state.opening && state.opening !== "standard"
        ? `:opening-${state.opening}-${fingerprint(JSON.stringify(content.OPENINGS[state.opening]))}`
        : ""),
    you: side(state.players[0]),
    red: side(state.players[1]),
  };
}

/** Appends a record, keeping only the newest `RECORD_LIMIT`. */
export function addRecord(
  records: readonly MatchRecord[],
  record: MatchRecord,
): MatchRecord[] {
  return [...records, record].slice(-RECORD_LIMIT);
}

export type BestKind = "fastest" | "fewestLost";

/**
 * Whether a victory ranks above the current best. On a full tie the earlier
 * match keeps the best, so only a strictly better match replaces it.
 */
const RANKS_ABOVE: Record<
  BestKind,
  (a: MatchRecord, b: MatchRecord) => boolean
> = {
  fastest: (a, b) =>
    a.tick < b.tick || (a.tick === b.tick && a.you.lost < b.you.lost),
  fewestLost: (a, b) =>
    a.you.lost < b.you.lost || (a.you.lost === b.you.lost && a.tick < b.tick),
};

/** Totals and bests with one more finished match of their ruleset. */
function withMatch<T extends PersonalBests>(bests: T, record: MatchRecord): T {
  const next = { ...bests, played: bests.played + 1 };
  if (record.outcome !== "blue") return next;
  next.won += 1;
  for (const kind of ["fastest", "fewestLost"] as const) {
    const current = next[kind];
    if (!current || RANKS_ABOVE[kind](record, current)) next[kind] = record;
  }
  return next;
}

/** Totals and bests of the given records of one ruleset, oldest first. */
function bestsOfRecords(
  records: readonly MatchRecord[],
  ruleset: string,
  partial: boolean,
): RulesetBests {
  return records
    .filter((record) => record.ruleset === ruleset)
    .reduce(withMatch, { ruleset, played: 0, won: 0, partial });
}

const noBests = (): StoredBests => ({
  rulesets: [],
  evicted: [],
  lostHistory: false,
});

/**
 * Totals and bests of one ruleset. A ruleset without an entry has none,
 * marked partial when an entry for it may have been dropped.
 */
export function personalBests(
  bests: StoredBests,
  ruleset: string,
): PersonalBests {
  const entry = bests.rulesets.find((kept) => kept.ruleset === ruleset);
  if (entry) {
    const { played, won, fastest, fewestLost, partial } = entry;
    return won > 0
      ? { played, won, fastest, fewestLost, partial }
      : { played, won, partial };
  }
  return {
    played: 0,
    won: 0,
    partial: bests.lostHistory || bests.evicted.includes(ruleset),
  };
}

/** Keeps the newest `RULESET_LIMIT` entries and remembers the dropped ones. */
function capped(bests: StoredBests): StoredBests {
  const dropped = bests.rulesets.slice(0, -RULESET_LIMIT).map((e) => e.ruleset);
  const evicted = [
    ...bests.evicted.filter((id) => !dropped.includes(id)),
    ...dropped,
  ];
  return {
    rulesets: bests.rulesets.slice(-RULESET_LIMIT),
    evicted: evicted.slice(-EVICTED_LIMIT),
    lostHistory: bests.lostHistory || evicted.length > EVICTED_LIMIT,
  };
}

/**
 * Seeds totals and bests from known records only (#779). Earlier matches
 * were never counted, so nothing is invented: with `partial` the totals are
 * marked as not all-time.
 */
export function seedBests(
  records: readonly MatchRecord[],
  partial: boolean,
): StoredBests {
  const order: string[] = [];
  for (const record of records) {
    const at = order.indexOf(record.ruleset);
    if (at >= 0) order.splice(at, 1);
    order.push(record.ruleset);
  }
  return capped({
    rulesets: order.map((ruleset) => bestsOfRecords(records, ruleset, partial)),
    evicted: [],
    lostHistory: partial,
  });
}

/**
 * Adds a finished match to its ruleset's totals and bests, making that ruleset
 * the most recently played. `recent` is the recent-match list before this
 * match: a ruleset without an entry starts from its matches still listed
 * there, and is partial when an entry for it may have been dropped.
 */
export function addToBests(
  bests: StoredBests,
  record: MatchRecord,
  recent: readonly MatchRecord[],
): StoredBests {
  const entry = bests.rulesets.find((kept) => kept.ruleset === record.ruleset);
  const start =
    entry ??
    bestsOfRecords(
      recent,
      record.ruleset,
      bests.lostHistory ||
        bests.evicted.includes(record.ruleset) ||
        recent.some((known) => known.ruleset === record.ruleset),
    );
  return capped({
    rulesets: [
      ...bests.rulesets.filter((kept) => kept !== entry),
      withMatch(start, record),
    ],
    evicted: bests.evicted.filter((id) => id !== record.ruleset),
    lostHistory: bests.lostHistory,
  });
}

/** The value each best is measured by; lower is better. */
const MEASURE: Record<BestKind, (record: MatchRecord) => number> = {
  fastest: (record) => record.tick,
  fewestLost: (record) => record.you.lost,
};

/**
 * The bests a new match sets. `first` lists those it sets with no earlier
 * victory to compare; `beaten` lists earlier bests it improves on. Only a
 * strictly lower time or loss count beats a best: equaling it, even when the
 * tie-break ranks the new match first, is not a new personal best.
 */
export function bestsSetBy(
  before: PersonalBests,
  record: MatchRecord,
): { first: BestKind[]; beaten: BestKind[] } {
  const kinds =
    record.outcome === "blue" ? (["fastest", "fewestLost"] as const) : [];
  return {
    // With partial totals an older victory may have been dropped, so a first
    // remembered victory is not claimed as a first best (#779).
    first: before.partial ? [] : kinds.filter((kind) => !before[kind]),
    beaten: kinds.filter(
      (kind) =>
        before[kind] && MEASURE[kind](record) < MEASURE[kind](before[kind]),
    ),
  };
}

export type RecordStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function browserRecordStore(): RecordStore | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export interface LoadedRecords {
  records: MatchRecord[];
  /** False when storage cannot be read. */
  available: boolean;
}

/** Reads stored records; corrupt data yields none. */
export function loadRecords(store: RecordStore | undefined): LoadedRecords {
  if (!store) return { records: [], available: false };
  let text: string | null;
  try {
    text = store.getItem(RECORDS_KEY);
  } catch {
    return { records: [], available: false };
  }
  try {
    return {
      records: parseRecords(text ? JSON.parse(text) : []),
      available: true,
    };
  } catch {
    return { records: [], available: true };
  }
}

/** Persists records; returns false when storage refuses them. */
export function saveRecords(
  records: readonly MatchRecord[],
  store: RecordStore | undefined,
): boolean {
  if (!store) return false;
  try {
    store.setItem(RECORDS_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

/** A stored best: a victory of the same ruleset. */
function parseBest(raw: unknown, ruleset: string): MatchRecord | undefined {
  const record = parseRecord(raw);
  return record?.outcome === "blue" && record.ruleset === ruleset
    ? record
    : undefined;
}

/** One ruleset's totals and bests from untrusted data, or undefined. */
function parseRulesetBests(raw: unknown): RulesetBests | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Record<string, unknown>;
  const { ruleset, played, won, partial } = value;
  if (
    typeof ruleset !== "string" ||
    !ruleset ||
    ruleset.length > MAX_RULESET_CHARS ||
    !count(played) ||
    !count(won) ||
    won > played ||
    typeof partial !== "boolean"
  )
    return undefined;
  const fastest = parseBest(value.fastest, ruleset),
    fewestLost = parseBest(value.fewestLost, ruleset);
  // A ruleset with a victory has both bests; one without has neither.
  if (won > 0 ? !fastest || !fewestLost : value.fastest || value.fewestLost)
    return undefined;
  return won > 0
    ? { ruleset, played, won, partial, fastest, fewestLost }
    : { ruleset, played, won, partial };
}

/**
 * Totals and bests from untrusted stored data, or undefined when it is not
 * a container this version wrote. Invalid entries are skipped, and then any
 * ruleset without an entry counts as having lost history.
 */
export function parseBests(raw: unknown): StoredBests | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Record<string, unknown>;
  if (
    value.version !== BESTS_VERSION ||
    !Array.isArray(value.rulesets) ||
    !Array.isArray(value.evicted) ||
    typeof value.lostHistory !== "boolean"
  )
    return undefined;
  let lostHistory = value.lostHistory;
  const rulesets: RulesetBests[] = [];
  for (const raw of value.rulesets) {
    const entry = parseRulesetBests(raw);
    if (!entry || rulesets.some((kept) => kept.ruleset === entry.ruleset))
      lostHistory = true;
    else rulesets.push(entry);
  }
  const evicted = value.evicted.filter(
    (id): id is string =>
      typeof id === "string" && !!id && id.length <= MAX_RULESET_CHARS,
  );
  if (evicted.length !== value.evicted.length) lostHistory = true;
  return capped({ rulesets, evicted, lostHistory });
}

export interface LoadedBests {
  bests: StoredBests;
  /** False when storage cannot be read. */
  available: boolean;
}

/**
 * Reads stored totals and bests. Storage from before #779 has none: they
 * are seeded from `records`, the matches still listed, and marked partial
 * when the full list may already have dropped older matches. Unreadable
 * data is seeded the same way, always partial.
 */
export function loadBests(
  store: RecordStore | undefined,
  records: readonly MatchRecord[],
): LoadedBests {
  if (!store) return { bests: noBests(), available: false };
  let text: string | null;
  try {
    text = store.getItem(BESTS_KEY);
  } catch {
    return { bests: noBests(), available: false };
  }
  if (text === null)
    return {
      bests: seedBests(records, records.length >= RECORD_LIMIT),
      available: true,
    };
  let parsed: StoredBests | undefined;
  try {
    parsed = parseBests(JSON.parse(text));
  } catch {
    parsed = undefined;
  }
  return { bests: parsed ?? seedBests(records, true), available: true };
}

/** Persists totals and bests; returns false when storage refuses them. */
export function saveBests(
  bests: StoredBests,
  store: RecordStore | undefined,
): boolean {
  if (!store) return false;
  try {
    store.setItem(
      BESTS_KEY,
      JSON.stringify({ version: BESTS_VERSION, ...bests }),
    );
    return true;
  } catch {
    return false;
  }
}

export interface RecordedMatch {
  records: MatchRecord[];
  bests: StoredBests;
  /** The ruleset's totals and bests before this match. */
  before: PersonalBests;
  /** The bests this match sets; see `bestsSetBy`. */
  set: { first: BestKind[]; beaten: BestKind[] };
  /** False when storage could not keep the match; nothing was changed. */
  saved: boolean;
}

/**
 * Adds a finished match to the recent list and to its ruleset's totals and
 * bests. Both are written or, when storage refuses, neither is.
 */
export function recordMatch(
  store: RecordStore | undefined,
  record: MatchRecord,
): RecordedMatch {
  const loaded = loadRecords(store),
    stored = loadBests(store, loaded.records),
    before = personalBests(stored.bests, record.ruleset),
    bests = addToBests(stored.bests, record, loaded.records),
    records = addRecord(loaded.records, record);
  let saved = false;
  if (store && loaded.available && stored.available) {
    let previous: string | null = null;
    try {
      previous = store.getItem(BESTS_KEY);
    } catch {
      // Unreadable just now: the write below is refused too.
    }
    saved = saveBests(bests, store) && saveRecords(records, store);
    if (!saved) restoreBests(store, previous);
  }
  return { records, bests, before, set: bestsSetBy(before, record), saved };
}

function restoreBests(store: RecordStore, previous: string | null): void {
  try {
    if (previous === null) store.removeItem(BESTS_KEY);
    else store.setItem(BESTS_KEY, previous);
  } catch {
    // Storage refuses: the aggregate may keep this match, which is harmless.
  }
}

/**
 * Records each finished match once. The result card is refreshed every
 * frame after a match ends and shown again after a replay or inspection, but
 * a match is one state object: a restart or Play again starts a new one.
 */
export function createMatchRecorder(): (
  match: object,
  record: MatchRecord,
  store: RecordStore | undefined,
) => RecordedMatch | undefined {
  const recorded = new WeakSet<object>();
  return (match, record, store) => {
    if (recorded.has(match)) return undefined;
    recorded.add(match);
    return recordMatch(store, record);
  };
}

/**
 * Removes every stored record and the totals and bests; returns false when
 * storage refuses either.
 */
export function clearRecords(store: RecordStore | undefined): boolean {
  if (!store) return false;
  let cleared = true;
  for (const key of [RECORDS_KEY, BESTS_KEY])
    try {
      store.removeItem(key);
    } catch {
      cleared = false;
    }
  return cleared;
}

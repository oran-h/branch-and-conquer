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
}

export const RECORDS_KEY = "bac-records";
/** The oldest records are dropped beyond this many. */
export const RECORD_LIMIT = 20;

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
    state.mode === "laboratory"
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

/**
 * Bests among the records of one ruleset. On a tie the earlier record keeps
 * the best, so only a strictly better match is a new best.
 */
export function personalBests(
  records: readonly MatchRecord[],
  ruleset: string,
): PersonalBests {
  const same = records.filter((record) => record.ruleset === ruleset),
    wins = same.filter((record) => record.outcome === "blue");
  const best = (better: (a: MatchRecord, b: MatchRecord) => boolean) =>
    wins.reduce<MatchRecord | undefined>(
      (current, record) =>
        !current || better(record, current) ? record : current,
      undefined,
    );
  return {
    played: same.length,
    won: wins.length,
    fastest: best(
      (a, b) =>
        a.tick < b.tick || (a.tick === b.tick && a.you.lost < b.you.lost),
    ),
    fewestLost: best(
      (a, b) =>
        a.you.lost < b.you.lost ||
        (a.you.lost === b.you.lost && a.tick < b.tick),
    ),
  };
}

export type BestKind = "fastest" | "fewestLost";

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
  earlier: readonly MatchRecord[],
  record: MatchRecord,
): { first: BestKind[]; beaten: BestKind[] } {
  const before = personalBests(earlier, record.ruleset),
    kinds =
      record.outcome === "blue" ? (["fastest", "fewestLost"] as const) : [];
  return {
    first: kinds.filter((kind) => !before[kind]),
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

/** Removes every stored record; returns false when storage refuses. */
export function clearRecords(store: RecordStore | undefined): boolean {
  if (!store) return false;
  try {
    store.removeItem(RECORDS_KEY);
    return true;
  } catch {
    return false;
  }
}

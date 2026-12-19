import { createGame, restore, serialize, step } from "@bac/simulation";
import {
  BASE_PRICE_HARVESTERS,
  BATTLEFIELDS,
  CAMOUFLAGE_GATHER_TICKS,
  CAMOUFLAGE_REVEAL_DISTANCE,
  CAMOUFLAGE_STOCK_LIMIT,
  CAMOUFLAGE_TICKS,
  CAMOUFLAGE_UNITS_PER_USE,
  DAMAGE_PERCENT,
  DEFINITIONS,
  DEPOSIT_YIELD_PERCENT,
  FOREST_SPEED_PERCENT,
  HARVESTER_PRICE_STEP,
  HARVEST_AMOUNT,
  HARVEST_CAPACITY,
  HARVEST_TICKS,
  MINE_COST,
  MINE_DAMAGE,
  MINE_LIMIT,
  MUD_SPEED_PERCENT,
  OBJECTIVE_RULES,
  OBSTACLE_CLEAR_TICKS,
  POPULATION_LIMIT,
  QUEUE_LIMIT,
  RETALIATION_TICKS,
  SELL_REFUND_RATIO,
  TERRITORY,
  TRENCH_COST,
  TRENCH_COVER_PERCENT,
  TRENCH_LIMIT,
  TRENCH_RANGE_TILES,
  crystalCreditValue,
  depositTierOf,
  isClearableTerrain,
} from "@bac/content";
import {
  DEFAULT_DIFFICULTY,
  TILE,
  isDifficulty,
  type BattlefieldId,
  type Difficulty,
  type GameMode,
  type GameState,
} from "@bac/shared";
import { commandShapeOk } from "./saved-command-shape";

/**
 * One local save slot (issue #147). The slot is an untrusted boundary: the
 * text can be edited, truncated, left over from another version of the game
 * or refused by the browser, so nothing replaces the live match until the
 * whole record has been checked (`parseSavedGame`).
 */
export const SAVE_KEY = "bac-saved-game";
/** Bumped when the envelope or the meaning of its fields changes. */
export const SAVE_FORMAT = 1;
/**
 * Deterministic simulation-behavior compatibility revision for saved matches
 * and recovery checkpoints (#850). Bump only when an intentional behavior change
 * makes continuing older saves diverge without changing `SAVE_FORMAT` or
 * `rulesFingerprint()` content data; keep UI fixes, compatible bug fixes, and
 * narrow explicit migrations (`savedRulesMatch`, `restore`) compatible.
 */
// #843 changes where idle combat units end a retaliation; #343 runs
// same-tick combat simultaneously across a deferred fire phase before moving;
// Strategic Objective Control replaces automatic tile-painting territory.
export const SAVE_BEHAVIOR_VERSION = 4;
/** Longest accepted slot text, in characters (browser quotas are about 5M). */
export const MAX_SAVE_CHARS = 3_000_000;
/**
 * The scheduling window of a pending command: the engine accepts a command
 * from the current tick through `state.tick + 1200` and keeps it in
 * `state.commands` until it runs (`validateCommand`, `step`), so a legal
 * saved queue holds ticks in that window. A test submits commands at both
 * edges through the engine so these two numbers cannot drift apart.
 */
export const MAX_COMMAND_LEAD = 1200;
/** The engine refuses a 513th pending command (`validateCommand`). */
export const MAX_PENDING_COMMANDS = 512;
/** Default upper bound on entries accepted per saved control group slot. */
export const MAX_CONTROL_GROUP_MEMBERS = 512;

export type ControlGroupSlot = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type SavedControlGroups = Partial<Record<ControlGroupSlot, number[]>>;

export type SaveStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SavedGame {
  format: typeof SAVE_FORMAT;
  /** Engine behavior revision the match was saved under; see `SAVE_BEHAVIOR_VERSION`. */
  behaviorVersion: number;
  /** Which rules the snapshot was made under; see `rulesFingerprint`. */
  rules: string;
  battlefield: BattlefieldId;
  mode: GameMode;
  tick: number;
  savedAt: number;
  snapshot: string;
  /** Browser-only unit organization metadata; omitted by older saves. */
  controlGroups?: SavedControlGroups;
}

export type LoadResult =
  | { ok: true; state: GameState; saved: SavedGame }
  | { ok: false; reason: string };

export function browserSaveStore(): SaveStore | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function fnv1a(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

let fingerprint: string | undefined;

/** Authoritative gameplay rule constants hashed into `rulesFingerprint()`. */
export function simulationRulesSnapshot(): Record<string, unknown> {
  return {
    harvestCapacity: HARVEST_CAPACITY,
    harvestAmount: HARVEST_AMOUNT,
    harvestTicks: HARVEST_TICKS,
    depositYieldPercent: DEPOSIT_YIELD_PERCENT,
    populationLimit: POPULATION_LIMIT,
    queueLimit: QUEUE_LIMIT,
    mineCost: MINE_COST,
    mineDamage: MINE_DAMAGE,
    mineLimit: MINE_LIMIT,
    trenchCost: TRENCH_COST,
    trenchLimit: TRENCH_LIMIT,
    trenchRangeTiles: TRENCH_RANGE_TILES,
    trenchCoverPercent: TRENCH_COVER_PERCENT,
    sellRefundRatio: SELL_REFUND_RATIO,
    retaliationTicks: RETALIATION_TICKS,
    basePriceHarvesters: BASE_PRICE_HARVESTERS,
    harvesterPriceStep: HARVESTER_PRICE_STEP,
    forestSpeedPercent: FOREST_SPEED_PERCENT,
    mudSpeedPercent: MUD_SPEED_PERCENT,
    camouflageGatherTicks: CAMOUFLAGE_GATHER_TICKS,
    camouflageStockLimit: CAMOUFLAGE_STOCK_LIMIT,
    camouflageTicks: CAMOUFLAGE_TICKS,
    camouflageUnitsPerUse: CAMOUFLAGE_UNITS_PER_USE,
    camouflageRevealDistance: CAMOUFLAGE_REVEAL_DISTANCE,
    obstacleClearTicks: OBSTACLE_CLEAR_TICKS,
    territory: TERRITORY,
    objectives: OBJECTIVE_RULES,
  };
}

/**
 * Computes the deterministic 8-hex rules fingerprint for a given rule snapshot.
 * Exposed for regression tests so changes to economy, territory, or combat
 * constants are proven to invalidate incompatible saves.
 */
export function computeRulesFingerprint(
  rules: Record<string, unknown> = simulationRulesSnapshot(),
): string {
  return fnv1a(
    JSON.stringify({
      format: SAVE_FORMAT,
      definitions: DEFINITIONS,
      damage: DAMAGE_PERCENT,
      rules,
      maps: Object.fromEntries(
        Object.entries(BATTLEFIELDS).map(([id, layout]) => [
          id,
          layout.create(),
        ]),
      ),
    }),
  );
}

/**
 * Identifies the game data a snapshot's outcome depends on: unit and
 * building definitions, the damage table, simulation rule constants, and every
 * battlefield layout, plus the save format. A save survives a release that
 * changes none of them when `behaviorVersion` also matches
 * `SAVE_BEHAVIOR_VERSION`, and is refused once balance, maps, or
 * behavior-incompatible engine rules change.
 */
export function rulesFingerprint(): string {
  fingerprint ??= computeRulesFingerprint();
  return fingerprint;
}

/**
 * Checks whether a saved envelope's simulation behavior revision matches `current`
 * (#850). Unversioned (pre-#850) or prior/future revisions are refused with a
 * version explanation instead of running under altered simulation rules.
 */
export function savedBehaviorMatches(
  saved: number | undefined,
  current: number = SAVE_BEHAVIOR_VERSION,
): boolean {
  return saved === current;
}

/**
 * The capability migration changed the JSON layout of the same 27 unit
 * definitions. Only this exact before/after rules pair can share old slots.
 * Changes to balance, maps or the roster still invalidate the slot.
 */
export function savedRulesMatch(saved: string, current: string): boolean {
  return saved === current || (saved === "0a9d0c0c" && current === "413a7097");
}

/** Whether a match in this state can be saved at all. */
export function canSave(state: GameState, practice: boolean): boolean {
  // A laboratory fight is rerun from its setup, not saved (#629), and a
  // Sandbox is practice only (#725).
  return (
    !practice &&
    state.outcome === "playing" &&
    state.mode !== "laboratory" &&
    state.mode !== "sandbox"
  );
}

/**
 * Writes the slot. The browser keeps the old value when `setItem` throws
 * (quota, private mode), and a match the loader would refuse is not written
 * at all, so a failed save leaves the previous slot intact. Returns whether
 * the new slot is stored.
 */
export function saveGame(
  state: GameState,
  store: SaveStore | undefined = browserSaveStore(),
  now: number = Date.now(),
  controlGroups?: SavedControlGroups,
): boolean {
  if (!store || state.outcome !== "playing") return false;
  const parsedGroups = parseSavedControlGroups(
    controlGroups,
    Math.max(MAX_CONTROL_GROUP_MEMBERS, state.entities.length),
  );
  if (!parsedGroups.ok) return false;
  const saved: SavedGame = {
    format: SAVE_FORMAT,
    behaviorVersion: SAVE_BEHAVIOR_VERSION,
    rules: rulesFingerprint(),
    battlefield: state.map.id ?? "verdant-divide",
    mode: state.mode ?? "skirmish",
    tick: state.tick,
    savedAt: now,
    snapshot: serialize(state),
    ...(parsedGroups.groups ? { controlGroups: parsedGroups.groups } : {}),
  };
  try {
    const text = JSON.stringify(saved);
    if (text.length > MAX_SAVE_CHARS) return false;
    // Never store what the loader would refuse: a slot that cannot be
    // continued must not replace one that can.
    if (!parseSavedGame(text).ok) return false;
    store.setItem(SAVE_KEY, text);
    return true;
  } catch {
    return false;
  }
}

/** The two save slots of the main menu (#712). */
export const SAVE_SLOTS = [1, 2] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];

export function saveSlotKey(slot: SaveSlot): string {
  return slot === 1 ? SAVE_KEY : `${SAVE_KEY}-${slot}`;
}

/**
 * The store of one slot. Slot 1 keeps the original key, so saves made before
 * there were two slots stay where they were; Slot 2 has its own key.
 */
export function saveSlotStore(
  slot: SaveSlot,
  store: SaveStore | undefined = browserSaveStore(),
): SaveStore | undefined {
  if (!store || slot === 1) return store;
  const key = saveSlotKey(slot);
  return {
    getItem: () => store.getItem(key),
    setItem: (_, value) => store.setItem(key, value),
    removeItem: () => store.removeItem(key),
  };
}

/**
 * Removes the slot. Returns false when storage is missing or refuses; a
 * stale slot left behind is rejected when it is loaded.
 */
export function clearSave(
  store: SaveStore | undefined = browserSaveStore(),
): boolean {
  if (!store) return false;
  try {
    store.removeItem(SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Deletes a slot the player confirmed (#721), only if it still holds exactly
 * the text they were shown: `changed` means it was replaced or emptied
 * meanwhile and nothing was removed, `unavailable` that storage refused.
 */
export function deleteSavedGame(
  expected: string,
  store: SaveStore | undefined = browserSaveStore(),
): "deleted" | "changed" | "unavailable" {
  let current: string | null;
  try {
    if (!store) return "unavailable";
    current = store.getItem(SAVE_KEY);
  } catch {
    return "unavailable";
  }
  if (current !== expected) return "changed";
  return clearSave(store) ? "deleted" : "unavailable";
}

const isInt = (value: unknown, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min;

const fail = (reason: string): LoadResult => ({ ok: false, reason });

/**
 * Checks optional saved control-group metadata: rejects non-object envelopes,
 * invalid slot keys outside 1–9, non-array slots, or oversized slot arrays,
 * while dropping non-positive-integer entries and within-slot duplicates.
 */
function parseSavedControlGroups(
  raw: unknown,
  maxMembers: number,
): { ok: true; groups?: SavedControlGroups } | { ok: false } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { ok: false };
  const groups: SavedControlGroups = {};
  let hasGroups = false;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[1-9]$/.test(key) || !Array.isArray(value)) return { ok: false };
    if (value.length > maxMembers) return { ok: false };
    const seen = new Set<number>();
    const ids: number[] = [];
    for (const id of value) {
      if (!isInt(id, 1) || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    if (ids.length > 0) {
      groups[Number(key) as ControlGroupSlot] = ids;
      hasGroups = true;
    }
  }
  return { ok: true, ...(hasGroups ? { groups } : {}) };
}

/**
 * The saved battlefield is the real one: same size, terrain, elevation,
 * vantage points, supply-site catalogue and deposit positions. Three things
 * legitimately change during play. What a deposit still holds is only
 * bounded by what it started with, a Bulldozer turns a clearable obstacle
 * tile into open ground (`systems/clearing.ts`), so a tile may differ from
 * the fresh map only in that one way, and a destroyed loaded Harvester adds a
 * salvage pile (`systems/outcome.ts`).
 */
function sameLayout(state: GameState, fresh: GameState): boolean {
  const a = state.map,
    b = fresh.map;
  const clearable = a.id !== "copper-spring";
  // Salvage piles (#136) are added during play where a loaded Harvester is
  // destroyed; restore has already checked each one (`restoreSalvagePiles`).
  // The map's own crystal fields keep their order and positions.
  const fields = a.deposits.filter((d) => !d.salvage);
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.terrain.length === b.terrain.length &&
    a.terrain.every(
      (tile, i) =>
        tile === b.terrain[i] ||
        (clearable && tile === 0 && isClearableTerrain(b.terrain[i] ?? 0)),
    ) &&
    JSON.stringify(a.elevation) === JSON.stringify(b.elevation) &&
    JSON.stringify(a.vantagePoints) === JSON.stringify(b.vantagePoints) &&
    JSON.stringify(a.supplySites) === JSON.stringify(b.supplySites) &&
    fields.length === b.deposits.length &&
    fields.every((deposit, i) => {
      const start = b.deposits[i]!;
      return (
        deposit.id === start.id &&
        deposit.x === start.x &&
        deposit.y === start.y &&
        depositTierOf(deposit) === depositTierOf(start) &&
        isInt(deposit.amount) &&
        deposit.amount <= start.amount &&
        (deposit.creditValue === undefined ||
          (isInt(deposit.creditValue) &&
            deposit.creditValue >= deposit.amount &&
            deposit.creditValue <= crystalCreditValue(deposit.amount, "rich")))
      );
    })
  );
}

function checkBounds(state: GameState): string | null {
  const width = state.map.width * TILE;
  const height = state.map.height * TILE;
  const inside = (p: unknown): boolean =>
    !!p &&
    typeof p === "object" &&
    isInt((p as { x: unknown }).x) &&
    (p as { x: number }).x <= width &&
    isInt((p as { y: unknown }).y) &&
    (p as { y: number }).y <= height;
  const isPoint = (p: unknown): boolean =>
    !!p &&
    typeof p === "object" &&
    isInt((p as { x: unknown }).x) &&
    isInt((p as { y: unknown }).y);
  if (!isInt(state.seed) || state.seed > 0xffffffff) return "seed";
  if (!isInt(state.randomState)) return "random state";
  if (!isInt(state.nextId, 1)) return "entity counter";
  if (state.players.length !== 2) return "players";
  for (const player of state.players)
    if (
      !isInt(player.credits) ||
      !isInt(player.gathered) ||
      !isInt(player.lost) ||
      !isInt(player.produced)
    )
      return "player totals";
  const ids = new Set<number>();
  for (const entity of state.entities) {
    if (!isInt(entity.id, 1) || entity.id >= state.nextId || ids.has(entity.id))
      return "entity ids";
    ids.add(entity.id);
    if (entity.owner !== 0 && entity.owner !== 1) return "entity owner";
    if (
      !isInt(entity.health) ||
      !isInt(entity.maxHealth, 1) ||
      entity.health > entity.maxHealth
    )
      return "entity health";
    // A rally point only has to be a point. A new entity gets a fixed default
    // (`createEntity`, built for the 72x48 map) that lies outside the smaller
    // battlefields, and the engine checks the ones a player sets.
    if (
      !inside(entity) ||
      !isPoint(entity.rally) ||
      (entity.guardPost !== undefined && !inside(entity.guardPost))
    )
      return "entity position";
    if (
      entity.movement &&
      (entity.movement.path.length > state.map.width * state.map.height ||
        !entity.movement.path.every(inside))
    )
      return "entity path";
    if (
      !isInt(entity.cargo) ||
      (entity.cargoValue !== undefined &&
        (!isInt(entity.cargoValue) ||
          entity.cargoValue < entity.cargo ||
          entity.cargoValue > crystalCreditValue(entity.cargo, "rich"))) ||
      !isInt(entity.harvestProgress) ||
      !isInt(entity.construction)
    )
      return "entity counters";
  }
  if (state.commands.length > MAX_PENDING_COMMANDS) return "pending commands";
  for (const command of state.commands)
    if (
      !commandShapeOk(state, command) ||
      (command.playerId !== 0 && command.playerId !== 1) ||
      !isInt(command.tick) ||
      command.tick < state.tick ||
      command.tick > state.tick + MAX_COMMAND_LEAD
    )
      return "pending commands";
  return null;
}

/**
 * Checks a slot's text and returns a game that is safe to play, or why not.
 * Never throws and never touches the live match. Checks, in order: size and
 * shape of the envelope, format and rules identity, the engine's own
 * `restore`, numeric bounds and ids, the battlefield against a freshly built
 * one (so edited terrain is refused), that the match is still running, and
 * one trial step on a copy.
 */
export function parseSavedGame(
  text: string | null,
  expectedBehaviorVersion: number = SAVE_BEHAVIOR_VERSION,
): LoadResult {
  if (text === null) return fail("There is no saved game.");
  if (text.length > MAX_SAVE_CHARS) return fail("The saved game is too large.");
  let value: Partial<SavedGame> | null;
  try {
    value = JSON.parse(text) as Partial<SavedGame> | null;
  } catch {
    return fail("The saved game is damaged.");
  }
  if (
    !value ||
    typeof value !== "object" ||
    value.format !== SAVE_FORMAT ||
    (value.behaviorVersion !== undefined && !isInt(value.behaviorVersion, 0)) ||
    typeof value.rules !== "string" ||
    typeof value.snapshot !== "string" ||
    !isInt(value.tick) ||
    !isInt(value.savedAt) ||
    !(
      typeof value.battlefield === "string" &&
      Object.hasOwn(BATTLEFIELDS, value.battlefield)
    ) ||
    (value.mode !== "skirmish" &&
      value.mode !== "survival" &&
      value.mode !== "naval")
  )
    return fail("The saved game is damaged.");
  if (!savedRulesMatch(value.rules, rulesFingerprint()))
    return fail("The saved game was made with different game rules.");
  if (!savedBehaviorMatches(value.behaviorVersion, expectedBehaviorVersion))
    return fail(
      "The saved game was made with a different version of the game engine.",
    );
  const envelope = value as SavedGame;
  let state: GameState;
  try {
    state = restore(envelope.snapshot);
  } catch (error) {
    // Keep rejected capability details available to diagnose a failed load.
    // JSON parse errors can contain excerpts of the slot; never log those.
    if (
      error instanceof Error &&
      /^Invalid (movement|weapon) state for entity [0-9]+ \([a-z-]+\)(: |$)/.test(
        error.message,
      )
    ) {
      console.warn("[saved-game] Restore rejected:", error.message);
    }
    return fail("The saved game is damaged.");
  }
  const parsedGroups = parseSavedControlGroups(
    value.controlGroups,
    Math.max(MAX_CONTROL_GROUP_MEMBERS, state.entities.length),
  );
  if (!parsedGroups.ok) return fail("The saved game is damaged.");
  try {
    if (
      state.tick !== envelope.tick ||
      (state.map.id ?? "verdant-divide") !== envelope.battlefield ||
      (state.mode ?? "skirmish") !== envelope.mode
    )
      return fail("The saved game is damaged.");
    if (state.outcome !== "playing")
      return fail("That match has already ended.");
    if (checkBounds(state) !== null) return fail("The saved game is damaged.");
    const fresh = createGame(state.seed, envelope.battlefield, envelope.mode);
    if (!sameLayout(state, fresh)) return fail("The saved game is damaged.");
    const trial = restore(serialize(state));
    step(trial);
    if (trial.tick !== state.tick + 1)
      return fail("The saved game is damaged.");
  } catch {
    return fail("The saved game is damaged.");
  }
  const saved: SavedGame = {
    format: envelope.format,
    behaviorVersion: envelope.behaviorVersion ?? expectedBehaviorVersion,
    rules: envelope.rules,
    battlefield: envelope.battlefield,
    mode: envelope.mode,
    tick: envelope.tick,
    savedAt: envelope.savedAt,
    snapshot: envelope.snapshot,
    ...(parsedGroups.groups ? { controlGroups: parsedGroups.groups } : {}),
  };
  return { ok: true, state, saved };
}

/** Reads and checks the slot; unavailable storage reads as an empty slot. */
export function loadSavedGame(
  store: SaveStore | undefined = browserSaveStore(),
): LoadResult {
  let text: string | null;
  try {
    text = store?.getItem(SAVE_KEY) ?? null;
  } catch {
    return fail("Saved games are not available in this browser.");
  }
  return parseSavedGame(text);
}

/**
 * The saved match's opponent difficulty, for the menu. It lives inside the
 * snapshot rather than on the slot (#572). A snapshot from before difficulty
 * existed means Normal, as `restore` reads it; anything unreadable is left
 * out rather than guessed.
 */
function snapshotDifficulty(snapshot: unknown): Difficulty | undefined {
  if (typeof snapshot !== "string") return undefined;
  try {
    const state = JSON.parse(snapshot) as Record<string, unknown> | null;
    if (!state || typeof state !== "object") return undefined;
    if (!Object.hasOwn(state, "difficulty")) return DEFAULT_DIFFICULTY;
    return isDifficulty(state.difficulty) ? state.difficulty : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What the main menu shows for the slot: the envelope and the snapshot's
 * difficulty, without restoring the snapshot. Null when the slot is empty,
 * unreadable or not a saved-game envelope; the full checks run when the
 * player continues.
 */
export function peekSavedGame(
  store: SaveStore | undefined = browserSaveStore(),
):
  | (Pick<SavedGame, "battlefield" | "mode" | "tick" | "savedAt"> & {
      difficulty?: Difficulty;
    })
  | null {
  try {
    const text = store?.getItem(SAVE_KEY) ?? null;
    if (text === null || text.length > MAX_SAVE_CHARS) return null;
    const value = JSON.parse(text) as Partial<SavedGame> | null;
    if (
      !value ||
      value.format !== SAVE_FORMAT ||
      !isInt(value.tick) ||
      !isInt(value.savedAt) ||
      !(
        typeof value.battlefield === "string" &&
        Object.hasOwn(BATTLEFIELDS, value.battlefield)
      ) ||
      (value.mode !== "skirmish" &&
        value.mode !== "survival" &&
        value.mode !== "naval")
    )
      return null;
    return {
      battlefield: value.battlefield,
      mode: value.mode,
      tick: value.tick,
      savedAt: value.savedAt,
      difficulty: snapshotDifficulty(value.snapshot),
    };
  } catch {
    return null;
  }
}

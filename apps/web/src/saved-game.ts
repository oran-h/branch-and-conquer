import { createGame, restore, serialize, step } from "@bac/simulation";
import {
  BATTLEFIELDS,
  BLOOM_AMOUNT,
  BLOOM_FIRST_TICK,
  BLOOM_MAX_PAIRS,
  DAMAGE_PERCENT,
  DEFINITIONS,
  TERRAIN_OPEN,
  bloomColumns,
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

export type SaveStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface SavedGame {
  format: typeof SAVE_FORMAT;
  /** Which rules the snapshot was made under; see `rulesFingerprint`. */
  rules: string;
  battlefield: BattlefieldId;
  mode: GameMode;
  tick: number;
  savedAt: number;
  snapshot: string;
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

/**
 * Identifies the game data a snapshot's outcome depends on: unit and
 * building definitions, the damage table and every battlefield layout, plus
 * the save format. A save survives a release that changes none of them and
 * is refused once balance or maps change. A code-only fix that changes
 * behaviour without touching this data does not invalidate old saves.
 */
export function rulesFingerprint(): string {
  fingerprint ??= fnv1a(
    JSON.stringify({
      format: SAVE_FORMAT,
      definitions: DEFINITIONS,
      damage: DAMAGE_PERCENT,
      maps: Object.fromEntries(
        Object.entries(BATTLEFIELDS).map(([id, layout]) => [
          id,
          layout.create(),
        ]),
      ),
    }),
  );
  return fingerprint;
}

/** Whether a match in this state can be saved at all. */
export function canSave(state: GameState, practice: boolean): boolean {
  return !practice && state.outcome === "playing";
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
): boolean {
  if (!store || state.outcome !== "playing") return false;
  const saved: SavedGame = {
    format: SAVE_FORMAT,
    rules: rulesFingerprint(),
    battlefield: state.map.id ?? "verdant-divide",
    mode: state.mode ?? "skirmish",
    tick: state.tick,
    savedAt: now,
    snapshot: serialize(state),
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

export function clearSave(
  store: SaveStore | undefined = browserSaveStore(),
): void {
  try {
    store?.removeItem(SAVE_KEY);
  } catch {
    // Nothing more to do: a stale slot is rejected when it is loaded.
  }
}

const isInt = (value: unknown, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min;

const fail = (reason: string): LoadResult => ({ ok: false, reason });

/**
 * The saved battlefield is the real one: same size, terrain, elevation,
 * vantage points, supply-site catalogue and deposit positions. Four things
 * legitimately change during play. What a deposit still holds is only
 * bounded by what it started with (its capacity stays the authored one, so a
 * native field never regrows past it), a Bulldozer turns a clearable obstacle
 * tile into open ground (`systems/clearing.ts`), so a tile may differ from
 * the fresh map only in that one way, a destroyed loaded Harvester adds a
 * salvage pile (`systems/outcome.ts`), and a crystal bloom adds a field
 * (`systems/crystals.ts`, checked by `legalBloom`).
 */
function sameLayout(state: GameState, fresh: GameState): boolean {
  const a = state.map,
    b = fresh.map;
  const clearable = a.id !== "copper-spring";
  // Salvage piles (#136) are added during play where a loaded Harvester is
  // destroyed; restore has already checked each one (`restoreSalvagePiles`).
  // The map's own crystal fields keep their order and positions.
  const fields = a.deposits.filter((d) => !d.salvage && !d.bloom);
  const blooms = a.deposits.filter((d) => d.bloom);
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
        deposit.capacity === start.capacity &&
        (deposit.creditValue === undefined ||
          (isInt(deposit.creditValue) &&
            deposit.creditValue >= deposit.amount &&
            deposit.creditValue <= crystalCreditValue(deposit.amount, "rich")))
      );
    }) &&
    blooms.length <= 2 * BLOOM_MAX_PAIRS &&
    blooms.every((deposit) => legalBloom(state, fresh, deposit))
  );
}

/**
 * A field a crystal bloom could have grown: only from the first bloom tick,
 * with exactly the bloom's capacity and no more crystals than that, standard
 * tier, centred on a tile that is open now (open on the fresh map, or a
 * legally cleared obstacle) inside the bloom band, and
 * with an id the match issued (restore has checked it is below `nextId` and
 * unique). Anything else that is neither a native field nor a salvage pile is
 * an extra deposit, which no legal match has.
 */
function legalBloom(
  state: GameState,
  fresh: GameState,
  deposit: GameState["map"]["deposits"][number],
): boolean {
  const { width, height } = fresh.map;
  // The saved terrain, not the fresh one: a bloom may grow where a Bulldozer
  // has cleared an obstacle. `sameLayout` has already checked every saved
  // tile against the fresh map (unchanged, or a clearable obstacle turned
  // into open ground), so any other terrain edit is refused before this.
  const terrain = state.map.terrain;
  const tileX = Math.floor(deposit.x / TILE),
    tileY = Math.floor(deposit.y / TILE);
  const band = bloomColumns(width);
  return (
    deposit.bloom === true &&
    !deposit.salvage &&
    state.tick >= BLOOM_FIRST_TICK &&
    deposit.capacity === BLOOM_AMOUNT &&
    isInt(deposit.amount) &&
    deposit.amount <= deposit.capacity &&
    depositTierOf(deposit) === "standard" &&
    deposit.creditValue === undefined &&
    isInt(deposit.id, 1) &&
    !fresh.map.deposits.some((d) => d.id === deposit.id) &&
    tileX >= band.min &&
    tileX <= band.max &&
    tileY >= 1 &&
    tileY < height - 1 &&
    deposit.x === (tileX + 0.5) * TILE &&
    deposit.y === (tileY + 0.5) * TILE &&
    terrain[tileY * width + tileX] === TERRAIN_OPEN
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
      !Array.isArray(entity.path) ||
      entity.path.length > state.map.width * state.map.height ||
      !entity.path.every(inside)
    )
      return "entity path";
    if (
      !isInt(entity.cargo) ||
      (entity.cargoValue !== undefined &&
        (!isInt(entity.cargoValue) ||
          entity.cargoValue < entity.cargo ||
          entity.cargoValue > crystalCreditValue(entity.cargo, "rich"))) ||
      !isInt(entity.harvestProgress) ||
      !isInt(entity.nextAttack) ||
      !isInt(entity.blockedTicks) ||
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
export function parseSavedGame(text: string | null): LoadResult {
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
  if (value.rules !== rulesFingerprint())
    return fail("The saved game was made with different game rules.");
  const saved = value as SavedGame;
  let state: GameState;
  try {
    state = restore(saved.snapshot);
  } catch {
    return fail("The saved game is damaged.");
  }
  try {
    if (
      state.tick !== saved.tick ||
      (state.map.id ?? "verdant-divide") !== saved.battlefield ||
      (state.mode ?? "skirmish") !== saved.mode
    )
      return fail("The saved game is damaged.");
    if (state.outcome !== "playing")
      return fail("That match has already ended.");
    if (checkBounds(state) !== null) return fail("The saved game is damaged.");
    const fresh = createGame(state.seed, saved.battlefield, saved.mode);
    if (!sameLayout(state, fresh)) return fail("The saved game is damaged.");
    const trial = restore(serialize(state));
    step(trial);
    if (trial.tick !== state.tick + 1)
      return fail("The saved game is damaged.");
  } catch {
    return fail("The saved game is damaged.");
  }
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

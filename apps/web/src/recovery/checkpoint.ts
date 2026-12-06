import { TICKS_PER_SECOND, type GameState } from "@bac/shared";
import {
  SAVE_KEY,
  MAX_SAVE_CHARS,
  canSave,
  parseSavedGame,
  saveGame,
  type LoadResult,
  type SaveStore,
  type SavedControlGroups,
} from "../saved-game";

export const RECOVERY_KEY = "bac-recovery";
export const RECOVERY_INTERVAL = 60 * TICKS_PER_SECOND;
export const RECOVERY_LOCK = "bac-recovery-owner";
type Release = () => void;
export type AcquireRecovery = () => Promise<Release | null>;

/** Held for the live session, not just the write. The browser releases it on
 * tab destruction/crash; no expiring localStorage lease or heartbeat race. */
export const acquireRecovery: AcquireRecovery = () =>
  new Promise((resolve, reject) => {
    if (!globalThis.navigator?.locks) {
      reject(new Error("Automatic recovery requires browser lock support."));
      return;
    }
    void navigator.locks
      .request(RECOVERY_LOCK, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        return new Promise<void>((release) => resolve(release));
      })
      .catch(reject);
  });

interface RecoveryEntry {
  match: string;
  save: string;
}

export function recoveryEntry(text: string | null): RecoveryEntry | null {
  if (!text || text.length > MAX_SAVE_CHARS * 2 + 1000) return null;
  try {
    const entry = JSON.parse(text) as Partial<RecoveryEntry> | null;
    return entry &&
      typeof entry.match === "string" &&
      typeof entry.save === "string"
      ? (entry as RecoveryEntry)
      : null;
  } catch {
    return null;
  }
}

interface Dependencies {
  store: SaveStore | undefined;
  acquire: AcquireRecovery;
  confirmReplacement: (previous: string) => Promise<boolean>;
  notify: (message: string) => void;
  id?: () => string;
  clock?: () => number;
  controlGroups?: () => SavedControlGroups | undefined;
}

/** Browser persistence only. Never adds fields to or mutates simulation state.
 * All slot mutation is protected by the same exclusive browser lock. */
export class RecoveryCheckpoint {
  private state: GameState | null = null;
  private match = "";
  private expected: string | null = null;
  private release: Release | null = null;
  private generation = 0;
  private nextTick = 0;
  private warned = false;
  lastWriteMs = 0;

  constructor(private readonly dependencies: Dependencies) {}

  get active(): boolean {
    return this.release !== null;
  }

  read(): string | null {
    return this.dependencies.store?.getItem(RECOVERY_KEY) ?? null;
  }

  private warn(message: string): void {
    if (this.warned) return;
    this.warned = true;
    this.dependencies.notify(message);
  }

  /** A busy owner is never stolen. Retry is an explicit player action. */
  private async lock(): Promise<Release | null> {
    try {
      if (!this.dependencies.store) throw new Error("Storage unavailable");
      const release = await this.dependencies.acquire();
      if (!release)
        this.warn(
          "Automatic recovery is in use in another tab. Close that match, then use Enable recovery to retry.",
        );
      return release;
    } catch {
      this.warn("Automatic recovery is unavailable in this browser.");
      return null;
    }
  }

  async begin(state: GameState, practice = false): Promise<void> {
    this.leave();
    this.warned = false;
    if (!canSave(state, practice)) return;
    this.state = state;
    const generation = this.generation;
    const release = await this.lock();
    if (!release) return;
    try {
      if (generation !== this.generation) return;
      const previous = this.read();
      if (previous && !(await this.dependencies.confirmReplacement(previous)))
        return;
      if (generation !== this.generation) return;
      this.expected = previous;
      this.match = (this.dependencies.id ?? (() => crypto.randomUUID()))();
      this.nextTick = state.tick + RECOVERY_INTERVAL;
      this.release = release;
    } catch {
      this.warn(
        "Could not access automatic recovery. Existing saves are kept.",
      );
    } finally {
      if (this.release !== release) release();
    }
  }

  /** Called once per presentation update, after simulation work. No snapshot
   * or storage access until due; skips catch-up writes after a large tick jump. */
  update(state: GameState, enabled: boolean): void {
    if (state !== this.state || !this.release) return;
    if (state.outcome !== "playing") {
      this.leave();
      return;
    }
    if (!enabled || state.tick < this.nextTick) return;
    this.write(state);
  }

  /**
   * Writes a checkpoint of `state` now, ahead of the one-minute cadence (#799).
   * Used before a reload the player chose while the live state is still sound,
   * so the reload resumes where they were. Returns whether the write succeeded.
   */
  saveNow(state: GameState): boolean {
    if (state !== this.state || !this.release || state.outcome !== "playing")
      return false;
    return this.write(state);
  }

  /** Serializes, validates and stores `state`; returns whether it was saved. */
  private write(state: GameState): boolean {
    this.nextTick = state.tick + RECOVERY_INTERVAL;
    const clock = this.dependencies.clock ?? (() => performance.now());
    const started = clock();
    try {
      if (this.read() !== this.expected) {
        this.warn(
          "Recovery changed elsewhere. Automatic saving stopped; existing saves are kept.",
        );
        this.leave();
        return false;
      }
      // saveGame serializes, validates (including trial restore/step), then
      // writes. The adapter wraps everything in one atomic setItem: a failed
      // quota write cannot replace the previous entry or touch manual slots.
      let failure: unknown;
      const store: SaveStore = {
        getItem: () => recoveryEntry(this.expected)?.save ?? null,
        removeItem: () => {},
        setItem: (_key, save) => {
          const text = JSON.stringify({ match: this.match, save });
          try {
            this.dependencies.store!.setItem(RECOVERY_KEY, text);
            this.expected = text;
          } catch (error) {
            failure = error;
            throw error;
          }
        },
      };
      if (
        saveGame(state, store, Date.now(), this.dependencies.controlGroups?.())
      )
        return true;
      this.warn(
        failure instanceof Error && failure.name === "QuotaExceededError"
          ? "Automatic recovery could not save: browser storage is full. The last successful checkpoint and manual saves are kept."
          : "Automatic recovery could not save. The last successful checkpoint and manual saves are kept.",
      );
      return false;
    } catch {
      this.warn("Automatic recovery could not save. Existing saves are kept.");
      return false;
    } finally {
      this.lastWriteMs = clock() - started;
    }
  }

  /** Keep on menu exit. On completion, compare bytes AND match identity so
   * a delayed terminal UI update cannot remove another session's checkpoint. */
  leave(): void {
    this.generation++;
    try {
      if (
        this.release &&
        this.state?.outcome !== "playing" &&
        this.expected !== null &&
        this.read() === this.expected &&
        recoveryEntry(this.expected)?.match === this.match
      )
        this.dependencies.store!.removeItem(RECOVERY_KEY);
    } catch {
      this.warn("Could not clear the finished recovery checkpoint.");
    } finally {
      this.release?.();
      this.release = null;
      this.state = null;
    }
  }

  /**
   * Stops automatic saving after a crash (#793). The live state may have been
   * left half-updated by the failed tick, so it is never written; and unlike
   * `leave`, the stored checkpoint is never removed, even if that state no
   * longer says "playing". The last good checkpoint stays for recovery.
   */
  halt(): void {
    this.generation++;
    try {
      this.release?.();
    } finally {
      this.release = null;
      this.state = null;
    }
  }

  /** Import under ownership, validate before changing any live session. */
  async recover(): Promise<LoadResult> {
    this.leave();
    this.warned = false;
    const generation = this.generation;
    const release = await this.lock();
    if (!release)
      return {
        ok: false,
        reason: "Recovery is unavailable or in use in another tab.",
      };
    try {
      if (generation !== this.generation)
        return { ok: false, reason: "Recovery cancelled." };
      const text = this.read();
      const entry = recoveryEntry(text);
      if (text && !entry)
        return { ok: false, reason: "The recovery checkpoint is damaged." };
      const result = parseSavedGame(entry?.save ?? null);
      if (!result.ok) return result;
      this.state = result.state;
      this.expected = text;
      this.match = entry!.match;
      this.nextTick = result.state.tick + RECOVERY_INTERVAL;
      this.release = release;
      return result;
    } catch {
      return {
        ok: false,
        reason: "Automatic recovery is unavailable in this browser.",
      };
    } finally {
      if (this.release !== release) release();
    }
  }

  async dismiss(expected: string): Promise<boolean> {
    const release = await this.lock();
    if (!release) return false;
    try {
      if (this.read() !== expected) return false;
      this.dependencies.store!.removeItem(RECOVERY_KEY);
      return true;
    } catch {
      this.warn("Could not dismiss the recovery checkpoint.");
      return false;
    } finally {
      release();
    }
  }
}

/**
 * The match a stored checkpoint would restore, or null when it would not
 * load: missing, damaged, truncated or from another save format. Runs the
 * same checks as `recover`, read-only: nothing is written or removed (#798
 * review), so a damaged entry is never offered as a way back.
 */
export function recoverableCheckpoint(text: string | null): GameState | null {
  const entry = recoveryEntry(text);
  if (!entry) return null;
  const result = parseSavedGame(entry.save);
  return result.ok ? result.state : null;
}

/** Read-only adapter for existing summary/validation helpers. */
export function recoverySaveStore(text: string | null): SaveStore {
  return {
    getItem: (key) =>
      key === SAVE_KEY ? (recoveryEntry(text)?.save ?? null) : null,
    setItem: () => {},
    removeItem: () => {},
  };
}

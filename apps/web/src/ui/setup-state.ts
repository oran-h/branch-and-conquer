import { DEFAULT_BATTLEFIELD, NAVAL_BATTLEFIELD } from "@bac/content";
import type { BattlefieldId, Difficulty, GameMode } from "@bac/shared";
import {
  compatibleBattlefields,
  getBattlefieldMeta,
  isFixedBattlefieldMode,
} from "./map-catalog";

export interface ModeMeta {
  readonly id: GameMode;
  readonly name: string;
  readonly shortName: string;
  readonly icon: string;
  readonly summary: string;
  readonly ctaLabel: string;
}

export const GAME_MODES: readonly ModeMeta[] = [
  {
    id: "skirmish",
    name: "Skirmish",
    shortName: "Skirmish",
    icon: "⚔",
    summary: "Classic base vs. base battle. Destroy red headquarters.",
    ctaLabel: "Start skirmish",
  },
  {
    id: "survival",
    name: "Survival",
    shortName: "Survival",
    icon: "🛡",
    summary: "Hold your base against three scheduled enemy waves.",
    ctaLabel: "Start survival",
  },
  {
    id: "naval",
    name: "Naval Warfare",
    shortName: "Naval",
    icon: "⚓",
    summary: "Island channels · Build coastal Ports and Gunboat fleets.",
    ctaLabel: "Start naval warfare",
  },
];

export function getModeMeta(mode: GameMode): ModeMeta {
  return GAME_MODES.find((m) => m.id === mode) ?? GAME_MODES[0]!;
}

/**
 * Pure state model for the unified Start Screen setup flow.
 * Keeps Mode, Battlefield, last-used land battlefield memory, Difficulty,
 * and Random Map seed cleanly synchronized and testable outside the DOM.
 */
export class GameSetupState {
  mode: GameMode = "skirmish";
  battlefield: BattlefieldId = DEFAULT_BATTLEFIELD;
  lastLandBattlefield: BattlefieldId = DEFAULT_BATTLEFIELD;
  difficulty: Difficulty;
  seed: number;

  constructor(initialDifficulty: Difficulty, initialSeed: number) {
    this.difficulty = initialDifficulty;
    this.seed = initialSeed >>> 0;
  }

  selectMode(next: GameMode): void {
    if (next === this.mode) return;
    this.mode = next;
    if (next === "naval") {
      if (this.battlefield !== NAVAL_BATTLEFIELD) {
        this.lastLandBattlefield = this.battlefield;
      }
      this.battlefield = NAVAL_BATTLEFIELD;
      return;
    }
    const allowed = compatibleBattlefields(next);
    if (!allowed.some((entry) => entry.id === this.battlefield)) {
      this.battlefield = allowed.some(
        (entry) => entry.id === this.lastLandBattlefield,
      )
        ? this.lastLandBattlefield
        : (allowed[0]?.id ?? DEFAULT_BATTLEFIELD);
    }
  }

  selectBattlefield(next: BattlefieldId): boolean {
    const allowed = compatibleBattlefields(this.mode);
    if (!allowed.some((entry) => entry.id === next)) return false;
    this.battlefield = next;
    if (next !== NAVAL_BATTLEFIELD) {
      this.lastLandBattlefield = next;
    }
    return true;
  }

  setDifficulty(next: Difficulty): void {
    this.difficulty = next;
  }

  setSeed(next: number): void {
    this.seed = next >>> 0;
  }

  isFixedMap(): boolean {
    return isFixedBattlefieldMode(this.mode);
  }

  difficultyApplies(): boolean {
    return this.mode !== "survival";
  }

  difficultyDescription(): string {
    if (this.mode === "survival") {
      return "Fixed 3-wave schedule — difficulty applies to Skirmish and Naval Warfare.";
    }
    if (this.mode === "naval") {
      return this.difficulty === "hard"
        ? "2× faster AI · 3 Harvesters and larger 8-ship Gunboat fleets."
        : "Balanced naval pace · 2 Harvesters and 6-ship Gunboat fleets.";
    }
    return this.difficulty === "hard"
      ? "2× faster AI · Medics, Artillery, towers, mines, and economy raids."
      : "Balanced pace · standard economy and periodic ground assaults.";
  }

  startButtonLabel(): string {
    return getModeMeta(this.mode).ctaLabel;
  }

  summaryText(): string {
    const modeLabel = getModeMeta(this.mode).name;
    const mapLabel =
      this.battlefield === "random"
        ? `Random #${this.seed}`
        : getBattlefieldMeta(this.battlefield).name;
    const diffLabel =
      this.mode === "survival"
        ? "3 Waves"
        : this.difficulty === "hard"
          ? "Hard"
          : "Normal";
    return `${modeLabel} · ${mapLabel} · ${diffLabel}`;
  }
}

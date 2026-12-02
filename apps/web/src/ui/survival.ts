import { TICKS_PER_SECOND, type GameState } from "@bac/shared";
import { SURVIVAL_WAVES, survivalUnitsThrough } from "@bac/content";
import { $ } from "./dom";

/** Survival progress for the interface (issue #230), derived from the match. */
export interface SurvivalProgress {
  /** The wave announced next (1-based), or the last wave once all arrived. */
  wave: number;
  total: number;
  /** Ticks until the next wave's budget arrives; null after the last one. */
  nextIn: number | null;
  /** Waves whose every unit has been destroyed. */
  cleared: number;
}

export function survivalProgress(
  state: Readonly<GameState>,
): SurvivalProgress | null {
  if (state.mode !== "survival" || !state.survival) return null;
  const total = SURVIVAL_WAVES.length;
  const credited = state.survival.credited.length;
  const next = SURVIVAL_WAVES[credited];
  // A wave is cleared once all its units have been produced and none of
  // them is alive, judged by which wave each unit belongs to.
  const alive = new Set(
    state.entities.filter((e) => e.owner === 1).map((e) => e.id),
  );
  const units = state.survival.units;
  let cleared = 0;
  while (cleared < credited) {
    const through = survivalUnitsThrough(cleared + 1);
    if (units.length < through) break;
    if (units.slice(0, through).some((id) => alive.has(id))) break;
    cleared++;
  }
  return {
    wave: next ? credited + 1 : total,
    total,
    nextIn: next ? Math.max(0, next.tick - state.tick) : null,
    cleared,
  };
}

const clock = (ticks: number) => {
  const seconds = Math.ceil(ticks / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** The top bar label, e.g. "Wave 2/3 in 0:42" or "Wave 3/3 · final". */
export function survivalLabel(progress: SurvivalProgress): string {
  return progress.nextIn === null
    ? `Wave ${progress.wave}/${progress.total} · final`
    : `Wave ${progress.wave}/${progress.total} in ${clock(progress.nextIn)}`;
}

/** Result screen line for a finished survival match. */
export function survivalResult(state: Readonly<GameState>): string | null {
  const progress = survivalProgress(state);
  if (!progress) return null;
  if (state.outcome === "blue")
    return `You survived all ${progress.total} waves. The field is yours.`;
  return `Waves survived: ${progress.cleared}/${progress.total}. Your headquarters was destroyed.`;
}

/** Top bar slot for the wave counter; hidden outside Survival. */
export function survivalHud(): string {
  return `<div id="survival-hud" class="survival-hud" hidden><strong id="survival-wave"></strong></div>`;
}

export function updateSurvivalHud(state: Readonly<GameState>): void {
  const progress = survivalProgress(state);
  const hud = $("survival-hud");
  hud.hidden = !progress;
  const mode = progress
    ? "SURVIVAL"
    : state.mode === "naval"
      ? "NAVAL WARFARE"
      : state.mode === "laboratory"
        ? "COMBAT LABORATORY"
        : state.mode === "sandbox"
          ? "SANDBOX"
          : "SKIRMISH";
  if ($("operation-mode").textContent !== mode)
    $("operation-mode").textContent = mode;
  if (!progress) return;
  const text = survivalLabel(progress);
  const wave = $("survival-wave");
  if (wave.textContent !== text) wave.textContent = text;
}

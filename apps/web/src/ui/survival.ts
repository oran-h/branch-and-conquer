import { TICKS_PER_SECOND, type GameState } from "@bac/shared";
import {
  SURVIVAL_APPROACH_TICKS,
  SURVIVAL_WAVES,
  survivalApproach,
  survivalOriginTile,
  survivalTargetTile,
  survivalUnitsThrough,
} from "@bac/content";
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
  /**
   * Broad compass approach of the next wave, shown during the last
   * SURVIVAL_APPROACH_TICKS of its countdown; null outside that window
   * (#811). It clears on the wave's tick, when the next countdown starts.
   */
  approach: string | null;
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
  const nextIn = next ? Math.max(0, next.tick - state.tick) : null;
  return {
    wave: next ? credited + 1 : total,
    total,
    nextIn,
    cleared,
    approach:
      nextIn !== null && nextIn <= SURVIVAL_APPROACH_TICKS
        ? survivalApproach(state.map.id)
        : null,
  };
}

const clock = (ticks: number) => {
  const seconds = Math.ceil(ticks / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/**
 * The top bar label, e.g. "Wave 2/3 in 0:42" or "Wave 3/3 · final". Close
 * to the wave it also names the approach: "Wave 2/3 in 0:25 · East
 * approach" (#811).
 */
export function survivalLabel(progress: SurvivalProgress): string {
  if (progress.nextIn === null)
    return `Wave ${progress.wave}/${progress.total} · final`;
  const base = `Wave ${progress.wave}/${progress.total} in ${clock(progress.nextIn)}`;
  if (!progress.approach) return base;
  const name = progress.approach[0]!.toUpperCase() + progress.approach.slice(1);
  return `${base} · ${name} approach`;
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

/**
 * Minimap arrow for the coming wave (#811): sits where the waves set out
 * and points along their direction of travel. The label in the top bar
 * carries the same information as text, so the arrow is decorative.
 */
export function survivalApproachArrow(): string {
  return `<div id="survival-approach" class="survival-approach" hidden aria-hidden="true">➤</div>`;
}

function updateApproachArrow(state: Readonly<GameState>, cue: boolean): void {
  const arrow = $("survival-approach");
  if (arrow.hidden !== !cue) arrow.hidden = !cue;
  if (!cue) return;
  const canvas = $("minimap");
  const { width, height } = state.map;
  const origin = survivalOriginTile(state.map.id);
  const target = survivalTargetTile(state.map.id);
  // The origin's share of the minimap, kept just inside the frame.
  const fx = Math.min(0.92, Math.max(0.08, (origin.tileX + 0.5) / width));
  const fy = Math.min(0.92, Math.max(0.08, (origin.tileY + 0.5) / height));
  const left = `${Math.round(canvas.offsetLeft + fx * canvas.offsetWidth)}px`;
  const top = `${Math.round(canvas.offsetTop + fy * canvas.offsetHeight)}px`;
  const angle = Math.atan2(
    target.tileY - origin.tileY,
    target.tileX - origin.tileX,
  );
  const transform = `translate(-50%, -50%) rotate(${angle.toFixed(3)}rad)`;
  if (arrow.style.left !== left) arrow.style.left = left;
  if (arrow.style.top !== top) arrow.style.top = top;
  if (arrow.style.transform !== transform) arrow.style.transform = transform;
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
  updateApproachArrow(state, !!progress?.approach);
  if (!progress) return;
  const text = survivalLabel(progress);
  const wave = $("survival-wave");
  if (wave.textContent !== text) wave.textContent = text;
}

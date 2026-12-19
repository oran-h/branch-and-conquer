import type { GameState } from "@bac/shared";
import { OBJECTIVE_RULES } from "@bac/content";
import { objectivePhase, objectivesEnabled } from "@bac/simulation";
import { battle } from "../game/create-renderer";
import { jumpToPoint } from "../input/view-return";
import { $ } from "./dom";

/**
 * Updates the compact top-center Strategic Objectives strip (e.g. A–C).
 * Hidden automatically when objectives are disabled or absent on the current map.
 */
export function updateObjectiveStrip(state: GameState): void {
  const strip = $("objective-strip");
  if (!objectivesEnabled(state)) {
    strip.hidden = true;
    strip.innerHTML = "";
    return;
  }

  strip.hidden = false;
  const specs = state.map.objectives!;
  const objs = state.objectives!;

  if (strip.children.length !== specs.length) {
    strip.innerHTML = "";
    for (const spec of specs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "objective-chip";
      btn.dataset.objectiveId = spec.id;
      btn.innerHTML = `<span class="objective-chip-shape" aria-hidden="true"></span><span class="objective-chip-label">${spec.label}</span><span class="objective-chip-bar"><i></i></span>`;
      btn.addEventListener("click", () => {
        if (battle.camera) jumpToPoint(battle.camera, { x: spec.x, y: spec.y });
      });
      strip.appendChild(btn);
    }
  }

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    const obj = objs[i];
    const btn = strip.children[i] as HTMLButtonElement | undefined;
    if (!obj || !btn) continue;

    const phase = objectivePhase(obj);
    const pct = Math.round((obj.progress / OBJECTIVE_RULES.captureMax) * 100);
    const ownerClass =
      obj.owner === 0 ? "blue" : obj.owner === 1 ? "red" : "neutral";

    btn.dataset.owner = ownerClass;
    btn.dataset.phase = phase;
    btn.title = `${spec.label} · ${spec.name} (${
      phase === "contested"
        ? "Contested"
        : obj.owner === 0
          ? "Blue controlled"
          : obj.owner === 1
            ? "Red controlled"
            : phase === "capturing"
              ? `Capturing ${pct}%`
              : "Neutral"
    })`;
    btn.setAttribute("aria-label", btn.title);

    const bar = btn.querySelector<HTMLElement>(".objective-chip-bar > i");
    if (bar) {
      bar.style.width = `${pct}%`;
      bar.dataset.team =
        obj.progressPlayer === 0
          ? "blue"
          : obj.progressPlayer === 1
            ? "red"
            : ownerClass;
    }
  }
}

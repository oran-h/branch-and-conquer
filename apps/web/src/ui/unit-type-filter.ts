import { DEFINITIONS } from "@bac/content";
import { setSelection, view } from "../game/session";
import { UnitTypeSelection } from "../input/unit-type-selection";
import { $, escapeHtml } from "./dom";

const selection = new UnitTypeSelection();
let lastGroupSignature: string | null = null;

/** Clears active type-filter state on match reset, replay, or Escape. */
export function resetUnitTypeFilter(): void {
  selection.reset();
  lastGroupSignature = null;
}

export function updateUnitTypeFilter(): void {
  const element = $("unit-type-filter");
  selection.sync(
    view.state.entities,
    view.selected,
    view.state.cableCar?.journey?.passengers,
  );
  const groups = selection.groups(view.state.entities, view.selected);
  element.hidden =
    (groups.length < 2 && !selection.filtering) ||
    !view.started ||
    view.state.outcome !== "playing" ||
    !!view.replay;
  if (element.hidden) return;

  const signature = groups
    .map(({ kind, ids }) => `${kind}:${ids.length}`)
    .join("|");
  if (signature !== lastGroupSignature) {
    element.innerHTML = `<span class="unit-type-filter-title">SELECT BY TYPE</span><div class="unit-type-filter-actions">${groups
      .map(({ kind, ids }) => {
        const label = DEFINITIONS[kind].name;
        return `<button type="button" data-unit-kind="${escapeHtml(kind)}" aria-label="Select ${escapeHtml(label)} only"><span>${escapeHtml(label)}</span><strong>${ids.length}</strong></button>`;
      })
      .join(
        "",
      )}</div><button class="unit-type-restore" type="button" data-restore-selection="true" hidden>Restore mixed selection</button>`;
    lastGroupSignature = signature;
  }
  // Preserve button nodes and keyboard focus between frames and filter changes.
  for (const button of element.querySelectorAll<HTMLButtonElement>(
    "button[data-unit-kind]",
  ))
    button.setAttribute(
      "aria-pressed",
      String(selection.selectedKind === button.dataset.unitKind),
    );
  element.querySelector<HTMLButtonElement>("[data-restore-selection]")!.hidden =
    !selection.filtering;
}

export function bindUnitTypeFilter(): void {
  $("unit-type-filter").addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      "button",
    );
    if (
      !button ||
      !view.started ||
      view.state.outcome !== "playing" ||
      view.replay
    )
      return;
    const next = button.dataset.restoreSelection
      ? selection.restore(
          view.state.entities,
          view.selected,
          view.state.cableCar?.journey?.passengers,
        )
      : button.dataset.unitKind
        ? selection.filter(
            button.dataset
              .unitKind as (typeof view.state.entities)[number]["kind"],
            view.state.entities,
            view.selected,
            view.state.cableCar?.journey?.passengers,
          )
        : null;
    if (next) setSelection(next);
  });
}

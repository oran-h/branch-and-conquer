import type { Entity, Point, RallyCategory } from "@bac/shared";
import { issue, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

/**
 * Aiming a category rally point (#544): with the headquarters selected, the
 * Infantry rally or Vehicle rally button enters targeting; a left click on
 * the battlefield or the minimap sets that category's point, and right click
 * or Escape cancels. Mutually exclusive with the other targeting modes.
 */

let targeting: { hq: number; category: RallyCategory } | undefined;

export const RALLY_LABELS: Record<RallyCategory, string> = {
  infantry: "Infantry",
  vehicles: "Vehicle",
};

const prompt = (category: RallyCategory) =>
  `Click explored ground for the ${RALLY_LABELS[category].toLowerCase()} rally point. Escape or right click cancels.`;
const cancelled = (category: RallyCategory) =>
  `${RALLY_LABELS[category]} rally point cancelled.`;

/** The player's headquarters, when it is the only thing selected. */
function selectedHQ(): Entity | undefined {
  if (view.selected.length !== 1) return undefined;
  return view.state.entities.find(
    (e) =>
      e.id === view.selected[0] && e.owner === 0 && e.kind === "headquarters",
  );
}

/** The category being aimed, if any; stops when the headquarters is deselected. */
export function targetingCategoryRally(): RallyCategory | undefined {
  if (
    targeting &&
    (selectedHQ()?.id !== targeting.hq || view.state.outcome !== "playing")
  ) {
    const { category } = targeting;
    targeting = undefined;
    // Keep any newer message, such as the match result.
    if (view.message === prompt(category)) view.message = cancelled(category);
  }
  return targeting?.category;
}

export function cancelCategoryRally(): void {
  targeting = undefined;
}
registerTargeting(
  "category-rally",
  cancelCategoryRally,
  () => targetingCategoryRally() !== undefined,
);

/** Cancels aiming with a message; true when something was being aimed. */
export function abandonCategoryRally(): boolean {
  const category = targetingCategoryRally();
  if (!category) return false;
  cancelCategoryRally();
  view.message = cancelled(category);
  return true;
}

export function toggleCategoryRally(category: RallyCategory): void {
  const current = targetingCategoryRally();
  if (current) {
    abandonCategoryRally();
    if (current === category) return;
  }
  const hq = selectedHQ();
  if (!hq || !view.started || view.paused || view.state.outcome !== "playing")
    return;
  enterTargeting("category-rally");
  targeting = { hq: hq.id, category };
  view.message = prompt(category);
}

/** A battlefield or minimap click while aiming; true when it was taken. */
export function handleCategoryRallyClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  const category = targetingCategoryRally();
  if (!category || !targeting) return false;
  if (button === 2) abandonCategoryRally();
  else if (button === 0 && !dragged) {
    const point = {
      x: Math.round(destination.x),
      y: Math.round(destination.y),
    };
    if (
      issue({
        type: "set-rally",
        headquartersId: targeting.hq,
        destination: point,
        category,
      })
    ) {
      cancelCategoryRally();
      view.message = `${RALLY_LABELS[category]} rally point set.`;
    }
  }
  return true;
}

/** Drops a category's point, so its units use the default rally again. */
export function clearCategoryRally(category: RallyCategory): void {
  const hq = selectedHQ();
  if (!hq) return;
  if (targetingCategoryRally() === category) cancelCategoryRally();
  if (issue({ type: "clear-rally", headquartersId: hq.id, category }))
    view.message = `${RALLY_LABELS[category]} rally point cleared. Those units use the default rally.`;
}

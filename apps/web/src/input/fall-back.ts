import type { Entity } from "@bac/shared";
import { headquarters, observe } from "@bac/simulation";
import { issue, view } from "../game/session";
import { canFallBack, planFallBack } from "./fall-back-plan";
import { selectedUnits } from "./selection";
import { enterTargeting } from "./targeting";

export function fallBackUnavailable(
  selected: readonly Entity[],
): string | undefined {
  if (!view.started || view.replay || view.state.outcome !== "playing")
    return "Fall back is available during a live match.";
  if (view.paused || view.tutorialCompletionHold)
    return "Resume the match to fall back.";
  if (view.state.mode === "laboratory")
    return "Combat laboratory units follow their own orders.";
  if (!selected.some((unit) => canFallBack(unit, 0)))
    return "Select your ground combat units.";
  if (!(headquarters(view.state, 0)?.health ?? 0))
    return "Fall back requires your headquarters.";
}

export function fallBackSelected(): void {
  const selected = selectedUnits();
  const unavailable = fallBackUnavailable(selected);
  if (unavailable) {
    view.message = unavailable;
    return;
  }
  const eligible = selected.filter((unit) => canFallBack(unit, 0));
  const orders = planFallBack(observe(view.state, 0), 0, eligible);
  if (!orders.length) {
    view.message = "No reachable retreat destination.";
    return;
  }
  let ordered = 0;
  for (const order of orders)
    if (issue(order, { silent: ordered > 0 })) ordered++;
  if (!ordered) return;
  enterTargeting("fall-back");
  view.attackMode = false;
  view.patrolMode = false;
  view.message =
    ordered === eligible.length
      ? "Fall back ordered."
      : `Fall back ordered for ${ordered} of ${eligible.length} units.`;
}

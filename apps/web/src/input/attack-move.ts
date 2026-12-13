import { DEFINITIONS } from "@bac/content";
import { selectedUnits } from "./selection";
import { view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

// Attack move is a click-to-target action like airstrike aiming and building
// placement: choosing it cancels the others, and choosing them cancels it.
registerTargeting(
  "attack-move",
  () => {
    view.attackMode = false;
  },
  () => view.attackMode,
);

/** Starts or stops attack move; shared by the sidebar button and the E key. */
export function toggleAttackMove(): void {
  if (view.attackMode) {
    view.attackMode = false;
    return;
  }
  const units = selectedUnits();
  if (
    units.length &&
    units.every((e) => DEFINITIONS[e.kind].behavior === "intercept")
  )
    return;
  enterTargeting("attack-move");
  view.attackMode = true;
}

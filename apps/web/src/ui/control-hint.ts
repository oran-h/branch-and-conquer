import { targetingScatteredAirstrike } from "../input/airstrike";
import type { ConstructibleKind, Entity } from "@bac/shared";
import { DEFINITIONS, hasWeapon, isHarvester } from "@bac/content";
import { canEnterRepairDepot, canRideCableCar, isUnit } from "@bac/simulation";
import { view } from "../game/session";
import { targetingClearObstacle } from "../input/clearing";
import { settings, updateSettings } from "../settings";
import { targetingDrone } from "../input/drone";
import { lineDeployPhase } from "../input/line-deploy";
import { planningRecon, reconWaypoints } from "../input/recon";
import { $ } from "./dom";
import { placingTunnel } from "../input/tunnels";
import { unarmedUnitHint } from "./unarmed-unit-hint";

export function bindControlHint(): void {
  const toggle = $("toggle-control-hint");
  toggle.addEventListener("click", () =>
    updateSettings({ showControlHints: !settings().showControlHints }),
  );
  // The hint's width follows the window and the top bar's contents, so
  // check again whether it is cut off whenever its size changes.
  const hint = $("control-hint");
  new ResizeObserver(() => markClamped(hint)).observe(hint);
}

/**
 * A hint cut off at two lines (#465) can be focused, and hovering, tapping
 * or focusing it from the keyboard shows the full instruction (#466). A hint
 * that fits keeps out of the tab order.
 */
function markClamped(hint: HTMLElement): void {
  const text = hint.querySelector<HTMLElement>(".topbar-hint-text")!;
  const clamped = !hint.hidden && text.scrollHeight > text.clientHeight + 1;
  hint.classList.toggle("clamped", clamped);
  if (clamped) hint.tabIndex = 0;
  else hint.removeAttribute("tabindex");
}

function nextAction(
  selected: Entity[],
  airstrike: boolean,
  placement: ConstructibleKind | undefined,
): string {
  if (placingTunnel())
    return "Choose two entrances to preview the tunnel price. Both sides can enter. Esc cancels.";
  if (selected.length && selected.every((e) => e.tunnel))
    return "Underground troops fight en route and exit automatically.";
  if (selected.length === 1 && selected[0]?.kind === "tunnel-entrance")
    return "Right-click this entrance with Sentinels or Medics to travel. The enemy can use it too. E enables an attack on an enemy entrance.";
  if (targetingScatteredAirstrike())
    return "Mark three tiles, then confirm the strike. Esc cancels.";
  if (airstrike) return "Click the center of the airstrike. Esc cancels.";
  if (targetingDrone())
    return "Click explored ground to target the strike drone. Esc cancels.";
  if (planningRecon())
    return reconWaypoints().length < 2
      ? "Click 2–4 waypoints for the recon drone. Esc cancels."
      : "Click another waypoint or press Enter to launch. Esc cancels.";
  if (placement === "port")
    return "Click open ground on a river bank to build the Port. Esc cancels.";
  if (placement)
    return placement === "refinery"
      ? "Click explored ground near active crystals to build. Esc cancels."
      : placement === "crystal-extractor"
        ? "Click a site next to a free crystal field to build. Esc cancels."
        : "Click open ground near headquarters to build. Esc cancels.";
  if (targetingClearObstacle())
    return "Click a rock obstacle to clear it. Esc cancels.";
  const linePhase = lineDeployPhase();
  if (linePhase === "armed")
    return "Click the start of the deployment line. Right-click or Esc cancels.";
  if (linePhase === "picking-end")
    return "Click the end of the deployment line to deploy. Right-click or Esc cancels.";
  if (linePhase === "dragging")
    return "Release right mouse button to deploy along the line. Left-click or Esc cancels.";
  if (view.patrolMode)
    return "Click the far end of the patrol route. Esc cancels.";
  if (view.attackMode)
    return selected.some(isUnit)
      ? "Click a destination to attack-move. Esc cancels."
      : "Press Esc to leave attack-move, then select your units.";
  if (selected.length === 1 && selected[0]?.kind === "port")
    return "Train Gunboats in Port production. Ships sail only on water and under bridges.";
  if (
    selected.length === 1 &&
    selected[0]?.kind === "repair-depot" &&
    selected[0].owner === 0
  )
    return "Select damaged vehicles, then right-click this Repair Depot to repair them one at a time.";
  if (selected.length === 1 && selected[0]?.kind === "headquarters")
    return "Train units in Base production. Right-click ground to set a rally point for combat units.";
  if (
    selected.length > 0 &&
    selected.every((e) => DEFINITIONS[e.kind].behavior === "intercept")
  )
    return "Right-click an enemy Tank or infantry unit to intercept. Right-click ground to move. X cancels.";
  if (view.state.map.cableCar && selected.some(canRideCableCar))
    return "Right-click a cable car station to board infantry, or ground to move. X: stop.";
  // Damaged vehicles with a finished Repair Depot of yours to go to (#747).
  if (
    selected.some((e) => canEnterRepairDepot(e) && e.health < e.maxHealth) &&
    view.state.entities.some(
      (e) => e.owner === 0 && e.kind === "repair-depot" && e.construction === 0,
    )
  )
    return "Right-click your Repair Depot to repair damaged vehicles, ground to move or an enemy to attack.";
  if (selected.some((e) => isUnit(e) && hasWeapon(e.kind)))
    return "Right-click ground to move or an enemy to attack. E: attack-move. Shift + 1–9: save a group.";
  if (selected.some((e) => isHarvester(e.kind)))
    return "Right-click crystals to harvest or ground to move.";
  if (selected.some((e) => e.kind === "bulldozer"))
    return "Right-click a rock obstacle to clear it, or press C to target.";
  const unarmed = unarmedUnitHint(selected);
  if (unarmed) return unarmed;
  return "Click a unit to select it. Shift-click to add or remove individual units; drag to select a group.";
}

export function updateControlHint(
  selected: Entity[],
  airstrike: boolean,
  placement: ConstructibleKind | undefined,
): void {
  const toggle = $("toggle-control-hint");
  const hint = $("control-hint");
  const inPlay =
    view.started && !view.paused && view.state.outcome === "playing";
  const expanded = settings().showControlHints;
  toggle.hidden = !inPlay;
  hint.hidden = !inPlay || !expanded;
  const label = expanded ? "Hide control hint" : "Show control hint";
  if (toggle.textContent !== label) toggle.textContent = label;
  toggle.setAttribute("aria-expanded", String(expanded));
  if (hint.hidden) return;
  const message = nextAction(selected, airstrike, placement);
  const text = hint.querySelector<HTMLElement>(".topbar-hint-text")!;
  if (text.textContent !== message) {
    text.textContent = message;
    hint.querySelector<HTMLElement>(".topbar-hint-full")!.textContent = message;
    markClamped(hint);
  }
}

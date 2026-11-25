import { availableInMode } from "@bac/content";
import { pieceStatsText } from "./piece-stats";
import {
  TICKS_PER_SECOND,
  type ConstructibleKind,
  type Entity,
} from "@bac/shared";
import {
  BUILD_COOLDOWN_TICKS,
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  REPAIR_COOLDOWN_TICKS,
  REPAIR_TICKS,
  isConstructibleKind,
} from "@bac/content";
import {
  buildCooldownRemaining,
  buildReadiness,
  isBuilding,
  repairCheck,
  repairCooldownRemaining,
  repairPrice,
  tunnelRefund,
} from "@bac/simulation";
import { issue, view } from "../game/session";
import {
  cancelPlacement,
  placingBuilding,
  togglePlacement,
} from "../input/building";
import { BUILD_SHORTCUTS } from "../input/action-shortcuts";
import { $ } from "./dom";

/**
 * The Build Port button is highlighted until the player first presses it: the
 * port is the one building that is not built next to the base, so it is easy
 * to miss. Remembered in this browser only; it never affects the game.
 */
const PORT_HINT_KEY = "bac-port-hint-seen";

function portHintSeen(): boolean {
  try {
    return localStorage.getItem(PORT_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

function markPortHintSeen(): void {
  try {
    localStorage.setItem(PORT_HINT_KEY, "1");
  } catch {
    // Without storage the hint simply shows again next time.
  }
}

/** The key hint shown after a Build button's label, if it has a shortcut. */
function shortcutHint(kind: ConstructibleKind): string {
  const key = BUILD_SHORTCUTS[kind];
  return key ? ` <kbd title="Headquarters selected">${key}</kbd>` : "";
}

/** One Build button per constructible kind, plus Cancel construction. */
export function buildButtons(): string {
  return (
    CONSTRUCTIBLE_KINDS.map(
      (kind) =>
        `<button id="build-${kind}" class="build-button" aria-pressed="false" hidden><span>Build ${DEFINITIONS[kind].name}${shortcutHint(kind)}</span><span id="build-${kind}-cost">◆ ${DEFINITIONS[kind].cost}</span></button>`,
    ).join("") +
    `<button id="cancel-build" hidden><span>Cancel construction</span><span id="cancel-build-refund"></span></button>` +
    `<button id="repair" hidden><span>Repair</span><span id="repair-cost"></span></button>`
  );
}

/** The single selected finished building the player can repair, if any. */
function selectedOwnBuilding(): Entity | undefined {
  if (view.selected.length !== 1) return undefined;
  return view.state.entities.find(
    (e) =>
      e.id === view.selected[0] &&
      e.owner === 0 &&
      isConstructibleKind(e.kind) &&
      e.construction === 0,
  );
}

function selectedSite(): Entity | undefined {
  if (view.selected.length !== 1) return undefined;
  return view.state.entities.find(
    (e) =>
      e.id === view.selected[0] &&
      e.owner === 0 &&
      isBuilding(e) &&
      e.construction > 0,
  );
}

export function bindBuildButtons(): void {
  for (const kind of CONSTRUCTIBLE_KINDS)
    $(`build-${kind}`).addEventListener("click", () => {
      if (kind === "port") markPortHintSeen();
      togglePlacement(kind);
    });
  $("repair").addEventListener("click", () => {
    const building = selectedOwnBuilding();
    if (building && issue({ type: "repair", buildingId: building.id }))
      view.message = "Repair started.";
  });
  $("cancel-build").addEventListener("click", () => {
    const site = selectedSite();
    if (site && issue({ type: "cancel-build", buildingId: site.id }))
      view.message = "Construction cancelled. Unbuilt part refunded.";
  });
}

export function updateBuildButtons(selected: Entity[]): void {
  const first = selected[0];
  const hqSelected =
    selected.length === 1 &&
    first?.kind === "headquarters" &&
    first.owner === 0;
  const active =
    view.started && !view.paused && view.state.outcome === "playing";
  let placing = placingBuilding();
  // #558: choosing a site belongs to its Build button. Once that button is
  // hidden (the headquarters is no longer the whole selection, or the
  // building is not available in this mode), placement ends as Escape would.
  if (placing && (!hqSelected || !availableInMode(placing, view.state.mode))) {
    cancelPlacement();
    view.message = "Construction cancelled.";
    placing = undefined;
  }
  const cooldown = buildCooldownRemaining(view.state, 0);
  for (const kind of CONSTRUCTIBLE_KINDS) {
    const button = $<HTMLButtonElement>(`build-${kind}`);
    button.hidden = !hqSelected || !availableInMode(kind, view.state.mode);
    if (button.hidden) continue;
    const ready = buildReadiness(view.state, 0, kind);
    const pressed = placing === kind;
    button.disabled = !active || (!pressed && !ready.ok);
    button.setAttribute("aria-pressed", String(pressed));
    button.classList.toggle("active", pressed);
    $(`build-${kind}-cost`).textContent =
      cooldown > 0
        ? `${Math.ceil(cooldown / TICKS_PER_SECOND)} s`
        : `◆ ${DEFINITIONS[kind].cost}`;
    // The first time, the Port button stands out: it needs a river bank.
    const isNew = kind === "port" && !portHintSeen();
    button.classList.toggle("new-hint", isNew);
    button.title = view.paused
      ? "Resume the match to build."
      : ready.ok
        ? `${isNew ? "New: " : ""}${DEFINITIONS[kind].description}. ${pieceStatsText(kind)}. Builds in ${DEFINITIONS[kind].buildTicks / TICKS_PER_SECOND} s; next building ${BUILD_COOLDOWN_TICKS / TICKS_PER_SECOND} s after placing.`
        : ready.reason;
    button.setAttribute("aria-description", button.title);
  }
  const site = selectedSite();
  const cancel = $<HTMLButtonElement>("cancel-build");
  cancel.hidden = !site;
  if (site) {
    const def = DEFINITIONS[site.kind];
    cancel.disabled = !active;
    $("cancel-build-refund").textContent =
      `+◆ ${site.kind === "tunnel-entrance" ? tunnelRefund(view.state, site.id) : Math.floor((def.cost * site.construction) / def.buildTicks)}`;
  }
  const building = selectedOwnBuilding();
  const repair = $<HTMLButtonElement>("repair");
  repair.hidden = !building;
  if (building) {
    const check = repairCheck(view.state, 0, building.id);
    const cooldown = repairCooldownRemaining(view.state, building);
    repair.disabled = !active || !check.ok;
    $("repair-cost").textContent = building.repair
      ? "Repairing"
      : cooldown > 0
        ? `${Math.ceil(cooldown / TICKS_PER_SECOND)} s`
        : building.health >= building.maxHealth
          ? "Full"
          : `◆ ${repairPrice(building)}`;
    repair.title = check.ok
      ? `Restore ${building.maxHealth - building.health} health over ${REPAIR_TICKS / TICKS_PER_SECOND} s. This building can be repaired again ${REPAIR_COOLDOWN_TICKS / TICKS_PER_SECOND} s after starting.`
      : check.reason;
    repair.setAttribute("aria-description", repair.title);
  }
}

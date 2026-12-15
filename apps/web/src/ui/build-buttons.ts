import { availableInMode } from "@bac/content";
import { pieceStatsText } from "./piece-stats";
import { keyShortcuts } from "./key-hint";
import { CANCEL_BUILD_ART, orderSymbol, REPAIR_ART } from "./order-art";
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
  headquarters,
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

/** The same corner key badge used by production cards. */
function shortcutHint(kind: ConstructibleKind): string {
  const key = BUILD_SHORTCUTS[kind];
  return key
    ? `<kbd class="unit-hotkey" title="Headquarters selected">${key}</kbd>`
    : "";
}

/** Exposes the same key to assistive technology (#476), if there is one. */
function shortcutAttribute(kind: ConstructibleKind): string {
  const key = BUILD_SHORTCUTS[kind];
  return key ? keyShortcuts(key) : "";
}

/** Construction cards shown inside the Buildings command tab. */
export function buildConstructionButtons(): string {
  return CONSTRUCTIBLE_KINDS.map(
    (kind) =>
      `<button id="build-${kind}" class="production-button build-button" aria-pressed="false"${shortcutAttribute(kind)} hidden><span class="unit-symbol" aria-hidden="true"><canvas id="build-portrait-${kind}"></canvas></span>${shortcutHint(kind)}<strong><span class="build-verb">Build </span>${DEFINITIONS[kind].name}</strong><span class="unit-meta"><span id="build-${kind}-cost" class="unit-cost">◆ ${DEFINITIONS[kind].cost}</span><span class="unit-time">${DEFINITIONS[kind].buildTicks / TICKS_PER_SECOND} sec</span></span></button>`,
  ).join("");
}

/** Per-selected-building actions shown in the More-orders tray. */
export function buildingSelectionButtons(): string {
  return (
    `<button id="cancel-build" class="production-button order-tile" type="button" hidden>${orderSymbol(CANCEL_BUILD_ART)}<strong>Cancel build</strong><span class="unit-meta"><span id="cancel-build-refund" class="unit-cost"></span><span class="unit-time">Refund</span></span></button>` +
    `<button id="repair" class="production-button order-tile" type="button" hidden>${orderSymbol(REPAIR_ART)}<strong>Repair</strong><span class="unit-meta"><span id="repair-cost" class="unit-cost"></span><span class="unit-time">Restore</span></span></button>`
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

export function updateBuildButtons(): void {
  const hasHq = Boolean(headquarters(view.state, 0));
  const active =
    view.started && !view.paused && view.state.outcome === "playing";
  let placing = placingBuilding();
  // #558: choosing a site belongs to its Build button. Once that button is
  // hidden (headquarters lost, Buildings tab hidden, or the building is not
  // available in this mode), placement ends as Escape would.
  const buildingsTabHidden =
    document.getElementById("production-group-body-buildings")?.hidden ?? false;
  if (
    placing &&
    (!hasHq || buildingsTabHidden || !availableInMode(placing, view.state.mode))
  ) {
    cancelPlacement();
    view.message = "Construction cancelled.";
    placing = undefined;
  }
  const cooldown = buildCooldownRemaining(view.state, 0);
  for (const kind of CONSTRUCTIBLE_KINDS) {
    const button = $<HTMLButtonElement>(`build-${kind}`);
    button.hidden = !hasHq || !availableInMode(kind, view.state.mode);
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

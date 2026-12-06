import {
  TICKS_PER_SECOND,
  type Entity,
  type GameState,
  type UnitUpgradeKind,
} from "@bac/shared";
import { DEFINITIONS, UNIT_UPGRADES, UNIT_UPGRADE_KINDS } from "@bac/content";
import {
  unitUpgradeComplete,
  unitUpgradeRemaining,
  unitUpgradeSummary,
  validateCommand,
} from "@bac/simulation";
import { issue, view } from "../game/session";
import { $ } from "./dom";
import { orderSymbol } from "./order-art";

const buttonId = (upgrade: UnitUpgradeKind): string => `upgrade-${upgrade}`;

export interface UnitUpgradeButtonView {
  hidden: boolean;
  disabled: boolean;
  label: string;
  cost: string | null;
  note: string;
  title: string;
  /** The units an enabled press would upgrade. */
  ids: number[];
}

/**
 * The button for one upgrade, from the current selection: shown when it holds
 * an own unit of the upgrade's kind, priced for the units that can still be
 * upgraded, and explaining itself when it cannot be pressed.
 */
export function unitUpgradeButtonView(
  state: Readonly<GameState>,
  upgrade: UnitUpgradeKind,
  selected: readonly Entity[],
  active: boolean,
): UnitUpgradeButtonView {
  const definition = UNIT_UPGRADES[upgrade];
  const own = selected.filter(
    (e) => e.owner === 0 && e.health > 0 && e.kind === definition.appliesTo,
  );
  const bonus = `+${definition.damageBonus}`;
  const base = DEFINITIONS[definition.appliesTo].weapon!.damage;
  const hidden = own.length === 0;
  const summary = unitUpgradeSummary(
    state,
    0,
    upgrade,
    own.map((e) => e.id),
  );
  const buyable = summary.ids.length > 0;
  let note = "";
  let title = `${definition.description} (${base} → ${base + definition.damageBonus} damage per shot). Installs in ${definition.upgradeTicks / TICKS_PER_SECOND} s while the unit keeps fighting. Bought per unit; no refund.`;
  let affordable = true;
  if (buyable) {
    const check = validateCommand(state, {
      type: "upgrade-unit",
      playerId: 0,
      tick: state.tick,
      upgrade,
      entityIds: summary.ids,
    });
    if (!check.ok) {
      affordable = false;
      note = check.reason;
      title = check.reason;
    }
  } else {
    // Nothing to buy: say whether the selection is done, installing or
    // still waiting for its queued order to run.
    const waiting = own.filter((e) => !unitUpgradeComplete(state, e));
    const installing = waiting.filter((e) => e.upgradeReadyTick !== undefined);
    note = installing.length
      ? `Installing · ${Math.ceil(
          Math.min(...installing.map((e) => unitUpgradeRemaining(state, e))) /
            TICKS_PER_SECOND,
        )} s`
      : waiting.length
        ? "Ordered"
        : "Installed";
    title = summary.reason ?? note;
  }
  if (state.outcome !== "playing") title = "The match is over.";
  else if (!active && buyable && affordable)
    title = `${view.started ? "Resume the match" : "Start the match"} to upgrade.`;
  return {
    hidden,
    disabled: !active || !buyable || !affordable,
    // In a larger selection, say how many of its units the price covers.
    label:
      buyable && selected.length > 1
        ? `${definition.name} ${bonus} ×${summary.ids.length}`
        : `${definition.name} ${bonus}`,
    cost: buyable ? `◆ ${summary.cost}` : null,
    note,
    title,
    ids: summary.ids,
  };
}

/** The upgrade buttons, one per upgrade, hidden until a matching unit is selected. */
export function unitUpgradeButtons(): string {
  return UNIT_UPGRADE_KINDS.map((upgrade) => {
    const id = buttonId(upgrade);
    return `<button id="${id}" class="production-button order-tile unit-upgrade" type="button" hidden>${orderSymbol(`<canvas id="order-portrait-upgrade-${upgrade}"></canvas>`)}<strong id="${id}-label"></strong><span class="unit-meta"><span id="${id}-cost" class="unit-cost" hidden></span><span id="${id}-note" class="unit-time" hidden></span></span></button>`;
  }).join("");
}

export function bindUnitUpgradeButtons(): void {
  for (const upgrade of UNIT_UPGRADE_KINDS)
    $(buttonId(upgrade)).addEventListener("click", () => {
      const selected = view.state.entities.filter((e) =>
        view.selected.includes(e.id),
      );
      const buttonView = unitUpgradeButtonView(
        view.state,
        upgrade,
        selected,
        true,
      );
      if (!buttonView.ids.length) {
        view.message = buttonView.title;
        return;
      }
      if (issue({ type: "upgrade-unit", upgrade, entityIds: buttonView.ids }))
        view.message = `${UNIT_UPGRADES[upgrade].name} ordered for ${buttonView.ids.length} ${buttonView.ids.length === 1 ? "unit" : "units"}.`;
    });
}

export function updateUnitUpgradeButtons(selected: Entity[]): void {
  const active =
    view.started && !view.paused && view.state.outcome === "playing";
  for (const upgrade of UNIT_UPGRADE_KINDS) {
    const id = buttonId(upgrade);
    const button = $<HTMLButtonElement>(id);
    const model = unitUpgradeButtonView(view.state, upgrade, selected, active);
    button.hidden = model.hidden;
    if (model.hidden) continue;
    button.disabled = model.disabled;
    $(`${id}-label`).textContent = model.label;
    const cost = $(`${id}-cost`);
    cost.hidden = model.cost === null;
    cost.textContent = model.cost ?? "";
    const note = $(`${id}-note`);
    note.hidden = model.note === "";
    note.textContent = model.note;
    button.title = model.title;
    button.setAttribute("aria-description", model.title);
  }
}

import {
  DEFINITIONS,
  LABORATORY_KINDS,
  LABORATORY_SQUAD_LIMIT,
} from "@bac/content";
import type { UnitKind } from "@bac/shared";
import type { BattleScene } from "../game/BattleScene";
import { $, escapeHtml } from "./dom";
import { LaboratoryDraft } from "./laboratory-draft";
import { openPausingDialog } from "./settings-dialog";

/**
 * The combat laboratory's squad picker (#629): two squads of up to
 * LABORATORY_SQUAD_LIMIT units, then a fight both squads play themselves.
 */

const SIDES = [
  { owner: 0, name: "Blue" },
  { owner: 1, name: "Red" },
] as const;

const unitName = (kind: UnitKind) => DEFINITIONS[kind].name;

function sideMarkup({ owner, name }: (typeof SIDES)[number]): string {
  const palette = LABORATORY_KINDS.map(
    (kind) =>
      `<button type="button" class="small-button laboratory-add" data-owner="${owner}" data-add="${kind}" aria-label="Add ${escapeHtml(unitName(kind))} to the ${name.toLowerCase()} squad">+ ${escapeHtml(unitName(kind))} <span class="laboratory-cost">${DEFINITIONS[kind].cost}</span></button>`,
  ).join("");
  return `<section class="laboratory-side laboratory-side-${name.toLowerCase()}" aria-labelledby="laboratory-side-${owner}">
    <h3 id="laboratory-side-${owner}">${name} squad</h3>
    <p id="laboratory-total-${owner}" class="laboratory-total" aria-live="polite"></p>
    <ul id="laboratory-squad-${owner}" class="laboratory-squad" aria-label="${name} squad units"></ul>
    <div class="laboratory-palette" role="group" aria-label="Add units to the ${name.toLowerCase()} squad">${palette}</div>
  </section>`;
}

/** The dialog markup, mounted once with the other dialogs. */
export function laboratoryDialog(): string {
  return `<dialog id="laboratory-dialog" class="laboratory-dialog" aria-labelledby="laboratory-title"><form method="dialog"><div class="section-heading"><h2 id="laboratory-title">Combat laboratory</h2><button class="icon-button" aria-label="Close combat laboratory">×</button></div><p class="laboratory-intro">Pick two squads and watch them fight under the ordinary combat rules. The same squads always fight the same way, so change one unit and compare.</p><div class="laboratory-sides">${SIDES.map(sideMarkup).join("")}</div><p class="laboratory-note">One open arena, both squads attacking: a single fight does not establish overall balance. Identical squads currently favor red (#343).</p><div class="laboratory-actions"><button id="laboratory-fight" type="button" class="primary-button">Fight <span>↗</span></button></div></form></dialog>`;
}

function render(draft: LaboratoryDraft): void {
  for (const { owner, name } of SIDES) {
    const squad = draft.squads[owner];
    $(`laboratory-total-${owner}`).textContent =
      `${squad.length}/${LABORATORY_SQUAD_LIMIT} units · ${draft.cost(owner).toLocaleString()} credits`;
    const canRemove = draft.canRemove(owner);
    $(`laboratory-squad-${owner}`).innerHTML = squad
      .map((kind, index) => {
        const label = `${unitName(kind)} ${index + 1}`;
        return `<li><span>${escapeHtml(unitName(kind))}</span><button type="button" class="icon-button laboratory-remove" data-owner="${owner}" data-remove="${index}" aria-label="Remove ${escapeHtml(label)} from the ${name.toLowerCase()} squad"${canRemove ? "" : " disabled"}>×</button></li>`;
      })
      .join("");
    for (const button of document.querySelectorAll<HTMLButtonElement>(
      `#laboratory-dialog button[data-add][data-owner="${owner}"]`,
    ))
      button.disabled = !draft.canAdd(owner);
  }
}

/** Opens the picker from the main menu and starts the chosen fight. */
export function bindLaboratory(battle: BattleScene): void {
  const draft = new LaboratoryDraft();
  const dialog = $<HTMLDialogElement>("laboratory-dialog");
  $("start-laboratory").addEventListener("click", () => {
    render(draft);
    openPausingDialog("laboratory-dialog");
  });
  dialog.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      "button[data-owner]",
    );
    if (!button) return;
    const owner = Number(button.dataset.owner) as 0 | 1;
    if (button.dataset.add) draft.add(owner, button.dataset.add as UnitKind);
    else if (button.dataset.remove)
      draft.remove(owner, Number(button.dataset.remove));
    render(draft);
  });
  // Keep the battlefield's keyboard shortcuts out of the picker.
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") event.stopPropagation();
  });
  $("laboratory-fight").addEventListener("click", () => {
    dialog.close();
    $("start-screen").hidden = true;
    battle.startLaboratory(draft.setup());
  });
}

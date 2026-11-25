import { OPENING_KINDS, isOpeningKind, type OpeningKind } from "@bac/shared";
import {
  DEFINITIONS,
  OPENINGS,
  OPENING_BUDGET,
  openingCredits,
} from "@bac/content";

/** Native radios keep the choice usable with Tab, arrows and screen readers. */
export function skirmishOpenings(): string {
  const cards = OPENING_KINDS.map((kind) => {
    const opening = OPENINGS[kind];
    const roster = [...new Set(opening.units)]
      .map((unit) => {
        const count = opening.units.filter((entry) => entry === unit).length;
        return `${count} ${DEFINITIONS[unit].name}${count === 1 ? "" : "s"}`;
      })
      .join(" · ");
    return `<label class="opening-card"><input type="radio" name="skirmish-opening" value="${kind}"${kind === "standard" ? " checked" : ""}><span class="opening-details"><strong>${opening.name}</strong><span>${roster}</span><b>◆ ${openingCredits(kind)} credits left</b><span class="opening-description">${opening.description}</span></span></label>`;
  }).join("");
  return `<fieldset class="skirmish-openings"><legend>Skirmish opening <span>◆ ${OPENING_BUDGET} per army</span></legend><div class="opening-cards">${cards}</div><p>Both armies use this opening. Survival and Tutorial have their own starts.</p></fieldset>`;
}

export function chosenOpening(): OpeningKind {
  const value = document.querySelector<HTMLInputElement>(
    'input[name="skirmish-opening"]:checked',
  )?.value;
  return isOpeningKind(value) ? value : "standard";
}

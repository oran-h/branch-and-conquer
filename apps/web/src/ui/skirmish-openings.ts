import { OPENING_KINDS, isOpeningKind, type OpeningKind } from "@bac/shared";
import {
  DEFINITIONS,
  OPENINGS,
  OPENING_BUDGET,
  openingCredits,
} from "@bac/content";
import { $ } from "./dom";

const TRADEOFFS: Record<OpeningKind, string> = {
  standard: "Balanced force",
  economy: "Extra Harvester",
  "armored-defense": "Start with a Tank",
};

function openingRoster(kind: OpeningKind): string {
  const { units } = OPENINGS[kind];
  return [...new Set(units)]
    .map((unit) => {
      const count = units.filter((entry) => entry === unit).length;
      return `${count} ${DEFINITIONS[unit].name}${count === 1 ? "" : "s"}`;
    })
    .join(" · ");
}

function creditsRemaining(kind: OpeningKind): string {
  return `${openingCredits(kind)} credits left`;
}

/** Native radios keep the choice usable with Tab, arrows and screen readers. */
export function skirmishOpenings(): string {
  const cards = OPENING_KINDS.map(
    (kind) => `<label class="opening-card">
      <input type="radio" name="skirmish-opening" value="${kind}"${kind === "standard" ? " checked" : ""}>
      <span class="opening-card-copy">
        <strong>${OPENINGS[kind].name}</strong>
        <span>${TRADEOFFS[kind]}</span>
        <span class="opening-check" aria-hidden="true">✓</span>
      </span>
    </label>`,
  ).join("");
  return `<fieldset id="skirmish-openings" class="skirmish-openings">
    <legend>Skirmish opening <span>◆ ${OPENING_BUDGET} per army</span></legend>
    <div class="opening-cards">${cards}</div>
    <div class="opening-summary" aria-live="polite" aria-atomic="true">
      <strong id="opening-summary-name">${OPENINGS.standard.name}</strong>
      <span id="opening-summary-roster">${openingRoster("standard")}</span>
      <b id="opening-summary-credits">${creditsRemaining("standard")}</b>
    </div>
    <p>Both armies use this opening.</p>
  </fieldset>`;
}

export function bindSkirmishOpenings(): void {
  const fieldset = $("skirmish-openings");
  const name = $("opening-summary-name");
  const roster = $("opening-summary-roster");
  const credits = $("opening-summary-credits");
  let displayed = chosenOpening();
  const showDetails = (kind: OpeningKind) => {
    if (displayed === kind) return;
    displayed = kind;
    name.textContent = OPENINGS[kind].name;
    roster.textContent = openingRoster(kind);
    credits.textContent = creditsRemaining(kind);
  };
  const showSelected = () => showDetails(chosenOpening());

  for (const card of fieldset.querySelectorAll<HTMLLabelElement>(
    ".opening-card",
  )) {
    const kind = card.control?.getAttribute("value");
    if (!isOpeningKind(kind)) continue;
    card.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "touch") showDetails(kind);
    });
    card.addEventListener("pointerleave", showSelected);
  }

  // Keyboard navigation takes precedence over a stationary mouse preview.
  $("start-screen").addEventListener("focusin", showSelected);
  fieldset.addEventListener("keydown", (event) => {
    showSelected();
    event.stopPropagation();
  });
  fieldset.addEventListener("change", showSelected);
}

export function chosenOpening(): OpeningKind {
  const value = document.querySelector<HTMLInputElement>(
    'input[name="skirmish-opening"]:checked',
  )?.value;
  return isOpeningKind(value) ? value : "standard";
}

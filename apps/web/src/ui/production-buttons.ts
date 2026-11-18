import { TICKS_PER_SECOND } from "@bac/shared";
import { DEFINITIONS, UNIT_KINDS } from "@bac/content";
import { escapeHtml } from "./dom";

export function productionButtons(): string {
  return UNIT_KINDS.map((kind) => {
    const definition = DEFINITIONS[kind];
    return `<div class="production-choice"><button class="production-button" id="produce-${kind}">
      <span class="unit-symbol" aria-hidden="true"><canvas id="produce-portrait-${kind}"></canvas></span>
      <span><strong>${escapeHtml(definition.name)}</strong><small>${escapeHtml(definition.description)} · ${definition.buildTicks / TICKS_PER_SECOND} sec</small><small id="unavailable-${kind}" class="production-reason" hidden></small></span>
      <span class="unit-cost">◆ ${definition.cost}</span></button>
      <button type="button" class="repeat-production" id="repeat-${kind}" aria-label="Repeat ${escapeHtml(definition.name)}" aria-pressed="false" title="Repeat ${escapeHtml(definition.name)}">↻</button></div>`;
  }).join("");
}

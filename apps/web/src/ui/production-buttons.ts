import { TICKS_PER_SECOND } from "@bac/shared";
import { DEFINITIONS, producerKindOf } from "@bac/content";
import { PRODUCTION_SHORTCUTS } from "../input/action-shortcuts";
import { $, escapeHtml } from "./dom";
import { groupProductionUnits } from "./production-groups";

/**
 * Production grouped into expandable unit categories (portrait, name, cost and
 * build time per tile). Only the Sentinel category starts expanded; a unit's
 * description and unavailable reason stay in the detail line below.
 */
export function productionButtons(): string {
  const groups = groupProductionUnits()
    .map((group) => {
      const tiles = group.kinds
        .map((kind) => {
          const definition = DEFINITIONS[kind];
          const shortcut = PRODUCTION_SHORTCUTS[kind];
          const hint = shortcut
            ? ` <kbd title="Headquarters selected">${shortcut}</kbd>`
            : "";
          const repeat =
            producerKindOf(kind) === "headquarters"
              ? `<button type="button" class="repeat-button" id="repeat-${kind}" aria-label="Repeat ${escapeHtml(definition.name)}" aria-pressed="false" disabled>↻</button>`
              : "";
          return `<div class="production-choice"><button class="production-button" id="produce-${kind}">
      <span class="unit-symbol" aria-hidden="true"><canvas id="produce-portrait-${kind}"></canvas></span>
      <strong>${escapeHtml(definition.name)}${hint}</strong>
      <span class="unit-meta"><span class="unit-cost">◆ ${definition.cost}</span><span class="unit-time">${definition.buildTicks / TICKS_PER_SECOND} sec</span></span>
      <small id="unavailable-${kind}" class="production-reason" hidden></small></button>
      ${repeat}</div>`;
        })
        .join("");
      const expanded = group.defaultExpanded;
      return `<section class="production-group" data-group="${group.id}">
        <button type="button" id="production-group-toggle-${group.id}" class="production-group-toggle" aria-expanded="${expanded}" aria-controls="production-group-body-${group.id}">
          <span class="production-group-label">${escapeHtml(group.label)}</span>
          <span class="production-group-meta"><span class="production-group-count">${group.kinds.length}</span><span class="production-group-chevron" aria-hidden="true">${expanded ? "▾" : "▸"}</span></span>
        </button>
        <div id="production-group-body-${group.id}" class="production-group-grid"${expanded ? "" : " hidden"}>${tiles}</div>
      </section>`;
    })
    .join("");
  return `<div id="production-grid" class="production-groups">${groups}</div>
    <p id="production-detail" class="production-detail"></p>`;
}

/** Wires expand/collapse behavior on each production category header. */
export function bindProductionGroups(): void {
  const container = $("production-grid");
  for (const toggle of container.querySelectorAll<HTMLButtonElement>(
    ".production-group-toggle",
  )) {
    toggle.addEventListener("click", () => {
      const bodyId = toggle.getAttribute("aria-controls");
      if (!bodyId) return;
      const body = $(bodyId);
      const nextExpanded = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(nextExpanded));
      body.hidden = !nextExpanded;
      const chevron = toggle.querySelector(".production-group-chevron");
      if (chevron) chevron.textContent = nextExpanded ? "▾" : "▸";
    });
  }
}

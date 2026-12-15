import { TICKS_PER_SECOND } from "@bac/shared";
import {
  AIRSTRIKE_COST,
  SMOKE_SCREEN_COST,
  IRON_CURTAIN_COST,
  SCATTERED_AIRSTRIKE_COST,
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  DRONE_MAX_STOCK,
  DRONE_START_STOCK,
  producerKindOf,
  RECON_COST,
  UPGRADE_KINDS,
} from "@bac/content";
import { PRODUCTION_SHORTCUTS } from "../input/action-shortcuts";
import { baseBlastButton } from "./base-blast-button";
import { categoryRallyButtons } from "./category-rally-buttons";
import { buildConstructionButtons } from "./build-buttons";
import { $, escapeHtml } from "./dom";
import { groupProductionUnits } from "./production-groups";
import { keyShortcuts } from "./key-hint";
import { researchButton } from "./research-button";
import { scanButton } from "./scan-button";
import { tunnelMarkup } from "./tunnel-panel";

import { activateProductionTab, type CommandTabId } from "./command-tabs";

const GROUP_ICONS: Record<CommandTabId, string> = {
  infantry: `<svg viewBox="0 0 20 20" width="19" height="19" fill="currentColor"><circle cx="10" cy="4.2" r="2.6"/><path d="M6.2 8.2c0-1.1 1.7-2 3.8-2s3.8.9 3.8 2v4.3h-1.8v5.3H8v-5.3H6.2V8.2z"/></svg>`,
  vehicles: `<svg viewBox="0 0 22 20" width="21" height="19" fill="currentColor"><path d="M7 5h6l1.5 3H20v2h-5.2l.7 1.5H19c1.1 0 2 .9 2 2v2.5c0 1.1-.9 2-2 2H3c-1.1 0-2-.9-2-2v-2.5c0-1.1.9-2 2-2h3.5L7 5zm-3.5 9.2a1.3 1.3 0 100 2.6 1.3 1.3 0 000-2.6zm6.5 0a1.3 1.3 0 100 2.6 1.3 1.3 0 000-2.6zm6.5 0a1.3 1.3 0 100 2.6 1.3 1.3 0 000-2.6z"/></svg>`,
  support: `<svg viewBox="0 0 20 20" width="19" height="19" fill="currentColor"><path d="M15.7 12.9l-4.2-4.2c.5-1.6.1-3.4-1.2-4.7-1.4-1.4-3.6-1.7-5.3-.8l2.8 2.8-2 2-2.8-2.8c-.9 1.7-.6 3.9.8 5.3 1.3 1.3 3.1 1.7 4.7 1.2l4.2 4.2c.6.6 1.5.6 2.1 0l.9-.9c.6-.6.6-1.5 0-2.1z"/></svg>`,
  ships: `<svg viewBox="0 0 20 20" width="19" height="19" fill="currentColor"><path d="M10 2v3h3l1 4h3l-2.2 6H5.2L3 9h3l1-4h3V2zm-7 14c1.5 0 2.5-.8 3.5-.8s2 .8 3.5.8 2.5-.8 3.5-.8 2 .8 3.5.8v2c-1.5 0-2.5-.8-3.5-.8s-2 .8-3.5.8-2.5-.8-3.5-.8-2 .8-3.5.8v-2z"/></svg>`,
  buildings: `<svg viewBox="0 0 20 20" width="19" height="19" fill="currentColor"><path d="M3 17V9l4-2v3l4-2v3l6-3v9H3zm2-2h2v-2H5v2zm4 0h2v-2H9v2zm4 0h2v-2h-2v2zM5 3h3v3H5V3z"/></svg>`,
  abilities: `<svg viewBox="0 0 20 20" width="19" height="19" fill="currentColor"><path d="M10 2a8 8 0 100 16 8 8 0 000-16zm0 2a6 6 0 110 12 6 6 0 010-12zm-1 1v3H6v2h3v3h2v-3h3V8h-3V5H9z"/></svg>`,
  upgrades: `<svg viewBox="0 0 20 20" width="19" height="19" fill="currentColor"><path d="M10 2l5.5 6h-3.5v4h-4V8H4.5L10 2zm-5 12h10v2H5v-2zm2 3h6v1.8H7V17z"/></svg>`,
};

const GROUP_TAB_LABELS: Record<CommandTabId, string> = {
  infantry: "Infantry",
  vehicles: "Vehicles",
  support: "Support",
  ships: "Ships",
  buildings: "Buildings",
  abilities: "Abilities",
  upgrades: "Upgrades",
};

const AIRSTRIKE_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="40" r="14" fill="none" stroke="#ff7a45" stroke-width="2" stroke-dasharray="4 3" opacity="0.85"/><circle cx="32" cy="40" r="5" fill="#ff5a36" opacity="0.45"/><path d="M32 23v8M32 49v8M15 40h8M41 40h8" stroke="#ffb35c" stroke-width="2" stroke-linecap="round"/><path d="M47 10l-10 11-17-3-4 4 13 6-6 7-6-1-3 3 8 3 3 8 3-3-1-6 7-6 6 13 4-4-3-17 11-10c1.4-1.4 1.6-3.4.5-4.5s-3.1-.9-4.5.5z" fill="#8fd0ff" stroke="#183044" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

const SMOKE_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="#c9d2d6" stroke="#5e6b72" stroke-width="1.5"><circle cx="22" cy="38" r="11" opacity="0.9"/><circle cx="36" cy="32" r="13" opacity="0.95"/><circle cx="46" cy="41" r="9" opacity="0.9"/><circle cx="31" cy="44" r="10" opacity="0.85"/></g><path d="M12 52h40" stroke="#8a969c" stroke-width="2" stroke-dasharray="4 3" stroke-linecap="round"/></svg>`;

/** A red shield over a ring (#810). */
const IRON_CURTAIN_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="36" r="20" fill="#e0323c" fill-opacity="0.18" stroke="#e0323c" stroke-width="2" stroke-dasharray="4 3"/><path d="M32 12l14 5v11c0 10-6 17-14 21-8-4-14-11-14-21V17z" fill="#8f1d24" stroke="#ff8a8a" stroke-width="2" stroke-linejoin="round"/><path d="M25 30l5 5 9-10" fill="none" stroke="#ffd6d6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const DRONE_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><g stroke="#8fd0ff" stroke-width="2.5" stroke-linecap="round"><line x1="16" y1="18" x2="48" y2="46"/><line x1="48" y1="18" x2="16" y2="46"/></g><g fill="#1c2d3a" stroke="#6ec6ff" stroke-width="2"><circle cx="15" cy="17" r="7"/><circle cx="49" cy="17" r="7"/><circle cx="15" cy="47" r="7"/><circle cx="49" cy="47" r="7"/></g><g fill="#bde4ff" opacity="0.65"><ellipse cx="15" cy="17" rx="5" ry="1.8"/><ellipse cx="49" cy="17" rx="5" ry="1.8"/><ellipse cx="15" cy="47" rx="5" ry="1.8"/><ellipse cx="49" cy="47" rx="5" ry="1.8"/></g><rect x="24" y="21" width="16" height="22" rx="6" fill="#4f95cf" stroke="#d8f0ff" stroke-width="1.6"/><circle cx="32" cy="29" r="3.5" fill="#7dffea"/><path d="M29 37h6l-1.5 6h-3z" fill="#f7c844"/></svg>`;

const RECON_ART = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="36" r="18" fill="none" stroke="#6ec6ff" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.65"/><circle cx="32" cy="36" r="10" fill="none" stroke="#7dffea" stroke-width="1.4" opacity="0.8"/><path d="M32 36L46 25" stroke="#7dffea" stroke-width="2" stroke-linecap="round"/><path d="M32 10l6 15 17 5-17 4-6 14-6-14-17-4 17-5 6-15z" fill="#8fd0ff" stroke="#183044" stroke-width="1.6" stroke-linejoin="round"/><circle cx="32" cy="30" r="3" fill="#7dffea"/></svg>`;

/**
 * Production and HQ actions grouped into horizontal icon tabs (portrait, name,
 * cost, and build time per tile). Only Infantry starts active at headquarters;
 * selecting another tab switches the visible tile grid in place so the command
 * panel keeps a compact, scroll-free height.
 */
export function productionButtons(): string {
  const groups = groupProductionUnits()
    .map((group) => {
      const tiles = group.kinds
        .map((kind) => {
          const definition = DEFINITIONS[kind];
          const shortcut = PRODUCTION_SHORTCUTS[kind];
          const hint = shortcut
            ? `<kbd class="unit-hotkey" title="Headquarters selected">${shortcut}</kbd>`
            : "";
          const repeat =
            producerKindOf(kind) === "headquarters"
              ? `<button type="button" class="repeat-button" id="repeat-${kind}" aria-label="Repeat ${escapeHtml(definition.name)}" aria-pressed="false" disabled>↻</button>`
              : "";
          return `<div class="production-choice"><button class="production-button" id="produce-${kind}"${shortcut ? keyShortcuts(shortcut) : ""}>
      ${hint}<span class="unit-symbol" aria-hidden="true"><canvas id="produce-portrait-${kind}"></canvas></span>
      <strong>${escapeHtml(definition.name)}</strong>
      <span class="unit-meta"><span class="unit-cost">◆ ${definition.cost}</span><span class="unit-time">${definition.buildTicks / TICKS_PER_SECOND} sec</span></span>
      <small id="unavailable-${kind}" class="production-reason" hidden></small></button>
      ${repeat}</div>`;
        })
        .join("");
      const expanded = group.defaultExpanded;
      const icon = GROUP_ICONS[group.id];
      const tabLabel = GROUP_TAB_LABELS[group.id];
      return `<section class="production-group" data-group="${group.id}">
        <button type="button" id="production-group-toggle-${group.id}" class="production-group-toggle" aria-expanded="${expanded}" aria-controls="production-group-body-${group.id}" aria-label="${escapeHtml(group.label)}" title="${escapeHtml(group.label)} (${group.kinds.length})">
          <span class="production-group-icon" aria-hidden="true">${icon}</span>
          <span class="production-group-label">${escapeHtml(tabLabel)}</span>
        </button>
        <div id="production-group-body-${group.id}" class="production-group-grid"${expanded ? "" : " hidden"}>${tiles}</div>
      </section>`;
    })
    .join("");
  const commandTabs = [
    {
      id: "buildings" as const,
      label: "Buildings",
      count: CONSTRUCTIBLE_KINDS.length + 1,
      body: `${buildConstructionButtons()}${tunnelMarkup()}`,
    },
    {
      id: "abilities" as const,
      label: "Abilities",
      count: 9,
      body: `<div id="scattered-airstrike-actions" hidden>
        <span id="scattered-airstrike-count" role="status"></span>
        <button id="confirm-scattered-airstrike" type="button">Confirm strike</button>
        <button id="cancel-scattered-airstrike" type="button">Cancel targeting</button>
      </div><button id="airstrike" class="production-button" aria-pressed="false" hidden><span class="unit-symbol" aria-hidden="true">${AIRSTRIKE_ART}</span><strong>Airstrike</strong><span class="unit-meta"><span class="unit-cost">◆ ${AIRSTRIKE_COST}</span><span class="unit-time">Strike</span></span></button><button id="scattered-airstrike" class="production-button" aria-pressed="false" hidden><span class="unit-symbol" aria-hidden="true">${AIRSTRIKE_ART}</span><strong>Scattered Airstrike</strong><span class="unit-meta"><span class="unit-cost">◆ ${SCATTERED_AIRSTRIKE_COST}</span><span class="unit-time">Strike</span></span></button><button id="smoke-screen" class="production-button" aria-pressed="false" hidden><span class="unit-symbol" aria-hidden="true">${SMOKE_ART}</span><strong>Smoke Screen</strong><span class="unit-meta"><span class="unit-cost">◆ ${SMOKE_SCREEN_COST}</span><span id="smoke-screen-status" class="unit-time">Cover</span></span></button><button id="iron-curtain" class="production-button" aria-pressed="false" hidden><span class="unit-symbol" aria-hidden="true">${IRON_CURTAIN_ART}</span><strong>Iron Curtain</strong><span class="unit-meta"><span class="unit-cost">◆ ${IRON_CURTAIN_COST}</span><span id="iron-curtain-status" class="unit-time">Shield</span></span></button><button id="strike-drone" class="production-button" aria-pressed="false" hidden><span class="unit-symbol" aria-hidden="true">${DRONE_ART}</span><strong>Strike drone</strong><span class="unit-meta"><span id="drone-stock" class="drone-stock">${DRONE_START_STOCK} / ${DRONE_MAX_STOCK} ready</span></span><small id="drone-next" class="drone-next"></small><span class="drone-progress" aria-hidden="true"><span id="drone-progress-fill"></span></span></button><button id="recon-drone" class="production-button" aria-pressed="false" hidden><span class="unit-symbol" aria-hidden="true">${RECON_ART}</span><strong>Recon drone</strong><span class="unit-meta"><span class="unit-cost">◆ ${RECON_COST}</span><span class="unit-time">Scout</span></span></button>${scanButton()}${baseBlastButton()}${categoryRallyButtons()}`,
    },
    {
      id: "upgrades" as const,
      label: "Upgrades",
      count: UPGRADE_KINDS.length,
      body: researchButton(),
    },
  ]
    .map(
      (tab) => `<section class="production-group" data-group="${tab.id}">
        <button type="button" id="production-group-toggle-${tab.id}" class="production-group-toggle" aria-expanded="false" aria-controls="production-group-body-${tab.id}" aria-label="${tab.label}" title="${tab.label} (${tab.count})">
          <span class="production-group-icon" aria-hidden="true">${GROUP_ICONS[tab.id]}</span>
          <span class="production-group-label">${GROUP_TAB_LABELS[tab.id]}</span>
        </button>
        <div id="production-group-body-${tab.id}" class="production-group-grid" hidden>${tab.body}</div>
      </section>`,
    )
    .join("");
  return `<div id="production-grid" class="production-groups">${groups}${commandTabs}</div>
    <p id="production-detail" class="production-detail"></p>`;
}

/** Wires horizontal tab switching and arrow-key navigation on category headers. */
export function bindProductionGroups(): void {
  const container = $("production-grid");
  const toggles = [
    ...container.querySelectorAll<HTMLButtonElement>(
      ".production-group-toggle",
    ),
  ];
  for (const toggle of toggles) {
    toggle.addEventListener("click", () => {
      activateProductionTab(container, toggle);
    });
    toggle.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const visible = toggles.filter((btn) => {
        const section = btn.closest<HTMLElement>(".production-group");
        return section && !section.hidden;
      });
      const index = visible.indexOf(toggle);
      if (index < 0 || visible.length < 2) return;
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      const next = visible[(index + step + visible.length) % visible.length]!;
      next.focus();
      activateProductionTab(container, next);
    });
  }
}

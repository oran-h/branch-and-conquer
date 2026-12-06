import type Phaser from "phaser";
import type { BattleScene } from "../game/BattleScene";
import { PRESENTATION } from "../art/presentation";
import { drawPortrait } from "../art/portraits";
import { almanacEntries, type AlmanacEntry } from "./almanac-data";
import { $, escapeHtml } from "./dom";
import { openPausingDialog } from "./settings-dialog";

function stats(list: AlmanacEntry["headline"], className: string): string {
  return `<dl class="${className}">${list
    .map(
      (s) =>
        `<div><dt>${escapeHtml(s.label)}</dt><dd>${escapeHtml(s.value)}</dd></div>`,
    )
    .join("")}</dl>`;
}

function card(entry: AlmanacEntry): string {
  return `<article class="almanac-card" data-kind="${entry.kind}" aria-labelledby="almanac-${entry.kind}-name">
    <div class="almanac-portrait"><canvas data-portrait="${entry.kind}" hidden></canvas><span aria-hidden="true">${PRESENTATION[entry.kind].symbol}</span></div>
    <div class="almanac-body">
      <h4 id="almanac-${entry.kind}-name">${escapeHtml(entry.name)}</h4>
      <p class="almanac-role">${escapeHtml(entry.role)}</p>
      ${stats(entry.headline, "almanac-headline")}
      ${entry.details.length ? `<details><summary>More stats</summary>${stats(entry.details, "almanac-details")}${entry.note ? `<p class="almanac-note">${escapeHtml(entry.note)}</p>` : ""}</details>` : ""}
    </div>
  </article>`;
}

/** The troop and building guide, generated from the game's definitions. */
export function almanacDialog(): string {
  const entries = almanacEntries();
  const section = (group: AlmanacEntry["group"]) => {
    const list = entries.filter((e) => e.group === group);
    return list.length
      ? `<section class="almanac-section" aria-labelledby="almanac-${group.toLowerCase()}"><h3 id="almanac-${group.toLowerCase()}">${group}</h3><div class="almanac-grid">${list.map(card).join("")}</div></section>`
      : "";
  };
  return `<dialog id="almanac-dialog" aria-labelledby="almanac-title"><form method="dialog"><div class="section-heading"><h2 id="almanac-title">Almanac</h2><button class="icon-button" aria-label="Close almanac">×</button></div><p class="almanac-intro">What each troop and building is for, and the numbers that matter when you decide what to buy.</p><p id="almanac-loading" class="almanac-loading" role="status">Loading unit artwork…</p>${section("Troops")}${section("Buildings")}</form></dialog>`;
}

/**
 * Draws every portrait from the same artwork the battlefield uses (blue
 * team), with the shared helper: no pixel readback (#68). Called once the
 * scene is ready, so a 3D sheet is never replaced by its painted fallback.
 */
function fillPortraits(scene: Phaser.Scene): void {
  for (const canvas of document.querySelectorAll<HTMLCanvasElement>(
    "#almanac-dialog canvas[data-portrait]",
  )) {
    const kind = canvas.dataset.portrait as AlmanacEntry["kind"];
    if (!drawPortrait(scene, kind, 0, canvas)) continue;
    canvas.hidden = false;
    canvas.nextElementSibling?.setAttribute("hidden", "");
  }
}

/**
 * The Almanac can be opened before the battlefield artwork has loaded: its
 * cards show symbols and a loading note until then, and every portrait is
 * drawn once the scene is ready, whether the guide is open or not.
 */
export function bindAlmanac(battle: BattleScene): void {
  $("menu-almanac").addEventListener("click", () =>
    openPausingDialog("almanac-dialog", $("menu-tools-toggle")),
  );
  const pauseAlmanac = $("pause-almanac");
  pauseAlmanac.addEventListener("click", () =>
    openPausingDialog("almanac-dialog", pauseAlmanac),
  );
  void battle.ready.then(() => {
    fillPortraits(battle);
    $("almanac-loading").hidden = true;
  });
}

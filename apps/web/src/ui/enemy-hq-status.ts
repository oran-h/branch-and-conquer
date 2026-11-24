import type { GameState } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { $ } from "./dom";

/** The red headquarters as the blue player knows it. */
export type EnemyHqStatus =
  | { readonly kind: "unknown" }
  | {
      readonly kind: "located" | "destroyed";
      readonly health: number;
      readonly maxHealth: number;
    };

const ENEMY = 1;

/**
 * Reads the enemy headquarters from the player's observed state (see
 * `observe` in the simulation), never from the raw game state, so the panel
 * cannot reveal more than the battlefield already shows:
 *
 * - While the match is playing, a headquarters on unexplored ground is
 *   filtered out of the observed state, so it reads as `unknown`.
 * - Once explored, it stays observed and reports its live health, the same
 *   value as the battlefield label.
 * - After the match ends, the observed state reveals everything; a missing
 *   headquarters was destroyed and reports zero.
 */
export function enemyHqStatus(observed: Readonly<GameState>): EnemyHqStatus {
  const hq = observed.entities.find(
    (entity) => entity.owner === ENEMY && entity.kind === "headquarters",
  );
  if (hq)
    return { kind: "located", health: hq.health, maxHealth: hq.maxHealth };
  if (observed.outcome === "playing") return { kind: "unknown" };
  return {
    kind: "destroyed",
    health: 0,
    maxHealth: DEFINITIONS.headquarters.health,
  };
}

/** The text shown after the "Enemy HQ" label. */
export function enemyHqText(status: EnemyHqStatus): string {
  if (status.kind === "unknown") return "Not yet located";
  return `${status.health.toLocaleString()} / ${status.maxHealth.toLocaleString()}`;
}

/** Fill of the health bar, 0–100; `undefined` while there is nothing to show. */
export function enemyHqPercent(status: EnemyHqStatus): number | undefined {
  if (status.kind === "unknown" || status.maxHealth <= 0) return undefined;
  const ratio = Math.min(1, Math.max(0, status.health / status.maxHealth));
  return Math.round(ratio * 1000) / 10;
}

/**
 * One compact row for the right side of the sidebar header. The bar is a
 * `meter` named "Enemy HQ health", hidden from assistive technology while the
 * HQ is unknown so it never announces a value the player cannot see.
 */
export function enemyHqStatusMarkup(): string {
  return `<div id="enemy-hq" class="enemy-hq" data-status="unknown"><div class="enemy-hq-row"><span>Enemy HQ</span><span id="enemy-hq-value">Not yet located</span></div><div id="enemy-hq-meter" class="enemy-hq-track" role="meter" aria-label="Enemy HQ health" aria-valuemin="0" aria-hidden="true"><span id="enemy-hq-fill"></span></div></div>`;
}

/** Updates the row; touches the DOM only when the shown value changes. */
export function updateEnemyHqStatus(observed: Readonly<GameState>): void {
  const status = enemyHqStatus(observed);
  const text = enemyHqText(status);
  const value = $("enemy-hq-value");
  if (value.textContent === text) return;
  value.textContent = text;
  $("enemy-hq").dataset.status = status.kind;
  const percent = enemyHqPercent(status);
  $("enemy-hq-fill").style.width = `${percent ?? 0}%`;
  const meter = $("enemy-hq-meter");
  if (status.kind === "unknown") {
    meter.setAttribute("aria-hidden", "true");
    return;
  }
  meter.removeAttribute("aria-hidden");
  meter.setAttribute("aria-valuemax", String(status.maxHealth));
  meter.setAttribute("aria-valuenow", String(status.health));
  meter.setAttribute("aria-valuetext", text);
}

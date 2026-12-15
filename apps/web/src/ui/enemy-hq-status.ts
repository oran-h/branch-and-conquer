import type { GameState } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { $ } from "./dom";

/**
 * The red headquarters as the blue player knows it. `last-seen` is the value
 * from the last frame the HQ was observed, kept after it left the
 * observation (the end of a map scan, #765); it is never updated under fog.
 */
export type EnemyHqStatus =
  | { readonly kind: "unknown" }
  | {
      readonly kind: "located" | "last-seen" | "destroyed";
      readonly health: number;
      readonly maxHealth: number;
    };

const ENEMY = 1;
const UNKNOWN: EnemyHqStatus = { kind: "unknown" };

/**
 * Reads the enemy headquarters from the player's observed state (see
 * `observe` in the simulation), never from the raw game state, so the panel
 * cannot reveal more than the battlefield already shows:
 *
 * - While the match is playing, a headquarters on unexplored ground is
 *   filtered out of the observed state, so it reads as `unknown`.
 * - Once explored, it stays observed and reports its live health, the same
 *   value as the battlefield label.
 * - A map scan shows it without exploring its ground, so once the scan ends
 *   it leaves the observation again. Given the `previous` status, it is then
 *   `last-seen` with the health it had when it was last observed: damage
 *   dealt afterwards under fog does not reach the panel.
 * - After the match ends, the observed state reveals everything; a missing
 *   headquarters was destroyed and reports zero.
 */
export function enemyHqStatus(
  observed: Readonly<GameState>,
  previous: EnemyHqStatus = UNKNOWN,
): EnemyHqStatus {
  const hq = observed.entities.find(
    (entity) => entity.owner === ENEMY && entity.kind === "headquarters",
  );
  if (hq)
    return { kind: "located", health: hq.health, maxHealth: hq.maxHealth };
  if (observed.outcome === "playing") {
    if (previous.kind === "located" || previous.kind === "last-seen")
      return { ...previous, kind: "last-seen" };
    return UNKNOWN;
  }
  return {
    kind: "destroyed",
    health: 0,
    maxHealth: DEFINITIONS.headquarters.health,
  };
}

/**
 * The status carried from frame to frame for one match. A state from an
 * earlier tick (a restart, or a replay seeking back) starts over, since it
 * may come before the HQ was ever seen; `reset` starts over on a new match.
 */
export class EnemyHqMemory {
  private status: EnemyHqStatus = UNKNOWN;
  private tick = -1;

  next(observed: Readonly<GameState>): EnemyHqStatus {
    if (observed.tick < this.tick) this.status = UNKNOWN;
    this.tick = observed.tick;
    this.status = enemyHqStatus(observed, this.status);
    return this.status;
  }

  reset(): void {
    this.status = UNKNOWN;
    this.tick = -1;
  }
}

/**
 * The text shown after the "Enemy HQ" label. A remembered value is short,
 * "Last seen 2,400", so BLUE COMMAND stays on one line even with the Command
 * panel at its narrowest (#188); the bar still shows its share of the maximum.
 */
export function enemyHqText(status: EnemyHqStatus): string {
  if (status.kind === "unknown") return "Not yet located";
  if (status.kind === "last-seen")
    return `Last seen ${status.health.toLocaleString()}`;
  return `${status.health.toLocaleString()} / ${status.maxHealth.toLocaleString()}`;
}

/** The meter's spoken value: a remembered value says it may be out of date. */
function enemyHqSpokenText(status: EnemyHqStatus): string {
  if (status.kind !== "last-seen") return enemyHqText(status);
  return `${status.health.toLocaleString()} / ${status.maxHealth.toLocaleString()} (last seen)`;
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

/**
 * Updates the row; touches the DOM only when the shown status changes. The
 * comparison covers the kind as well as the text, so `data-status` and the
 * meter's attributes always follow a change of kind.
 */
export function updateEnemyHqStatus(status: EnemyHqStatus): void {
  const text = enemyHqText(status);
  const row = $("enemy-hq");
  const value = $("enemy-hq-value");
  if (value.textContent === text && row.dataset.status === status.kind) return;
  value.textContent = text;
  row.dataset.status = status.kind;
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
  meter.setAttribute("aria-valuetext", enemyHqSpokenText(status));
}

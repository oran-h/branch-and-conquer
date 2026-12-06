import type { Entity } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { weaponDamage } from "@bac/simulation";
import { view } from "../game/session";
import { $ } from "./dom";
import { BEFORE_ARMOR_TITLE } from "./damage-class-text";

/** Damage per shot of the selected unit, shown below its health. */
export function damageStat(): string {
  return `<div id="selection-damage" class="selection-health selection-damage" title="${BEFORE_ARMOR_TITLE}" hidden><span>DAMAGE</span><span id="damage-value">—</span></div>`;
}

/** Shows attack capability and researched damage for one selected own piece. */
export function updateDamageStat(selected: Entity[]): void {
  const [unit] = selected;
  const stat = $("selection-damage");
  stat.hidden =
    selected.length !== 1 ||
    unit?.owner !== 0 ||
    unit.kind === "cryo-trooper" ||
    DEFINITIONS[unit.kind].behavior === "intercept";
  if (stat.hidden || !unit) return;
  const damage = weaponDamage(view.state, unit);
  const bonus = damage - (DEFINITIONS[unit.kind].weapon?.damage ?? 0);
  const shot = bonus > 0 ? `${damage} / shot (+${bonus})` : `${damage} / shot`;
  const text = damage > 0 ? `${shot} before armor` : "No attack";
  stat.title = damage > 0 ? BEFORE_ARMOR_TITLE : "";
  const value = $("damage-value");
  if (value.textContent !== text) value.textContent = text;
}

import type { Entity } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { isUnit, weaponDamage } from "@bac/simulation";
import { view } from "../game/session";
import { $ } from "./dom";
import { BEFORE_ARMOR_TITLE } from "./damage-class-text";

/** Damage per shot of the selected unit, shown below its health. */
export function damageStat(): string {
  return `<div id="selection-damage" class="selection-health selection-damage" title="${BEFORE_ARMOR_TITLE}" hidden><span>DAMAGE</span><span id="damage-value">—</span></div>`;
}

/** Shows the damage of exactly one selected own armed unit, including research. */
export function updateDamageStat(selected: Entity[]): void {
  const [unit] = selected;
  const damage =
    selected.length === 1 && unit && unit.owner === 0 && isUnit(unit)
      ? weaponDamage(view.state, unit)
      : 0;
  const stat = $("selection-damage");
  stat.hidden = damage <= 0;
  if (stat.hidden) return;
  const bonus = damage - DEFINITIONS[unit!.kind].damage;
  // Shown before armor (no per-target preview); the CLASS row below says how
  // armor changes it.
  const shot = bonus > 0 ? `${damage} / shot (+${bonus})` : `${damage} / shot`;
  const text = `${shot} before armor`;
  const value = $("damage-value");
  if (value.textContent !== text) value.textContent = text;
}

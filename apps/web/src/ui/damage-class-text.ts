import type { ArmorClass, UnitDefinition, WeaponClass } from "@bac/shared";
import {
  ARMOR_CLASSES,
  ARMOR_LABELS,
  DAMAGE_PERCENT,
  WEAPON_LABELS,
} from "@bac/content";

/**
 * The shown damage per shot is the weapon's damage before armor: there is no
 * per-target preview, so this text says how the weapon class changes it.
 */
export const BEFORE_ARMOR_TITLE =
  "Damage per shot before armor. The class row shows how armor changes it.";

const changedArmor = (weapon: WeaponClass): ArmorClass[] =>
  ARMOR_CLASSES.filter((armor) => DAMAGE_PERCENT[weapon][armor] !== 100);

/** Armor a weapon does not hit for full damage, e.g. "50% vs heavy". */
export function weaponEffect(weapon: WeaponClass): string | undefined {
  const parts = changedArmor(weapon).map(
    (armor) =>
      `${DAMAGE_PERCENT[weapon][armor]}% vs ${ARMOR_LABELS[armor].toLowerCase()}`,
  );
  return parts.length ? parts.join(" · ") : undefined;
}

/** Almanac sentence for an armed piece, from the weapon's side. */
export function weaponNote(weapon: WeaponClass): string {
  const parts = changedArmor(weapon).map(
    (armor) =>
      `${DAMAGE_PERCENT[weapon][armor]}% against ${ARMOR_LABELS[armor].toLowerCase()} armor`,
  );
  const plural = `${WEAPON_LABELS[weapon].toLowerCase()}s`;
  return parts.length
    ? `Damage per shot is before armor: ${plural} deal ${parts.join(" and ")}.`
    : "Damage per shot is before armor.";
}

/**
 * A unit's armor for the selection panel, e.g. "Heavy armor", with the
 * percentage taken from each side when it has directional armor (#633):
 * "Heavy armor (front 75% · sides 100% · rear 150%)".
 */
export function armorText(
  def: Pick<UnitDefinition, "armor" | "directionalArmor">,
): string {
  const base = `${ARMOR_LABELS[def.armor]} armor`;
  const sides = def.directionalArmor;
  return sides
    ? `${base} (front ${sides.front}% · sides ${sides.side}% · rear ${sides.rear}%)`
    : base;
}

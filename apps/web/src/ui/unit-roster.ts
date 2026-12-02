import { TICKS_PER_SECOND, type UnitKind } from "@bac/shared";
import {
  ARMOR_LABELS,
  DEFINITIONS,
  WEAPON_LABELS,
  producerKindOf,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
} from "@bac/content";
import { escapeHtml } from "./dom";
import { groupProductionUnits } from "./production-groups";

const TANK_ARMOR = DEFINITIONS.tank.directionalArmor!;
const DOG_PIN = DEFINITIONS["attack-dog"].pin!;

/**
 * Hand-written Field manual advice: how to use a unit or what it is good
 * against. Optional on purpose: every trainable unit gets an entry generated
 * from its definition whether or not it has a tip, so a new unit can never be
 * missing from the manual (#346).
 */
export const TIPS: Partial<Record<UnitKind, string>> = {
  tank: `It costs more and takes longer to build than a Sentinel, but hits harder. Its armor depends on where a direct shot comes from: it takes ${TANK_ARMOR.front}% from the front, ${TANK_ARMOR.side}% from the sides and ${TANK_ARMOR.rear}% from the rear. The white chevron at its front edge shows which way the chassis points; it turns only when the Tank moves, not when it aims. Splash and other area damage ignore the direction.`,
  engineer:
    "With Engineers selected, right-click an enemy building other than the headquarters or a tunnel entrance. At half health or more, Engineers wait beside it. Below half health, the first Engineer to reach it is used up and the building becomes yours with its remaining health. A building captured on enemy ground can only be sold once that ground is yours. Weaken the building with your army and escort your Engineers.",
  // The Thief (#830).
  thief: `With Thieves selected, right-click a completed enemy Refinery. Each Thief that reaches it takes ${THIEF_STEAL_PERCENT}% of that player's credits, up to ${THIEF_STEAL_CAP}, and is used up; if they have none, it waits beside the Refinery. It is unarmed and fragile, so any armed unit or an Attack Dog stops it: slip it past their army, and guard your own Refineries. It cannot capture buildings; send Engineers for that.`,
  "attack-dog": `Fragile and bites only enemy infantry. Its bite pins the target for ${DOG_PIN.ticks / TICKS_PER_SECOND} seconds: it keeps firing but cannot move. A red ring and a PINNED countdown mark the target. Afterward, no dog can pin it again for ${DOG_PIN.immunityTicks / TICKS_PER_SECOND} seconds.`,
  "rpg-soldier":
    "Its rockets hit enemy Tanks, Artillery and Harvesters, and buildings you order it to attack, but never infantry. Right-clicking enemy infantry with RPG soldiers selected sends them along with the rest of your selection without firing at it.",
  grenadier:
    "Each grenade bursts on its target and damages units and buildings on the ground alike, but never your own or anything flying. It reloads more slowly than a Sentinel, so use it against groups.",
  "heavy-harvester":
    "Its armor halves rifle fire, but it costs more and fills up no faster than a Harvester, so it pays off on far crystal fields, where it makes fewer trips. Tanks and other cannons still beat it.",
  artillery:
    "It hits enemy units and buildings across the map, wherever one of your units or buildings currently sees them. Right-click an enemy to prioritize it.",
  "shielded-sentinel": `Its ${DEFINITIONS["shielded-sentinel"].shield}-point shield never recharges; damage beyond it reaches health.`,
  "machine-gunner":
    'It fires only once it has stood still for a moment to set up (its status reads "Setting up" until then), and every move undoes the setup. Set up, it holds a line against infantry; Tanks outrange it and shrug off its rounds.',
  "flak-truck":
    "Targets air only (Attack Helicopters, Anti-Tank Drones and Strike Drones) and cannot shoot ground units or buildings; keep ground troops nearby to protect it.",
};

export interface RosterEntry {
  kind: UnitKind;
  name: string;
  text: string;
}

const producerName = (kind: UnitKind) =>
  producerKindOf(kind) === "port" ? "a Port" : "your headquarters";

/**
 * One Field manual entry per trainable unit, in the sidebar's production
 * order. The facts (armor, weapon, cost, producer) come from the definition,
 * so they cannot drift from the game the way hand-written text did (#385).
 */
export function unitRoster(): RosterEntry[] {
  return groupProductionUnits().flatMap(({ kinds }) =>
    kinds.map((kind) => {
      const def = DEFINITIONS[kind];
      // The Anti-Tank Drone has no weapon class: it damages by crashing.
      const weapon = def.weapon
        ? WEAPON_LABELS[def.weapon.class]
        : def.behavior === "intercept"
          ? "Single-use impact"
          : "Unarmed";
      const facts = `${ARMOR_LABELS[def.armor]} armor · ${weapon} · ◆ ${def.cost} at ${producerName(kind)}.`;
      const tip = TIPS[kind];
      return {
        kind,
        name: def.name,
        text: [`${def.description}.`, tip, facts].filter(Boolean).join(" "),
      };
    }),
  );
}

/** The roster as `<dt>`/`<dd>` pairs for the Field manual's searchable list. */
export function unitRosterHtml(): string {
  return unitRoster()
    .map(
      ({ kind, name, text }) =>
        `<dt data-unit="${kind}">${escapeHtml(name)}</dt><dd>${escapeHtml(text)}</dd>`,
    )
    .join("\n      ");
}

/**
 * The main-menu briefing's production line, "Produce Sentinels, Tanks and
 * N more unit types at your headquarters.", with N counted from the
 * definitions so it grows with the roster instead of naming two units.
 */
export function productionBriefing(): string {
  const atHeadquarters = unitRoster().filter(
    ({ kind }) => producerKindOf(kind) === "headquarters",
  );
  const named = [DEFINITIONS.soldier.name, DEFINITIONS.tank.name];
  const more = atHeadquarters.length - named.length;
  return more > 0
    ? `Produce ${named[0]}s, ${named[1]}s and ${more} more unit types at your headquarters.`
    : `Produce ${named[0]}s and ${named[1]}s at your headquarters.`;
}

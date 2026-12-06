import {
  CRIPPLED_HEALTH_PERCENT,
  CRIPPLED_SPEED_PERCENT,
  DEFINITIONS,
  THIEF_STEAL_CAP,
  THIEF_STEAL_PERCENT,
  UNIT_KINDS,
  canBeCrippled,
} from "@bac/content";
import { escapeHtml } from "./dom";

/**
 * Field manual entries for rules that change what units do without a button
 * of their own (#866). Every number and the list of affected vehicles come
 * from the content package, so retuning a rule keeps the manual correct.
 */

/** The trainable units `canBeCrippled` accepts, by name, in roster order. */
export function crippledVehicleNames(): string[] {
  return UNIT_KINDS.filter(canBeCrippled).map((kind) => DEFINITIONS[kind].name);
}

/** "A, B or C". */
function orList(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

/** The Thief (#830): how to send it and what a successful theft does. */
export function thiefManualEntry(): string {
  return `<dt>Thief → enemy Refinery</dt><dd>Select Thieves and right click a completed enemy Refinery you can see. Each Thief walks to it, steals ${THIEF_STEAL_PERCENT}% of that player's credits (rounded down, at most ${THIEF_STEAL_CAP}) and is used up; the credits are added to yours. While they have no credits, or an Iron Curtain covers the Refinery, it waits beside the Refinery and tries again. If the Refinery is destroyed or captured by your side first, it stops where it is. It is unarmed and fragile: any armed unit or an Attack Dog stops it on the way, so slip it past their army.</dd>`;
}

/** Crippled vehicles (#829): who is affected, below what health, how slow. */
export function crippledManualEntry(): string {
  const names = escapeHtml(orList(crippledVehicleNames()));
  return `<dt>Crippled vehicles</dt><dd>A ground vehicle (${names}) below ${CRIPPLED_HEALTH_PERCENT}% of its maximum health is crippled: it moves at ${CRIPPLED_SPEED_PERCENT}% of its speed (${100 - CRIPPLED_SPEED_PERCENT}% slower) until its health is back to at least ${CRIPPLED_HEALTH_PERCENT}%, for example at a Repair Depot. At exactly ${CRIPPLED_HEALTH_PERCENT}% it still moves at full speed. Its selection details say Crippled. The slowdown stacks with rain and terrain, and a crippled vehicle falls behind its group instead of slowing the others. Harvesters are never crippled, so a damaged one never slows your economy, and neither are ships.</dd>`;
}

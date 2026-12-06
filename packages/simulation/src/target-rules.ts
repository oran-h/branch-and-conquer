import type { CommandResult, EntityKind } from "@bac/shared";
import { TARGET_RULES, targetClass } from "@bac/content";

/**
 * The single legal-target rule for weapons restricted by `TARGET_RULES`.
 * Command validation, combat and the browser's order feedback all ask these
 * functions, so they always agree. Kinds without a rule may target anything.
 */

/** Whether `attacker` picks `target` by itself (idle, attack-move, escort). */
export function autoTargetable(
  attacker: EntityKind,
  target: EntityKind,
): boolean {
  const rule = TARGET_RULES[attacker];
  return (
    !rule ||
    (rule.automatic.includes(targetClass(target)) &&
      (rule.acceptsKind?.(target) ?? true))
  );
}

/** Whether an explicit attack order may send `attacker` at `target`, with a reason if not. */
export function orderTargetCheck(
  attacker: EntityKind,
  target: EntityKind,
): CommandResult {
  const rule = TARGET_RULES[attacker];
  if (
    !rule ||
    (rule.ordered.includes(targetClass(target)) &&
      (rule.acceptsKind?.(target) ?? true))
  )
    return { ok: true };
  return { ok: false, reason: rule.reason };
}

import type { ConstructibleKind, GameState, UnitKind } from "@bac/shared";
import { headquarters, validateCommand } from "@bac/simulation";

/**
 * Single-key shortcuts for command panel buttons (issue #127). The decisions
 * here are pure so they can be unit tested without Phaser or the DOM; the
 * battlefield input calls the same functions the buttons call.
 */

/** Production shortcuts by unit kind; the letter is shown on the button. */
export const PRODUCTION_SHORTCUTS: Partial<Record<UnitKind, string>> = {
  soldier: "R",
  tank: "T",
  harvester: "C",
};

/**
 * Build shortcuts by building kind; the letter is shown on the Build button.
 * F, Q and Z are the free keys the left hand reaches without leaving WASD.
 */
export const BUILD_SHORTCUTS: Partial<Record<ConstructibleKind, string>> = {
  turret: "F",
  "sniper-tower": "Q",
  port: "Z",
};

/** Letter for the Select combat units button. */
export const SELECT_ARMY_SHORTCUT = "G";

/** Letter for the Camouflage button: V for "vanish" (#321). */
export const CAMOUFLAGE_SHORTCUT = "V";

/** Letter for the Scatter button (#756). */
export const SCATTER_SHORTCUT = "J";

export const COMBAT_STIM_SHORTCUT = "K";

/**
 * Letter for the Bulldozer's Clear obstacle toggle (#267). It is the same key
 * as the Harvester production shortcut; `battlefieldShortcut` decides which
 * one a press performs.
 */
export const CLEAR_OBSTACLE_SHORTCUT = "C";

/** Letter that centres the camera on the latest battlefield alert (#641). */
export const ALERT_SHORTCUT = "U";

/** Letter for switching control to the next/previous single combat unit (#468). */
export const SWITCH_UNIT_SHORTCUT = "N";

export type ShortcutAction =
  | { type: "produce"; kind: UnitKind }
  | { type: "build"; kind: ConstructibleKind }
  | { type: "select-army" }
  | { type: "select-idle-combat" }
  | { type: "camouflage" }
  | { type: "scatter" }
  | { type: "combat-stim" }
  | { type: "clear-obstacle" }
  | { type: "jump-to-alert" }
  | { type: "switch-unit"; direction: "next" | "previous" };

const ACTIONS = new Map<string, ShortcutAction>([
  ...Object.entries(PRODUCTION_SHORTCUTS).map(
    ([kind, key]): [string, ShortcutAction] => [
      `Key${key}`,
      { type: "produce", kind: kind as UnitKind },
    ],
  ),
  ...Object.entries(BUILD_SHORTCUTS).map(
    ([kind, key]): [string, ShortcutAction] => [
      `Key${key}`,
      { type: "build", kind: kind as ConstructibleKind },
    ],
  ),
  [`Key${SELECT_ARMY_SHORTCUT}`, { type: "select-army" }],
  [`Key${CAMOUFLAGE_SHORTCUT}`, { type: "camouflage" }],
  [`Key${SCATTER_SHORTCUT}`, { type: "scatter" }],
  [`Key${COMBAT_STIM_SHORTCUT}`, { type: "combat-stim" }],
  [`Key${ALERT_SHORTCUT}`, { type: "jump-to-alert" }],
]);

/** Where typing belongs to the page rather than to battlefield shortcuts. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  return Boolean(
    (target as HTMLElement | null)?.closest?.(
      "dialog,input,textarea,select,[contenteditable]",
    ),
  );
}

export type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "code" | "ctrlKey" | "metaKey" | "altKey" | "target"
> & { shiftKey?: boolean };

/**
 * The action a key press asks for, by physical key (independent of keyboard
 * layout), or null. Ctrl/Cmd/Alt combinations stay with the browser, and keys
 * typed into a dialog or text field are not shortcuts.
 */
export function shortcutAction(event: ShortcutKeyEvent): ShortcutAction | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (isTextEntryTarget(event.target)) return null;
  if (event.code === `Key${SWITCH_UNIT_SHORTCUT}`) {
    return {
      type: "switch-unit",
      direction: event.shiftKey ? "previous" : "next",
    };
  }
  const action = ACTIONS.get(event.code);
  if (!action) return null;
  if (action.type === "select-army" && event.shiftKey)
    return { type: "select-idle-combat" };
  return action;
}

/** What the battlefield knows about the player's selection when a key is pressed. */
export interface ShortcutSelection {
  state: GameState;
  selected: readonly number[];
  /** Clear obstacle targeting is waiting for its click. */
  clearingObstacle: boolean;
}

/** True when the player's own headquarters is the whole selection. */
export function headquartersIsSelection(
  selection: Pick<ShortcutSelection, "state" | "selected">,
): boolean {
  const hq = headquarters(selection.state, 0);
  return (
    !!hq && selection.selected.length === 1 && selection.selected[0] === hq.id
  );
}

/**
 * The action a battlefield key press performs, resolved by the selection
 * before the press is consumed (#453). Clear obstacle and Harvester production
 * share one key, so a single decision has to choose between them: with the
 * headquarters as the whole selection the key queues a Harvester, as its
 * button does; with any other selection, or while Clear obstacle is already
 * targeting, it toggles Clear obstacle. Every other key resolves exactly as
 * `shortcutAction`.
 */
export function battlefieldShortcut(
  event: ShortcutKeyEvent,
  selection: ShortcutSelection,
): ShortcutAction | null {
  const action = shortcutAction(event);
  // A press that is not a shortcut (modifier, text entry, ...) is never C.
  if (event.code !== `Key${CLEAR_OBSTACLE_SHORTCUT}` || !action) return action;
  const produces =
    action.type === "produce" &&
    !selection.clearingObstacle &&
    headquartersIsSelection(selection);
  return produces ? action : { type: "clear-obstacle" };
}

export interface ShortcutContext {
  state: GameState;
  selected: readonly number[];
  started: boolean;
  paused: boolean;
}

export type ProductionShortcutDecision =
  | { ok: true }
  /** `reason` is shown to the player; it is omitted when the key should do nothing. */
  | { ok: false; reason?: string };

/**
 * Whether a production shortcut may queue `kind`. It applies only while the
 * player's headquarters is the whole selection, and then only when the
 * production button would be enabled: the same started, paused and command
 * validation rules as the production panel.
 */
export function productionShortcutDecision(
  context: ShortcutContext,
  kind: UnitKind,
): ProductionShortcutDecision {
  const { state } = context;
  const hq = headquarters(state, 0);
  if (!hq || !headquartersIsSelection(context)) return { ok: false };
  if (!context.started || state.outcome !== "playing") return { ok: false };
  if (context.paused)
    return { ok: false, reason: "Resume the match to produce units." };
  const validation = validateCommand(state, {
    type: "produce",
    playerId: 0,
    tick: state.tick,
    headquartersId: hq.id,
    kind,
  });
  return validation.ok
    ? { ok: true }
    : { ok: false, reason: validation.reason };
}

/**
 * Whether a build shortcut may run: only while the headquarters is the whole
 * selection, which is when the Build buttons are shown. Credits, cooldown and
 * cancelling are left to `togglePlacement`, the function the button calls, so
 * the key shows the same reasons and a second press cancels placement.
 */
export function buildShortcutDecision(
  context: ShortcutContext,
): ProductionShortcutDecision {
  if (!headquartersIsSelection(context)) return { ok: false };
  if (!context.started || context.state.outcome !== "playing")
    return { ok: false };
  if (context.paused)
    return { ok: false, reason: "Resume the match to build." };
  return { ok: true };
}

/**
 * Whether Select combat units may run from the keyboard: whenever its button
 * is usable, which is during a match that has started and not ended
 * (pausing does not disable the button).
 */
export function selectArmyShortcutAllowed(
  context: Pick<ShortcutContext, "state" | "started"> & {
    inspectingResult: boolean;
  },
): boolean {
  return (
    context.started &&
    context.state.outcome === "playing" &&
    !context.inspectingResult
  );
}

/**
 * Whether single-unit switching (N / Shift+N) may run from the keyboard:
 * active during a running match, matching Select combat units.
 */
export function switchUnitShortcutAllowed(
  context: Pick<ShortcutContext, "state" | "started"> & {
    inspectingResult: boolean;
  },
): boolean {
  return selectArmyShortcutAllowed(context);
}

/**
 * Accepts each physical press once. Phaser can deliver one keydown event more
 * than once, and holding a key produces repeats; neither may issue a second
 * command.
 */
export class KeyPressGuard {
  private readonly handled = new WeakSet<object>();
  /** True only the first time this event object is seen. */
  firstDelivery(event: object): boolean {
    if (this.handled.has(event)) return false;
    this.handled.add(event);
    return true;
  }
  /** True for the first delivery of a press that is not a held-key repeat. */
  acceptsPress(event: { repeat: boolean }): boolean {
    return !event.repeat && this.firstDelivery(event);
  }
}

import type { Entity, GameState, Point } from "@bac/shared";

/**
 * Per-tick phase inside `step()`:
 * - `"fire"`: combat units, defenses, and garrisons select targets and fire into a deferred queue.
 * - `"move"`: surviving units approach, move, heal, or act using pre-move target positions.
 * - `"all"`: standalone direct helper calls outside `step()`.
 */
export type CombatPhase = "all" | "fire" | "move";

interface CombatFrame {
  readonly state: GameState;
  phase: "fire" | "move";
  readonly effects: (() => void)[];
  readonly postEffects: (() => void)[];
  readonly heldIds: Set<number>;
  readonly freezePositions: Map<number, Point>;
}

let activeFrame: CombatFrame | null = null;

/**
 * Opens a transient per-tick combat phase scope for `state`. Never attaches any
 * state to `GameState`, and always clears itself in `finally`.
 */
export function withCombatPhase<T>(
  state: GameState,
  fn: (flushCombat: () => void) => T,
): T {
  const previous = activeFrame;
  const freezePositions = new Map<number, Point>();
  for (const entity of state.entities) {
    freezePositions.set(entity.id, { x: entity.x, y: entity.y });
  }
  const frame: CombatFrame = {
    state,
    phase: "fire",
    effects: [],
    postEffects: [],
    heldIds: new Set<number>(),
    freezePositions,
  };
  activeFrame = frame;
  const flushCombat = (): void => {
    for (let i = 0; i < frame.effects.length; i++) {
      frame.effects[i]!();
    }
    frame.effects.length = 0;
    for (let i = 0; i < frame.postEffects.length; i++) {
      frame.postEffects[i]!();
    }
    frame.postEffects.length = 0;
    frame.phase = "move";
  };
  try {
    return fn(flushCombat);
  } finally {
    frame.effects.length = 0;
    frame.postEffects.length = 0;
    activeFrame = previous;
  }
}

/**
 * Defers a combat damage or hit-effect mutation until the end of the `"fire"`
 * phase, or runs it immediately when called outside a `"fire"` scope.
 */
export function deferCombatEffect(state: GameState, effect: () => void): void {
  if (activeFrame?.state === state && activeFrame.phase === "fire") {
    activeFrame.effects.push(effect);
    return;
  }
  effect();
}

/**
 * Defers follow-up combat effects (such as heal pulses triggered on fire) until
 * after all same-tick damage effects settle at the end of the `"fire"` phase.
 */
export function deferCombatFollowup(
  state: GameState,
  effect: () => void,
): void {
  if (activeFrame?.state === state && activeFrame.phase === "fire") {
    activeFrame.postEffects.push(effect);
    return;
  }
  effect();
}

/** Records that `entityId` resolved combat within weapon range this tick and should not walk in `"move"`. */
export function markCombatHeld(state: GameState, entityId: number): void {
  if (activeFrame?.state === state) activeFrame.heldIds.add(entityId);
}

/** Whether `entityId` already acted within weapon range during the `"fire"` phase. */
export function heldInCombat(state: GameState, entityId: number): boolean {
  return activeFrame?.state === state && activeFrame.heldIds.has(entityId);
}

/** Returns an entity's pre-move position for symmetric approach checks during `"move"`. */
export function frozenTargetPosition(state: GameState, entity: Entity): Point {
  if (activeFrame?.state === state) {
    return activeFrame.freezePositions.get(entity.id) ?? entity;
  }
  return entity;
}

import { TICKS_PER_SECOND, type GameState } from "@bac/shared";
import { DEFINITIONS, isHarvester } from "@bac/content";
import type { EnemyHqStatus } from "../ui/enemy-hq-status";

/**
 * The skirmish "Next steps" checklist (#607): a few hints about the ordinary
 * flow of a match for players who have finished the tutorial. Each step is
 * worked out from the state the player observes, so it never reveals more
 * than the battlefield shows, and it only reads that state: it never issues
 * orders, so it cannot change the simulation. The panel shows one step at a
 * time, the first one still open (see `NextStepCue`).
 */
export type NextStepId = "harvesters" | "credits" | "scout" | "attack";

export interface NextStep {
  readonly id: NextStepId;
  /** Short name shown in the list. */
  readonly label: string;
  /** What to do while the step is open, or what was done once it is. */
  readonly detail: string;
  readonly done: boolean;
}

const PLAYER = 0;

/** Credits that count as "piling up" while nothing is being produced. */
export const UNSPENT_CREDITS = 500;

/**
 * Combat units that make an army worth sending. The match starts with three,
 * so this asks for a few reinforcements before suggesting the attack.
 */
export const ARMY_READY = 8;

/**
 * The checklist for the blue player. `observed` must be the player's own
 * filtered view (see `observe` in the simulation). `enemyHq` is the status
 * the sidebar header shows, carried by `EnemyHqMemory` (#940): a map scan
 * shows the HQ without exploring its ground, so once the scan ends it leaves
 * the observation, but finding it stays done and the two panels agree.
 */
export function nextSteps(
  observed: Readonly<GameState>,
  enemyHq: EnemyHqStatus,
): NextStep[] {
  const own = observed.entities.filter(
    (entity) => entity.owner === PLAYER && entity.health > 0,
  );

  const idleHarvesters = own.filter(
    (entity) => isHarvester(entity.kind) && entity.order.type === "idle",
  ).length;

  const credits = observed.players[PLAYER].credits;
  const producing = own.some((entity) => entity.queue.length > 0);
  const creditsPiling = credits >= UNSPENT_CREDITS && !producing;

  const hqFound = enemyHq.kind !== "unknown";

  const army = own.filter(
    (entity) => DEFINITIONS[entity.kind].behavior === "combat",
  );
  const attacking = army.some(
    (entity) =>
      entity.order.type === "attack-move" || entity.order.type === "attack",
  );

  return [
    {
      id: "harvesters",
      label: "Keep Harvesters busy",
      detail: idleHarvesters
        ? `${idleHarvesters} idle. Right-click crystals to send ${idleHarvesters === 1 ? "it" : "them"} back.`
        : "Every Harvester is working.",
      done: idleHarvesters === 0,
    },
    {
      id: "credits",
      label: "Spend your credits",
      detail: creditsPiling
        ? `${credits.toLocaleString()} credits unused. Train units or build a Turret.`
        : producing
          ? "Production is running."
          : "No credits piling up.",
      done: !creditsPiling,
    },
    {
      id: "scout",
      label: "Find the enemy HQ",
      detail: hqFound
        ? "Enemy HQ located."
        : "Send a unit out to scout the map.",
      done: hqFound,
    },
    {
      id: "attack",
      label: "Attack",
      detail: attacking
        ? "Your army is on the attack."
        : !hqFound
          ? "Find the enemy HQ first."
          : army.length < ARMY_READY
            ? `Build up your army (${army.length} / ${ARMY_READY}).`
            : "Army ready. Select it and Attack move (E) toward red HQ.",
      done: attacking,
    },
  ];
}

/**
 * How long a step must stay the first open one before the panel shows it, so
 * a Harvester that is idle for a moment between orders, or credits that pass
 * the threshold just before the player queues something, do not flash a cue.
 */
export const CUE_DELAY_TICKS = TICKS_PER_SECOND;

/**
 * Picks the one step to show (#607 review). Presentation only: it is kept by
 * the panel, outside the game state, and depends only on the ticks and steps
 * it is given, so the same sequence always gives the same cues.
 *
 * Each step keeps the tick it opened (#775). The cue is the first step, in
 * match order, that has been open for at least `CUE_DELAY_TICKS`:
 *
 * - A step that opens only for a moment never shows.
 * - A shown step disappears on the first update where it is no longer open,
 *   so a cue clears as soon as the player acts on it, and a step that was
 *   already waiting behind it takes over in the same update.
 * - A newly opened earlier step replaces the shown one only once it has been
 *   open for the delay; until then the current cue stays, so the box never
 *   empties between two steps.
 */
export class NextStepCue {
  /** The tick each currently open step opened at. */
  private readonly openSince = new Map<NextStepId, number>();
  private lastUpdate = -1;
  private attacked = false;
  private lastTick = -1;

  /**
   * Keeps the Attack step done for the rest of the match once the player has
   * launched one (#758 review). Units go idle when an attack-move arrives, and
   * the counter should not drop back and ask again for something already done.
   * The other steps are ongoing chores (an idle Harvester, credits piling up),
   * so they may open again. A clock that went back means a new match.
   */
  remember(tick: number, steps: readonly NextStep[]): NextStep[] {
    if (tick < this.lastTick) this.attacked = false;
    this.lastTick = tick;
    if (steps.some((step) => step.id === "attack" && step.done))
      this.attacked = true;
    if (!this.attacked) return [...steps];
    return steps.map((step) =>
      step.id === "attack" && !step.done
        ? { ...step, done: true, detail: "You've launched an attack." }
        : step,
    );
  }

  update(tick: number, steps: readonly NextStep[]): NextStep | null {
    // A clock that went back means a new match: every step starts waiting again.
    if (tick < this.lastUpdate) this.openSince.clear();
    this.lastUpdate = tick;
    for (const step of steps)
      if (step.done) this.openSince.delete(step.id);
      else if (!this.openSince.has(step.id)) this.openSince.set(step.id, tick);
    return (
      steps.find(
        (step) =>
          !step.done && tick - this.openSince.get(step.id)! >= CUE_DELAY_TICKS,
      ) ?? null
    );
  }

  /**
   * Drops the waiting times, so every open step waits the full delay again
   * (the cue was hidden in Settings). Keeps what this match has done.
   */
  clearCandidate(): void {
    this.openSince.clear();
    this.lastUpdate = -1;
  }

  /** Forgets everything, for a new match or when no match is running. */
  reset(): void {
    this.clearCandidate();
    this.attacked = false;
    this.lastTick = -1;
  }
}

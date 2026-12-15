import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerCommand,
} from "@bac/shared";
import {
  airstrikeDrops,
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  hasWeapon,
  TARGET_RULES,
  UNIT_KINDS,
} from "@bac/content";
import {
  airstrikeAvailability,
  buildReadiness,
  canObserve,
  createGame,
  headquarters,
  validateCommand,
} from "@bac/simulation";

/** The guided first match's steps, in the order they are taught (#182). */
export const TUTORIAL_STEPS = [
  "gather",
  "train",
  "build",
  "scout",
  "attack",
  "airstrike",
] as const;
export type TutorialStep = (typeof TUTORIAL_STEPS)[number];

const cheapest = <K extends keyof typeof DEFINITIONS>(kinds: readonly K[]) =>
  [...kinds].sort((a, b) => DEFINITIONS[a].cost - DEFINITIONS[b].cost)[0]!;

/**
 * What the tutorial teaches with, read from content so the steps and their
 * text follow when units, buildings or prices change: the unit kind that
 * gathers, the cheapest armed unit to train, and the cheapest armed defense.
 */
export const TUTORIAL_KINDS = {
  harvester: UNIT_KINDS.find((k) => DEFINITIONS[k].behavior === "harvest")!,
  unit: cheapest(
    UNIT_KINDS.filter(
      (k) =>
        DEFINITIONS[k].behavior === "combat" &&
        hasWeapon(k) &&
        // The lesson's attack needs a weapon that hits any enemy, so not a
        // specialist such as the RPG Soldier or the Attack Dog (#423).
        !TARGET_RULES[k],
    ),
  ),
  building: cheapest(
    CONSTRUCTIBLE_KINDS.filter(
      (kind) => DEFINITIONS[kind].behavior === "defense",
    ),
  ),
};

/**
 * The tutorial's money is unlimited: the player's credits are topped back up
 * to this after every tick while it runs, so no step ever waits on income.
 * Shown to the player as "Unlimited".
 */
export const TUTORIAL_CREDITS = 100_000;

/** What an ordinary match starts with; credits return to it after the tutorial. */
export const ORDINARY_CREDITS = createGame().players[0].credits;

/**
 * How much faster time runs while a unit trains, a building goes up or the
 * enemy walks into view in the tutorial: the same ticks, sooner, so new
 * players are not kept waiting.
 */
export const TUTORIAL_FAST_FORWARD = 4;

/** New tiles a scouting order must discover to finish the scout step. */
export const SCOUT_TILES = 20;

/** A new tutorial match: an ordinary skirmish start with tutorial credits. */
export function createTutorialGame(
  battlefield?: Parameters<typeof createGame>[1],
): GameState {
  const state = createGame(undefined, battlefield);
  state.players[0].credits = TUTORIAL_CREDITS;
  return state;
}

const HUMAN = 0,
  OPPONENT = 1;

const explored = (state: Readonly<GameState>) =>
  state.explored[HUMAN].reduce((sum, tile) => sum + tile, 0);

/** The player's own orders still waiting to run at the next tick. */
const pending = (state: Readonly<GameState>): PlayerCommand[] =>
  state.commands.filter((c) => c.playerId === HUMAN);

/** The player's finished buildings, not counting the headquarters. */
const finishedBuildings = (state: Readonly<GameState>) =>
  state.entities.filter(
    (e) =>
      e.owner === HUMAN &&
      e.kind !== "headquarters" &&
      !DEFINITIONS[e.kind].movement &&
      e.construction === 0,
  ).length;

const isArmed = (e: Entity) =>
  DEFINITIONS[e.kind].behavior === "combat" && hasWeapon(e.kind);

const isFighter = (e: Entity) =>
  e.owner === HUMAN && DEFINITIONS[e.kind].behavior === "combat";

/** The opponent's living armed units; it trains none during the tutorial. */
const armedOpponents = (state: Readonly<GameState>) =>
  state.entities.filter(
    (e) => e.owner === OPPONENT && isArmed(e) && e.health > 0,
  ).length;

/**
 * Directs a guided first match in strict order. For each step the battlefield
 * holds still (no ticks run) until the player gives that step's order; then
 * the match runs until the order's result happens in the game state, and the
 * next step begins and holds again. Orders are ordinary commands submitted
 * by the player, so they are validated and applied like in any match; the
 * tutorial only decides when time runs.
 *
 * A goal the player already reached earlier in the tutorial (a unit trained
 * while the Harvester was still out, say) completes its step as soon as the
 * step comes up, so nothing has to be done twice.
 *
 * The opponent is passive during the tutorial except for one of its armed
 * units, which the attack step sends toward the player's nearest fighter with
 * ordinary legal commands and stops in view. Once every step is done the tutorial is over:
 * nothing holds and the match loop hands the opponent back to its ordinary
 * strategy.
 *
 * The match loop asks `holding` before every tick and runs no tick while it
 * is true, gets the opponent's commands from `commands`, and calls `update`
 * after every tick.
 *
 * Progress lives here, not in the game state, so a tutorial is not continued
 * from a snapshot; restarting starts the tutorial again.
 */
export class Tutorial {
  private index = 0;
  private orderSeen = false;
  private walkerId: number | null = null;
  private walkerStopped = false;
  /** Goals reached so far, in any order. */
  private readonly achieved = new Set<TutorialStep>();
  private readonly startTick: number;
  private readonly startBuildings: number;
  private readonly startArmed: number;
  /** Explored tiles when the player first sent fighters out, if yet. */
  private scoutFrom: number | null = null;
  private strikeSeen = false;

  constructor(state: Readonly<GameState>) {
    this.startTick = state.tick;
    this.startBuildings = finishedBuildings(state);
    this.startArmed = armedOpponents(state);
    this.begin(state);
  }

  /** The current step, or null once the tutorial is complete. */
  get step(): TutorialStep | null {
    return TUTORIAL_STEPS[this.index] ?? null;
  }

  /** How many steps are complete. */
  get completed(): number {
    return this.index;
  }

  /** Whether the current step's order was given and runs to its result. */
  get running(): boolean {
    return this.orderSeen;
  }

  /**
   * Real-time speed for the match loop: training and construction once
   * ordered, and the enemy's walk into view, run `TUTORIAL_FAST_FORWARD`
   * times faster. The simulation runs the same ticks either way.
   */
  get speed(): number {
    const waitingToBuild =
      this.orderSeen && (this.step === "train" || this.step === "build");
    // On a large map the enemy can have far to walk before it is in view.
    const approaching =
      this.step === "attack" && this.walkerId !== null && !this.walkerStopped;
    return waitingToBuild || approaching ? TUTORIAL_FAST_FORWARD : 1;
  }

  /** The enemy unit the attack step targets, once it has been sent. */
  get walker(): number | null {
    return this.walkerId;
  }

  /**
   * Whether the battlefield must hold still, waiting for this step's order.
   * The attack step first runs until its enemy Sentinel is in view. Once the
   * order is seen it is remembered, so the step then runs to its result.
   */
  holding(state: Readonly<GameState>): boolean {
    this.noteScouting(state);
    if (state.outcome !== "playing" || this.step === null || this.orderSeen)
      return false;
    if (this.step === "attack" && !this.walkerStopped) return false;
    if (this.orderGiven(state)) {
      this.orderSeen = true;
      return false;
    }
    // Holding still while the order is impossible would freeze the match for
    // good, since only time brings income, cooldowns and new units.
    return this.blocked(state) === null;
  }

  /**
   * Why the current step's order cannot be given right now, using the same
   * checks as the game's own commands, or null when it can. While blocked,
   * time runs instead of holding.
   */
  blocked(state: Readonly<GameState>): string | null {
    const own = state.entities.filter((e) => e.owner === HUMAN);
    const hq = headquarters(state, HUMAN);
    const reason = (result: { ok: boolean; reason?: string }) =>
      result.ok ? null : (result.reason ?? "Not possible yet.");
    switch (this.step) {
      case "gather":
        return own.some((e) => DEFINITIONS[e.kind].behavior === "harvest")
          ? null
          : `No ${DEFINITIONS[TUTORIAL_KINDS.harvester].name} to send.`;
      case "train":
        return hq
          ? reason(
              validateCommand(state as GameState, {
                type: "produce",
                playerId: HUMAN,
                tick: state.tick,
                headquartersId: hq.id,
                kind: TUTORIAL_KINDS.unit,
              }),
            )
          : "No headquarters.";
      case "build":
        return reason(buildReadiness(state, HUMAN, TUTORIAL_KINDS.building));
      case "scout":
      case "attack":
        return own.some(isFighter) ? null : "No fighters to send.";
      case "airstrike":
        return hq
          ? reason(airstrikeAvailability(state as GameState, HUMAN, hq.id))
          : "No headquarters.";
      default:
        return null;
    }
  }

  /** The opponent's commands for this tick: only the attack step's walker. */
  commands(state: Readonly<GameState>): GameCommand[] {
    if (this.step !== "attack" || this.walkerId === null || this.walkerStopped)
      return [];
    const walker = state.entities.find((e) => e.id === this.walkerId);
    if (!walker) return [];
    const base = { playerId: OPPONENT, tick: state.tick } as const;
    // Stop once clearly in view: seen, and one tile beyond the weapon reach
    // of the player's nearest armed unit, so nobody fires before the order.
    const near = state.entities.some(
      (e) =>
        isFighter(e) &&
        Math.hypot(e.x - walker.x, e.y - walker.y) <=
          (DEFINITIONS[e.kind].weapon?.range ?? 0) + TILE,
    );
    if (canObserve(state, HUMAN, walker) && near) {
      this.walkerStopped = true;
      return [{ ...base, type: "stop", entityIds: [walker.id] }];
    }
    if (walker.order.type !== "move") {
      // Head for the player's nearest fighter (or, with none, headquarters),
      // so the two sides meet on any map instead of near the base defenses.
      const distance = (e: Entity) =>
        Math.hypot(e.x - walker.x, e.y - walker.y);
      const target =
        state.entities
          .filter(isFighter)
          .sort((a, b) => distance(a) - distance(b) || a.id - b.id)[0] ??
        headquarters(state, HUMAN);
      if (!target) return [];
      return [
        {
          ...base,
          type: "move",
          entityIds: [walker.id],
          destination: { x: target.x, y: target.y },
        },
      ];
    }
    return [];
  }

  /**
   * Call after every tick: records the goals reached, then completes the
   * current step, and any following ones already reached.
   */
  update(state: GameState): void {
    // Unlimited money while the tutorial runs.
    if (this.step !== null)
      state.players[HUMAN].credits = Math.max(
        state.players[HUMAN].credits,
        TUTORIAL_CREDITS,
      );
    const happened = (type: GameState["events"][number]["type"]) =>
      state.events.some(
        (e) => e.type === type && e.owner === HUMAN && e.tick >= this.startTick,
      );
    if (happened("delivered")) this.achieved.add("gather");
    if (happened("produced")) this.achieved.add("train");
    if (finishedBuildings(state) > this.startBuildings)
      this.achieved.add("build");
    if (
      this.scoutFrom !== null &&
      explored(state) >= this.scoutFrom + SCOUT_TILES
    )
      this.achieved.add("scout");
    if (armedOpponents(state) < this.startArmed) this.achieved.add("attack");
    const strikes = state.airstrikes.filter((a) => a.owner === HUMAN);
    if (strikes.length) this.strikeSeen = true;
    // A strike counts once its last missile has landed; the plane may still
    // be flying off.
    if (
      (this.strikeSeen && !strikes.length) ||
      strikes.some(
        (a) =>
          state.tick - a.startTick >=
          Math.max(
            ...airstrikeDrops(a, state.map.width).map((d) => d.impactAge),
          ),
      )
    )
      this.achieved.add("airstrike");
    while (this.step !== null && this.achieved.has(this.step)) {
      this.index++;
      this.begin(state);
      // The tutorial's grants end with it: ordinary money from here on.
      if (this.step === null) state.players[HUMAN].credits = ORDINARY_CREDITS;
    }
  }

  /** Scouting counts from the first order sending fighters out. */
  private noteScouting(state: Readonly<GameState>): void {
    if (this.scoutFrom !== null) return;
    const fighters = new Set(state.entities.filter(isFighter).map((e) => e.id));
    if (
      pending(state).some(
        (c) =>
          (c.type === "move" || c.type === "attack-move") &&
          c.entityIds.some((id) => fighters.has(id)),
      )
    )
      this.scoutFrom = explored(state);
  }

  private begin(state: Readonly<GameState>): void {
    this.orderSeen = false;
    if (this.step === "attack") {
      const walker = state.entities
        .filter((e) => e.owner === OPPONENT && isArmed(e))
        .sort((a, b) => a.id - b.id)[0];
      this.walkerId = walker?.id ?? null;
      this.walkerStopped = false;
    }
  }

  private orderGiven(state: Readonly<GameState>): boolean {
    const orders = pending(state);
    const has = (...types: PlayerCommand["type"][]) =>
      orders.some((c) => types.includes(c.type));
    const own = state.entities.filter((e) => e.owner === HUMAN);
    switch (this.step) {
      case "gather": {
        const harvesters = new Set(
          own
            .filter((e) => DEFINITIONS[e.kind].behavior === "harvest")
            .map((e) => e.id),
        );
        return orders.some(
          (c) =>
            c.type === "harvest" ||
            c.type === "return-cargo" ||
            ("entityIds" in c && c.entityIds.some((id) => harvesters.has(id))),
        );
      }
      case "train":
        return (
          has("produce") ||
          own.some((e) => e.kind === "headquarters" && e.queue.length > 0)
        );
      case "build":
        return (
          has("build") ||
          own.some((e) => !DEFINITIONS[e.kind].movement && e.construction > 0)
        );
      case "scout": {
        const fighters = new Set(own.filter(isFighter).map((e) => e.id));
        return orders.some(
          (c) =>
            (c.type === "move" || c.type === "attack-move") &&
            c.entityIds.some((id) => fighters.has(id)),
        );
      }
      case "attack":
        return has("attack", "attack-move");
      case "airstrike":
        return (
          has("airstrike") || state.airstrikes.some((a) => a.owner === HUMAN)
        );
      default:
        return false;
    }
  }
}

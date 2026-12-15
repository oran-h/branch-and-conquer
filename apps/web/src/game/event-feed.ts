import {
  TICKS_PER_SECOND,
  type EntityKind,
  type GameState,
  type Point,
  type UpgradeKind,
} from "@bac/shared";
import {
  DEFINITIONS,
  HARVEST_CAPACITY,
  UPGRADES,
  UPGRADE_KINDS,
  tileCenter,
} from "@bac/content";
import { formatMatchTime } from "../ui/match-summary";

/** Lines shown at once, newest first. */
export const FEED_VISIBLE = 4;
/** Lines remembered; older ones are dropped. */
export const FEED_KEEP = 20;
/** A line fades after this many simulation ticks (30 s of game time). */
export const FEED_TTL_TICKS = 30 * TICKS_PER_SECOND;
/** Harvester deliveries closer together than this share one line (10 s). */
export const DELIVERY_MERGE_TICKS = 10 * TICKS_PER_SECOND;

/** Give the player up to two standard loads to plan the next route. */
const LOW_CRYSTAL_AMOUNT = 2 * HARVEST_CAPACITY;

export type FeedKind =
  | "unit-lost"
  | "building-lost"
  | "building-finished"
  | "building-captured"
  | "credits-stolen"
  | "smoke-screen"
  | "iron-curtain"
  | "unit-produced"
  | "under-attack"
  | "research"
  | "delivery"
  | "crystal-low"
  | "enemy-destroyed";

export interface FeedLine {
  id: number;
  /** Simulation tick of the latest event the line stands for. */
  tick: number;
  kind: FeedKind;
  text: string;
  /** Where it happened, in world units. The camera jumps here on click. */
  at: Point;
  /** Merged deliveries only. */
  count?: number;
  amount?: number;
}

interface Known {
  owner: 0 | 1;
  kind: EntityKind;
  construction: number;
}

const name = (kind: EntityKind | undefined, fallback: string) =>
  kind ? DEFINITIONS[kind].name : fallback;

const isBuildingKind = (kind: EntityKind) =>
  DEFINITIONS[kind].category === "building";

/** "00:42 Sentinel lost": the label the sidebar shows for a line. */
export function feedLabel(line: Pick<FeedLine, "tick" | "text">): string {
  return `${formatMatchTime(line.tick)} ${line.text}`;
}

function deliveryText(amount: number, count: number): string {
  return `Harvester delivered${amount > 0 ? ` ◆${amount}` : ""}${count > 1 ? ` ×${count}` : ""}`;
}

/**
 * Keeps the player's event feed. It reads only the observation of player 0
 * (`observe(state, 0)`), once per simulation tick after the step, so an event
 * on ground the player does not see at the time never reaches it (#358):
 * observe has already removed it, and the kind of an enemy that died is
 * remembered only from earlier observations. Browser presentation state; it
 * never enters the game state, commands or snapshots.
 */
export class EventFeed {
  private lines: FeedLine[] = [];
  private known = new Map<number, Known>();
  private researched = new Set<UpgradeKind>();
  private warnedDeposits = new Set<number>();
  private primed = false;
  private nextId = 1;
  private readonly listeners = new Set<(line: Readonly<FeedLine>) => void>();

  /**
   * Calls `listener` with every new line (not a merged delivery update), so
   * other presentation, such as the voice announcer, reuses the feed's
   * fog-safe detection. Returns an unsubscribe. Survives `reset`.
   */
  subscribe(listener: (line: Readonly<FeedLine>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Records the events of the tick just stepped. `state` must be observed. */
  record(state: Readonly<GameState>): void {
    // Once the match ends `observe` reveals everything, so nothing is added.
    if (state.outcome !== "playing") return;
    const tick = state.tick - 1;
    if (this.primed) {
      for (const e of state.events) {
        if (e.tick !== tick) continue;
        if (e.type === "destroyed")
          this.destroyed(
            e.entityId,
            e.owner,
            e.from,
            tick,
            state.events.some(
              (c) =>
                c.type === "crushed" &&
                c.entityId === e.entityId &&
                c.tick === tick,
            ),
          );
        else if (e.type === "produced" && e.owner === 0) {
          const unit = state.entities.find(
            (entity) => entity.id === e.entityId,
          );
          this.add("unit-produced", tick, e.from, {
            text: `${name(unit?.kind, "Unit")} produced`,
          });
        } else if (e.type === "delivered" && e.owner === 0)
          this.delivered(e.amount ?? 0, e.from, tick);
        // A Thief's theft (#830), told to both sides at the Refinery.
        else if (e.type === "credits-stolen")
          this.add("credits-stolen", tick, e.to, {
            text:
              e.owner === 0
                ? `Thief stole ${e.amount} credits`
                : `A Thief stole ${e.amount} credits from your Refinery`,
          });
        else if (e.type === "crystal-pickup" && e.owner === 0)
          this.warnLowCrystal(state, e.to, tick);
      }
      // A Smoke Screen laid on the tick just stepped (#630): public, so both
      // sides hear of the other's too.
      for (const screen of state.smokeScreens)
        if (screen.startTick === tick)
          this.add(
            "smoke-screen",
            tick,
            tileCenter(screen.tileX, screen.tileY),
            {
              text:
                screen.owner === 0
                  ? "Smoke Screen laid"
                  : "Enemy Smoke Screen laid",
            },
          );
      // Likewise an Iron Curtain cast on the tick just stepped (#810).
      for (const curtain of state.ironCurtains)
        if (curtain.startTick === tick)
          this.add(
            "iron-curtain",
            tick,
            tileCenter(curtain.tileX, curtain.tileY),
            {
              text:
                curtain.owner === 0
                  ? "Iron Curtain cast"
                  : "Enemy Iron Curtain cast",
            },
          );
      for (const entity of state.entities) {
        const before = this.known.get(entity.id);
        // Both ends of a capture were observed, so this tells only what the
        // player saw; a building that left the observation adds no line.
        if (
          before &&
          before.owner !== entity.owner &&
          isBuildingKind(entity.kind)
        )
          this.add("building-captured", tick, entity, {
            text:
              entity.owner === 0
                ? `Enemy ${name(entity.kind, "building")} captured`
                : `${name(entity.kind, "Building")} captured by the enemy`,
          });
        if (
          before?.owner === 0 &&
          before.construction > 0 &&
          entity.construction === 0
        )
          this.add("building-finished", tick, entity, {
            text: `${name(entity.kind, "Building")} finished`,
          });
      }
    }
    const hq = state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    );
    for (const upgrade of UPGRADE_KINDS) {
      const ready = state.players[0].upgrades[upgrade];
      if (ready === undefined || ready > state.tick) continue;
      if (this.researched.has(upgrade)) continue;
      this.researched.add(upgrade);
      if (this.primed && hq)
        this.add("research", tick, hq, {
          text: `${UPGRADES[upgrade].name} researched`,
        });
    }
    this.known.clear();
    for (const e of state.entities)
      this.known.set(e.id, {
        owner: e.owner,
        kind: e.kind,
        construction: e.construction,
      });
    this.primed = true;
  }

  /** Victim-only damage warning, rate-limited near the same position. */
  attack(
    victim: Readonly<Point & { kind: EntityKind; health: number }>,
    tick: number,
  ): void {
    if (victim.health <= 0) return;
    const recent = this.lines.some(
      (line) =>
        line.kind === "under-attack" &&
        tick - line.tick < DELIVERY_MERGE_TICKS &&
        Math.hypot(line.at.x - victim.x, line.at.y - victim.y) < 3000,
    );
    if (!recent)
      this.add("under-attack", tick, victim, {
        text: `${name(victim.kind, "Unit")} under attack`,
      });
  }

  private destroyed(
    id: number,
    owner: 0 | 1,
    at: Point,
    tick: number,
    crushed = false,
  ): void {
    const known = this.known.get(id);
    if (owner === 0) {
      if (known?.kind === "headquarters") return;
      if (known && isBuildingKind(known.kind))
        this.add("building-lost", tick, at, {
          text: `${name(known.kind, "Building")} destroyed`,
        });
      else
        this.add("unit-lost", tick, at, {
          text: `${name(known?.kind, "Unit")} ${crushed ? "crushed by a Tank" : "lost"}`,
        });
    } else if (known?.kind !== "headquarters")
      this.add("enemy-destroyed", tick, at, {
        text: `Enemy ${name(known?.kind, "unit")} ${crushed ? "crushed by a Tank" : "destroyed"}`,
      });
  }

  private warnLowCrystal(
    state: Readonly<GameState>,
    at: Point,
    tick: number,
  ): void {
    // The pickup target is the deposit center. Only use deposits in the
    // player's observation, even if the event itself was visible.
    const deposit = state.map.deposits.find(
      (deposit) => !deposit.salvage && deposit.x === at.x && deposit.y === at.y,
    );
    if (
      !deposit ||
      deposit.amount <= 0 ||
      deposit.amount > LOW_CRYSTAL_AMOUNT ||
      this.warnedDeposits.has(deposit.id)
    )
      return;
    this.warnedDeposits.add(deposit.id);
    this.add("crystal-low", tick, deposit, {
      text: "Crystal patch nearly depleted",
    });
  }

  private delivered(amount: number, at: Point, tick: number): void {
    const last = this.lines.at(-1);
    if (last?.kind === "delivery" && tick - last.tick < DELIVERY_MERGE_TICKS) {
      last.amount = (last.amount ?? 0) + amount;
      last.count = (last.count ?? 1) + 1;
      last.tick = tick;
      last.text = deliveryText(last.amount, last.count);
      return;
    }
    this.add("delivery", tick, at, {
      text: deliveryText(amount, 1),
      amount,
      count: 1,
    });
  }

  private add(
    kind: FeedKind,
    tick: number,
    at: Point,
    detail: Pick<FeedLine, "text" | "amount" | "count">,
  ): void {
    const line: FeedLine = {
      id: this.nextId++,
      tick,
      kind,
      at: { x: at.x, y: at.y },
      ...detail,
    };
    this.lines.push(line);
    if (this.lines.length > FEED_KEEP)
      this.lines.splice(0, this.lines.length - FEED_KEEP);
    for (const listener of this.listeners) listener(line);
  }

  /** Bounded, observed events for the current session, newest first. */
  history(): FeedLine[] {
    return this.lines.slice().reverse();
  }

  /** The lines to show at `tick`, newest first. */
  visible(tick: number): FeedLine[] {
    return this.lines
      .filter((l) => tick - l.tick < FEED_TTL_TICKS)
      .slice(-FEED_VISIBLE)
      .reverse();
  }

  reset(): void {
    this.lines = [];
    this.known.clear();
    this.researched.clear();
    this.warnedDeposits.clear();
    this.primed = false;
    this.nextId = 1;
  }
}

export const eventFeed = new EventFeed();

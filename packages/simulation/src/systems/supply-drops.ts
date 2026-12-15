import type { GameState, PlayerId, SupplyDrop } from "@bac/shared";
import {
  DEFAULT_BATTLEFIELD,
  DEFINITIONS,
  HEALING_CRATE,
  SUPPLY_DROP,
  isBattlefieldId,
  tileCenter,
  validateRandomSupplySites,
} from "@bac/content";
import { supplyDropSite } from "../supply-drop-site";
import { event } from "../events";
import { playerSlot } from "../geometry";

export type SupplyDropPhase =
  | { phase: "none" }
  | { phase: "announced"; ticksRemaining: number }
  | { phase: "landed"; ticksRemaining: number };

/** Whether the step processing `tick` announces a crate. */
function announces(tick: number): boolean {
  const landing = tick + SUPPLY_DROP.noticeTicks - SUPPLY_DROP.firstLandTick;
  return landing >= 0 && landing % SUPPLY_DROP.intervalTicks === 0;
}

/** The drop number (0 is the first) of the crate landing on `landTick`. */
const dropIndex = (landTick: number) =>
  (landTick - SUPPLY_DROP.firstLandTick) / SUPPLY_DROP.intervalTicks;

/** What a crate gives: credits, or healing for every `HEALING_CRATE.every`-th one. */
export type SupplyDropKind = "credits" | "healing";

/**
 * The crate's kind follows from its landing tick alone (#421), so it needs
 * no saved field: the 2nd, 4th, 6th... crate heals. It is public from the
 * announcement on, like the site.
 */
export function supplyDropKind(
  drop: Pick<SupplyDrop, "landTick">,
): SupplyDropKind {
  return dropIndex(drop.landTick) % HEALING_CRATE.every ===
    HEALING_CRATE.every - 1
    ? "healing"
    : "credits";
}

export type SupplyDropContest = "none" | "neutral" | "contested" | PlayerId;

/**
 * Which sides have a living combat unit inside the capture radius, indexed
 * by player. Harvesters and buildings never count. Uses integer squared
 * distances from the site's tile centre. The capture system and
 * `supplyDropContest` both read the ring through this one rule.
 */
function ringPresence(
  state: Readonly<GameState>,
  drop: SupplyDrop,
): [boolean, boolean] {
  const centre = tileCenter(drop.tileX, drop.tileY);
  const limit = SUPPLY_DROP.radius * SUPPLY_DROP.radius;
  const present: [boolean, boolean] = [false, false];
  for (const entity of state.entities) {
    if (
      entity.health <= 0 ||
      entity.tunnel ||
      DEFINITIONS[entity.kind].behavior !== "combat"
    )
      continue;
    const dx = entity.x - centre.x,
      dy = entity.y - centre.y;
    if (dx * dx + dy * dy <= limit) {
      if (entity.owner === 0) present[0] = true;
      else if (entity.owner === 1) present[1] = true;
      else throw new Error("Invalid player id");
    }
  }
  return present;
}

/**
 * The single side with a living combat unit inside the capture radius, or
 * null when nobody or both sides are there.
 */
function soleHolder(state: GameState, drop: SupplyDrop): PlayerId | null {
  const present = ringPresence(state, drop);
  if (present[0] === present[1]) return null;
  return present[0] ? 0 : 1;
}

/**
 * Announces, captures and expires supply crates for the tick being
 * processed. Runs after combat so a unit destroyed this tick neither
 * captures nor blocks.
 */
export function resolveSupplyDrops(state: GameState): void {
  if (state.mode === "naval" || state.mode === "laboratory") return;
  const tick = state.tick;
  let drop = state.supplyDrop;
  if (drop && tick >= drop.landTick + SUPPLY_DROP.lifetimeTicks) {
    state.supplyDrop = drop = null;
  }
  if (!drop && announces(tick)) {
    const landTick = tick + SUPPLY_DROP.noticeTicks;
    const site = supplyDropSite(state.seed, dropIndex(landTick), state.map);
    state.supplyDrop = drop = {
      tileX: site.tileX,
      tileY: site.tileY,
      landTick,
      holder: null,
      progress: 0,
    };
  }
  if (!drop || tick < drop.landTick) return;
  const holder = soleHolder(state, drop);
  if (holder === null) {
    drop.holder = null;
    drop.progress = 0;
    return;
  }
  drop.progress = holder === drop.holder ? drop.progress + 1 : 1;
  drop.holder = holder;
  if (drop.progress < SUPPLY_DROP.captureTicks) return;
  if (supplyDropKind(drop) === "healing") healAround(state, drop, holder);
  else playerSlot(state.players, holder).credits += SUPPLY_DROP.reward;
  state.supplyDrop = null;
}

/**
 * A captured healing crate: each living combat unit of `owner` within
 * `HEALING_CRATE.radius` of the site's tile centre gains `amount` health,
 * up to its maximum. The same units that can capture a crate (combat
 * behavior, not in a tunnel) are eligible, so buildings and Harvesters are
 * never healed. It runs once, on the capturing tick.
 */
function healAround(state: GameState, drop: SupplyDrop, owner: PlayerId): void {
  const centre = tileCenter(drop.tileX, drop.tileY);
  const limit = HEALING_CRATE.radius * HEALING_CRATE.radius;
  for (const entity of state.entities) {
    if (
      entity.owner !== owner ||
      entity.health <= 0 ||
      entity.health >= entity.maxHealth ||
      entity.tunnel ||
      DEFINITIONS[entity.kind].behavior !== "combat"
    )
      continue;
    const dx = entity.x - centre.x,
      dy = entity.y - centre.y;
    if (dx * dx + dy * dy > limit) continue;
    entity.health = Math.min(
      entity.maxHealth,
      entity.health + HEALING_CRATE.amount,
    );
    event(state, "heal", entity, entity);
  }
}

/** The crate's phase and the ticks left until it lands or expires. */
export function supplyDropPhase(state: Readonly<GameState>): SupplyDropPhase {
  const drop = state.supplyDrop;
  if (!drop) return { phase: "none" };
  if (state.tick < drop.landTick)
    return { phase: "announced", ticksRemaining: drop.landTick - state.tick };
  return {
    phase: "landed",
    ticksRemaining: drop.landTick + SUPPLY_DROP.lifetimeTicks - state.tick,
  };
}

/**
 * Who is in the capture ring of a landed crate: "none" without a landed
 * crate, "neutral" with nobody there, "contested" with both sides there, or
 * the single side that is there. Reads the state without changing it; the
 * client shows it so the crate's state is readable without colour.
 */
export function supplyDropContest(
  state: Readonly<GameState>,
): SupplyDropContest {
  const drop = state.supplyDrop;
  if (!drop || state.tick < drop.landTick) return "none";
  const present = ringPresence(state, drop);
  if (present[0] && present[1]) return "contested";
  if (present[0]) return 0;
  if (present[1]) return 1;
  return "neutral";
}

/** The keys of a `SupplyDrop` record in a snapshot. */
const RECORD_KEYS = ["tileX", "tileY", "landTick", "holder", "progress"];

const whole = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * Fills in no crate for snapshots made before supply drops and rejects a
 * present record that the simulation could not have produced.
 */
export function restoreSupplyDrop(state: GameState): void {
  // Drop sites are looked up by battlefield on every tick, so a snapshot of
  // a battlefield with no supply sites is rejected even without a crate.
  const battlefield: unknown = state.map.id ?? DEFAULT_BATTLEFIELD;
  if (!isBattlefieldId(battlefield))
    throw new Error("Invalid battlefield in snapshot");
  if (battlefield === "random") {
    try {
      validateRandomSupplySites(state.map);
    } catch {
      throw new Error("Invalid battlefield in snapshot");
    }
  } else if (Object.hasOwn(state.map, "supplySites")) {
    throw new Error("Invalid battlefield in snapshot");
  }
  if (!Object.hasOwn(state, "supplyDrop")) {
    state.supplyDrop = null;
    return;
  }
  const drop: unknown = state.supplyDrop;
  if (drop === null) return;
  const invalid = () => new Error("Invalid supply drop in snapshot");
  if (typeof drop !== "object" || Array.isArray(drop)) throw invalid();
  // Exactly the record's five keys; anything else is not a crate the
  // simulation wrote.
  const keys = Object.keys(drop);
  if (
    keys.length !== RECORD_KEYS.length ||
    !RECORD_KEYS.every((key) => Object.hasOwn(drop, key))
  )
    throw invalid();
  const { tileX, tileY, landTick, holder, progress } = drop as Record<
    string,
    unknown
  >;
  const scheduled = (landTick: number) => {
    // The site is a hash of the seed, so it must be a seed `createGame` sets.
    const seed: unknown = state.seed;
    if (!whole(seed) || seed > 0xffffffff) return false;
    const site = supplyDropSite(seed, dropIndex(landTick), state.map);
    return site.tileX === tileX && site.tileY === tileY;
  };
  if (
    !whole(tileX) ||
    !whole(tileY) ||
    tileX >= state.map.width ||
    tileY >= state.map.height ||
    !whole(landTick) ||
    landTick < SUPPLY_DROP.firstLandTick ||
    (landTick - SUPPLY_DROP.firstLandTick) % SUPPLY_DROP.intervalTicks !== 0 ||
    // Exactly the tile the schedule gives the drop landing on `landTick`.
    !scheduled(landTick) ||
    // Announced on an earlier tick and not yet cleared by expiry.
    state.tick <= landTick - SUPPLY_DROP.noticeTicks ||
    state.tick > landTick + SUPPLY_DROP.lifetimeTicks ||
    (holder !== null && holder !== 0 && holder !== 1) ||
    !whole(progress) ||
    progress >= SUPPLY_DROP.captureTicks ||
    progress > Math.max(0, state.tick - landTick) ||
    (holder === null) !== (progress === 0)
  )
    throw invalid();
}

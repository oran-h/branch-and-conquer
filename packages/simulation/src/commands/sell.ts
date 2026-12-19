import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import { DEFINITIONS, SELL_REFUND_RATIO } from "@bac/content";
import { objectivesEnabled } from "../systems/objectives";
import { authorizedBuildTiles } from "../buildings/authorization";
import { headquarters } from "../entities";
import { tileOf } from "../buildings/occupancy";
import { productionRefund } from "../systems/production";

type SellCommand = Extract<GameCommand, { type: "sell" }>;

/** What selling a selection would do now; the Sell button shows this. */
export interface SellSummary {
  /** The sellable ids, in selection order. */
  ids: number[];
  /** Credits the sale would return. */
  refund: number;
  /** Crystals carried by the sellable Harvesters, which are not credited. */
  cargoLost: number;
  /** Why nothing can be sold; set only when `ids` is empty. */
  reason?: string;
}

/**
 * Credits returned for selling `entity`: a fixed share of its price, scaled
 * by the health and shield it has left. A producer (a Port) also returns what
 * Cancel would for every queued unit (#518).
 */
export function sellRefund(entity: Entity): number {
  const def = DEFINITIONS[entity.kind];
  const left = Math.max(0, entity.health) + Math.max(0, entity.shield);
  const own = Math.floor(
    (def.cost * SELL_REFUND_RATIO * left) / (def.health + def.shield),
  );
  return entity.queue.reduce((sum, item) => sum + productionRefund(item), own);
}

/**
 * Whether `owner` may sell entity `id` now, with a reason when not. Shared
 * by validation, execution and the Sell button.
 */
export function sellCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  id: unknown,
): CommandResult {
  const entity = state.entities.find(
    (e) => e.id === id && e.owner === owner && e.health > 0,
  );
  if (!entity)
    return { ok: false, reason: "Select your own units or buildings." };
  if (entity.tunnel || entity.kind === "tunnel-entrance")
    return {
      ok: false,
      reason: "Tunnels and underground units cannot be sold.",
    };
  if (entity.kind === "headquarters")
    return { ok: false, reason: "The headquarters cannot be sold." };
  if (entity.construction > 0)
    return {
      ok: false,
      reason: "Use Cancel construction while it is being built.",
    };
  if (entity.repair) return { ok: false, reason: "Repair in progress." };
  // A loaded Troop Transport (#392) would take its squad down with it.
  if (entity.passengers?.length)
    return { ok: false, reason: "Unload passengers before selling." };
  if (entity.repairBay)
    return {
      ok: false,
      reason: "Wait until the vehicle inside is repaired before selling.",
    };
  const hq = headquarters(state, owner);
  if (!hq) return { ok: false, reason: "Your headquarters is required." };
  // Unified authorization: players may always sell their own buildings;
  // units may be sold within their HQ perimeter, controlled objective, or expansion anchor.
  if (DEFINITIONS[entity.kind].category !== "building") {
    const here = tileOf(entity);
    const zone = authorizedBuildTiles(state, owner, "turret");
    if (zone[here.tileY * state.map.width + here.tileX] !== 1)
      return {
        ok: false,
        reason: objectivesEnabled(state)
          ? "Units can only be sold within your headquarters perimeter or a controlled objective zone."
          : "Units can only be sold within your headquarters perimeter or an expansion zone.",
      };
  }
  return { ok: true };
}

/** Admission rules for a sell command: a well-formed list of sellable ids. */
export function validateSell(
  state: Readonly<GameState>,
  owner: PlayerId,
  entityIds: unknown,
): CommandResult {
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > 200 ||
    entityIds.some((id) => !Number.isSafeInteger(id)) ||
    new Set(entityIds).size !== entityIds.length
  )
    return { ok: false, reason: "Select your own units or buildings." };
  for (const id of entityIds) {
    const check = sellCheck(state, owner, id);
    if (!check.ok) return check;
  }
  return { ok: true };
}

/**
 * The sellable part of a selection, its refund and the cargo it would lose.
 * When nothing is sellable, the reason comes from the first candidate (an own,
 * living, finished entity other than the headquarters), because that is what
 * the player meant to sell; otherwise from the first rejected id.
 */
export function sellSummary(
  state: Readonly<GameState>,
  owner: PlayerId,
  selection: readonly number[],
): SellSummary {
  const summary: SellSummary = { ids: [], refund: 0, cargoLost: 0 };
  let reason: string | undefined;
  let candidateReason: string | undefined;
  for (const id of new Set(selection)) {
    const check = sellCheck(state, owner, id);
    if (!check.ok) {
      reason ??= check.reason;
      const entity = state.entities.find((e) => e.id === id);
      if (
        entity &&
        entity.owner === owner &&
        entity.health > 0 &&
        entity.kind !== "headquarters" &&
        entity.construction === 0
      )
        candidateReason ??= check.reason;
      continue;
    }
    const entity = state.entities.find((e) => e.id === id)!;
    summary.ids.push(id);
    summary.refund += sellRefund(entity);
    if (DEFINITIONS[entity.kind].behavior === "harvest")
      summary.cargoLost += entity.cargo;
  }
  if (!summary.ids.length)
    summary.reason =
      candidateReason ?? reason ?? "Select your own units or buildings.";
  return summary;
}

/**
 * Sells every id that is still sellable when the command runs, crediting
 * its refund. Stale ids are skipped. Selling is not a loss: it changes no
 * statistics, emits no event and deals no damage.
 */
export function sellEntities(state: GameState, command: SellCommand): void {
  const owner = command.playerId;
  const sold = new Set<Entity>();
  for (const id of new Set(command.entityIds)) {
    if (!sellCheck(state, owner, id).ok) continue;
    const entity = state.entities.find((e) => e.id === id)!;
    state.players[owner].credits += sellRefund(entity);
    sold.add(entity);
  }
  if (sold.size) state.entities = state.entities.filter((e) => !sold.has(e));
}

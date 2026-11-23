import type {
  CommandResult,
  Entity,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import { buildRadius, DEFINITIONS, SELL_REFUND_RATIO } from "@bac/content";
import { headquarters } from "../entities";
import { tileOf } from "../buildings/occupancy";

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
 * by the health and shield it has left.
 */
export function sellRefund(entity: Entity): number {
  const def = DEFINITIONS[entity.kind];
  const left = Math.max(0, entity.health) + Math.max(0, entity.shield);
  return Math.floor(
    (def.cost * SELL_REFUND_RATIO * left) / (def.health + def.shield),
  );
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
  const hq = headquarters(state, owner);
  if (!hq) return { ok: false, reason: "Your headquarters is required." };
  // Refineries can be sold where they operate, including beyond the HQ radius.
  if (entity.kind === "refinery") return { ok: true };
  // The same tile distance as the construction radius (siteCheck).
  const home = tileOf(hq);
  const here = tileOf(entity);
  if (
    Math.hypot(here.tileX - home.tileX, here.tileY - home.tileY) >
    buildRadius(entity.kind)
  )
    return { ok: false, reason: "Too far from your headquarters." };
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

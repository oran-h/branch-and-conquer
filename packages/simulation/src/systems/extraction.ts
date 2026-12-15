import {
  DEFINITIONS,
  crystalCreditValue,
  depositTierOf,
  type TerritoryRules,
} from "@bac/content";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type ResourceDeposit,
} from "@bac/shared";
import { pointExplored } from "../observation";
import { depositKnownOpenTo, depositOpenTo } from "./territory";

/**
 * Crystal Extractors (#350). An extractor claims one crystal field when it is
 * placed, and once built takes a fixed load from it at a fixed interval,
 * crediting exactly what the field lost. One field never has two
 * extractors: the claim lasts as long as the extractor stands, under
 * construction or not, and ends when it is sold or destroyed.
 */

/** The extractor rules of the one kind that has them. */
const rules = () => DEFINITIONS["crystal-extractor"].extractor!;

/** The ids of the fields living extractors (any owner) have claimed. */
function claimedFields(state: Readonly<GameState>): Set<number> {
  return new Set(
    state.entities.flatMap((e) =>
      e.kind === "crystal-extractor" &&
      e.health > 0 &&
      e.extractsDepositId !== undefined
        ? [e.extractsDepositId]
        : [],
    ),
  );
}

/** The map's crystal fields within reach of a site, nearest first. */
function fieldsNear(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): ResourceDeposit[] {
  const reach = rules().rangeTiles;
  const gap = (d: ResourceDeposit) =>
    Math.hypot(tileX - Math.floor(d.x / TILE), tileY - Math.floor(d.y / TILE));
  return state.map.deposits
    .filter(
      (d) =>
        !d.salvage &&
        d.amount > 0 &&
        pointExplored(state, owner, d) &&
        gap(d) <= reach,
    )
    .sort((a, b) => gap(a) - gap(b) || a.id - b.id);
}

/**
 * The field an extractor placed at the site would claim: the nearest
 * unclaimed one in reach (ties by id), or why there is none.
 */
export function extractorClaim(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): { ok: true; depositId: number } | { ok: false; reason: string } {
  const inReach = fieldsNear(state, owner, tileX, tileY);
  if (inReach.length === 0)
    return {
      ok: false,
      reason: `Build the Crystal Extractor within ${rules().rangeTiles} tiles of a crystal field.`,
    };
  // Territory (#365): an extractor follows the Harvesters' deposit rights,
  // judged from what the player has explored, never hidden ownership.
  const near = inReach.filter((d) => depositKnownOpenTo(state, owner, d));
  if (near.length === 0)
    return {
      ok: false,
      reason: "That crystal field is in enemy territory.",
    };
  const claimed = claimedFields(state);
  const free = near.find((d) => !claimed.has(d.id));
  return free
    ? { ok: true, depositId: free.id }
    : {
        ok: false,
        reason: "Another Crystal Extractor already mines that field.",
      };
}

/** The field `extractor` mines, while it still has crystals. */
export function extractorField(
  state: Readonly<GameState>,
  extractor: Entity,
): ResourceDeposit | undefined {
  return state.map.deposits.find((d) => d.id === extractor.extractsDepositId);
}

/**
 * One tick of an extractor: it counts down its construction, then every
 * `intervalTicks` moves up to `amount` crystals from its field to its
 * owner's credits and gathered total, at the field's tier. Units and
 * buildings act in id order, so it shares its field with Harvesters first
 * come, first served.
 */
export function updateExtractor(
  state: GameState,
  extractor: Entity,
  _observer?: unknown,
  territory?: TerritoryRules,
): void {
  if (extractor.construction > 0) {
    extractor.construction--;
    return;
  }
  const field = extractorField(state, extractor);
  // A field in enemy territory pauses it, as it stops a Harvester (#365):
  // nothing is taken or credited, and it resumes once the field is open.
  if (
    !field ||
    field.amount <= 0 ||
    !depositOpenTo(state, extractor.owner, field, territory)
  ) {
    extractor.harvestProgress = 0;
    return;
  }
  const { amount, intervalTicks } = rules();
  extractor.harvestProgress++;
  if (extractor.harvestProgress < intervalTicks) return;
  extractor.harvestProgress = 0;
  const taken = Math.min(amount, field.amount);
  const earned = crystalCreditValue(taken, depositTierOf(field));
  field.amount -= taken;
  state.players[extractor.owner].credits += earned;
  state.players[extractor.owner].gathered += earned;
}

/**
 * Rejects a snapshot whose extractor claims (#350) the game could not have
 * made: a claim only on a Crystal Extractor, every extractor with one, each
 * naming a map crystal field (not a salvage pile), and no field claimed
 * twice.
 */
export function restoreExtractorClaims(state: GameState): void {
  const invalid = () => new Error("Invalid crystal extractor in snapshot");
  const fields = new Set(
    state.map.deposits.filter((d) => !d.salvage).map((d) => d.id),
  );
  const claimed = new Set<number>();
  for (const entity of state.entities) {
    if (!entity || typeof entity !== "object") continue;
    const extractor = entity.kind === "crystal-extractor";
    const has = Object.hasOwn(entity, "extractsDepositId");
    if (!extractor && !has) continue;
    const id = entity.extractsDepositId;
    if (
      !extractor ||
      !has ||
      !Number.isSafeInteger(id) ||
      !fields.has(id!) ||
      claimed.has(id!)
    )
      throw invalid();
    claimed.add(id!);
  }
}

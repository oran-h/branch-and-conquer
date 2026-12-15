import {
  DAMAGE_PERCENT,
  DEFINITIONS,
  MAX_ACTIVE_PONTOONS_PER_PLAYER,
  MAX_PONTOON_SPAN_TILES,
  PONTOON_BUILD_TICKS,
  PONTOON_COST,
  PONTOON_HEALTH,
  PONTOON_WORK_RANGE,
  TERRAIN_WATER,
  domainOf,
  tileCenter,
} from "@bac/content";
import {
  TILE,
  type CommandResult,
  type Entity,
  type GameState,
  type PlayerId,
  type Point,
  type PontoonBridge,
  type PontoonTile,
} from "@bac/shared";
import { applyDamage, type DamageObserver } from "../entities";
import { isUnit, structureAt, tileOf } from "../buildings/occupancy";
import { availableCredits } from "../commands/available-credits";
import { event } from "../events";
import { distance } from "../geometry";
import { garrisonAt } from "../garrisons/state";
import { canObserve, pointExplored } from "../observation";
import { weaponDamage } from "../research";
import { advanceMoveOrder, setOrder } from "../orders";
import { canTarget, isAirborne } from "../targeting";
import { autoTargetable } from "../target-rules";
import { move, moveIntoArea } from "./movement";
import { spottedPoint } from "./siege";
import { smokeBlocksPoint } from "./smoke";
import {
  deferCombatEffect,
  markCombatHeld,
  type CombatPhase,
} from "./combat-queue";
import { hasTrench } from "./trenches";
import { pontoonBankPassable } from "./pontoon-bank";
import {
  effectiveAttackDamage,
  effectiveAttackRange,
  tileElevation,
} from "../topography";
import { isSetUp } from "./weapon-readiness";

export interface PontoonCrossingPlan {
  readonly tiles: readonly PontoonTile[];
  readonly nearBank: PontoonTile;
  readonly farBank: PontoonTile;
}

export function activePontoonAt(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): PontoonBridge | undefined {
  return state.pontoons?.find(
    (p) =>
      p.status === "active" &&
      p.tiles.some((t) => t.tileX === tileX && t.tileY === tileY),
  );
}

export function anyPontoonAt(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): PontoonBridge | undefined {
  return state.pontoons?.find((p) =>
    p.tiles.some((t) => t.tileX === tileX && t.tileY === tileY),
  );
}

export function playerPontoonCount(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  return state.pontoons?.filter((p) => p.owner === owner).length ?? 0;
}

function isLegalBank(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): boolean {
  const { width, height, terrain } = state.map;
  if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return false;
  const code = terrain[tileY * width + tileX];
  if (!pontoonBankPassable(code)) return false;
  if (
    structureAt(state as GameState, tileX, tileY) ||
    garrisonAt(state as GameState, tileX, tileY) ||
    hasTrench(state, tileX, tileY)
  )
    return false;
  return true;
}

function waterUnitOnTile(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): Entity | undefined {
  return state.entities.find((e) => {
    if (e.health <= 0 || domainOf(e.kind) !== "water") return false;
    const t = tileOf(e);
    return t.tileX === tileX && t.tileY === tileY;
  });
}

function evaluateAxis(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: number,
  tileY: number,
  dx: number,
  dy: number,
):
  | { ok: true; tiles: PontoonTile[]; bankA: PontoonTile; bankB: PontoonTile }
  | { ok: false; reason: string } {
  const { width, height, terrain } = state.map;
  let minOffset = 0;
  let maxOffset = 0;
  while (maxOffset - minOffset + 1 <= MAX_PONTOON_SPAN_TILES) {
    const nx = tileX + (minOffset - 1) * dx;
    const ny = tileY + (minOffset - 1) * dy;
    if (
      nx < 0 ||
      ny < 0 ||
      nx >= width ||
      ny >= height ||
      terrain[ny * width + nx] !== TERRAIN_WATER
    )
      break;
    minOffset--;
  }
  while (maxOffset - minOffset + 1 <= MAX_PONTOON_SPAN_TILES) {
    const px = tileX + (maxOffset + 1) * dx;
    const py = tileY + (maxOffset + 1) * dy;
    if (
      px < 0 ||
      py < 0 ||
      px >= width ||
      py >= height ||
      terrain[py * width + px] !== TERRAIN_WATER
    )
      break;
    maxOffset++;
  }
  const spanLen = maxOffset - minOffset + 1;
  if (spanLen > MAX_PONTOON_SPAN_TILES) {
    return {
      ok: false,
      reason: `Water crossing exceeds ${MAX_PONTOON_SPAN_TILES} tiles.`,
    };
  }
  const bankA: PontoonTile = {
    tileX: tileX + (minOffset - 1) * dx,
    tileY: tileY + (minOffset - 1) * dy,
  };
  const bankB: PontoonTile = {
    tileX: tileX + (maxOffset + 1) * dx,
    tileY: tileY + (maxOffset + 1) * dy,
  };
  if (
    !isLegalBank(state, bankA.tileX, bankA.tileY) ||
    !isLegalBank(state, bankB.tileX, bankB.tileY)
  ) {
    return {
      ok: false,
      reason: "Both riverbanks must be clear, passable ground.",
    };
  }
  if (
    tileElevation(state, bankA.tileX, bankA.tileY) !==
    tileElevation(state, bankB.tileX, bankB.tileY)
  ) {
    return {
      ok: false,
      reason: "Both riverbanks must have matching elevation.",
    };
  }
  const tiles: PontoonTile[] = [];
  for (let o = minOffset; o <= maxOffset; o++) {
    const tx = tileX + o * dx;
    const ty = tileY + o * dy;
    if (anyPontoonAt(state, tx, ty)) {
      return {
        ok: false,
        reason: "Another pontoon bridge already occupies this crossing.",
      };
    }
    const waterUnit = waterUnitOnTile(state, tx, ty);
    if (waterUnit) {
      return {
        ok: false,
        reason: canObserve(state, owner, waterUnit)
          ? "Clear naval units from the channel before bridging."
          : "Unable to deploy at this crossing.",
      };
    }
    const center = tileCenter(tx, ty);
    if (!pointExplored(state, owner, center)) {
      return {
        ok: false,
        reason: "Explore the entire crossing before building a pontoon.",
      };
    }
    tiles.push({ tileX: tx, tileY: ty });
  }
  const bankACenter = tileCenter(bankA.tileX, bankA.tileY);
  const bankBCenter = tileCenter(bankB.tileX, bankB.tileY);
  if (
    !pointExplored(state, owner, bankACenter) &&
    !pointExplored(state, owner, bankBCenter)
  ) {
    return {
      ok: false,
      reason: "Explore at least one riverbank before building a pontoon.",
    };
  }
  return { ok: true, tiles, bankA, bankB };
}

export function resolvePontoonCrossing(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: unknown,
  tileY: unknown,
  bridgelayerPos?: Point,
): ({ ok: true } & PontoonCrossingPlan) | { ok: false; reason: string } {
  if (
    typeof tileX !== "number" ||
    typeof tileY !== "number" ||
    !Number.isSafeInteger(tileX) ||
    !Number.isSafeInteger(tileY) ||
    tileX < 0 ||
    tileY < 0 ||
    tileX >= state.map.width ||
    tileY >= state.map.height
  ) {
    return { ok: false, reason: "Choose a water tile inside the map." };
  }
  if (state.map.terrain[tileY * state.map.width + tileX] !== TERRAIN_WATER) {
    return { ok: false, reason: "Select a water tile to bridge." };
  }
  if (playerPontoonCount(state, owner) >= MAX_ACTIVE_PONTOONS_PER_PLAYER) {
    return {
      ok: false,
      reason: `Maximum of ${MAX_ACTIVE_PONTOONS_PER_PLAYER} active pontoon bridges reached.`,
    };
  }
  const horiz = evaluateAxis(state, owner, tileX, tileY, 1, 0);
  const vert = evaluateAxis(state, owner, tileX, tileY, 0, 1);
  const chosen =
    horiz.ok && vert.ok
      ? horiz.tiles.length <= vert.tiles.length
        ? horiz
        : vert
      : horiz.ok
        ? horiz
        : vert.ok
          ? vert
          : horiz;
  if (!chosen.ok) return chosen;

  let nearBank = chosen.bankA;
  let farBank = chosen.bankB;
  if (bridgelayerPos) {
    const dA = distance(
      bridgelayerPos,
      tileCenter(chosen.bankA.tileX, chosen.bankA.tileY),
    );
    const dB = distance(
      bridgelayerPos,
      tileCenter(chosen.bankB.tileX, chosen.bankB.tileY),
    );
    if (dB < dA) {
      nearBank = chosen.bankB;
      farBank = chosen.bankA;
    }
  }
  return { ok: true, tiles: chosen.tiles, nearBank, farBank };
}

export function validatePontoonSite(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: unknown,
  tileY: unknown,
): CommandResult {
  const res = resolvePontoonCrossing(state, owner, tileX, tileY);
  return res.ok ? { ok: true } : { ok: false, reason: res.reason };
}

export function validateBuildPontoon(
  state: Readonly<GameState>,
  playerId: PlayerId,
  entityIds: unknown,
  tileX: unknown,
  tileY: unknown,
): CommandResult {
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > 200 ||
    entityIds.some((id) => !Number.isSafeInteger(id))
  )
    return { ok: false, reason: "Select at least one unit." };
  const units = entityIds.map((id) => state.entities.find((e) => e.id === id));
  if (units.some((e) => !e || e.owner !== playerId || !isUnit(e)))
    return { ok: false, reason: "Orders require your own units." };
  if (!units.some((e) => e && DEFINITIONS[e.kind].behavior === "bridge"))
    return {
      ok: false,
      reason: "Select a Pontoon Bridgelayer to build a floating bridge.",
    };
  if (availableCredits(state, playerId) < PONTOON_COST) {
    return {
      ok: false,
      reason: `Need ${PONTOON_COST} credits to deploy a pontoon bridge.`,
    };
  }
  return validatePontoonSite(state, playerId, tileX, tileY);
}

export function updateBridgelayer(state: GameState, entity: Entity): void {
  if (entity.order.type === "build-pontoon") {
    const building = state.pontoons?.find(
      (p) => p.status === "building" && p.builderId === entity.id,
    );
    const { tileX, tileY } = entity.order;
    // A new build order replaces the unfinished span instead of continuing
    // the old one just because the same Bridgelayer owns both orders.
    if (
      building &&
      !building.tiles.some((t) => t.tileX === tileX && t.tileY === tileY)
    )
      state.pontoons = state.pontoons?.filter((p) => p !== building);
    else if (building) {
      const farCenter = tileCenter(
        building.farBank.tileX,
        building.farBank.tileY,
      );
      if (entity.movement) {
        entity.movement.path = [];
        entity.movement.pathGoal = "";
        entity.movement.blockedTicks = 0;
      }
      entity.facing = Math.atan2(
        farCenter.y - entity.y,
        farCenter.x - entity.x,
      );
      building.progress += 1;
      if (building.progress >= building.buildTicks) {
        building.status = "active";
        state.pontoonVersion = (state.pontoonVersion ?? 0) + 1;
        const mid = building.tiles[Math.floor(building.tiles.length / 2)]!;
        event(state, "pontoon-built", entity, tileCenter(mid.tileX, mid.tileY));
        // Leave the single-tile entrance clear for the units this bridge carries.
        // The retreat is an ordinary order, so terrain and unit collision still apply.
        const bank = building.nearBank;
        const nearSpan = building.tiles.find(
          (tile) =>
            Math.abs(tile.tileX - bank.tileX) +
              Math.abs(tile.tileY - bank.tileY) ===
            1,
        )!;
        const bankCenter = tileCenter(bank.tileX, bank.tileY);
        const offsetX = entity.x - bankCenter.x;
        const offsetY = entity.y - bankCenter.y;
        const currentTile = tileOf(entity);
        const sideStep =
          Math.max(Math.abs(offsetX), Math.abs(offsetY)) > TILE / 4
            ? {
                tileX:
                  currentTile.tileX +
                  (Math.abs(offsetX) >= Math.abs(offsetY)
                    ? Math.sign(offsetX)
                    : 0),
                tileY:
                  currentTile.tileY +
                  (Math.abs(offsetY) > Math.abs(offsetX)
                    ? Math.sign(offsetY)
                    : 0),
              }
            : undefined;
        const spanDx = nearSpan.tileX - bank.tileX;
        const spanDy = nearSpan.tileY - bank.tileY;
        const lateral = [1, -1].map((side) => ({
          tileX: bank.tileX - side * spanDy * 2,
          tileY: bank.tileY + side * spanDx * 2,
        }));
        const back = {
          tileX: bank.tileX - spanDx,
          tileY: bank.tileY - spanDy,
        };
        const retreat =
          [sideStep, ...lateral, back].find(
            (candidate) =>
              candidate && isLegalBank(state, candidate.tileX, candidate.tileY),
          ) ?? back;
        setOrder(entity, {
          type: "move",
          destination: tileCenter(retreat.tileX, retreat.tileY),
        });
      }
      return;
    }

    const plan = resolvePontoonCrossing(
      state,
      entity.owner,
      tileX,
      tileY,
      entity,
    );
    if (!plan.ok) {
      event(state, "pontoon-blocked", entity, tileCenter(tileX, tileY));
      setOrder(entity, { type: "idle" });
      return;
    }
    const firstSpanCenter = tileCenter(
      plan.tiles[0]!.tileX,
      plan.tiles[0]!.tileY,
    );
    const nearBankCenter = tileCenter(plan.nearBank.tileX, plan.nearBank.tileY);
    if (
      distance(entity, nearBankCenter) <= Math.round(TILE * 0.6) ||
      distance(entity, firstSpanCenter) <= PONTOON_WORK_RANGE
    ) {
      if (state.players[entity.owner].credits < PONTOON_COST) {
        event(state, "pontoon-blocked", entity, firstSpanCenter);
        setOrder(entity, { type: "idle" });
        return;
      }
      state.players[entity.owner].credits -= PONTOON_COST;
      if (entity.movement) {
        entity.movement.path = [];
        entity.movement.pathGoal = "";
        entity.movement.blockedTicks = 0;
      }
      const farCenter = tileCenter(plan.farBank.tileX, plan.farBank.tileY);
      entity.facing = Math.atan2(
        farCenter.y - entity.y,
        farCenter.x - entity.x,
      );
      state.pontoons ??= [];
      const nextId =
        state.pontoons.reduce((max, p) => Math.max(max, p.id), 0) + 1;
      state.pontoons.push({
        id: nextId,
        owner: entity.owner,
        tiles: plan.tiles,
        nearBank: plan.nearBank,
        farBank: plan.farBank,
        status: "building",
        progress: 0,
        buildTicks: PONTOON_BUILD_TICKS,
        health: PONTOON_HEALTH,
        maxHealth: PONTOON_HEALTH,
        builderId: entity.id,
      });
      return;
    }

    const approach = moveIntoArea(
      state,
      entity,
      `pontoon:${tileX},${tileY}`,
      (point) => distance(point, nearBankCenter) <= Math.round(TILE * 0.6),
    );
    if (approach === "unreachable") {
      event(state, "pontoon-blocked", entity, nearBankCenter);
      setOrder(entity, { type: "idle" });
    }
    return;
  }

  if (entity.order.type === "move" || entity.order.type === "attack-move") {
    const result = move(state, entity, entity.order.destination, {
      settleInCrowd: true,
    });
    if (result === "arrived" || result === "unreachable")
      advanceMoveOrder(entity);
  }
}

export function maintainPontoons(state: GameState): void {
  if (!state.pontoons?.length) return;
  state.pontoons = state.pontoons.filter((p) => {
    if (p.status !== "building") return true;
    const builder = state.entities.find((e) => e.id === p.builderId);
    const order = builder?.order;
    return (
      builder !== undefined &&
      builder.health > 0 &&
      order?.type === "build-pontoon" &&
      p.tiles.some((t) => t.tileX === order.tileX && t.tileY === order.tileY)
    );
  });
}

export function damagePontoon(
  state: GameState,
  pontoon: PontoonBridge,
  amount: number,
  observer?: DamageObserver,
): void {
  if (amount <= 0 || pontoon.health <= 0) return;
  pontoon.health -= amount;
  if (pontoon.health > 0) return;
  pontoon.health = 0;
  // Any non-flying ground unit currently on the collapsed span sinks.
  // This is environmental footing loss, not weapon damage: Iron Curtain must
  // not leave occupants stranded on unsupported water after the span drops.
  for (const unit of state.entities) {
    if (
      unit.health <= 0 ||
      unit.tunnel ||
      isAirborne(unit) ||
      domainOf(unit.kind) !== "ground" ||
      !isUnit(unit)
    )
      continue;
    const t = tileOf(unit);
    if (
      pontoon.tiles.some((pt) => pt.tileX === t.tileX && pt.tileY === t.tileY)
    ) {
      delete unit.ironCurtain;
      applyDamage(unit, unit.health + unit.shield, observer);
    }
  }
  state.pontoons = (state.pontoons ?? []).filter((p) => p.id !== pontoon.id);
  state.pontoonVersion = (state.pontoonVersion ?? 0) + 1;
  const mid = pontoon.tiles[Math.floor(pontoon.tiles.length / 2)]!;
  const center = tileCenter(mid.tileX, mid.tileY);
  state.events.push({
    tick: state.tick,
    type: "pontoon-destroyed",
    entityId: pontoon.id,
    owner: pontoon.owner,
    from: center,
    to: center,
  });
}

export function damagePontoonsOnTile(
  state: GameState,
  tileX: number,
  tileY: number,
  amount: number,
  observer?: DamageObserver,
): void {
  const match = state.pontoons?.find((p) =>
    p.tiles.some((t) => t.tileX === tileX && t.tileY === tileY),
  );
  if (match) damagePontoon(state, match, amount, observer);
}

export function nearestEnemyPontoon(
  state: Readonly<GameState>,
  entity: Readonly<Entity>,
  range: number,
): { pontoon: PontoonBridge; point: Point } | undefined {
  if (
    !state.pontoons?.length ||
    !canTarget(entity, { kind: "headquarters" }) ||
    !autoTargetable(entity.kind, "headquarters")
  )
    return undefined;
  let best: { pontoon: PontoonBridge; point: Point; dist: number } | undefined;
  for (const pontoon of state.pontoons) {
    if (pontoon.owner === entity.owner || pontoon.health <= 0) continue;
    for (const tile of pontoon.tiles) {
      const point = tileCenter(tile.tileX, tile.tileY);
      if (!pointExplored(state, entity.owner, point)) continue;
      const dist = distance(entity, point);
      if (dist > effectiveAttackRange(state, entity, point, range) + TILE / 2)
        continue;
      if (
        !best ||
        dist < best.dist ||
        (dist === best.dist && pontoon.id < best.pontoon.id)
      ) {
        best = { pontoon, point, dist };
      }
    }
  }
  return best ? { pontoon: best.pontoon, point: best.point } : undefined;
}

export function attackPontoon(
  state: GameState,
  entity: Entity,
  target: { pontoon: PontoonBridge; point: Point },
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): boolean {
  const weapon = DEFINITIONS[entity.kind].weapon;
  const reload = entity.weapon;
  if (
    !weapon ||
    !reload ||
    !canTarget(entity, { kind: "headquarters" }) ||
    !autoTargetable(entity.kind, "headquarters")
  )
    return false;
  if (
    distance(entity, target.point) >
    effectiveAttackRange(state, entity, target.point, weapon.range) + TILE / 2
  )
    return false;
  if (phase === "fire") markCombatHeld(state, entity.id);
  if (phase === "move") return true;
  entity.facing = Math.atan2(
    target.point.y - entity.y,
    target.point.x - entity.x,
  );
  if (
    reload.nextAttack <= state.tick &&
    isSetUp(state, entity) &&
    (!DEFINITIONS[entity.kind].needsSpotter ||
      spottedPoint(state, entity.owner, target.point)) &&
    !smokeBlocksPoint(state, entity, target.point)
  ) {
    const mult = DAMAGE_PERCENT[weapon.class].structure;
    const dmg = effectiveAttackDamage(
      state,
      entity,
      target.point,
      Math.max(1, Math.floor((weaponDamage(state, entity) * mult + 50) / 100)),
    );
    const ex = entity.x;
    const ey = entity.y;
    const tx = target.point.x;
    const ty = target.point.y;
    deferCombatEffect(state, () => {
      damagePontoon(state, target.pontoon, dmg, observer);
      state.events.push({
        tick: state.tick,
        type: "shot",
        entityId: entity.id,
        owner: entity.owner,
        from: { x: ex, y: ey },
        to: { x: tx, y: ty },
      });
    });
    reload.nextAttack = state.tick + weapon.cooldown;
  }
  return true;
}
